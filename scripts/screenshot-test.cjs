/**
 * Screenshot + editor pipeline test.
 * Run with: npx electron scripts/screenshot-test.cjs
 */

const { app, BrowserWindow } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { spawnSync } = require('node:child_process')

const testUserData = path.join(__dirname, '..', 'smoke-out', 'userdata-shot')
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

  const win = BrowserWindow.getAllWindows()[0]
  if (!win) {
    log('app window', false, 'no window')
    return finish()
  }

  const call = (script) => win.webContents.executeJavaScript(script)

  // Full screen capture
  const full = await call(`
    window.api.screenshot.capture({
      mode: 'fullscreen', displayId: 0, area: null, windowSourceId: null,
      format: 'png', quality: 92, countdown: 0,
      copyToClipboard: false, autoSave: true, savePath: null
    })
  `)
  log('fullscreen capture', Boolean(full?.ok), full?.error || `${full?.width}x${full?.height}`)
  log('data url returned', Boolean(full?.dataUrl?.startsWith('data:image/png')), `${(full?.dataUrl?.length ?? 0)} chars`)

  if (full?.savedPath && fs.existsSync(full.savedPath)) {
    const size = fs.statSync(full.savedPath).size
    log('screenshot saved', size > 10000, `${(size / 1024).toFixed(0)} KB → ${path.basename(full.savedPath)}`)

    // Validate it is a real PNG with ffmpeg
    const ffmpeg = require('ffmpeg-static')
    const probe = spawnSync(ffmpeg, ['-hide_banner', '-i', full.savedPath], { encoding: 'utf-8' })
    const dims = probe.stderr.match(/Video:\s*(\w+).*?(\d{2,5})x(\d{2,5})/)
    log('png valid', Boolean(dims), dims ? `${dims[1]} ${dims[2]}x${dims[3]}` : 'invalid')
  } else {
    log('screenshot saved', false, 'no path')
  }

  // Area crop (simulate a selection in the top-left quadrant)
  const area = await call(`
    window.api.screenshot.capture({
      mode: 'area', displayId: 0,
      area: { x: 100, y: 100, width: 400, height: 300 },
      windowSourceId: null, format: 'png', quality: 92, countdown: 0,
      copyToClipboard: false, autoSave: false, savePath: null
    })
  `)
  log(
    'area capture crops',
    Boolean(area?.ok) && Math.abs((area?.width ?? 0) - 400) <= 2 && Math.abs((area?.height ?? 0) - 300) <= 2,
    `${area?.width}x${area?.height} (expected 400x300)`,
  )

  // Editor save path: take a data URL, save it as JPG
  if (full?.dataUrl) {
    const saved = await call(`
      window.api.screenshot.save({
        dataUrl: ${JSON.stringify(full.dataUrl)},
        format: 'jpg', quality: 85, path: null
      })
    `)
    log('editor save (jpg)', Boolean(saved?.ok), saved?.error || path.basename(saved?.path ?? ''))
    if (saved?.path && fs.existsSync(saved.path)) {
      const ffmpeg = require('ffmpeg-static')
      const probe = spawnSync(ffmpeg, ['-hide_banner', '-i', saved.path], { encoding: 'utf-8' })
      log('jpg valid', /Video:.*mjpeg|Video:.*jpg/i.test(probe.stderr), probe.stderr.match(/Video:.*/)?.[0]?.slice(0, 60) ?? '')
    }

    // Editor save path: save as real WebP
    const savedWebp = await call(`
      window.api.screenshot.save({
        dataUrl: ${JSON.stringify(full.dataUrl)},
        format: 'webp', quality: 85, path: null
      })
    `)
    log('editor save (webp)', Boolean(savedWebp?.ok), savedWebp?.error || path.basename(savedWebp?.path ?? ''))
    if (savedWebp?.path && fs.existsSync(savedWebp.path)) {
      const ffmpeg = require('ffmpeg-static')
      const probe = spawnSync(ffmpeg, ['-hide_banner', '-i', savedWebp.path], { encoding: 'utf-8' })
      log('webp valid', /Video:.*webp/i.test(probe.stderr), probe.stderr.match(/Video:.*/)?.[0]?.slice(0, 60) ?? '')
    }
  }

  // Clipboard copy
  const copied = await call(`window.api.screenshot.copy(${JSON.stringify(full?.dataUrl ?? '')})`)
  log('clipboard copy', Boolean(copied?.ok), String(copied?.ok))

  // Library should now contain the images
  const lib = await call(`window.api.library.list({ kind: 'image', limit: 50 })`)
  log('library indexes images', (lib?.items?.length ?? 0) > 0, `${lib?.items?.length ?? 0} image(s)`)

  // UI Editor test at minimum window size (1100x720):
  // Verify Save button is not clipped & Text tool opens + commits text cleanly.
  win.setSize(1100, 720)
  await new Promise((r) => setTimeout(r, 250))
  const editorCheck = await call(`
    (async () => {
      const navShot = Array.from(document.querySelectorAll('.nav-item')).find(el => el.textContent.includes('จับภาพหน้าจอ'));
      if (navShot) navShot.click();
      await new Promise(r => setTimeout(r, 250));
      const captureBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'จับภาพ');
      if (captureBtn) captureBtn.click();
      for (let i = 0; i < 20; i++) {
        await new Promise(r => setTimeout(r, 150));
        if (Array.from(document.querySelectorAll('button')).some(b => b.textContent.trim() === 'แก้ไข')) break;
      }
      const editBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'แก้ไข');
      if (!editBtn) return { opened: false };
      editBtn.click();
      await new Promise(r => setTimeout(r, 300));

      const saveBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'บันทึก');
      const saveRect = saveBtn ? saveBtn.getBoundingClientRect() : null;
      const saveVisible = Boolean(saveRect && saveRect.width > 0 && saveRect.right <= window.innerWidth && saveRect.top >= 0);

      const textToolBtn = Array.from(document.querySelectorAll('button')).find(b => b.title === 'ข้อความ');
      if (textToolBtn) textToolBtn.click();
      await new Promise(r => setTimeout(r, 100));

      const canvas = document.querySelector('canvas');
      if (canvas) {
        const cr = canvas.getBoundingClientRect();
        canvas.dispatchEvent(new PointerEvent('pointerdown', {
          bubbles: true, cancelable: true, clientX: cr.left + cr.width / 2, clientY: cr.top + cr.height / 2, pointerId: 1
        }));
      }
      await new Promise(r => setTimeout(r, 260));
      const ta = document.querySelector('textarea');
      const textareaStaysOpen = Boolean(ta);
      if (ta) {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        setter.call(ta, 'Hello 9AStudio');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise(r => setTimeout(r, 50));
        const okBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('ตกลง'));
        if (okBtn) okBtn.click();
        await new Promise(r => setTimeout(r, 150));
      }
      const bodyText = document.body.innerText;
      return {
        opened: true,
        saveVisible,
        saveRight: saveRect ? Math.round(saveRect.right) : 0,
        innerWidth: window.innerWidth,
        textareaStaysOpen,
        textCommitted: bodyText.includes('1 วัตถุ'),
      };
    })()
  `)
  log('editor opens', Boolean(editorCheck?.opened))
  log('editor save visible at 1100px', Boolean(editorCheck?.saveVisible), `right=${editorCheck?.saveRight}/${editorCheck?.innerWidth}`)
  log('editor text input stays open', Boolean(editorCheck?.textareaStaysOpen))
  log('editor text commits', Boolean(editorCheck?.textCommitted))

  finish()
}

function finish() {
  const failed = results.filter((r) => !r.ok)
  fs.writeFileSync(path.join(OUT, 'screenshot-results.json'), JSON.stringify(results, null, 2))
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  app.exit(failed.length ? 1 : 0)
}

app.whenReady().then(main).catch((err) => {
  console.error('screenshot test crashed:', err)
  app.exit(2)
})
