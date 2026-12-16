/**
 * Headless smoke test for the capture pipeline.
 *
 * Run with: npx electron scripts/smoke-test.cjs
 *
 * It exercises the real Electron capture path (desktopCapturer, display
 * enumeration, encoder probing, ffmpeg) and writes artefacts to ./smoke-out so
 * the results can be inspected rather than assumed.
 */

const { app, desktopCapturer, screen, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const OUT = path.join(__dirname, '..', 'smoke-out')
const results = []

function log(name, ok, detail) {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })

  // 1. Displays
  const displays = screen.getAllDisplays()
  log(
    'display enumeration',
    displays.length > 0,
    `${displays.length} display(s): ` +
      displays
        .map((d) => `${d.size.width}x${d.size.height}@${d.scaleFactor}x`)
        .join(', '),
  )

  // 2. Screen sources
  let screenSources = []
  try {
    screenSources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 1920, height: 1080 },
    })
    log(
      'screen source capture',
      screenSources.length > 0,
      `${screenSources.length} source(s), first="${screenSources[0]?.name}", ` +
        `thumb=${screenSources[0]?.thumbnail.getSize().width}x${screenSources[0]?.thumbnail.getSize().height}`,
    )
  } catch (err) {
    log('screen source capture', false, String(err))
  }

  // 3. Save a real screenshot as proof
  if (screenSources[0] && !screenSources[0].thumbnail.isEmpty()) {
    const png = screenSources[0].thumbnail.toPNG()
    const target = path.join(OUT, 'screen-capture.png')
    fs.writeFileSync(target, png)
    log('screenshot written', png.length > 1000, `${target} (${png.length} bytes)`)
  }

  // 4. Window sources
  try {
    const windows = await desktopCapturer.getSources({
      types: ['window'],
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: true,
    })
    log('window enumeration', true, `${windows.length} window(s)`)
  } catch (err) {
    log('window enumeration', false, String(err))
  }

  // 5. ffmpeg
  let ffmpegPath = null
  try {
    ffmpegPath = require('ffmpeg-static')
    const exists = fs.existsSync(ffmpegPath)
    log('ffmpeg binary', exists, exists ? `${(fs.statSync(ffmpegPath).size / 1024 / 1024).toFixed(0)} MB` : 'missing')

    if (exists) {
      const version = spawnSync(ffmpegPath, ['-hide_banner', '-version'], { encoding: 'utf-8' })
      const match = version.stdout.match(/ffmpeg version (\S+)/)
      log('ffmpeg runs', Boolean(match), match ? match[1] : 'no version output')

      // 6. Probe each hardware encoder with a real 1-frame encode
      const candidates = [
        ['h264_nvenc', 'h264'],
        ['hevc_nvenc', 'hevc'],
        ['h264_qsv', 'h264'],
        ['h264_amf', 'h264'],
        ['libx264', 'h264'],
        ['libx265', 'hevc'],
      ]
      for (const [id] of candidates) {
        const probe = spawnSync(
          ffmpegPath,
          [
            '-hide_banner',
            '-loglevel',
            'error',
            '-f',
            'lavfi',
            '-i',
            'color=c=black:s=320x240:r=30:d=0.1',
            '-frames:v',
            '1',
            '-c:v',
            id,
            '-f',
            'null',
            '-',
          ],
          { encoding: 'utf-8', timeout: 15000 },
        )
        log(`encoder ${id}`, probe.status === 0, probe.status === 0 ? 'works' : (probe.stderr || '').slice(0, 120))
      }
    }
  } catch (err) {
    log('ffmpeg binary', false, String(err))
  }

  // 7. uiohook native module
  try {
    const hook = require('uiohook-napi')
    log('uiohook native module', Boolean(hook.uIOhook), 'loaded')
  } catch (err) {
    log('uiohook native module', false, String(err).slice(0, 160))
  }

  // 8. WebCodecs availability in a renderer
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: false } })
  await win.loadURL('data:text/html,<html><body>probe</body></html>')
  const codecs = await win.webContents.executeJavaScript(`
    (async () => {
      const out = { hasVideoEncoder: typeof VideoEncoder !== 'undefined', hasAudioEncoder: typeof AudioEncoder !== 'undefined', h264: false, vp9: false };
      if (out.hasVideoEncoder) {
        const r = await VideoEncoder.isConfigSupported({ codec: 'avc1.42001f', width: 1280, height: 720, bitrate: 4000000, framerate: 30 });
        out.h264 = Boolean(r.supported);
        const r2 = await VideoEncoder.isConfigSupported({ codec: 'vp09.00.10.08', width: 1280, height: 720, bitrate: 4000000, framerate: 30 });
        out.vp9 = Boolean(r2.supported);
      }
      return out;
    })()
  `)
  log('WebCodecs VideoEncoder', codecs.hasVideoEncoder, JSON.stringify(codecs))
  win.destroy()

  // 9. sql.js
  try {
    const initSqlJs = require('sql.js')
    const SQL = await initSqlJs({ locateFile: (f) => path.join(path.dirname(require.resolve('sql.js')), f) })
    const db = new SQL.Database()
    db.run('CREATE TABLE t (a INTEGER); INSERT INTO t VALUES (42);')
    const stmt = db.prepare('SELECT a FROM t')
    stmt.step()
    const value = stmt.getAsObject().a
    stmt.free()
    db.close()
    log('sql.js / SQLite', value === 42, `round-trip value=${value}`)
  } catch (err) {
    log('sql.js / SQLite', false, String(err).slice(0, 200))
  }

  // summary
  const failed = results.filter((r) => !r.ok)
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2))
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) {
    console.log('FAILURES:')
    for (const f of failed) console.log(`  - ${f.name}: ${f.detail}`)
  }

  app.exit(failed.length ? 1 : 0)
}

app.whenReady().then(main).catch((err) => {
  console.error('smoke test crashed:', err)
  app.exit(2)
})
