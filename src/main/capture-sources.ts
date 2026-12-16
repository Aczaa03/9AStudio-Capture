import { desktopCapturer, screen, app, type DesktopCapturerSource } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { DisplayInfo, Rect, WindowSourceInfo } from '../shared/types'

/**
 * Capture source discovery.
 *
 * Windows reports window bounds in DIP (device-independent pixels) while the
 * captured frames arrive in physical pixels. Every conversion in this app goes
 * through the helpers here so DPI scaling never silently crops a recording.
 */

export function listDisplays(): DisplayInfo[] {
  const primaryId = screen.getPrimaryDisplay().id
  return screen.getAllDisplays().map((display, index) => {
    const scale = display.scaleFactor || 1
    return {
      id: display.id,
      label: display.label || `จอภาพ ${index + 1}`,
      bounds: {
        x: Math.round(display.bounds.x),
        y: Math.round(display.bounds.y),
        width: Math.round(display.bounds.width),
        height: Math.round(display.bounds.height),
      },
      workArea: {
        x: Math.round(display.workArea.x),
        y: Math.round(display.workArea.y),
        width: Math.round(display.workArea.width),
        height: Math.round(display.workArea.height),
      },
      scaleFactor: scale,
      rotation: display.rotation,
      primary: display.id === primaryId,
      physicalSize: {
        width: Math.round(display.size.width * scale),
        height: Math.round(display.size.height * scale),
      },
    }
  })
}

export function getDisplay(displayId: number): DisplayInfo | null {
  const displays = listDisplays()
  return displays.find((d) => d.id === displayId) ?? displays.find((d) => d.primary) ?? displays[0] ?? null
}

/** Convert a DIP rect on a display into physical pixels relative to that display. */
export function dipToPhysical(rect: Rect, display: DisplayInfo): Rect {
  const s = display.scaleFactor
  return {
    x: Math.round((rect.x - display.bounds.x) * s),
    y: Math.round((rect.y - display.bounds.y) * s),
    width: Math.round(rect.width * s),
    height: Math.round(rect.height * s),
  }
}

/** Clamp a DIP rect to the display it lives on, and force even pixel dimensions. */
export function clampAreaToDisplay(area: Rect, display: DisplayInfo): Rect {
  const b = display.bounds
  const x = Math.max(b.x, Math.min(area.x, b.x + b.width - 16))
  const y = Math.max(b.y, Math.min(area.y, b.y + b.height - 16))
  const width = Math.max(16, Math.min(area.width, b.x + b.width - x))
  const height = Math.max(16, Math.min(area.height, b.y + b.height - y))
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  }
}

/** Ensure width/height are even — required by every H.264 profile. */
export function evenSize(width: number, height: number): { width: number; height: number } {
  return {
    width: Math.max(2, Math.floor(width / 2) * 2),
    height: Math.max(2, Math.floor(height / 2) * 2),
  }
}

/** Which display contains a screen point (DIP). */
export function displayAtPoint(x: number, y: number): DisplayInfo | null {
  const displays = listDisplays()
  return (
    displays.find(
      (d) =>
        x >= d.bounds.x &&
        x < d.bounds.x + d.bounds.width &&
        y >= d.bounds.y &&
        y < d.bounds.y + d.bounds.height,
    ) ?? null
  )
}

const ICON_CACHE = new Map<string, string | null>()

function iconToDataUrl(icon: Electron.NativeImage | undefined): string | null {
  if (!icon || icon.isEmpty()) return null
  try {
    const resized = icon.resize({ width: 32, height: 32 })
    return resized.toDataURL()
  } catch {
    return null
  }
}

async function sourceToWindowInfo(
  source: DesktopCapturerSource,
  withThumbnail: boolean,
): Promise<WindowSourceInfo | null> {
  // Only window sources are relevant here.
  if (!source.id.startsWith('window:')) return null

  const name = source.name || 'Window'
  const appName = deriveAppName(name)

  let icon = ICON_CACHE.get(appName)
  if (icon === undefined) {
    icon = iconToDataUrl(source.appIcon)
    ICON_CACHE.set(appName, icon)
  }

  let thumbnail: string | null = null
  if (withThumbnail && source.thumbnail && !source.thumbnail.isEmpty()) {
    try {
      thumbnail = source.thumbnail.toDataURL()
    } catch {
      thumbnail = null
    }
  }

  return {
    id: source.id,
    name,
    appName,
    iconDataUrl: icon,
    thumbnailDataUrl: thumbnail,
    bounds: { x: 0, y: 0, width: 0, height: 0 },
    minimized: false,
  }
}

/** "Document - Notepad" -> "Notepad" */
function deriveAppName(windowTitle: string): string {
  const separators = [' - ', ' — ', ' | ']
  for (const sep of separators) {
    const parts = windowTitle.split(sep)
    if (parts.length > 1) {
      const last = parts[parts.length - 1].trim()
      if (last.length > 0 && last.length < 40) return last
    }
  }
  return windowTitle.trim().slice(0, 40)
}

export async function listWindows(withThumbnails = true): Promise<WindowSourceInfo[]> {
  const sources = await desktopCapturer.getSources({
    types: ['window'],
    thumbnailSize: withThumbnails ? { width: 320, height: 180 } : { width: 0, height: 0 },
    fetchWindowIcons: true,
  })

  const infos: WindowSourceInfo[] = []
  for (const source of sources) {
    const info = await sourceToWindowInfo(source, withThumbnails)
    if (info) infos.push(info)
  }

  // Drop our own windows so the user cannot record the recorder.
  const ownTitles = ['9AStudio Capture']
  return infos
    .filter((w) => !ownTitles.some((t) => w.name.includes(t)))
    .sort((a, b) => a.appName.localeCompare(b.appName))
}

export interface ScreenSource {
  source: DesktopCapturerSource
  displayId: number | null
}

/**
 * Resolve the desktopCapturer source id that corresponds to a display.
 * Electron exposes screen sources as "screen:<display_id>:<index>".
 */
export async function getScreenSource(displayId: number): Promise<ScreenSource | null> {
  const displays = listDisplays()
  const display = displays.find((d) => d.id === displayId) ?? displays[0]
  if (!display) return null

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: 0, height: 0 },
  })

  const match = sources.find((s) => {
    const parts = s.id.split(':')
    return Number(parts[1]) === display.id
  })

  if (match) return { source: match, displayId: display.id }

  // Fall back to index-based matching when ids do not line up.
  const index = displays.findIndex((d) => d.id === display.id)
  if (sources[index]) return { source: sources[index], displayId: display.id }
  return sources[0] ? { source: sources[0], displayId: display.id } : null
}

export async function getWindowSource(sourceId: string): Promise<DesktopCapturerSource | null> {
  const sources = await desktopCapturer.getSources({
    types: ['window'],
    thumbnailSize: { width: 0, height: 0 },
    fetchWindowIcons: false,
  })
  return sources.find((s) => s.id === sourceId) ?? null
}

/** Render a small preview of any source, used by the source picker. */
export async function capturePreview(
  sourceId: string,
  width = 480,
  height = 270,
): Promise<string | null> {
  const type = sourceId.startsWith('screen:') ? 'screen' : 'window'
  try {
    const sources = await desktopCapturer.getSources({
      types: [type],
      thumbnailSize: { width, height },
      fetchWindowIcons: false,
    })
    const source = sources.find((s) => s.id === sourceId)
    if (!source || source.thumbnail.isEmpty()) return null
    return source.thumbnail.toDataURL()
  } catch {
    return null
  }
}

/** Where to write temporary capture artefacts. */
export function tempCapturePath(extension: string): string {
  const dir = path.join(app.getPath('userData'), 'temp')
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, `capture-${Date.now()}.${extension}`)
}
