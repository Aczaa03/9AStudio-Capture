/**
 * Recorder entry point.
 *
 * Runs in a hidden window. Receives a job from the main process, captures the
 * requested surface, composites webcam + mouse effects onto a canvas, and
 * records that canvas with MediaRecorder (real H.264/AAC in MP4 on this build).
 * The finished bytes are handed to the main process, which owns the file.
 */

import type { RecordingOptions, RecordingState } from '../../shared/types'
import { AudioEngine } from './audio-engine'
import { Compositor } from './compositor'
import { MediaRecorderPipeline } from './media-recorder-pipeline'

interface StartPayload {
  sessionId: string
  options: RecordingOptions
  sourceId: string
  captureRect: { x: number; y: number; width: number; height: number } | null
  outputWidth: number
  outputHeight: number
  bitrateKbps: number
  encoderId: string
  encoderCodec: 'h264' | 'hevc' | 'av1'
  displayScaleFactor: number
  displayBounds: { x: number; y: number; width: number; height: number }
}

interface MouseEventPayload {
  kind: string
  x: number
  y: number
  t: number
}

interface RecorderApi {
  recording: {
    pushFrame: (data: ArrayBuffer, position: number) => void
    ready: () => void
    reportState: (patch: Partial<RecordingState>) => void
    reportFailure: (message: string) => void
    finalize: (
      ok: boolean,
      bytes?: ArrayBuffer,
      error?: string,
    ) => Promise<{ ok: boolean; path: string | null; error: string | null }>
  }
  on: (channel: string, handler: (...args: unknown[]) => void) => () => void
  emit: (channel: string, ...args: unknown[]) => void
}

const api = (window as unknown as { api: RecorderApi }).api

// Announce that our IPC listeners are attached BEFORE anything else, so the main
// process can hand us a job without waiting on a signal we only send afterwards.
api.emit('recorder:listeners-ready')

class RecorderRuntime {
  private payload: StartPayload | null = null
  private displayStream: MediaStream | null = null
  private webcamStream: MediaStream | null = null
  private webcamVideo: HTMLVideoElement | null = null
  private displayVideo: HTMLVideoElement | null = null
  private audio: AudioEngine | null = null
  private compositor: Compositor | null = null
  private pipeline: MediaRecorderPipeline | null = null
  private canvasStream: MediaStream | null = null
  private drawTimer: number | null = null
  private statsTimer: number | null = null
  private startTime = 0
  private pausedAt: number | null = null
  private totalPausedMs = 0
  private paused = false
  private stopping = false
  private frameCount = 0
  private lastFrameAt = 0
  private heldFrame: VideoFrame | null = null

  async start(payload: StartPayload): Promise<void> {
    this.payload = payload
    this.startTime = performance.now()

    try {
      // 1. Capture the requested surface.
      await this.acquireDisplay(payload)

      // For window capture, resolve output dimensions from the window's true
      // captured size so non-16:9 or ultrawide windows are never squished.
      if (payload.options.mode === 'window' && !payload.captureRect && this.displayStream) {
        const trackSettings = this.displayStream.getVideoTracks()[0]?.getSettings()
        const vw = trackSettings?.width || this.displayVideo?.videoWidth || 0
        const vh = trackSettings?.height || this.displayVideo?.videoHeight || 0
        if (vw > 0 && vh > 0) {
          const fitted = fitDimensions(vw, vh, String(payload.options.resolution))
          payload.outputWidth = fitted.width
          payload.outputHeight = fitted.height
        }
      }

      // 2. Webcam, if enabled.
      if (payload.options.webcam.enabled) {
        await this.acquireWebcam(payload)
      }

      // 3. Audio graph (system loopback + microphone, mixed for real).
      this.audio = new AudioEngine({
        mode: payload.options.audio.mode,
        micDeviceId: payload.options.audio.micDeviceId,
        systemDeviceId: payload.options.audio.systemDeviceId,
        micGain: payload.options.audio.micGain,
        systemGain: payload.options.audio.systemGain,
        micMuted: payload.options.audio.micMuted,
        systemMuted: payload.options.audio.systemMuted,
        noiseGate: payload.options.audio.noiseGate,
        noiseGateThreshold: payload.options.audio.noiseGateThreshold,
        sampleRate: payload.options.audio.sampleRate,
      })
      const warnings = await this.audio.start(this.displayStream)
      if (warnings.length) console.warn('[recorder] audio warnings:', warnings)

      // 4. Compositor over a canvas at the output size.
      this.compositor = new Compositor({
        outputWidth: payload.outputWidth,
        outputHeight: payload.outputHeight,
        sourceRect: payload.captureRect,
        screenOrigin: { x: payload.displayBounds.x, y: payload.displayBounds.y },
        scaleFactor: payload.displayScaleFactor,
        webcam: payload.options.webcam,
        mouse: {
          cursorVisibility: payload.options.mouse.cursorVisibility,
          highlight: payload.options.mouse.highlight,
          leftClick: payload.options.mouse.leftClick,
          rightClick: payload.options.mouse.rightClick,
          doubleClick: payload.options.mouse.doubleClick,
        },
      })
      if (this.webcamVideo) this.compositor.setWebcamVideo(this.webcamVideo)

      // 5. Build the recordable stream: composited canvas video + mixed audio.
      const canvas = this.compositor.canvas
      this.canvasStream = canvas.captureStream(payload.options.fps)

      const tracks: MediaStreamTrack[] = [...this.canvasStream.getVideoTracks()]
      const mixedAudio = this.audio?.mixedStream
      if (mixedAudio && mixedAudio.getAudioTracks().length) {
        tracks.push(...mixedAudio.getAudioTracks())
      }
      const recordStream = new MediaStream(tracks)

      // 6. Start the draw loop BEFORE the recorder so the first frame exists.
      this.startDrawLoop(payload.options.fps)

      const hasAudio = payload.options.audio.mode !== 'none' && Boolean(this.audio?.hasAudio())
      this.pipeline = new MediaRecorderPipeline({
        width: payload.outputWidth,
        height: payload.outputHeight,
        fps: payload.options.fps,
        bitrateKbps: payload.bitrateKbps,
        format: payload.options.format,
        audioEnabled: hasAudio,
        audioBitrateKbps: payload.options.audio.bitrateKbps,
      })

      // Give the canvas a couple of frames so the stream is not empty.
      await new Promise((resolve) => setTimeout(resolve, 180))

      this.pipeline.start(recordStream)

      this.startTime = performance.now()
      this.lastFrameAt = performance.now()
      this.startStatsTimer()

      api.recording.ready()
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error('[recorder] start failed:', err)
      api.recording.reportFailure(message)
      await this.cleanup()
    }
  }

  private async acquireDisplay(payload: StartPayload): Promise<void> {
    const wantsSystemAudio =
      payload.options.audio.mode === 'system' || payload.options.audio.mode === 'both'

    // Prefer getDisplayMedia paired with main process setDisplayMediaRequestHandler
    // so Windows WASAPI loopback audio works reliably for both screens and windows
    // without triggering Chromium's mixed-constraint desktop IPC termination.
    try {
      this.displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: payload.options.fps },
          width: { max: Math.max(payload.outputWidth, 3840) },
          height: { max: Math.max(payload.outputHeight, 2160) },
        },
        audio: wantsSystemAudio
          ? {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            }
          : false,
      })
    } catch (err) {
      console.warn('[recorder] getDisplayMedia failed, falling back to desktopCapturer:', err)
      // Fallback: desktopCapturer video-only (never pass non-mandatory audio with
      // chromeMediaSource video, or Chromium kills the renderer with bad_message 263).
      this.displayStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          mandatory: {
            chromeMediaSource: 'desktop',
            chromeMediaSourceId: payload.sourceId,
            maxWidth: Math.max(payload.outputWidth, 3840),
            maxHeight: Math.max(payload.outputHeight, 2160),
            maxFrameRate: payload.options.fps,
          },
        } as unknown as MediaTrackConstraints,
      })
    }

    const videoTrack = this.displayStream.getVideoTracks()[0]
    if (!videoTrack) throw new Error('ไม่ได้รับสัญญาณวิดีโอจากหน้าจอ')

    videoTrack.addEventListener('ended', () => {
      if (!this.stopping) {
        console.warn('[recorder] capture track ended by source')
        api.recording.reportFailure('แหล่งจับภาพถูกปิด (หน้าจอหรือหน้าต่างถูกปิด)')
      }
    })

    // A hidden <video> is the most reliable way to pull frames from the stream.
    const video = document.createElement('video')
    video.srcObject = this.displayStream
    video.muted = true
    video.playsInline = true
    video.autoplay = true
    document.body.appendChild(video)
    await video.play().catch(() => undefined)
    this.displayVideo = video

    const settings = videoTrack.getSettings()
    console.log('[recorder] capture:', settings.width, 'x', settings.height, '@', settings.frameRate)
  }

  private async acquireWebcam(payload: StartPayload): Promise<void> {
    try {
      const resMap: Record<string, { w: number; h: number }> = {
        '480p': { w: 640, h: 480 },
        '720p': { w: 1280, h: 720 },
        '1080p': { w: 1920, h: 1080 },
      }
      const target = resMap[payload.options.webcam.resolution ?? '720p'] ?? resMap['720p']
      this.webcamStream = await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: payload.options.webcam.deviceId
            ? { exact: payload.options.webcam.deviceId }
            : undefined,
          width: { ideal: target.w },
          height: { ideal: target.h },
          frameRate: { ideal: payload.options.webcam.fps },
        },
        audio: false,
      })

      const video = document.createElement('video')
      video.srcObject = this.webcamStream
      video.muted = true
      video.playsInline = true
      video.autoplay = true
      document.body.appendChild(video)
      await video.play().catch(() => undefined)
      this.webcamVideo = video

      this.webcamStream.getVideoTracks()[0]?.addEventListener('ended', () => {
        console.warn('[recorder] webcam disconnected')
        this.compositor?.setWebcamVideo(null)
      })
    } catch (err) {
      // A missing webcam must never kill the recording.
      console.error('[recorder] webcam failed:', err)
    }
  }

  /**
   * Draw loop. Runs on a timer at the target FPS; each tick composites the
   * current video frame plus overlays into the canvas that MediaRecorder reads.
   *
   * The canvas is driven at the target rate, but the source video may only
   * deliver 15-30 fps. Drawing the same frame twice is correct here: it keeps
   * the output timeline at a constant frame rate instead of letting it drift.
   */
  private startDrawLoop(fps: number): void {
    const interval = 1000 / fps
    let lastDraw = 0
    let lastVideoTime = -1

    const tick = () => {
      if (this.stopping || !this.compositor) return

      const now = performance.now()
      if (this.paused) {
        this.drawTimer = window.setTimeout(tick, Math.max(1, interval / 2))
        return
      }

      // Pace to the target interval, allowing a small tolerance so a 30 fps
      // target is not silently rounded down to 25 by timer jitter.
      if (now - lastDraw < interval - interval * 0.35) {
        this.drawTimer = window.setTimeout(tick, Math.max(1, interval / 4))
        return
      }
      lastDraw = now

      const video = this.displayVideo
      if (video && video.readyState >= 2 && video.videoWidth > 0) {
        const frameTimeMs = now - this.startTime - this.totalPausedMs
        try {
          // Reuse the previous frame when the source has not advanced, so the
          // output keeps a steady cadence without re-decoding the same picture.
          if (video.currentTime !== lastVideoTime || !this.heldFrame) {
            if (this.heldFrame) {
              this.heldFrame.close()
              this.heldFrame = null
            }
            this.heldFrame = new VideoFrame(video, { timestamp: Math.round(frameTimeMs * 1000) })
            lastVideoTime = video.currentTime
          }
          this.compositor.compose(this.heldFrame, frameTimeMs)
          this.frameCount++
          this.lastFrameAt = now
        } catch (err) {
          console.error('[recorder] compose failed:', err)
        }
      }

      this.drawTimer = window.setTimeout(tick, Math.max(1, interval / 4))
    }

    this.drawTimer = window.setTimeout(tick, 0)
  }

  private startStatsTimer(): void {
    this.statsTimer = window.setInterval(() => {
      if (!this.pipeline) return
      const stats = this.pipeline.stats()
      const levels = this.audio?.levels() ?? { mic: 0, system: 0, mixed: 0 }
      api.recording.reportState({
        fps: Math.round(this.frameCount / Math.max(1, stats.durationMs / 1000)),
        encodedFrames: this.frameCount,
        droppedFrames: stats.droppedFrames,
        bitrateKbps: stats.bitrateKbps,
        audioLevels: { mic: levels.mic, system: levels.system },
      })
    }, 500)
  }

  pause(): void {
    if (this.paused) return
    this.paused = true
    this.pausedAt = performance.now()
    this.pipeline?.pause()
  }

  resume(): void {
    if (!this.paused) return
    if (this.pausedAt) this.totalPausedMs += performance.now() - this.pausedAt
    this.pausedAt = null
    this.paused = false
    this.pipeline?.resume()
  }

  pushMouseEvent(event: MouseEventPayload): void {
    if (!this.compositor || this.paused) return
    const frameTime = performance.now() - this.startTime - this.totalPausedMs
    if (event.kind === 'move') {
      this.compositor.pushPointer(event.x, event.y, frameTime)
    } else if (event.kind === 'left-down') {
      this.compositor.pushClick(event.x, event.y, frameTime, 'left')
    } else if (event.kind === 'right-down') {
      this.compositor.pushClick(event.x, event.y, frameTime, 'right')
    } else if (event.kind === 'double') {
      this.compositor.pushClick(event.x, event.y, frameTime, 'double')
    }
  }

  setAudioGain(payload: {
    mic?: number
    system?: number
    micMuted?: boolean
    systemMuted?: boolean
  }): void {
    if (!this.audio) return
    if (typeof payload.mic === 'number') this.audio.setMicGain(payload.mic)
    if (typeof payload.system === 'number') this.audio.setSystemGain(payload.system)
    if (typeof payload.micMuted === 'boolean') this.audio.setMicMuted(payload.micMuted)
    if (typeof payload.systemMuted === 'boolean') this.audio.setSystemMuted(payload.systemMuted)
  }

  async stop(): Promise<void> {
    if (this.stopping) return
    this.stopping = true

    try {
      if (this.drawTimer !== null) {
        clearTimeout(this.drawTimer)
        this.drawTimer = null
      }
      if (this.statsTimer !== null) {
        clearInterval(this.statsTimer)
        this.statsTimer = null
      }

      const file = await this.pipeline?.stop()

      if (!file || file.bytes.byteLength === 0) {
        await api.recording.finalize(false, undefined, this.pipeline?.error ?? 'ไฟล์วิดีโอว่างเปล่า')
        return
      }

      // Hand the finished bytes to the main process, which writes the file.
      await api.recording.finalize(true, file.bytes.buffer as ArrayBuffer)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error('[recorder] stop failed:', err)
      await api.recording.finalize(false, undefined, message)
    } finally {
      await this.cleanup()
    }
  }

  private async cleanup(): Promise<void> {
    if (this.drawTimer !== null) {
      clearTimeout(this.drawTimer)
      this.drawTimer = null
    }
    if (this.statsTimer !== null) {
      clearInterval(this.statsTimer)
      this.statsTimer = null
    }
    if (this.heldFrame) {
      try {
        this.heldFrame.close()
      } catch {
        /* ignore */
      }
      this.heldFrame = null
    }

    await this.audio?.stop()
    this.audio = null

    for (const stream of [this.displayStream, this.webcamStream, this.canvasStream]) {
      for (const track of stream?.getTracks() ?? []) {
        try {
          track.stop()
        } catch {
          /* ignore */
        }
      }
    }

    for (const video of [this.displayVideo, this.webcamVideo]) {
      if (video) {
        try {
          video.pause()
          video.srcObject = null
          video.remove()
        } catch {
          /* ignore */
        }
      }
    }

    this.displayStream = null
    this.webcamStream = null
    this.canvasStream = null
    this.displayVideo = null
    this.webcamVideo = null
    this.compositor?.reset()
    this.compositor = null
    this.pipeline = null
  }
}

function fitDimensions(
  sourceWidth: number,
  sourceHeight: number,
  preset: string,
): { width: number; height: number } {
  const even = (v: number) => Math.max(2, Math.floor(v / 2) * 2)
  if (preset === 'original') {
    return { width: even(sourceWidth), height: even(sourceHeight) }
  }
  const targetHeight = Number(preset)
  if (!Number.isFinite(targetHeight) || targetHeight <= 0 || sourceHeight <= targetHeight) {
    return { width: even(sourceWidth), height: even(sourceHeight) }
  }
  const ratio = targetHeight / sourceHeight
  return { width: even(Math.round(sourceWidth * ratio)), height: even(targetHeight) }
}

/* --------------------------------------------------------------- bootstrap */

const runtime = new RecorderRuntime()

api.on('recorder:start', (payload) => {
  void runtime.start(payload as StartPayload)
})
api.on('recorder:pause', () => runtime.pause())
api.on('recorder:resume', () => runtime.resume())
api.on('recorder:stop', () => {
  void runtime.stop()
})
api.on('recording:mouse-event', (event) => {
  runtime.pushMouseEvent(event as MouseEventPayload)
})
api.on('recording:set-audio-gain', (payload) => {
  runtime.setAudioGain(payload as { mic?: number; system?: number })
})

window.addEventListener('error', (event) => {
  console.error('[recorder] window error:', event.error ?? event.message)
})
window.addEventListener('unhandledrejection', (event) => {
  console.error('[recorder] unhandled rejection:', event.reason)
})
