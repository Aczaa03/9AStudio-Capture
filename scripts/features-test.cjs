/**
 * Extended feature verification:
 *  - Countdown state & transitions
 *  - Area recording with mouse click effects (without highlight)
 *  - Window recording (when an external window is available)
 *  - MKV container + HEVC hardware encoder (hevc_nvenc)
 */

const { app, BrowserWindow } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { spawnSync } = require('node:child_process')

const testUserData = path.join(__dirname, '..', 'smoke-out', 'userdata-feat')
fs.mkdirSync(testUserData, { recursive: true })
app.setPath('userData', testUserData)

const OUT = path.join(__dirname, '..', 'smoke-out')
const results = []
const log = (name, ok, detail) => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

async function main() {
  require('../dist/main/index.js')
  await new Promise((r) => setTimeout(r, 2500))

  const win =
    BrowserWindow.getAllWindows().find(
      (w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html'),
    ) ?? BrowserWindow.getAllWindows()[0]

  if (!win) {
    log('dashboard window', false, 'missing')
    return finish()
  }

  const call = (script) => win.webContents.executeJavaScript(script)

  // 1. Test floating countdown overlay + main window minimize + cancellation
  const countdownPromise = call(`
    window.api.recording.start({
      mode: 'fullscreen', fps: 30, resolution: 720, format: 'mp4',
      countdown: 3, outputDir: ${JSON.stringify(OUT)},
      audio: { mode: 'none', micDeviceId: null, systemDeviceId: null, micGain: 1, systemGain: 1, micMuted: false, systemMuted: false, noiseGate: false, noiseGateThreshold: 0.02, sampleRate: 48000, bitrateKbps: 160 }
    })
  `)
  let cdState = null
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 150))
    cdState = await call(`window.api.recording.state()`)
    if (cdState?.status === 'countdown') break
  }
  const hasCountdownOverlay = BrowserWindow.getAllWindows().some(
    (w) => !w.isDestroyed() && w.getBounds().width === 250 && w.getBounds().height === 250,
  )
  log(
    'countdown active + minimized + floating overlay',
    cdState?.status === 'countdown' && cdState?.countdownRemaining > 0 && win.isMinimized() && hasCountdownOverlay,
    `status=${cdState?.status} rem=${cdState?.countdownRemaining} minimized=${win.isMinimized()} overlay=${hasCountdownOverlay}`,
  )
  await call(`window.api.recording.stop()`)
  const cdRes = await countdownPromise
  log('countdown cancel', cdRes?.ok === false, cdRes?.error || 'cancelled')
  win.restore()

  // 2. Test Area recording + click effects (highlight disabled) + MKV + hevc_nvenc
  const startArea = await call(`
    window.api.recording.start({
      mode: 'area',
      area: { x: 80, y: 80, width: 640, height: 480 },
      fps: 30,
      resolution: 'original',
      format: 'mkv',
      encoder: 'hevc_nvenc',
      countdown: 0,
      outputDir: ${JSON.stringify(OUT)},
      audio: { mode: 'none', micDeviceId: null, systemDeviceId: null, micGain: 1, systemGain: 1, micMuted: false, systemMuted: false, noiseGate: false, noiseGateThreshold: 0.02, sampleRate: 48000, bitrateKbps: 160 },
      mouse: {
        cursorVisibility: 'show',
        highlight: { enabled: false, size: 34, color: '#8B5CF6', opacity: 0.55 },
        leftClick: { enabled: true, style: 'ripple', color: '#8B5CF6', size: 90, durationMs: 620 },
        rightClick: { enabled: true, style: 'ripple', color: '#F59E0B', size: 90, durationMs: 620 },
        doubleClick: { enabled: true, style: 'pulse', color: '#22C55E', size: 110, durationMs: 700 }
      }
    })
  `)
  log('area+mkv+hevc start', Boolean(startArea?.ok), startArea?.error || startArea?.sessionId)

  if (startArea?.ok) {
    const hasAreaFrame = BrowserWindow.getAllWindows().some(
      (w) => !w.isDestroyed() && w.getBounds().width === 648 && w.getBounds().height === 488,
    )
    log('area frame visible', hasAreaFrame, '648x488 outer frame')
    await new Promise((r) => setTimeout(r, 2500))
    const stopArea = await call(`window.api.recording.stop()`)
    const frameGone = !BrowserWindow.getAllWindows().some(
      (w) => !w.isDestroyed() && w.getBounds().width === 648 && w.getBounds().height === 488,
    )
    log('area frame cleaned up', frameGone)
    log('area+mkv+hevc stop', Boolean(stopArea?.ok && stopArea?.path), stopArea?.error || path.basename(stopArea?.path ?? ''))
    if (stopArea?.path && fs.existsSync(stopArea.path)) {
      const ffmpeg = require('ffmpeg-static')
      const probe = spawnSync(ffmpeg, ['-hide_banner', '-i', stopArea.path], { encoding: 'utf-8' })
      const videoLine = probe.stderr.match(/Video:.*/)?.[0] ?? ''
      log('mkv+hevc valid', /hevc/i.test(videoLine) && /640x480/.test(videoLine), videoLine.slice(0, 80))
    }
  }

  // 3. Test Window enumeration + recording (on a dedicated 800x600 window)
  const testWin = new BrowserWindow({ width: 800, height: 600, show: true, title: 'FeatureTestWindow800x600' })
  await testWin.loadURL('data:text/html,<body style="background:#181b22;color:#fff;font-family:sans-serif;padding:40px"><h1>800x600 Window</h1></body>')
  await new Promise((r) => setTimeout(r, 500))

  const windows = await call(`window.api.capture.windows(false)`)
  log('window list', Array.isArray(windows), `${windows?.length ?? 0} window(s)`)
  const target = Array.isArray(windows)
    ? windows.find((w) => w.name.includes('FeatureTestWindow800x600')) ?? windows[0]
    : null
  if (target) {
    const startWin = await call(`
      window.api.recording.start({
        mode: 'window',
        windowSourceId: ${JSON.stringify(target.id)},
        fps: 30,
        resolution: 'original',
        format: 'mp4',
        encoder: 'auto',
        countdown: 0,
        outputDir: ${JSON.stringify(OUT)},
        audio: { mode: 'none', micDeviceId: null, systemDeviceId: null, micGain: 1, systemGain: 1, micMuted: false, systemMuted: false, noiseGate: false, noiseGateThreshold: 0.02, sampleRate: 48000, bitrateKbps: 160 }
      })
    `)
    log('window recording start', Boolean(startWin?.ok), startWin?.error || target.name)
    if (startWin?.ok) {
      for (let i = 0; i < 8; i++) {
        await new Promise((r) => setTimeout(r, 400))
        const st = await call(`window.api.recording.state()`)
        if ((st?.encodedFrames ?? 0) >= 30) break
      }
      const stopWin = await call(`window.api.recording.stop()`)
      log('window recording stop', Boolean(stopWin?.ok && stopWin?.path), stopWin?.error || path.basename(stopWin?.path ?? ''))
      if (stopWin?.path && fs.existsSync(stopWin.path)) {
        const ffmpeg = require('ffmpeg-static')
        const probe = spawnSync(ffmpeg, ['-hide_banner', '-i', stopWin.path], { encoding: 'utf-8' })
        const videoLine = probe.stderr.match(/Video:.*/)?.[0] ?? ''
        const dims = videoLine.match(/(\d{2,5})x(\d{2,5})/)
        const w = dims ? Number(dims[1]) : 0
        const h = dims ? Number(dims[2]) : 0
        log('window recording native aspect', w > 0 && h > 0 && !(w === 1280 && h === 720) && !(w === 1920 && h === 1080), `${w}x${h} · ${videoLine.slice(0, 60)}`)
      }
    }
  }
  if (!testWin.isDestroyed()) testWin.destroy()

  // 4. Test selectArea auto-hides main window while picking, then restores it
  if (win.isMinimized()) win.restore()
  win.show()
  await new Promise((r) => setTimeout(r, 150))
  const selectPromise = call(`window.api.capture.selectArea()`)
  await new Promise((r) => setTimeout(r, 450))
  const hiddenWhilePicking = !win.isVisible()
  const overlayWin = BrowserWindow.getAllWindows().find(
    (w) => !w.isDestroyed() && w.webContents.getURL().includes('overlay.html'),
  )
  if (overlayWin) {
    await overlayWin.webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
  }
  await selectPromise
  await new Promise((r) => setTimeout(r, 200))
  const restoredAfterPick = win.isVisible()
  log('selectArea hides and restores main window', hiddenWhilePicking && restoredAfterPick, `hidden=${hiddenWhilePicking} restored=${restoredAfterPick}`)

  finish()
}

function finish() {
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} feature checks passed`)
  app.exit(failed.length ? 1 : 0)
}

app.whenReady().then(main).catch((err) => {
  console.error('features test crashed:', err)
  app.exit(2)
})
