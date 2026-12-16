import type { BrowserWindow } from 'electron'

/**
 * Global mouse tracking.
 *
 * The capture pipeline needs cursor position and click events at OS level, not
 * inside a DOM element. uiohook-napi installs a low-level Windows hook, so we get
 * events even while the user works in another application.
 *
 * Events are timestamped with performance.now() on the main process and forwarded
 * to the recorder window, which maps them onto video frame timestamps.
 */

export interface MousePoint {
  x: number
  y: number
  t: number
}

export type MouseEventKind = 'move' | 'left-down' | 'left-up' | 'right-down' | 'right-up' | 'middle-down' | 'middle-up' | 'double'

export interface MouseEventPayload {
  kind: MouseEventKind
  x: number
  y: number
  t: number
}

type Listener = (event: MouseEventPayload) => void

interface UiohookModule {
  uIOhook: {
    start: () => void
    stop: () => void
    on: (event: string, handler: (e: unknown) => void) => void
    off: (event: string, handler: (e: unknown) => void) => void
    removeAllListeners?: () => void
  }
  UiohookMouseEvent: unknown
}

let hook: UiohookModule | null = null
let hookLoadError: string | null = null
let running = false
let listeners: Listener[] = []
let lastLeftDownAt = 0
let doubleClickWindowMs = 320

const DOUBLE_CLICK_DISTANCE = 6

let lastLeftDownPos = { x: 0, y: 0 }

function loadHook(): UiohookModule | null {
  if (hook) return hook
  if (hookLoadError) return null
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    hook = require('uiohook-napi') as UiohookModule
    return hook
  } catch (err) {
    hookLoadError = String(err)
    console.error('[mouse-hook] unavailable:', err)
    return null
  }
}

export function mouseHookAvailable(): boolean {
  return loadHook() !== null
}

export function mouseHookError(): string | null {
  return hookLoadError
}

function emit(event: MouseEventPayload): void {
  for (const listener of listeners) {
    try {
      listener(event)
    } catch (err) {
      console.error('[mouse-hook] listener failed:', err)
    }
  }
}

export function startMouseHook(): boolean {
  const mod = loadHook()
  if (!mod || running) return running

  try {
    const { uIOhook } = mod

    uIOhook.on('mousemove', (e: unknown) => {
      const ev = e as { x: number; y: number }
      emit({ kind: 'move', x: ev.x, y: ev.y, t: performance.now() })
    })

    uIOhook.on('mousedown', (e: unknown) => {
      const ev = e as { x: number; y: number; button: number }
      const t = performance.now()
      const kind: MouseEventKind =
        ev.button === 1 ? 'left-down' : ev.button === 2 ? 'right-down' : 'middle-down'

      if (kind === 'left-down') {
        const isDouble =
          t - lastLeftDownAt < doubleClickWindowMs &&
          Math.abs(ev.x - lastLeftDownPos.x) < DOUBLE_CLICK_DISTANCE &&
          Math.abs(ev.y - lastLeftDownPos.y) < DOUBLE_CLICK_DISTANCE

        lastLeftDownAt = t
        lastLeftDownPos = { x: ev.x, y: ev.y }

        if (isDouble) {
          emit({ kind: 'double', x: ev.x, y: ev.y, t })
          // Reset so a triple click does not register as two doubles.
          lastLeftDownAt = 0
        }
      }

      emit({ kind, x: ev.x, y: ev.y, t })
    })

    uIOhook.on('mouseup', (e: unknown) => {
      const ev = e as { x: number; y: number; button: number }
      const kind: MouseEventKind =
        ev.button === 1 ? 'left-up' : ev.button === 2 ? 'right-up' : 'middle-up'
      emit({ kind, x: ev.x, y: ev.y, t: performance.now() })
    })

    uIOhook.start()
    running = true
    return true
  } catch (err) {
    hookLoadError = String(err)
    console.error('[mouse-hook] failed to start:', err)
    return false
  }
}

export function stopMouseHook(): void {
  const mod = loadHook()
  if (!mod || !running) return
  try {
    mod.uIOhook.stop()
  } catch (err) {
    console.error('[mouse-hook] stop failed:', err)
  }
  running = false
}

export function isMouseHookRunning(): boolean {
  return running
}

export function onMouseEvent(listener: Listener): () => void {
  listeners.push(listener)
  return () => {
    listeners = listeners.filter((l) => l !== listener)
  }
}

export function clearMouseListeners(): void {
  listeners = []
}

/**
 * Forward hook events to a renderer window. Returns an unsubscribe function.
 * Only 'move' is throttled — clicks always pass through.
 */
export function pipeMouseEventsTo(window: BrowserWindow, channel = 'recording:mouse-event'): () => void {
  let lastMoveSent = 0
  const MOVE_INTERVAL = 8 // ~120 Hz ceiling, plenty for 60 fps capture

  return onMouseEvent((event) => {
    if (window.isDestroyed()) return
    if (event.kind === 'move') {
      const now = performance.now()
      if (now - lastMoveSent < MOVE_INTERVAL) return
      lastMoveSent = now
    }
    try {
      window.webContents.send(channel, event)
    } catch {
      /* window went away mid-send */
    }
  })
}

/** Current cursor position in DIP screen coordinates. */
export function cursorPosition(): { x: number; y: number } {
  const mod = loadHook()
  if (!mod) return { x: 0, y: 0 }
  try {
    // uiohook does not expose a getter; the last move event is tracked by callers.
    return lastCursor
  } catch {
    return { x: 0, y: 0 }
  }
}

let lastCursor = { x: 0, y: 0 }

export function trackCursor(): () => void {
  return onMouseEvent((event) => {
    if (event.kind === 'move') lastCursor = { x: event.x, y: event.y }
  })
}
