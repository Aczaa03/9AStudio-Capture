import { BrowserWindow, ipcMain, screen } from 'electron'
import path from 'node:path'
import { IPC } from '../shared/ipc'
import type { Rect } from '../shared/types'
import { displayAtPoint, listDisplays } from './capture-sources'

/**
 * Area selection overlay.
 *
 * One transparent, always-on-top window is created per display so the selection
 * can span monitors. The overlay reports a rect in DIP virtual-desktop
 * coordinates, which is what RecordingOptions.area expects.
 */

interface OverlayEntry {
  window: BrowserWindow
  displayId: number
  bounds: Rect
}

let overlays: OverlayEntry[] = []
let resolver: ((area: Rect | null) => void) | null = null

function overlayUrl(): { url: string; file: string | null } {
  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) return { url: `${devUrl}/overlay.html`, file: null }
  return { url: '', file: path.join(__dirname, '../renderer/overlay.html') }
}

export function isOverlayOpen(): boolean {
  return overlays.length > 0
}

/**
 * Show the selection overlay and resolve with the chosen area, or null if the
 * user pressed Escape.
 */
export async function selectArea(): Promise<Rect | null> {
  if (overlays.length) {
    closeOverlays()
  }

  const displays = listDisplays()
  if (!displays.length) return null

  const { url, file } = overlayUrl()
  const created: OverlayEntry[] = []

  for (const display of displays) {
    const win = new BrowserWindow({
      x: display.bounds.x,
      y: display.bounds.y,
      width: display.bounds.width,
      height: display.bounds.height,
      transparent: true,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      enableLargerThanScreen: true,
      show: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    })

    win.setAlwaysOnTop(true, 'screen-saver')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

    if (file) {
      await win.loadFile(file, {
        query: {
          displayId: String(display.id),
          originX: String(display.bounds.x),
          originY: String(display.bounds.y),
          width: String(display.bounds.width),
          height: String(display.bounds.height),
          scale: String(display.scaleFactor),
        },
      })
    } else {
      const q = new URLSearchParams({
        displayId: String(display.id),
        originX: String(display.bounds.x),
        originY: String(display.bounds.y),
        width: String(display.bounds.width),
        height: String(display.bounds.height),
        scale: String(display.scaleFactor),
      })
      await win.loadURL(`${url}?${q.toString()}`)
    }

    win.showInactive()
    win.setAlwaysOnTop(true, 'screen-saver')
    win.focus()

    created.push({ window: win, displayId: display.id, bounds: display.bounds })
  }

  overlays = created

  return new Promise<Rect | null>((resolve) => {
    resolver = resolve
  })
}

export function closeOverlays(): void {
  for (const entry of overlays) {
    try {
      if (!entry.window.isDestroyed()) entry.window.destroy()
    } catch {
      /* ignore */
    }
  }
  overlays = []
}

function finish(area: Rect | null): void {
  const resolve = resolver
  resolver = null
  closeOverlays()
  resolve?.(area)
}

/** Register the IPC the overlay windows use to report a selection. */
export function registerOverlayIpc(): void {
  ipcMain.on(
    IPC.selectArea,
    (_event, payload: { area: Rect; displayId: number }) => {
      if (!resolver) return
      // Normalise: positive width/height, clamped to the virtual desktop.
      const normalized: Rect = {
        x: Math.round(Math.min(payload.area.x, payload.area.x + payload.area.width)),
        y: Math.round(Math.min(payload.area.y, payload.area.y + payload.area.height)),
        width: Math.round(Math.abs(payload.area.width)),
        height: Math.round(Math.abs(payload.area.height)),
      }
      if (normalized.width < 8 || normalized.height < 8) {
        finish(null)
        return
      }
      finish(normalized)
    },
  )

  ipcMain.on(IPC.cancelArea, () => {
    finish(null)
  })
}

/** Which display a point belongs to — used to snap the overlay preview. */
export function displayForPoint(x: number, y: number): number | null {
  return displayAtPoint(x, y)?.id ?? null
}

export function cursorDisplayId(): number | null {
  const point = screen.getCursorScreenPoint()
  return displayAtPoint(point.x, point.y)?.id ?? null
}
