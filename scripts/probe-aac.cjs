const { app, BrowserWindow } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false })
  const p = path.join(__dirname, '..', 'smoke-out', 'p.html')
  fs.writeFileSync(p, '<html><body>x</body></html>')
  await win.loadFile(p)
  const r = await win.webContents.executeJavaScript(`
    (() => {
      const t = [
        'video/mp4;codecs=avc1.640028,mp4a.40.2',
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4;codecs=avc1.640028,opus',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=av01.0.08M.08,opus'
      ];
      const o = {};
      for (const m of t) o[m] = MediaRecorder.isTypeSupported(m);
      return o;
    })()
  `)
  console.log(JSON.stringify(r, null, 2))
  win.destroy(); app.exit(0)
})
