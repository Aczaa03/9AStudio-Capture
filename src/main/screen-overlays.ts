import { BrowserWindow, screen } from 'electron'
import type { Rect } from '../shared/types'

/**
 * Screen overlays used during recording:
 *  1. Floating Countdown Overlay — large transparent always-on-top countdown
 *     shown directly on the screen while the main window is minimized.
 *  2. Recording Area Frame — click-through glowing border drawn just outside
 *     the selected recording region so the user always sees what is captured.
 */

let countdownWindow: BrowserWindow | null = null
let areaFrameWindow: BrowserWindow | null = null

function countdownHtml(initialCount: number): string {
  return `<!doctype html>
<html lang="th">
<head>
<meta charset="UTF-8" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: transparent;
    overflow: hidden;
    user-select: none;
    pointer-events: none;
    font-family: 'Noto Sans Thai', 'Segoe UI', system-ui, sans-serif;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .wrap {
    position: relative;
    width: 210px;
    height: 210px;
    border-radius: 50%;
    background: radial-gradient(circle at 50% 45%, rgba(23, 26, 33, 0.94), rgba(8, 9, 11, 0.92));
    border: 2px solid rgba(139, 92, 246, 0.72);
    box-shadow:
      0 20px 60px rgba(0, 0, 0, 0.7),
      0 0 42px rgba(139, 92, 246, 0.32),
      inset 0 0 24px rgba(139, 92, 246, 0.14);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
  }
  .ring {
    position: absolute;
    inset: -6px;
    border-radius: 50%;
    border: 3px solid transparent;
    border-top-color: #ff4545;
    border-right-color: #8b5cf6;
    animation: spin 1s linear infinite;
  }
  .num {
    font-size: 96px;
    font-weight: 800;
    line-height: 1;
    color: #f5f5f5;
    font-variant-numeric: tabular-nums;
    text-shadow: 0 4px 24px rgba(139, 92, 246, 0.55);
    animation: pop 320ms cubic-bezier(0.16, 1, 0.3, 1);
  }
  .label {
    margin-top: 8px;
    font-size: 12.5px;
    font-weight: 500;
    color: #c4b1ff;
    letter-spacing: 0.02em;
  }
  @keyframes spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
  @keyframes pop {
    0% { transform: scale(1.38); opacity: 0.25; }
    100% { transform: scale(1); opacity: 1; }
  }
</style>
</head>
<body>
  <div class="wrap">
    <div class="ring"></div>
    <div class="num" id="num">${initialCount}</div>
    <div class="label">กำลังเริ่มบันทึก</div>
  </div>
  <script>
    window.setCount = function(n) {
      var el = document.getElementById('num');
      if (!el) return;
      el.textContent = String(n);
      el.style.animation = 'none';
      void el.offsetWidth;
      el.style.animation = 'pop 320ms cubic-bezier(0.16, 1, 0.3, 1)';
    };
  </script>
</body>
</html>`
}

function areaFrameHtml(): string {
  return `<!doctype html>
<html lang="th">
<head>
<meta charset="UTF-8" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: transparent;
    overflow: hidden;
    user-select: none;
    pointer-events: none;
  }
  .frame {
    position: fixed;
    inset: 0;
    box-sizing: border-box;
    border: 3px solid #ff4545;
    border-radius: 4px;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.55) inset;
    animation: recPulse 1.8s ease-in-out infinite;
  }
  .frame.paused {
    border-style: dashed;
    border-color: #f59e0b;
    animation: none;
  }
  .corner {
    position: fixed;
    width: 14px;
    height: 14px;
    border-color: #ffffff;
    border-style: solid;
    pointer-events: none;
  }
  .tl { top: 0; left: 0; border-width: 3px 0 0 3px; }
  .tr { top: 0; right: 0; border-width: 3px 3px 0 0; }
  .bl { bottom: 0; left: 0; border-width: 0 0 3px 3px; }
  .br { bottom: 0; right: 0; border-width: 0 3px 3px 0; }
  @keyframes recPulse {
    0%, 100% { border-color: #ff4545; }
    50% { border-color: #ff8080; }
  }
</style>
</head>
<body>
  <div class="frame" id="frame"></div>
  <div class="corner tl"></div>
  <div class="corner tr"></div>
  <div class="corner bl"></div>
  <div class="corner br"></div>
  <script>
    window.setPaused = function(paused) {
      var el = document.getElementById('frame');
      if (!el) return;
      if (paused) el.classList.add('paused');
      else el.classList.remove('paused');
    };
  </script>
</body>
</html>`
}

export async function showCountdownOverlay(
  initialCount: number,
  displayBounds?: Rect,
  area?: Rect | null,
): Promise<void> {
  destroyCountdownOverlay()

  const size = 250
  let centerX: number
  let centerY: number

  if (area && area.width >= 260 && area.height >= 260) {
    centerX = area.x + area.width / 2
    centerY = area.y + area.height / 2
  } else if (displayBounds && displayBounds.width > 0) {
    centerX = displayBounds.x + displayBounds.width / 2
    centerY = displayBounds.y + displayBounds.height / 2
  } else {
    const primary = screen.getPrimaryDisplay().workArea
    centerX = primary.x + primary.width / 2
    centerY = primary.y + primary.height / 2
  }

  const win = new BrowserWindow({
    x: Math.round(centerX - size / 2),
    y: Math.round(centerY - size / 2),
    width: size,
    height: size,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  win.setIgnoreMouseEvents(true)
  win.setContentProtection(true)
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  countdownWindow = win
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(countdownHtml(initialCount))}`)
  if (!win.isDestroyed() && countdownWindow === win) {
    win.showInactive()
    win.setAlwaysOnTop(true, 'screen-saver')
  }
}

export function updateCountdownOverlay(count: number): void {
  if (!countdownWindow || countdownWindow.isDestroyed()) return
  void countdownWindow.webContents.executeJavaScript(`window.setCount(${Number(count)})`).catch(() => undefined)
}

export function destroyCountdownOverlay(): void {
  if (!countdownWindow) return
  try {
    if (!countdownWindow.isDestroyed()) countdownWindow.destroy()
  } catch {
    /* ignore */
  }
  countdownWindow = null
}

/**
 * Show a click-through border strictly OUTSIDE `area` (padded by 4 DIP) so
 * the border is visible to the user during Area Recording without overlapping
 * the captured pixels.
 */
export async function showAreaFrame(area: Rect): Promise<void> {
  destroyAreaFrame()

  const pad = 4
  const win = new BrowserWindow({
    x: Math.round(area.x - pad),
    y: Math.round(area.y - pad),
    width: Math.max(24, Math.round(area.width + pad * 2)),
    height: Math.max(24, Math.round(area.height + pad * 2)),
    minWidth: 16,
    minHeight: 16,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    enableLargerThanScreen: true,
    skipTaskbar: true,
    focusable: false,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  win.setIgnoreMouseEvents(true)
  win.setContentProtection(true)
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  areaFrameWindow = win
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(areaFrameHtml())}`)
  if (!win.isDestroyed() && areaFrameWindow === win) {
    win.showInactive()
    win.setAlwaysOnTop(true, 'screen-saver')
  }
}

export function updateAreaFrame(paused: boolean): void {
  if (!areaFrameWindow || areaFrameWindow.isDestroyed()) return
  void areaFrameWindow.webContents
    .executeJavaScript(`window.setPaused(${paused ? 'true' : 'false'})`)
    .catch(() => undefined)
}

export function destroyAreaFrame(): void {
  if (!areaFrameWindow) return
  try {
    if (!areaFrameWindow.isDestroyed()) areaFrameWindow.destroy()
  } catch {
    /* ignore */
  }
  areaFrameWindow = null
}
