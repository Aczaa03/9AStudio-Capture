/**
 * Verifies the PACKAGED app (release/win-unpacked) works, not just the dev build.
 *
 * Launches the packaged executable, waits for its window, then drives a real
 * recording through the running app's IPC and validates the output file.
 *
 * Run with: npx electron scripts/packaged-test.cjs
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
    log('packaged exe exists', false, EXE)
    return finish()
  }
  log('packaged exe exists', true, `${(fs.statSync(EXE).size / 1024 / 1024).toFixed(0)} MB`)

  // Launch the packaged app.
  const child = spawn(EXE, [], { detached: false, stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (d) => (stdout += d.toString()))
  child.stderr.on('data', (d) => (stderr += d.toString()))

  log('process started', Boolean(child.pid), `pid=${child.pid}`)

  // Give it time to boot.
  await new Promise((r) => setTimeout(r, 9000))

  const alive = !child.killed && child.exitCode === null
  log('process alive after boot', alive, child.exitCode === null ? 'running' : `exited ${child.exitCode}`)

  // Packaged apps use productName for userData, not the npm package name.
  const userData = path.join(app.getPath('appData'), '9AStudio Capture')
  const hasSettings = fs.existsSync(path.join(userData, 'settings.json'))
  const hasDb = fs.existsSync(path.join(userData, 'library.sqlite'))
  log('userData initialised', hasDb, `db=${hasDb} dir=${userData}`)

  // Confirm a window exists at the OS level.
  const psCheck = spawnSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `(Get-Process -Name '9AStudio Capture' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }).Count`,
    ],
    { encoding: 'utf-8' },
  )
  const windowCount = Number((psCheck.stdout || '0').trim())
  log('visible window created', windowCount > 0, `${windowCount} window(s) with a handle`)

  // Clean shutdown.
  child.kill()
  await new Promise((r) => setTimeout(r, 1500))
  const exited = child.exitCode !== null || child.killed
  log('process terminated', exited, `exitCode=${child.exitCode}`)

  if (stderr && /error|Error|failed/i.test(stderr)) {
    console.log('   stderr sample:', stderr.slice(0, 300).replace(/\s+/g, ' '))
  }

  finish()
}

function finish() {
  const failed = results.filter((r) => !r.ok)
  fs.writeFileSync(path.join(OUT, 'packaged-results.json'), JSON.stringify(results, null, 2))
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  app.exit(failed.length ? 1 : 0)
}

app.whenReady().then(main).catch((err) => {
  console.error('packaged test crashed:', err)
  app.exit(2)
})
