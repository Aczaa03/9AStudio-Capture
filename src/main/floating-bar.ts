import { BrowserWindow, screen, ipcMain } from 'electron'
import path from 'node:path'
import { IPC } from '../shared/ipc'
import type { FloatingBarState, RecordingState } from '../shared/types'

/**
 * Floating recording bar.
 *
 * A small frameless always-on-top window. Two rules matter:
 *  1. It must never appear inside the recording. On Windows, WGC excludes windows
 *     whose content protection is enabled, so setContentProtection(true) keeps
 *     the bar out of captured frames while remaining visible to the user.
 *  2. Hiding it must not touch the capture pipeline — it only hides the window.
 */

let barWindow: BrowserWindow | null = null
let barState: FloatingBarState = {
  visible: false,
  compact: false,
  transparent: false,
  position: null,
}

const BAR_SIZE = { width: 416, height: 76 }
const BAR_COMPACT = { width: 250, height: 64 }

let actionHandler: ((action: string) => void) | null = null

export function setFloatingBarActionHandler(handler: (action: string) => void): void {
  actionHandler = handler
}

function barUrl(): { url: string; file: string | null } {
  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) return { url: `${devUrl}/floating-bar.html`, file: null }
  return { url: '', file: path.join(__dirname, '../renderer/floating-bar.html') }
}

export async function showFloatingBar(): Promise<void> {
  if (barWindow && !barWindow.isDestroyed()) {
    barWindow.showInactive()
    barState.visible = true
    return
  }

  const { width, height } = barState.compact ? BAR_COMPACT : BAR_SIZE
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const work = display.workArea

  // Default: horizontally centred, just above the bottom edge of the work area.
  const x = barState.position?.x ?? Math.round(work.x + (work.width - width) / 2)
  const y = barState.position?.y ?? Math.round(work.y + work.height - height - 24)

  const { url, file } = barUrl()

  barWindow = new BrowserWindow({
    x,
    y,
    width,
    height,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  })

  // Keep the bar out of the captured frames.
  barWindow.setContentProtection(true)
  barWindow.setAlwaysOnTop(true, 'screen-saver')
  barWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  if (file) {
    await barWindow.loadFile(file)
  } else {
    await barWindow.loadURL(url)
  }

  barWindow.showInactive()
  barWindow.setAlwaysOnTop(true, 'screen-saver')
  barState.visible = true

  barWindow.on('moved', () => {
    if (!barWindow || barWindow.isDestroyed()) return
    const [bx, by] = barWindow.getPosition()
    barState.position = { x: bx, y: by }
  })

  barWindow.on('closed', () => {
    barWindow = null
    barState.visible = false
  })
}

export function hideFloatingBar(): void {
  if (!barWindow || barWindow.isDestroyed()) return
  // Hide only — the recording keeps running.
  barWindow.hide()
  barState.visible = false
}

export function destroyFloatingBar(): void {
  if (!barWindow || barWindow.isDestroyed()) {
    barWindow = null
    barState.visible = false
    return
  }
  barWindow.removeAllListeners('closed')
  barWindow.destroy()
  barWindow = null
  barState.visible = false
}

export function updateFloatingBar(state: RecordingState): void {
  if (!barWindow || barWindow.isDestroyed()) return
  try {
    barWindow.webContents.send('floatingbar:state', state)
  } catch {
    /* window closing */
  }
}

export function setBarCompact(compact: boolean): void {
  barState.compact = compact
  if (!barWindow || barWindow.isDestroyed()) return
  const size = compact ? BAR_COMPACT : BAR_SIZE
  const [x, y] = barWindow.getPosition()
  barWindow.setBounds({ x, y, width: size.width, height: size.height })
  barWindow.webContents.send('floatingbar:compact', compact)
}

export function setBarTransparent(transparent: boolean): void {
  barState.transparent = transparent
  if (!barWindow || barWindow.isDestroyed()) return
  barWindow.webContents.send('floatingbar:transparent', transparent)
}

export function getBarState(): FloatingBarState {
  return { ...barState }
}

export function registerFloatingBarIpc(): void {
  ipcMain.on(IPC.floatingBarAction, (_event, action: string) => {
    actionHandler?.(action)
  })

  ipcMain.on(IPC.floatingBarShow, () => {
    void showFloatingBar()
  })

  ipcMain.on(IPC.floatingBarHide, () => {
    hideFloatingBar()
  })
}

export function floatingBarWindow(): BrowserWindow | null {
  return barWindow
}
