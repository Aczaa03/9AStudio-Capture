/**
 * Integration test: drives the real app's recording pipeline over IPC.
 *
 * Launches the built app, then uses the same IPC channels the UI uses to start
 * and stop a recording, and validates the produced file with ffmpeg.
 *
 * Run with: npx electron scripts/integration-test.cjs
 */

const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { spawnSync } = require('node:child_process')

// Scratch userData so the test does not pollute real app state.
const testUserData = path.join(__dirname, '..', 'smoke-out', 'userdata')
fs.mkdirSync(testUserData, { recursive: true })
app.setPath('userData', testUserData)

const OUT = path.join(__dirname, '..', 'smoke-out')
const results = []
const log = (name, ok, detail) => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

async function main() {
  // Load the real app.
  require('../dist/main/index.js')
  await new Promise((resolve) => setTimeout(resolve, 2500))

  const windows = BrowserWindow.getAllWindows()
  log('app window created', windows.length > 0, `${windows.length} window(s)`)

  const dashboard = windows.find((w) => !w.isDestroyed())
  if (!dashboard) {
    finish()
    return
  }

  const title = await dashboard.webContents.executeJavaScript('document.title')
  log('dashboard loaded', Boolean(title), `title="${title}"`)

  const ui = await dashboard.webContents.executeJavaScript(`
    (() => {
      const root = document.getElementById('root');
      return {
        hasChildren: Boolean(root && root.children.length),
        navCount: document.querySelectorAll('.nav-item').length,
        text: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 200),
      };
    })()
  `)
  log('react mounted', ui.hasChildren, `nav items=${ui.navCount}`)
  console.log('   text:', JSON.stringify(ui.text.slice(0, 160)))

  // Drive the pipeline through IPC exactly as the renderer does.
  const start = await ipcMain.emit
  const startResult = await invokeMain('recording:start', {
    mode: 'fullscreen',
    fps: 30,
    resolution: 720,
    format: 'mp4',
    quality: 'high',
    countdown: 0,
    outputDir: OUT,
    filename: null,
    audio: {
      mode: 'none',
      micDeviceId: null,
      systemDeviceId: null,
      micGain: 1,
      systemGain: 1,
      micMuted: false,
      systemMuted: false,
      sampleRate: 48000,
      bitrateKbps: 160,
    },
    webcam: {
      enabled: false,
      deviceId: null,
      scale: 0.18,
      corner: 'bottom-right',
      customX: 0.82,
      customY: 0.8,
      shape: 'circle',
      opacity: 1,
      mirror: true,
      margin: 24,
      fps: 30,
    },
  })

  log('recording:start', Boolean(startResult?.ok), startResult?.error || `session=${startResult?.sessionId}`)
  if (!startResult?.ok) {
    finish()
    return
  }

  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setTimeout(r, 1000))
    const state = await invokeMain('recording:state')
    console.log(
      `   t+${i + 1}s status=${state?.status} elapsed=${state?.elapsedMs}ms fps=${state?.fps} frames=${state?.encodedFrames} bitrate=${state?.bitrateKbps}k`,
    )
  }

  const barWin = BrowserWindow.getAllWindows().find(
    (w) => !w.isDestroyed() && w.webContents.getURL().includes('floating-bar.html'),
  )
  const barTimeText = barWin
    ? await barWin.webContents.executeJavaScript(
        `document.querySelector('.bar__time')?.textContent ?? ''`,
      )
    : ''
  log(
    'floating bar timer ticks',
    Boolean(barTimeText && barTimeText !== '00:00'),
    `barTime=${barTimeText || 'missing'}`,
  )

  const mid = await invokeMain('recording:state')
  log(
    'recording live',
    mid?.status === 'recording' && (mid?.encodedFrames ?? 0) > 0 && (mid?.elapsedMs ?? 0) >= 2000,
    `frames=${mid?.encodedFrames} fps=${mid?.fps} elapsed=${mid?.elapsedMs}ms`,
  )

  // Stop via IPC. The dashboard's frame may be torn down by the app while the
  // file is still being finalised, so the outcome is read from recording state.
  let stopResult = null
  try {
    stopResult = await invokeMain('recording:stop')
  } catch (err) {
    console.log('   (stop call returned early; reading final state instead)')
  }

  // Wait for the pipeline to leave the stopping/processing states.
  let finalState = null
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 400))
    finalState = await invokeMain('recording:state').catch(() => null)
    if (finalState && (finalState.status === 'idle' || finalState.status === 'error')) break
  }

  const outputPath = stopResult?.path ?? finalState?.outputPath ?? null
  log(
    'recording:stop',
    Boolean(outputPath),
    stopResult?.error || finalState?.error || String(outputPath),
  )

  if (outputPath && fs.existsSync(outputPath)) {
    const size = fs.statSync(outputPath).size
    log('file written', size > 10000, `${(size / 1024).toFixed(0)} KB`)

    const ffmpeg = require('ffmpeg-static')
    const probe = spawnSync(ffmpeg, ['-hide_banner', '-i', outputPath], { encoding: 'utf-8' })
    const text = probe.stderr
    const duration = text.match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/)
    const video = text.match(/Video:\s*([a-zA-Z0-9_\-]+).*?(\d{2,5})x(\d{2,5}).*?([\d.]+) fps/)

    log(
      'ffmpeg reads file',
      Boolean(duration && video),
      `${duration ? duration[0].replace('Duration: ', '') : 'no duration'} · ${
        video ? `${video[1]} ${video[2]}x${video[3]} @ ${video[4]}fps` : 'no video stream'
      }`,
    )

    const framePath = path.join(OUT, 'integration-frame.png')
    const decode = spawnSync(
      ffmpeg,
      ['-hide_banner', '-loglevel', 'error', '-y', '-ss', '1', '-i', outputPath, '-frames:v', '1', framePath],
      { encoding: 'utf-8' },
    )
    log('frame decodes', decode.status === 0 && fs.existsSync(framePath), decode.stderr?.slice(0, 120) || 'ok')

    // Copy the proof artefact somewhere stable.
    try {
      fs.copyFileSync(outputPath, path.join(OUT, 'integration-proof.mp4'))
    } catch {
      /* ignore */
    }
  } else {
    log('file written', false, 'no path returned')
  }

  finish()
}

/** Call an ipcMain.handle handler directly, as if a renderer invoked it. */
async function invokeMain(channel, ...args) {
  // Pick the main dashboard window (not the off-screen recorder or floating bar).
  const win =
    BrowserWindow.getAllWindows().find(
      (w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html'),
    ) ?? BrowserWindow.getAllWindows()[0]
  if (!win) return null

  const script = `
    (async () => {
      const api = window.api;
      const channel = ${JSON.stringify(channel)};
      const args = ${JSON.stringify(args)};
      if (channel === 'recording:start') return await api.recording.start(args[0]);
      if (channel === 'recording:stop') return await api.recording.stop();
      if (channel === 'recording:state') return await api.recording.state();
      return null;
    })()
  `
  try {
    return await win.webContents.executeJavaScript(script)
  } catch (err) {
    console.error('invoke failed for', channel, err)
    return null
  }
}

function finish() {
  const failed = results.filter((r) => !r.ok)
  fs.writeFileSync(path.join(OUT, 'integration-results.json'), JSON.stringify(results, null, 2))
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  app.exit(failed.length ? 1 : 0)
}

app.whenReady().then(main).catch((err) => {
  console.error('integration test crashed:', err)
  app.exit(2)
})
