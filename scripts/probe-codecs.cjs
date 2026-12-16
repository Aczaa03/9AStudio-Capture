/**
 * Probe the real encoding capabilities available to a renderer in this build.
 * Run with: npx electron scripts/probe-codecs.cjs
 */

const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

async function main() {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { offscreen: false, backgroundThrottling: false },
  })
  await win.loadURL('data:text/html,<html><body>probe</body></html>')

  const report = await win.webContents.executeJavaScript(`
    (async () => {
      const out = {};

      // --- WebCodecs presence -------------------------------------------
      out.webcodecs = {
        VideoEncoder: typeof VideoEncoder,
        AudioEncoder: typeof AudioEncoder,
        VideoFrame: typeof VideoFrame,
        AudioData: typeof AudioData,
        VideoDecoder: typeof VideoDecoder,
        ImageDecoder: typeof ImageDecoder,
      };

      // --- MediaRecorder mime support -----------------------------------
      out.mediaRecorder = {
        present: typeof MediaRecorder !== 'undefined',
        types: {},
      };
      if (typeof MediaRecorder !== 'undefined') {
        const candidates = [
          'video/mp4;codecs=avc1.42E01E',
          'video/mp4;codecs=avc1.640028',
          'video/mp4',
          'video/webm;codecs=vp9,opus',
          'video/webm;codecs=vp8,opus',
          'video/webm;codecs=h264',
          'video/webm',
          'video/x-matroska;codecs=avc1',
        ];
        for (const t of candidates) {
          try { out.mediaRecorder.types[t] = MediaRecorder.isTypeSupported(t); }
          catch (e) { out.mediaRecorder.types[t] = 'error: ' + e.message; }
        }
      }

      // --- canvas captureStream -----------------------------------------
      try {
        const c = document.createElement('canvas');
        c.width = 320; c.height = 180;
        const stream = c.captureStream(30);
        out.canvasCaptureStream = {
          ok: Boolean(stream),
          videoTracks: stream.getVideoTracks().length,
        };
      } catch (e) {
        out.canvasCaptureStream = { ok: false, error: String(e) };
      }

      // --- WebAudio mixing ----------------------------------------------
      try {
        const ctx = new AudioContext();
        const dest = ctx.createMediaStreamDestination();
        out.webAudio = { ok: true, audioTracks: dest.stream.getAudioTracks().length, sampleRate: ctx.sampleRate };
        await ctx.close();
      } catch (e) {
        out.webAudio = { ok: false, error: String(e) };
      }

      // --- getDisplayMedia presence -------------------------------------
      out.getDisplayMedia = typeof navigator.mediaDevices?.getDisplayMedia;

      return out;
    })()
  `)

  console.log(JSON.stringify(report, null, 2))
  fs.mkdirSync(path.join(__dirname, '..', 'smoke-out'), { recursive: true })
  fs.writeFileSync(
    path.join(__dirname, '..', 'smoke-out', 'codec-probe.json'),
    JSON.stringify(report, null, 2),
  )

  win.destroy()
  app.exit(0)
}

app.whenReady().then(main).catch((err) => {
  console.error(err)
  app.exit(1)
})
