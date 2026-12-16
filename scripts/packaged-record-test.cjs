/**
 * End-to-end recording test against the PACKAGED app.
 *
 * Launches release/win-unpacked/9AStudio Capture.exe, then drives a real
 * recording through the running app's own renderer (same preload bridge the UI
 * uses), and validates the produced file with ffmpeg.
 *
 * Run with: npx electron scripts/packaged-record-test.cjs
 */

const { app, BrowserWindow } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { spawn, spawnSync } = require('node:child_process')

const ROOT = path.join(__dirname, '..')
const EXE = path.join(ROOT, 'release', 'win-unpacked', '9AStudio Capture.exe')
const OUT = path.join(ROOT, 'smoke-out')
const results = []
const log = (name, ok, detail) => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

async function main() {
  if (!fs.existsSync(EXE)) {
    log('packaged exe', false, 'missing')
    return finish()
  }

  const child = spawn(EXE, [], { stdio: ['ignore', 'pipe', 'pipe'] })
  let stderr = ''
  child.stderr.on('data', (d) => (stderr += d.toString()))

  await new Promise((r) => setTimeout(r, 9000))
  log('packaged app running', child.exitCode === null, `pid=${child.pid}`)

  // Attach to the packaged app's renderer via the Chrome DevTools Protocol so we
  // can call its preload bridge exactly as the UI does.
  const port = 9333
  child.kill()
  await new Promise((r) => setTimeout(r, 1200))

  const child2 = spawn(EXE, [`--remote-debugging-port=${port}`], {
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stderr2 = ''
  child2.stderr.on('data', (d) => (stderr2 += d.toString()))

  // Wait for the debugger endpoint.
  let target = null
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500))
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`)
      const list = await res.json()
      target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      if (target) break
    } catch {
      /* not up yet */
    }
  }

  if (!target) {
    log('devtools attached', false, 'no page target')
    child2.kill()
    return finish()
  }
  log('devtools attached', true, target.url.split('/').pop())

  // Minimal CDP client over WebSocket.
  const WebSocket = require('ws')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.on('open', resolve)
    ws.on('error', reject)
  })

  let msgId = 0
  const pending = new Map()
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString())
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    }
  })

  const evaluate = (expression, awaitPromise = true) =>
    new Promise((resolve) => {
      const id = ++msgId
      pending.set(id, (msg) => resolve(msg.result))
      ws.send(
        JSON.stringify({
          id,
          method: 'Runtime.evaluate',
          params: { expression, awaitPromise, returnByValue: true },
        }),
      )
    })

  // Confirm the bridge is present in the packaged build.
  const bridge = await evaluate(`typeof window.api === 'object' && typeof window.api.recording.start === 'function'`)
  log('preload bridge available', bridge?.result?.value === true, String(bridge?.result?.value))

  // Start a real recording through the packaged app.
  const startRes = await evaluate(`
    window.api.recording.start({
      mode: 'fullscreen', fps: 30, resolution: 720, format: 'mp4', quality: 'high',
      countdown: 0, outputDir: ${JSON.stringify(OUT)}, filename: null,
      audio: { mode: 'none', micDeviceId: null, systemDeviceId: null, micGain: 1,
               systemGain: 1, micMuted: false, systemMuted: false,
               sampleRate: 48000, bitrateKbps: 160 },
      webcam: { enabled: false, deviceId: null, scale: 0.18, corner: 'bottom-right',
                customX: 0.82, customY: 0.8, shape: 'circle', opacity: 1,
                mirror: true, margin: 24, fps: 30 }
    })
  `)
  const started = startRes?.result?.value
  log('recording started (packaged)', Boolean(started?.ok), started?.error || `session=${started?.sessionId}`)

  if (!started?.ok) {
    ws.close()
    child2.kill()
    return finish()
  }

  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setTimeout(r, 1000))
    const s = await evaluate(`window.api.recording.state()`)
    const st = s?.result?.value
    console.log(`   t+${i + 1}s status=${st?.status} frames=${st?.encodedFrames} fps=${st?.fps}`)
  }

  const mid = (await evaluate(`window.api.recording.state()`))?.result?.value
  log('recording live (packaged)', (mid?.encodedFrames ?? 0) > 0, `frames=${mid?.encodedFrames}`)

  // Stop and read the final state.
  await evaluate(`window.api.recording.stop().catch(() => null)`)
  let final = null
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 400))
    const s = await evaluate(`window.api.recording.state().catch(() => null)`)
    final = s?.result?.value
    if (final && (final.status === 'idle' || final.status === 'error')) break
  }

  const outPath = final?.outputPath
  log('recording stopped (packaged)', Boolean(outPath), final?.error || String(outPath))

  if (outPath && fs.existsSync(outPath)) {
    const size = fs.statSync(outPath).size
    log('file written (packaged)', size > 10000, `${(size / 1024).toFixed(0)} KB`)

    const ffmpeg = path.join(ROOT, 'node_modules', 'ffmpeg-static', 'ffmpeg.exe')
    const probe = spawnSync(ffmpeg, ['-hide_banner', '-i', outPath], { encoding: 'utf-8' })
    const duration = probe.stderr.match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/)
    const video = probe.stderr.match(/Video:\s*([a-zA-Z0-9_\-]+).*?(\d{2,5})x(\d{2,5}).*?([\d.]+) fps/)
    log(
      'ffmpeg validates (packaged)',
      Boolean(duration && video),
      `${duration ? duration[0].replace('Duration: ', '') : '?'} · ${
        video ? `${video[1]} ${video[2]}x${video[3]} @ ${video[4]}fps` : 'no video'
      }`,
    )

    try {
      fs.copyFileSync(outPath, path.join(OUT, 'packaged-proof.mp4'))
    } catch {
      /* ignore */
    }
  }

  ws.close()
  child2.kill()
  await new Promise((r) => setTimeout(r, 1000))
  finish()
}

function finish() {
  const failed = results.filter((r) => !r.ok)
  fs.writeFileSync(path.join(OUT, 'packaged-record-results.json'), JSON.stringify(results, null, 2))
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  app.exit(failed.length ? 1 : 0)
}

app.whenReady().then(main).catch((err) => {
  console.error('packaged record test crashed:', err)
  app.exit(2)
})
