import { BrowserWindow, ipcMain, app, screen, session as electronSession, desktopCapturer } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { IPC } from '../shared/ipc'
import type {
  RecordingOptions,
  RecordingResult,
  RecordingState,
  VideoFormat,
} from '../shared/types'
import { settings } from './settings'
import { paths, ensureDir } from './paths'
import { FileSink } from './file-sink'
import {
  buildFilename,
  checkDiskSpace,
  muxerExtension,
  newSessionId,
  resolveBitrate,
  resolveDimensions,
  uniquePath,
  validateOptions,
} from './media-utils'
import { getDisplay, getScreenSource, getWindowSource, listDisplays } from './capture-sources'
import { detectEncoders, pickBestEncoder, probeMedia, generateThumbnail, remux, transcodeVideo } from './encoders'
import { startMouseHook, stopMouseHook, pipeMouseEventsTo } from './mouse-hook'
import { library } from './library'
import {
  showCountdownOverlay,
  updateCountdownOverlay,
  destroyCountdownOverlay,
  showAreaFrame,
  updateAreaFrame,
  destroyAreaFrame,
} from './screen-overlays'

/**
 * RecordingSession owns one recording from prepare to finalised file.
 *
 * Capture, compositing and encoding happen in a dedicated recorder window
 * (Chromium's MediaRecorder over a composited canvas). The main process owns the
 * file handle, the state machine, and crash recovery.
 */

interface SessionRuntime {
  id: string
  options: RecordingOptions
  sink: FileSink
  window: BrowserWindow
  finalPath: string
  intermediatePath: string
  width: number
  height: number
  bitrateKbps: number
  startedAt: number
  totalPausedMs: number
  pausedAt: number | null
  cleanupMousePipe: (() => void) | null
  finalized: boolean
  watchdog: NodeJS.Timeout | null
  lastHeartbeatAt: number
  bytesReceived: number
}

let session: SessionRuntime | null = null
let state: RecordingState = idleState()
let recorderWindow: BrowserWindow | null = null
let countdownCancelled = false
let activeDisplaySourceId: string | null = null
let activeDisplayAudio = false
let displayHandlerRegistered = false
let onWillStart: (() => void) | null = null
let onStateChange: ((state: RecordingState) => void) | null = null
let onFinished: ((result: RecordingResult) => void) | null = null
/** webContents ids that have reported their recorder listeners are attached. */
const readySenderIds = new Set<number>()

function ensureDisplayMediaHandler(): void {
  if (displayHandlerRegistered) return
  displayHandlerRegistered = true
  try {
    electronSession.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
      try {
        const wantedId = activeDisplaySourceId
        const type = wantedId?.startsWith('window:') ? 'window' : 'screen'
        const sources = await desktopCapturer.getSources({
          types: [type],
          thumbnailSize: { width: 0, height: 0 },
        })
        const match = (wantedId ? sources.find((s) => s.id === wantedId) : null) ?? sources[0]
        if (!match) {
          callback({})
          return
        }
        callback({
          video: match,
          audio: activeDisplayAudio ? 'loopback' : undefined,
        })
      } catch (err) {
        console.error('[recording] display media handler failed:', err)
        callback({})
      }
    })
  } catch (err) {
    console.error('[recording] setDisplayMediaRequestHandler failed:', err)
  }
}

function idleState(): RecordingState {
  return {
    status: 'idle',
    sessionId: null,
    startedAt: null,
    elapsedMs: 0,
    countdownRemaining: 0,
    paused: false,
    fps: 0,
    targetFps: 30,
    droppedFrames: 0,
    encodedFrames: 0,
    bitrateKbps: 0,
    outputPath: null,
    error: null,
    audioLevels: { mic: 0, system: 0 },
    webcamActive: false,
    controlsHidden: false,
  }
}

export function setControlsHidden(hidden: boolean): void {
  if (state.controlsHidden === hidden) return
  publish({ controlsHidden: hidden })
}

export function getRecordingState(): RecordingState {
  return state
}

export function setRecordingCallbacks(callbacks: {
  onWillStart?: () => void
  onStateChange: (state: RecordingState) => void
  onFinished: (result: RecordingResult) => void
}): void {
  onWillStart = callbacks.onWillStart ?? null
  onStateChange = callbacks.onStateChange
  onFinished = callbacks.onFinished
}

function publish(patch: Partial<RecordingState>): void {
  state = { ...state, ...patch }
  onStateChange?.(state)
}

/* ------------------------------------------------------------------ recorder */

function rendererPage(page: string): { url: string; file: string | null } {
  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) return { url: `${devUrl}/${page}`, file: null }
  return { url: '', file: path.join(__dirname, `../renderer/${page}`) }
}

/**
 * The recorder window must stay renderable: a fully hidden window gets its
 * compositor throttled and canvas.captureStream() stops producing frames. So the
 * window is shown but parked off-screen, unfocused and click-through.
 */
async function createRecorderWindow(): Promise<BrowserWindow> {
  const { url, file } = rendererPage('recorder.html')
  const display = screen.getPrimaryDisplay()

  const win = new BrowserWindow({
    x: display.bounds.x - 4000,
    y: display.bounds.y - 4000,
    width: 640,
    height: 400,
    show: false,
    skipTaskbar: true,
    focusable: false,
    frame: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      offscreen: false,
    },
  })

  win.webContents.setBackgroundThrottling(false)

  // Surface recorder-side errors in the main log while developing.
  win.webContents.on('console-message', (_e, level, message, line, source) => {
    console.log('[recorder-console:' + level + '] ' + message + ' (' + source + ':' + line + ')')
  })
  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    console.error('[recorder] did-fail-load', code, desc, url)
  })
  win.webContents.on('preload-error', (_e, preloadPath, error) => {
    console.error('[recorder] preload error', preloadPath, error)
  })
  win.setIgnoreMouseEvents(true)

  if (file) {
    await win.loadFile(file)
  } else {
    await win.loadURL(url)
  }

  // Show off-screen so Chromium keeps compositing frames.
  win.showInactive()

  return win
}

/** Wait for the recorder page to announce that its IPC listeners are attached. */
async function waitForRecorderReady(win: BrowserWindow, timeoutMs = 10000): Promise<boolean> {
  // The page emits this during load, which can happen before this call runs, so
  // we poll the recorded sender id instead of racing a one-shot listener.
  const deadline = Date.now() + timeoutMs
  const targetId = win.webContents.id

  while (Date.now() < deadline) {
    if (win.isDestroyed()) return false
    if (readySenderIds.has(targetId)) return true
    await new Promise((resolve) => setTimeout(resolve, 60))
  }
  return false
}

/* --------------------------------------------------------------- start flow */

export interface StartRecordingResponse {
  ok: boolean
  error: string | null
  sessionId: string | null
}

export async function startRecording(
  overrides: Partial<RecordingOptions> = {},
): Promise<StartRecordingResponse> {
  if (session || state.status === 'countdown' || state.status === 'preparing') {
    return { ok: false, error: 'กำลังบันทึกอยู่แล้ว', sessionId: session?.id ?? null }
  }

  const stored = settings.get()
  const options: RecordingOptions = {
    ...stored.recording,
    ...overrides,
    audio: { ...stored.recording.audio, ...(overrides.audio ?? {}) },
    webcam: { ...stored.recording.webcam, ...(overrides.webcam ?? {}) },
    mouse: { ...stored.recording.mouse, ...(overrides.mouse ?? {}) },
  }

  const validationError = validateOptions(options)
  if (validationError) {
    return { ok: false, error: validationError, sessionId: null }
  }

  publish({ ...idleState(), status: 'preparing', targetFps: options.fps })

  try {
    // 1. Resolve the capture geometry.
    const geometry = await resolveGeometry(options)
    if (!geometry.ok) {
      publish({ status: 'error', error: geometry.error })
      return { ok: false, error: geometry.error, sessionId: null }
    }

    // 2. Resolve the encoder (used for the label and for post-remux decisions).
    const encoders = await detectEncoders()
    const encoder = pickBestEncoder(encoders, options.format, options.encoder)

    // 3. Compute output size and bitrate.
    const dims = resolveDimensions(geometry.width, geometry.height, String(options.resolution))
    const bitrate = resolveBitrate(
      dims.width,
      dims.height,
      options.fps,
      options.quality,
      options.bitrateKbps,
    )

    // 4. Disk space guard.
    const outputDir = options.outputDir || settings.outputDir()
    ensureDir(outputDir)
    const disk = checkDiskSpace(
      outputDir,
      bitrate,
      options.audio.mode === 'none' ? 0 : options.audio.bitrateKbps,
      stored.storage.minFreeSpaceGb,
    )
    if (!disk.ok) {
      publish({ status: 'error', error: disk.message })
      return { ok: false, error: disk.message, sessionId: null }
    }

    // 4b. Preflight passed — collapse main window, show area frame (if area mode),
    // and run the large floating on-screen countdown.
    onWillStart?.()
    if (options.mode === 'area' && options.area) {
      await showAreaFrame(options.area)
    }

    countdownCancelled = false
    if (options.countdown > 0) {
      await showCountdownOverlay(
        options.countdown,
        geometry.displayBounds,
        options.mode === 'area' ? options.area : null,
      )
      for (let left = options.countdown; left > 0; left--) {
        if (countdownCancelled) {
          destroyCountdownOverlay()
          destroyAreaFrame()
          publish(idleState())
          return { ok: false, error: 'ยกเลิกการบันทึกแล้ว', sessionId: null }
        }
        updateCountdownOverlay(left)
        publish({ ...idleState(), status: 'countdown', countdownRemaining: left, targetFps: options.fps })
        for (let tick = 0; tick < 20; tick++) {
          if (countdownCancelled) break
          await new Promise((resolve) => setTimeout(resolve, 50))
        }
      }
      destroyCountdownOverlay()
      if (countdownCancelled) {
        destroyAreaFrame()
        publish(idleState())
        return { ok: false, error: 'ยกเลิกการบันทึกแล้ว', sessionId: null }
      }
      await new Promise((resolve) => setTimeout(resolve, 80))
      publish({ ...idleState(), status: 'preparing', targetFps: options.fps })
    }

    // 5. Reserve the output path.
    const ext = muxerExtension(options.format)
    const filename = options.filename || buildFilename(stored.storage.videoNaming, 'recording', ext)
    const intermediatePath = uniquePath(outputDir, filename)
    const finalPath =
      options.format === 'mkv' ? intermediatePath.replace(/\.mp4$/i, '.mkv') : intermediatePath

    const id = newSessionId()
    const sink = new FileSink(intermediatePath)
    sink.open()

    // 6. Configure display media handler & bring up the recorder window.
    ensureDisplayMediaHandler()
    activeDisplaySourceId = geometry.sourceId
    activeDisplayAudio =
      options.audio.mode === 'system' || options.audio.mode === 'both'

    const win = await createRecorderWindow()
    recorderWindow = win

    const ready = await waitForRecorderReady(win)
    if (!ready) {
      sink.abort()
      try {
        win.destroy()
      } catch {
        /* ignore */
      }
      recorderWindow = null
      const msg = 'ตัวบันทึกไม่ตอบสนอง (recorder ไม่พร้อม)'
      publish({ status: 'error', error: msg })
      return { ok: false, error: msg, sessionId: null }
    }

    const runtime: SessionRuntime = {
      id,
      options: { ...options, encoder: encoder?.id ?? options.encoder },
      sink,
      window: win,
      finalPath,
      intermediatePath,
      width: dims.width,
      height: dims.height,
      bitrateKbps: bitrate,
      startedAt: Date.now(),
      totalPausedMs: 0,
      pausedAt: null,
      cleanupMousePipe: null,
      finalized: false,
      watchdog: null,
      lastHeartbeatAt: Date.now(),
      bytesReceived: 0,
    }
    session = runtime

    win.on('closed', () => {
      if (session && !session.finalized) {
        console.error('[recording] recorder window closed unexpectedly')
        void handleRecorderCrash('Recorder window closed')
      }
    })
    win.webContents.on('render-process-gone', (_event, details) => {
      if (session && !session.finalized) {
        console.error('[recording] renderer gone:', details.reason)
        void handleRecorderCrash(`Recorder crashed: ${details.reason}`)
      }
    })

    // 7. Mouse hook, when highlight, click effects, or custom cursor visibility are enabled.
    const needsMouseHook =
      options.mouse.cursorVisibility !== 'show' ||
      options.mouse.highlight.enabled ||
      options.mouse.leftClick.enabled ||
      options.mouse.rightClick.enabled ||
      options.mouse.doubleClick.enabled
    if (needsMouseHook) {
      startMouseHook()
      runtime.cleanupMousePipe = pipeMouseEventsTo(win)
    }

    // 8. Hand the job to the recorder window.
    win.webContents.send('recorder:start', {
      sessionId: id,
      options: runtime.options,
      sourceId: geometry.sourceId,
      captureRect: geometry.captureRect,
      outputWidth: dims.width,
      outputHeight: dims.height,
      bitrateKbps: bitrate,
      encoderId: encoder?.id ?? 'auto',
      encoderCodec: encoder?.codec ?? 'h264',
      displayScaleFactor: geometry.scaleFactor,
      displayBounds: geometry.displayBounds,
    })

    publish({
      status: 'recording',
      sessionId: id,
      startedAt: Date.now(),
      targetFps: options.fps,
      outputPath: finalPath,
      webcamActive: options.webcam.enabled,
      bitrateKbps: bitrate,
    })

    startWatchdog(runtime)
    return { ok: true, error: null, sessionId: id }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[recording] start failed:', err)
    await teardownSession(true)
    publish({ status: 'error', error: message })
    return { ok: false, error: message, sessionId: null }
  }
}

interface GeometryResult {
  ok: boolean
  error: string | null
  sourceId: string
  width: number
  height: number
  captureRect: { x: number; y: number; width: number; height: number } | null
  scaleFactor: number
  displayBounds: { x: number; y: number; width: number; height: number }
}

async function resolveGeometry(options: RecordingOptions): Promise<GeometryResult> {
  const fail = (error: string): GeometryResult => ({
    ok: false,
    error,
    sourceId: '',
    width: 0,
    height: 0,
    captureRect: null,
    scaleFactor: 1,
    displayBounds: { x: 0, y: 0, width: 0, height: 0 },
  })

  if (options.mode === 'window') {
    if (!options.windowSourceId) return fail('ยังไม่ได้เลือกหน้าต่างที่ต้องการบันทึก')
    const source = await getWindowSource(options.windowSourceId)
    if (!source) return fail('หน้าต่างที่เลือกถูกปิดไปแล้ว กรุณาเลือกใหม่')

    // Ask for a real preview to learn the window's true size.
    const size = source.thumbnail?.getSize()
    return {
      ok: true,
      error: null,
      sourceId: source.id,
      width: size && size.width > 0 ? size.width : 1920,
      height: size && size.height > 0 ? size.height : 1080,
      captureRect: null,
      scaleFactor: 1,
      displayBounds: { x: 0, y: 0, width: 0, height: 0 },
    }
  }

  const displays = listDisplays()
  const display = displays.find((d) => d.id === options.displayId) ?? displays[0]
  if (!display) return fail('ไม่พบจอภาพที่เลือก')

  const screenSource = await getScreenSource(display.id)
  if (!screenSource) return fail('ไม่สามารถเข้าถึงจอภาพได้')

  if (options.mode === 'area') {
    if (!options.area) return fail('ยังไม่ได้เลือกพื้นที่บันทึก')
    const s = display.scaleFactor
    const captureRect = {
      x: Math.round((options.area.x - display.bounds.x) * s),
      y: Math.round((options.area.y - display.bounds.y) * s),
      width: Math.round(options.area.width * s),
      height: Math.round(options.area.height * s),
    }
    return {
      ok: true,
      error: null,
      sourceId: screenSource.source.id,
      width: captureRect.width,
      height: captureRect.height,
      captureRect,
      scaleFactor: s,
      displayBounds: display.bounds,
    }
  }

  return {
    ok: true,
    error: null,
    sourceId: screenSource.source.id,
    width: display.physicalSize.width,
    height: display.physicalSize.height,
    captureRect: null,
    scaleFactor: display.scaleFactor,
    displayBounds: display.bounds,
  }
}

/* ------------------------------------------------------------- session IPC */

export function registerRecorderIpc(): void {
  ensureDisplayMediaHandler()
  // The recorder page signals once its listeners are attached. Record the sender
  // id so startRecording can check it even if the signal arrives first.
  ipcMain.on(IPC.recorderListenersReady, (event) => {
    readySenderIds.add(event.sender.id)
  })

  // Heartbeat + live stats from the recorder window.
  ipcMain.on(IPC.recordingState, (_event, patch: Partial<RecordingState>) => {
    if (!session || session.finalized) return
    session.lastHeartbeatAt = Date.now()
    const pausedSoFar =
      session.totalPausedMs + (session.pausedAt ? Date.now() - session.pausedAt : 0)
    const elapsedMs = Math.max(0, Date.now() - session.startedAt - pausedSoFar)
    publish({ ...patch, elapsedMs })
  })

  ipcMain.on(IPC.recordingFailed, (_event, payload: { message: string }) => {
    if (!session || session.finalized) return
    console.error('[recording] renderer reported failure:', payload.message)
    void handleRecorderCrash(payload.message)
  })

  ipcMain.on(
    IPC.recordingSetAudioGain,
    (
      _event,
      payload: { mic?: number; system?: number; micMuted?: boolean; systemMuted?: boolean },
    ) => {
      if (!session || session.finalized || session.window.isDestroyed()) return
      session.window.webContents.send('recording:set-audio-gain', payload)
    },
  )

  // The recorder writes the finished file in one shot through this invoke, so
  // the bytes and the completion signal can never arrive out of order.
  ipcMain.handle(
    IPC.recordingFinalize,
    async (_event, payload: { ok: boolean; error?: string; bytes?: ArrayBuffer }) => {
      const runtime = session
      if (!runtime || runtime.finalized) {
        return { ok: false, error: 'ไม่มี session ที่ต้องปิด' }
      }

      if (payload.bytes && payload.bytes.byteLength > 0) {
        runtime.sink.write(new Uint8Array(payload.bytes), 0)
        runtime.bytesReceived = payload.bytes.byteLength
      }

      const result = await completeSession(payload.ok, payload.error ?? null)
      return { ok: result.ok, path: result.path, error: result.error }
    },
  )
}

/* ------------------------------------------------------------ pause / stop */

export function pauseRecording(): boolean {
  if (!session || state.status !== 'recording') return false
  session.pausedAt = Date.now()
  const elapsedMs = Math.max(0, session.pausedAt - session.startedAt - session.totalPausedMs)
  session.window.webContents.send('recorder:pause')
  updateAreaFrame(true)
  publish({ status: 'paused', paused: true, elapsedMs })
  return true
}

export function resumeRecording(): boolean {
  if (!session || state.status !== 'paused') return false
  if (session.pausedAt) {
    session.totalPausedMs += Date.now() - session.pausedAt
    session.pausedAt = null
  }
  const elapsedMs = Math.max(0, Date.now() - session.startedAt - session.totalPausedMs)
  session.window.webContents.send('recorder:resume')
  updateAreaFrame(false)
  publish({ status: 'recording', paused: false, elapsedMs })
  return true
}

export async function stopRecording(): Promise<RecordingResult> {
  if (state.status === 'countdown') {
    countdownCancelled = true
    destroyCountdownOverlay()
    destroyAreaFrame()
    publish(idleState())
    return {
      ok: false,
      path: null,
      durationMs: 0,
      sizeBytes: 0,
      width: 0,
      height: 0,
      error: 'ยกเลิกการนับถอยหลังแล้ว',
    }
  }
  if (!session) {
    return {
      ok: false,
      path: null,
      durationMs: 0,
      sizeBytes: 0,
      width: 0,
      height: 0,
      error: 'ไม่มีการบันทึกที่กำลังทำงาน',
    }
  }

  publish({ status: 'stopping' })

  return new Promise<RecordingResult>((resolve) => {
    const timeout = setTimeout(() => {
      console.error('[recording] finalize timed out, forcing close')
      void completeSession(false, 'การปิดไฟล์ใช้เวลานานเกินไป').then(resolve)
    }, 20000)

    // completeSession fires onFinished before it resolves, so the promise below
    // settles from the callback rather than from the IPC return value.
    const previous = onFinished
    onFinished = (result) => {
      clearTimeout(timeout)
      onFinished = previous
      previous?.(result)
      resolve(result)
    }

    try {
      session?.window.webContents.send('recorder:stop')
    } catch {
      clearTimeout(timeout)
      onFinished = previous
      void completeSession(false, 'ไม่สามารถสั่งหยุดการบันทึกได้').then(resolve)
    }
  })
}

/* -------------------------------------------------------------- finalising */

async function completeSession(
  rendererOk: boolean,
  rendererError: string | null,
): Promise<RecordingResult> {
  const runtime = session
  if (!runtime || runtime.finalized) {
    return {
      ok: false,
      path: null,
      durationMs: 0,
      sizeBytes: 0,
      width: 0,
      height: 0,
      error: 'ไม่มี session ที่ต้องปิด',
    }
  }

  runtime.finalized = true
  if (runtime.watchdog) clearInterval(runtime.watchdog)
  destroyCountdownOverlay()
  destroyAreaFrame()
  publish({ status: 'processing' })

  const durationMs = Date.now() - runtime.startedAt - runtime.totalPausedMs

  try {
    await runtime.sink.close()
  } catch (err) {
    console.error('[recording] sink close failed:', err)
  }

  runtime.cleanupMousePipe?.()
  stopMouseHook()

  let finalPath: string | null = runtime.intermediatePath
  let error = rendererError

  try {
    const size = fs.existsSync(runtime.intermediatePath)
      ? fs.statSync(runtime.intermediatePath).size
      : 0

    if (size < 1024) {
      error = error || 'ไฟล์วิดีโอว่างเปล่า การบันทึกอาจล้มเหลว'
      finalPath = null
    } else {
      const selectedEncoder = runtime.options.encoder
      const needsTranscode =
        Boolean(selectedEncoder && selectedEncoder !== 'auto') &&
        (selectedEncoder.startsWith('hevc') ||
          selectedEncoder.startsWith('libx265') ||
          selectedEncoder.startsWith('av1') ||
          selectedEncoder.startsWith('libaom'))

      if (needsTranscode) {
        const target =
          runtime.options.format === 'mkv'
            ? runtime.finalPath
            : runtime.intermediatePath.replace(/(\.\w+)$/, `-${selectedEncoder}$1`)
        const tx = await transcodeVideo(runtime.intermediatePath, target, {
          encoderId: selectedEncoder,
          bitrateKbps: runtime.bitrateKbps,
          keyframeFrames: Math.round(runtime.options.fps * runtime.options.keyframeInterval),
          format: runtime.options.format,
        })
        if (tx.ok) {
          try {
            fs.unlinkSync(runtime.intermediatePath)
          } catch {
            /* ignore */
          }
          if (runtime.options.format !== 'mkv') {
            try {
              fs.renameSync(target, runtime.finalPath)
              finalPath = runtime.finalPath
            } catch {
              finalPath = target
            }
          } else {
            finalPath = target
          }
        } else {
          console.error('[recording] transcode failed, keeping original:', tx.error)
          if (runtime.options.format === 'mkv') {
            const fallback = await remux(runtime.intermediatePath, runtime.finalPath, 'mkv')
            if (fallback.ok) {
              try {
                fs.unlinkSync(runtime.intermediatePath)
              } catch {
                /* ignore */
              }
              finalPath = runtime.finalPath
            }
          }
        }
      } else if (runtime.options.format === 'mkv') {
        const result = await remux(runtime.intermediatePath, runtime.finalPath, 'mkv')
        if (result.ok) {
          try {
            fs.unlinkSync(runtime.intermediatePath)
          } catch {
            /* keep the intermediate if it cannot be removed */
          }
          finalPath = runtime.finalPath
        } else {
          // Remux failed: keep the playable MP4 rather than losing the recording.
          console.error('[recording] remux to mkv failed:', result.error)
          finalPath = runtime.intermediatePath
          error = error || 'แปลงไฟล์เป็น MKV ไม่สำเร็จ เก็บไฟล์เป็น MP4 แทน'
        }
      }
    }
  } catch (err) {
    console.error('[recording] finalise failed:', err)
    error = error || (err instanceof Error ? err.message : String(err))
  }

  // Register the finished file in the library.
  let sizeBytes = 0
  if (finalPath && fs.existsSync(finalPath)) {
    try {
      sizeBytes = fs.statSync(finalPath).size
      const probe = await probeMedia(finalPath)
      const thumbPath = path.join(
        paths.thumbsDir,
        `${path.basename(finalPath, path.extname(finalPath))}.jpg`,
      )
      const thumb = await generateThumbnail(
        finalPath,
        thumbPath,
        Math.min(1, (probe.durationMs ?? 2000) / 2000),
      )
      library.upsert({
        id: runtime.id,
        kind: 'video',
        path: finalPath,
        filename: path.basename(finalPath),
        sizeBytes,
        createdAt: Date.now(),
        durationMs: probe.durationMs ?? Math.round(durationMs),
        width: probe.width ?? runtime.width,
        height: probe.height ?? runtime.height,
        fps: probe.fps ?? runtime.options.fps,
        format: path.extname(finalPath).replace('.', ''),
        thumbnail: thumb,
        tags: [],
      })
    } catch (err) {
      console.error('[recording] library registration failed:', err)
    }
  }

  const result: RecordingResult = {
    ok: Boolean(finalPath) && !rendererError,
    path: finalPath,
    durationMs,
    sizeBytes,
    width: runtime.width,
    height: runtime.height,
    error,
  }

  await teardownSession(true)

  publish({
    ...idleState(),
    status: result.ok ? 'idle' : 'error',
    error: result.error,
    outputPath: result.path,
  })

  onFinished?.(result)
  return result
}

async function handleRecorderCrash(reason: string): Promise<void> {
  const runtime = session
  if (!runtime || runtime.finalized) return
  runtime.finalized = true
  if (runtime.watchdog) clearInterval(runtime.watchdog)
  destroyCountdownOverlay()
  destroyAreaFrame()

  console.error('[recording] recovering from crash:', reason)
  publish({ status: 'processing', error: reason })

  runtime.sink.abort()
  runtime.cleanupMousePipe?.()
  stopMouseHook()

  const partial = runtime.intermediatePath
  let recovered: string | null = null

  if (fs.existsSync(partial) && fs.statSync(partial).size > 4096) {
    const target = partial.replace(/(\.\w+)$/, '-recovered$1')
    try {
      fs.copyFileSync(partial, target)
      recovered = target
    } catch {
      recovered = partial
    }
  }

  await teardownSession(true)

  const result: RecordingResult = {
    ok: false,
    path: recovered,
    durationMs: Date.now() - runtime.startedAt - runtime.totalPausedMs,
    sizeBytes: recovered && fs.existsSync(recovered) ? fs.statSync(recovered).size : 0,
    width: runtime.width,
    height: runtime.height,
    error: `การบันทึกหยุดกะทันหัน: ${reason}${recovered ? ' (กู้คืนไฟล์บางส่วนแล้ว)' : ''}`,
  }

  publish({ ...idleState(), status: 'error', error: result.error })
  onFinished?.(result)
}

async function teardownSession(keepWindow = false): Promise<void> {
  destroyCountdownOverlay()
  destroyAreaFrame()
  const runtime = session
  session = null
  if (!runtime) return

  if (runtime.watchdog) clearInterval(runtime.watchdog)
  runtime.cleanupMousePipe?.()

  if (!keepWindow || runtime.finalized) {
    try {
      if (!runtime.window.isDestroyed()) {
        runtime.window.removeAllListeners('closed')
        runtime.window.destroy()
      }
    } catch {
      /* ignore */
    }
  }
  recorderWindow = null
}

/**
 * Watchdog: the recorder reports a heartbeat every 500 ms. If it goes quiet for
 * 8 seconds while claiming to record, treat it as a stall and recover the file.
 */
function startWatchdog(runtime: SessionRuntime): void {
  runtime.watchdog = setInterval(() => {
    if (!session || session.id !== runtime.id || runtime.finalized) return
    if (state.status !== 'recording' && state.status !== 'paused') return
    const silence = Date.now() - runtime.lastHeartbeatAt
    if (silence > 8000) {
      console.error('[recording] watchdog: no heartbeat for', silence, 'ms')
      void handleRecorderCrash('ตัวบันทึกไม่ตอบสนอง')
    }
  }, 2000)
}

export function isRecording(): boolean {
  return session !== null
}

export function getRecorderWindow(): BrowserWindow | null {
  return recorderWindow
}

/** Called on app quit so a running recording is finalised, not lost. */
export async function shutdownRecording(): Promise<void> {
  if (!session) return
  try {
    await stopRecording()
  } catch (err) {
    console.error('[recording] shutdown stop failed:', err)
    await handleRecorderCrash('ปิดโปรแกรมระหว่างบันทึก')
  }
}

export { app }
