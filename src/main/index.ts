import {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  dialog,
  clipboard,
  globalShortcut,
  Tray,
  Menu,
  nativeImage,
  powerSaveBlocker,
} from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { IPC } from '../shared/ipc'
import type {
  AppEvent,
  AppSettings,
  ImageFormat,
  LibraryQuery,
  RecordingOptions,
  ScreenshotRequest,
  SystemInfo,
  StorageStatus,
  TutorialPreset,
} from '../shared/types'
import { ensureDirs, paths, isDirectoryWritable } from './paths'
import { settings } from './settings'
import { library } from './library'
import {
  listDisplays,
  listWindows,
  capturePreview,
  getDisplay,
} from './capture-sources'
import { detectEncoders, ffmpegVersion, ffmpegAvailable, probeMedia, generateThumbnail } from './encoders'
import {
  startRecording,
  stopRecording,
  pauseRecording,
  resumeRecording,
  getRecordingState,
  setRecordingCallbacks,
  registerRecorderIpc,
  shutdownRecording,
  isRecording,
  setControlsHidden,
} from './recorder'
import { selectArea, registerOverlayIpc, closeOverlays } from './area-selector'
import { destroyAreaFrame, destroyCountdownOverlay } from './screen-overlays'
import { captureScreenshot, saveEditedImage, copyImageToClipboard } from './screenshot'
import {
  showFloatingBar,
  hideFloatingBar,
  destroyFloatingBar,
  updateFloatingBar,
  setBarCompact,
  setBarTransparent,
  registerFloatingBarIpc,
  setFloatingBarActionHandler,
  getBarState,
} from './floating-bar'
import { startMouseHook, stopMouseHook, mouseHookAvailable, mouseHookError } from './mouse-hook'

const isDev = !app.isPackaged
let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let psbId: number | null = null
let isQuitting = false

/* --------------------------------------------------------------- app events */

function broadcast(event: AppEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue
    try {
      win.webContents.send(IPC.event, event)
    } catch {
      /* ignore */
    }
  }
}

function toast(level: 'info' | 'success' | 'error', message: string): void {
  broadcast({ type: 'toast', level, message })
}

/* --------------------------------------------------------------- main window */

function rendererUrl(page = 'index.html'): { url: string; file: string | null } {
  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) return { url: `${devUrl}/${page}`, file: null }
  return { url: '', file: path.join(__dirname, `../renderer/${page}`) }
}

async function createMainWindow(): Promise<BrowserWindow> {
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    show: false,
    frame: false,
    backgroundColor: '#08090B',
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
      spellcheck: false,
    },
  })

  const { url, file } = rendererUrl('index.html')
  if (file) await win.loadFile(file)
  else await win.loadURL(url)

  win.once('ready-to-show', () => {
    win.show()
    if (isDev) win.webContents.openDevTools({ mode: 'detach' })
  })

  win.on('close', (event) => {
    const stored = settings.get()
    if (!isQuitting && stored.general.minimizeToTray) {
      event.preventDefault()
      win.hide()
      if (stored.general.notifications) {
        toast('info', '9AStudio Capture ยังทำงานอยู่ที่ถาดระบบ')
      }
    }
  })

  win.on('closed', () => {
    mainWindow = null
  })

  // Never let the app navigate away or spawn windows.
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (target.startsWith('http')) void shell.openExternal(target)
    return { action: 'deny' }
  })

  return win
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    void createMainWindow().then((win) => {
      mainWindow = win
    })
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

async function selectAreaHidingMainWindow() {
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
  const wasVisible = Boolean(win && win.isVisible() && !win.isMinimized())
  if (wasVisible && win) {
    win.hide()
    await new Promise((resolve) => setTimeout(resolve, 140))
  }
  try {
    return await selectArea()
  } finally {
    if (wasVisible && win && !win.isDestroyed()) {
      win.show()
      win.focus()
    }
  }
}

/* --------------------------------------------------------------------- tray */

function trayIcon(): Electron.NativeImage {
  // A generated 16x16 icon avoids shipping a binary asset for the tray.
  const size = 16
  const buffer = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      const cx = x - size / 2 + 0.5
      const cy = y - size / 2 + 0.5
      const dist = Math.sqrt(cx * cx + cy * cy)
      const inRing = dist > 4.2 && dist < 6.6
      const inDot = dist < 2.4
      const on = inRing || inDot
      buffer[i] = on ? 0xf5 : 0x00 // B
      buffer[i + 1] = on ? 0xf5 : 0x00 // G
      buffer[i + 2] = on ? 0xf5 : 0x00 // R
      buffer[i + 3] = on ? 0xff : 0x00 // A
    }
  }
  return nativeImage.createFromBuffer(buffer, { width: size, height: size })
}

function createTray(): void {
  if (tray) return
  try {
    tray = new Tray(trayIcon())
    tray.setToolTip('9AStudio Capture')
    const menu = Menu.buildFromTemplate([
      { label: 'เปิด 9AStudio Capture', click: () => showMainWindow() },
      { type: 'separator' },
      {
        label: 'เริ่มบันทึกหน้าจอ',
        click: () => {
          void startRecording().then((res) => {
            if (!res.ok) toast('error', res.error ?? 'เริ่มบันทึกไม่สำเร็จ')
          })
        },
      },
      {
        label: 'จับภาพหน้าจอ',
        click: () => {
          void captureScreenshot({
            mode: 'fullscreen',
            displayId: 0,
            area: null,
            windowSourceId: null,
            format: settings.get().screenshot.format,
            quality: settings.get().screenshot.quality,
            countdown: 0,
            copyToClipboard: true,
            autoSave: true,
            savePath: null,
          }).then((res) => {
            if (res.ok) {
              toast('success', 'จับภาพหน้าจอแล้ว')
              broadcast({ type: 'screenshot:captured', result: res })
              broadcast({ type: 'library:changed' })
            } else {
              toast('error', res.error ?? 'จับภาพไม่สำเร็จ')
            }
          })
        },
      },
      {
        label: 'แสดงแถบควบคุมลอย',
        click: () => {
          if (isRecording()) {
            void showFloatingBar().then(() => {
              setControlsHidden(false)
              updateFloatingBar(getRecordingState())
            })
          } else {
            showMainWindow()
          }
        },
      },
      { type: 'separator' },
      {
        label: 'ออกจากโปรแกรม',
        click: () => {
          isQuitting = true
          app.quit()
        },
      },
    ])
    tray.setContextMenu(menu)
    tray.on('double-click', () => showMainWindow())
  } catch (err) {
    console.error('[tray] failed:', err)
  }
}

/* ------------------------------------------------------------------ hotkeys */

function registerHotkeys(): void {
  globalShortcut.unregisterAll()
  const hotkeys = settings.get().hotkeys

  const bind = (accelerator: string, handler: () => void) => {
    if (!accelerator || !accelerator.trim()) return
    try {
      const ok = globalShortcut.register(accelerator, handler)
      if (!ok) console.warn('[hotkeys] could not register', accelerator)
    } catch (err) {
      console.warn('[hotkeys] invalid accelerator', accelerator, err)
    }
  }

  bind(hotkeys.startRecording, () => {
    if (isRecording()) {
      toast('info', 'กำลังบันทึกอยู่แล้ว')
      return
    }
    void startRecording().then((res) => {
      if (!res.ok) toast('error', res.error ?? 'เริ่มบันทึกไม่สำเร็จ')
    })
  })

  bind(hotkeys.pauseRecording, () => {
    const state = getRecordingState()
    if (state.status === 'recording') pauseRecording()
    else if (state.status === 'paused') resumeRecording()
  })

  bind(hotkeys.stopRecording, () => {
    if (isRecording()) void stopRecording()
  })

  bind(hotkeys.screenshot, () => {
    void captureScreenshot({
      mode: 'fullscreen',
      displayId: 0,
      area: null,
      windowSourceId: null,
      format: settings.get().screenshot.format,
      quality: settings.get().screenshot.quality,
      countdown: 0,
      copyToClipboard: true,
      autoSave: true,
      savePath: null,
    }).then((res) => {
      if (res.ok) {
        toast('success', 'จับภาพหน้าจอแล้ว')
        broadcast({ type: 'screenshot:captured', result: res })
        broadcast({ type: 'library:changed' })
      } else {
        toast('error', res.error ?? 'จับภาพไม่สำเร็จ')
      }
    })
  })

  bind(hotkeys.areaCapture, () => {
    void (async () => {
      const area = await selectAreaHidingMainWindow()
      if (!area) return
      const res = await captureScreenshot({
        mode: 'area',
        displayId: 0,
        area,
        windowSourceId: null,
        format: settings.get().screenshot.format,
        quality: settings.get().screenshot.quality,
        countdown: 0,
        copyToClipboard: true,
        autoSave: true,
        savePath: null,
      })
      if (res.ok) {
        toast('success', 'จับภาพพื้นที่ที่เลือกแล้ว')
        broadcast({ type: 'screenshot:captured', result: res })
        broadcast({ type: 'library:changed' })
      } else {
        toast('error', res.error ?? 'จับภาพไม่สำเร็จ')
      }
    })()
  })
}

/* --------------------------------------------------------------------- IPC */

function registerIpc(): void {
  /* system ------------------------------------------------------------- */
  ipcMain.handle(IPC.systemInfo, async (): Promise<SystemInfo> => {
    const cpus = os.cpus()
    return {
      platform: process.platform,
      release: os.release(),
      arch: process.arch,
      cpuModel: cpus[0]?.model?.trim() ?? 'Unknown CPU',
      cpuCores: cpus.length,
      totalMemoryGb: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
      freeMemoryGb: Math.round((os.freemem() / 1024 ** 3) * 10) / 10,
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron ?? '',
      chromeVersion: process.versions.chrome ?? '',
      isPackaged: app.isPackaged,
    }
  })

  ipcMain.handle(IPC.storageStatus, async (): Promise<StorageStatus> => {
    const dir = settings.outputDir()
    let freeBytes = 0
    let totalBytes = 0
    try {
      const stat = fs.statfsSync(dir)
      freeBytes = stat.bavail * stat.bsize
      totalBytes = stat.blocks * stat.bsize
    } catch {
      /* statfs unavailable */
    }
    const stats = library.stats()
    return {
      outputDir: dir,
      freeBytes,
      totalBytes,
      usedBytes: totalBytes - freeBytes,
      libraryBytes: stats.bytes,
      itemCount: stats.count,
      videoCount: stats.videos,
      imageCount: stats.images,
    }
  })

  ipcMain.handle(IPC.openPath, async (_e, target: string) => {
    if (!target || !fs.existsSync(target)) return { ok: false, error: 'ไม่พบไฟล์หรือโฟลเดอร์' }
    const err = await shell.openPath(target)
    return { ok: !err, error: err || null }
  })

  ipcMain.handle(IPC.showItemInFolder, (_e, target: string) => {
    if (target && fs.existsSync(target)) {
      shell.showItemInFolder(target)
      return { ok: true }
    }
    return { ok: false }
  })

  ipcMain.handle(IPC.copyPath, async (_e, target: string) => {
    await clipboard.writeText(target)
    return { ok: true }
  })

  ipcMain.handle(IPC.pickDirectory, async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      title: 'เลือกโฟลเดอร์บันทึก',
    })
    if (result.canceled || !result.filePaths[0]) return { ok: false, path: null }
    const dir = result.filePaths[0]
    if (!isDirectoryWritable(dir)) return { ok: false, path: null, error: 'ไม่สามารถเขียนไฟล์ในโฟลเดอร์นี้ได้' }
    return { ok: true, path: dir }
  })

  ipcMain.handle(
    IPC.pickSavePath,
    async (_e, payload: { defaultName: string; format: string }) => {
      const result = await dialog.showSaveDialog({
        title: 'บันทึกไฟล์',
        defaultPath: path.join(settings.outputDir(), payload.defaultName),
        filters: [
          { name: payload.format.toUpperCase(), extensions: [payload.format] },
          { name: 'ทั้งหมด', extensions: ['*'] },
        ],
      })
      if (result.canceled || !result.filePath) return { ok: false, path: null }
      return { ok: true, path: result.filePath }
    },
  )

  ipcMain.handle(IPC.openExternal, async (_e, url: string) => {
    if (/^https?:\/\//i.test(url)) {
      await shell.openExternal(url)
      return { ok: true }
    }
    return { ok: false }
  })

  /* capture sources ---------------------------------------------------- */
  ipcMain.handle(IPC.listDisplays, () => listDisplays())

  ipcMain.handle(IPC.listWindows, async (_e, withThumbs: boolean) => listWindows(withThumbs !== false))

  ipcMain.handle(IPC.captureThumbnail, async (_e, sourceId: string) => capturePreview(sourceId))

  ipcMain.handle(IPC.listEncoders, async () => {
    const encoders = await detectEncoders()
    return {
      encoders,
      ffmpeg: ffmpegAvailable(),
      ffmpegVersion: await ffmpegVersion(),
      mouseHook: { available: mouseHookAvailable(), error: mouseHookError() },
    }
  })

  ipcMain.handle(IPC.listDevices, async () => {
    // Device enumeration happens in the renderer (navigator.mediaDevices);
    // this handler exists so the main process can report the loopback support.
    return { loopbackSupported: process.platform === 'win32' }
  })

  /* area selection ----------------------------------------------------- */
  ipcMain.handle(IPC.selectArea, async () => {
    return await selectAreaHidingMainWindow()
  })

  /* recording ---------------------------------------------------------- */
  ipcMain.handle(IPC.recordingStart, async (_e, overrides: Partial<RecordingOptions>) => {
    const result = await startRecording(overrides ?? {})
    if (result.ok) {
      await showFloatingBar()
      updateFloatingBar(getRecordingState())
      if (psbId === null) {
        psbId = powerSaveBlocker.start('prevent-display-sleep')
      }
    }
    return result
  })

  ipcMain.handle(IPC.recordingPause, () => ({ ok: pauseRecording() }))
  ipcMain.handle(IPC.recordingResume, () => ({ ok: resumeRecording() }))

  ipcMain.handle(IPC.recordingStop, async () => {
    const result = await stopRecording()
    destroyFloatingBar()
    if (psbId !== null) {
      try {
        powerSaveBlocker.stop(psbId)
      } catch {
        /* ignore */
      }
      psbId = null
    }
    broadcast({ type: 'library:changed' })
    return result
  })

  ipcMain.handle(IPC.recordingState, () => getRecordingState())

  /* floating bar ------------------------------------------------------- */
  ipcMain.handle(IPC.floatingBarShow, async () => {
    await showFloatingBar()
    setControlsHidden(false)
    updateFloatingBar(getRecordingState())
    return getBarState()
  })
  ipcMain.handle(IPC.floatingBarHide, () => {
    hideFloatingBar()
    setControlsHidden(true)
    return getBarState()
  })
  ipcMain.handle(
    IPC.floatingBarUpdate,
    (_e, payload: { compact?: boolean; transparent?: boolean }) => {
      if (typeof payload?.compact === 'boolean') setBarCompact(payload.compact)
      if (typeof payload?.transparent === 'boolean') setBarTransparent(payload.transparent)
      return getBarState()
    },
  )

  /* screenshot --------------------------------------------------------- */
  ipcMain.handle(IPC.screenshotCapture, async (_e, request: ScreenshotRequest) => {
    const result = await captureScreenshot(request)
    if (result.ok) broadcast({ type: 'library:changed' })
    return result
  })

  ipcMain.handle(
    IPC.screenshotSave,
    async (_e, payload: { dataUrl: string; format: ImageFormat; quality: number; path: string | null }) => {
      const result = await saveEditedImage(payload.dataUrl, payload.format, payload.quality, payload.path)
      if (result.ok) broadcast({ type: 'library:changed' })
      return result
    },
  )

  ipcMain.handle(IPC.screenshotCopy, async (_e, dataUrl: string) => ({
    ok: await copyImageToClipboard(dataUrl),
  }))

  /* library ------------------------------------------------------------ */
  ipcMain.handle(IPC.libraryList, (_e, query: LibraryQuery) => library.list(query ?? {}))

  ipcMain.handle(IPC.libraryRefresh, async () => {
    const dir = settings.outputDir()
    const result = library.syncFromDisk([dir])
    const stored = settings.get()
    if (stored.storage.autoCleanup) {
      library.cleanupOlderThan(stored.storage.autoCleanupDays, [dir])
    }
    // Backfill metadata and thumbnails for items that have none.
    const { items } = library.list({ limit: 2000 })
    for (const item of items) {
      if (item.kind !== 'video') continue
      if (item.durationMs !== null && item.thumbnail) continue
      try {
        const probe = await probeMedia(item.path)
        let thumb = item.thumbnail
        if (!thumb) {
          const thumbPath = path.join(
            paths.thumbsDir,
            `${path.basename(item.path, path.extname(item.path))}.jpg`,
          )
          const generated = await generateThumbnail(item.path, thumbPath, 1)
          if (generated) thumb = generated
        }
        library.upsert({ ...item, ...probe, thumbnail: thumb })
      } catch (err) {
        console.error('[library] backfill failed for', item.path, err)
      }
    }
    broadcast({ type: 'library:changed' })
    return result
  })

  ipcMain.handle(IPC.libraryRename, (_e, payload: { id: string; filename: string }) => {
    try {
      const item = library.rename(payload.id, payload.filename)
      broadcast({ type: 'library:changed' })
      return { ok: Boolean(item), item, error: item ? null : 'ไม่พบไฟล์' }
    } catch (err) {
      const message = err instanceof Error && err.message === 'FILE_EXISTS'
        ? 'มีไฟล์ชื่อนี้อยู่แล้ว'
        : err instanceof Error
          ? err.message
          : String(err)
      return { ok: false, item: null, error: message }
    }
  })

  ipcMain.handle(IPC.libraryDelete, (_e, payload: { id: string; deleteFile: boolean }) => {
    const ok = library.remove(payload.id, payload.deleteFile)
    broadcast({ type: 'library:changed' })
    return { ok }
  })

  ipcMain.handle(IPC.libraryReadImage, (_e, filePath: string) => {
    try {
      if (!filePath || !fs.existsSync(filePath)) {
        return { ok: false, dataUrl: null, error: 'ไม่พบไฟล์ภาพ' }
      }
      const img = nativeImage.createFromPath(filePath)
      if (!img.isEmpty()) {
        return { ok: true, dataUrl: img.toDataURL() }
      }
      const ext = path.extname(filePath).toLowerCase().replace('.', '') || 'png'
      const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`
      const b64 = fs.readFileSync(filePath).toString('base64')
      return { ok: true, dataUrl: `data:${mime};base64,${b64}` }
    } catch (err) {
      return { ok: false, dataUrl: null, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle(
    IPC.libraryExport,
    async (_e, payload: { id: string; targetPath: string }) => {
      try {
        const item = library.get(payload.id)
        if (!item || !fs.existsSync(item.path)) {
          return { ok: false, path: null, error: 'ไม่พบไฟล์ต้นฉบับ' }
        }
        fs.mkdirSync(path.dirname(payload.targetPath), { recursive: true })
        fs.copyFileSync(item.path, payload.targetPath)
        return { ok: true, path: payload.targetPath, error: null }
      } catch (err) {
        return {
          ok: false,
          path: null,
          error: err instanceof Error ? err.message : String(err),
        }
      }
    },
  )

  /* settings ----------------------------------------------------------- */
  ipcMain.handle(IPC.settingsGet, () => settings.get())

  ipcMain.handle(IPC.settingsSet, (_e, patch: Partial<AppSettings>) => {
    const next = settings.set(patch)
    if (patch.hotkeys) registerHotkeys()
    if (patch.general?.startWithWindows !== undefined) {
      applyStartWithWindows(next.general.startWithWindows)
    }
    return next
  })

  ipcMain.handle(IPC.settingsReset, () => {
    const next = settings.reset()
    registerHotkeys()
    return next
  })

  ipcMain.handle(IPC.presetsSave, (_e, preset: TutorialPreset) => settings.savePreset(preset))
  ipcMain.handle(IPC.presetsDelete, (_e, id: string) => settings.deletePreset(id))

  /* window controls ---------------------------------------------------- */
  ipcMain.handle(
    IPC.windowControl,
    (event, action: 'minimize' | 'maximize' | 'close' | 'fullscreen') => {
      const win = BrowserWindow.fromWebContents(event.sender)
      if (!win) return { ok: false }
      if (action === 'minimize') win.minimize()
      else if (action === 'maximize') {
        if (win.isMaximized()) win.unmaximize()
        else win.maximize()
      } else if (action === 'close') win.close()
      else if (action === 'fullscreen') win.setFullScreen(!win.isFullScreen())
      return { ok: true, maximized: win.isMaximized() }
    },
  )
}

function applyStartWithWindows(enabled: boolean): void {
  try {
    if (process.platform !== 'win32') return
    app.setLoginItemSettings({
      openAtLogin: enabled,
      path: app.getPath('exe'),
      args: ['--hidden'],
    })
  } catch (err) {
    console.error('[startup] failed to set login item:', err)
  }
}

/* ------------------------------------------------------------ app lifecycle */

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    showMainWindow()
  })

  app.whenReady().then(async () => {
    ensureDirs()

    // Hardware acceleration follows the user's setting.
    const stored = settings.get()
    if (!stored.general.hardwareAcceleration) {
      app.disableHardwareAcceleration()
    }

    await library.init()
    if (stored.storage.autoCleanup) {
      library.cleanupOlderThan(stored.storage.autoCleanupDays, [settings.outputDir()])
    }

    registerIpc()
    registerRecorderIpc()
    registerOverlayIpc()
    registerFloatingBarIpc()

    setRecordingCallbacks({
      onWillStart: () => {
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized()) {
          mainWindow.minimize()
        }
      },
      onStateChange: (state) => {
        broadcast({ type: 'recording:state', state })
        updateFloatingBar(state)
      },
      onFinished: (result) => {
        broadcast({ type: 'recording:finished', result })
        if (result.ok) {
          toast('success', `บันทึกเสร็จแล้ว: ${result.path ? path.basename(result.path) : ''}`)
        } else {
          toast('error', result.error ?? 'การบันทึกมีปัญหา')
        }
        broadcast({ type: 'library:changed' })
      },
    })

    setFloatingBarActionHandler((action) => {
      switch (action) {
        case 'pause':
          pauseRecording()
          break
        case 'resume':
          resumeRecording()
          break
        case 'stop':
          void (async () => {
            await stopRecording()
            destroyFloatingBar()
            if (psbId !== null) {
              try {
                powerSaveBlocker.stop(psbId)
              } catch {
                /* ignore */
              }
              psbId = null
            }
          })()
          break
        case 'hide':
          hideFloatingBar()
          setControlsHidden(true)
          break
        case 'compact':
          setBarCompact(!getBarState().compact)
          break
        case 'transparent':
          setBarTransparent(!getBarState().transparent)
          break
        case 'open':
          showMainWindow()
          break
        default:
          break
      }
    })

    mainWindow = await createMainWindow()

    createTray()
    registerHotkeys()

    // Keep the mouse hook warm only while it is needed; start it lazily on record.
    if (process.argv.includes('--hidden')) {
      mainWindow.hide()
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        void createMainWindow().then((win) => {
          mainWindow = win
        })
      } else {
        showMainWindow()
      }
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      const stored = settings.get()
      if (!stored.general.minimizeToTray) {
        isQuitting = true
        app.quit()
      }
    }
  })

  app.on('before-quit', async (event) => {
    if (isRecording() && !isQuitting) {
      event.preventDefault()
      isQuitting = true
      try {
        await shutdownRecording()
      } catch (err) {
        console.error('[quit] failed to finalise recording:', err)
      }
      app.quit()
      return
    }
    isQuitting = true
    globalShortcut.unregisterAll()
    stopMouseHook()
    closeOverlays()
    destroyCountdownOverlay()
    destroyAreaFrame()
    settings.flush()
    library.persist()
    library.close()
  })
}

process.on('uncaughtException', (err) => {
  console.error('[main] uncaught exception:', err)
})
process.on('unhandledRejection', (reason) => {
  console.error('[main] unhandled rejection:', reason)
})
