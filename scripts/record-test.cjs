/**
 * End-to-end recording test.
 *
 * Proves the actual capture pipeline works: desktop capture -> canvas composite
 * -> MediaRecorder -> real file on disk -> ffmpeg validates the output.
 *
 * Run with: npx electron scripts/record-test.cjs
 */

const { app, BrowserWindow, desktopCapturer, screen } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const OUT = path.join(__dirname, '..', 'smoke-out')

async function main() {
  fs.mkdirSync(OUT, { recursive: true })

  const display = screen.getPrimaryDisplay()
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: 0, height: 0 },
  })
  const sourceId = sources[0].id
  console.log('capture source:', sourceId, 'display', display.size.width + 'x' + display.size.height)

  const win = new BrowserWindow({
    show: false,
    width: 800,
    height: 600,
    webPreferences: { offscreen: false, backgroundThrottling: false },
  })
  // A file:// page is a secure context, so navigator.mediaDevices exists.
  const testPage = path.join(OUT, 'recorder-page.html')
  fs.writeFileSync(testPage, '<!doctype html><html><body style="background:#111">rec</body></html>')
  await win.loadFile(testPage)

  const result = await win.webContents.executeJavaScript(`
    (async () => {
      const log = [];
      const sourceId = ${JSON.stringify(sourceId)};
      const outW = 1280, outH = 720, fps = 30;

      // 1. Capture the desktop through Electron's desktopCapturer bridge.
      let displayStream;
      try {
        displayStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            mandatory: {
              chromeMediaSource: 'desktop',
              chromeMediaSourceId: sourceId,
              maxWidth: 3840,
              maxHeight: 2160,
              maxFrameRate: fps,
            },
          },
        });
        const t = displayStream.getVideoTracks()[0];
        log.push({ step: 'getUserMedia desktop', ok: true, settings: t.getSettings() });
      } catch (e) {
        log.push({ step: 'getUserMedia desktop', ok: false, error: String(e) });
        return { log, file: null };
      }

      // 2. Composite into a canvas.
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d', { alpha: false });

      const video = document.createElement('video');
      video.srcObject = displayStream;
      video.muted = true;
      video.playsInline = true;
      await video.play();
      await new Promise((r) => setTimeout(r, 600));

      log.push({ step: 'video element', ok: video.videoWidth > 0, dims: video.videoWidth + 'x' + video.videoHeight });

      // Draw loop with a visible moving element so the file is not a black frame.
      let frame = 0;
      const drawTimer = setInterval(() => {
        ctx.fillStyle = '#08090b';
        ctx.fillRect(0, 0, outW, outH);
        if (video.videoWidth > 0) {
          ctx.drawImage(video, 0, 0, outW, outH);
        }
        // Mouse-effect style overlay to prove compositing works.
        const cx = 200 + (frame * 6) % (outW - 400);
        const grad = ctx.createRadialGradient(cx, outH / 2, 4, cx, outH / 2, 60);
        grad.addColorStop(0, 'rgba(139,92,246,0.15)');
        grad.addColorStop(1, 'rgba(139,92,246,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, outH / 2, 60, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(139,92,246,0.9)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, outH / 2, 34, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = '600 28px sans-serif';
        ctx.fillText('9AStudio test ' + frame, 40, 60);
        frame++;
      }, 1000 / fps);

      // 3. Capture the canvas as a stream.
      const canvasStream = canvas.captureStream(fps);
      log.push({ step: 'canvas captureStream', ok: canvasStream.getVideoTracks().length === 1 });

      // 4. Mix a real audio tone through WebAudio so the audio track is genuine.
      const audioCtx = new AudioContext({ sampleRate: 48000 });
      const osc = audioCtx.createOscillator();
      osc.frequency.value = 440;
      const gain = audioCtx.createGain();
      gain.gain.value = 0.08;
      const dest = audioCtx.createMediaStreamDestination();
      osc.connect(gain);
      gain.connect(dest);
      osc.start();
      log.push({ step: 'webAudio mix', ok: dest.stream.getAudioTracks().length === 1, sampleRate: audioCtx.sampleRate });

      // 5. Combine tracks.
      const combined = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...dest.stream.getAudioTracks(),
      ]);

      // 6. Pick a real MP4 mime type.
      const candidates = [
        'video/mp4;codecs=avc1.640028,mp4a.40.2',
        'video/mp4;codecs=avc1.42E01E',
        'video/mp4',
        'video/webm;codecs=vp9,opus',
        'video/webm',
      ];
      const mime = candidates.find((m) => MediaRecorder.isTypeSupported(m));
      log.push({ step: 'mime selection', ok: Boolean(mime), mime });

      const chunks = [];
      const recorder = new MediaRecorder(combined, {
        mimeType: mime,
        videoBitsPerSecond: 6000000,
        audioBitsPerSecond: 160000,
      });
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };

      const done = new Promise((resolve) => { recorder.onstop = resolve; });
      recorder.start(250);

      // Record for 3 seconds.
      await new Promise((r) => setTimeout(r, 3000));
      recorder.stop();
      await done;

      clearInterval(drawTimer);
      osc.stop();
      await audioCtx.close();
      displayStream.getTracks().forEach((t) => t.stop());
      canvasStream.getTracks().forEach((t) => t.stop());

      const blob = new Blob(chunks, { type: mime });
      log.push({ step: 'recorded blob', ok: blob.size > 10000, bytes: blob.size, chunks: chunks.length });

      // Send bytes to the main process for writing.
      const buffer = await blob.arrayBuffer();
      const bytes = Array.from(new Uint8Array(buffer));
      return { log, file: { mime, bytes } };
    })()
  `)

  for (const entry of result.log) {
    console.log(`${entry.ok ? 'PASS' : 'FAIL'}  ${entry.step}`, JSON.stringify({ ...entry, step: undefined, ok: undefined }))
  }

  if (!result.file || !result.file.bytes) {
    console.log('\nNo file produced.')
    app.exit(1)
    return
  }

  const ext = result.file.mime.includes('mp4') ? 'mp4' : 'webm'
  const target = path.join(OUT, `recording-test.${ext}`)
  fs.writeFileSync(target, Buffer.from(result.file.bytes))
  console.log(`\nwrote ${target} (${(fs.statSync(target).size / 1024).toFixed(0)} KB)`)

  // Validate with ffmpeg — this is the real proof.
  const ffmpeg = require('ffmpeg-static')
  const probe = spawnSync(ffmpeg, ['-hide_banner', '-i', target], { encoding: 'utf-8' })
  const text = probe.stderr

  const duration = text.match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/)
  const videoInfo = text.match(/Video:\s*([a-zA-Z0-9_\-]+).*?(\d{2,5})x(\d{2,5})/)
  const audioInfo = text.match(/Audio:\s*([a-zA-Z0-9_\-]+).*?(\d+) Hz/)

  console.log('\n--- ffmpeg validation ---')
  console.log('duration:', duration ? `${duration[1]}:${duration[2]}:${duration[3]}` : 'NOT FOUND')
  console.log('video:', videoInfo ? `${videoInfo[1]} ${videoInfo[2]}x${videoInfo[3]}` : 'NOT FOUND')
  console.log('audio:', audioInfo ? `${audioInfo[1]} ${audioInfo[2]}Hz` : 'NOT FOUND')

  const valid = Boolean(duration && videoInfo && audioInfo)
  console.log(valid ? '\nRESULT: valid playable file with video + audio' : '\nRESULT: file is not valid')

  // Also decode a frame to prove it is not corrupt.
  const frameOut = path.join(OUT, 'recording-frame.png')
  const decode = spawnSync(
    ffmpeg,
    ['-hide_banner', '-loglevel', 'error', '-y', '-ss', '1', '-i', target, '-frames:v', '1', frameOut],
    { encoding: 'utf-8' },
  )
  console.log('frame decode:', decode.status === 0 && fs.existsSync(frameOut) ? 'PASS' : 'FAIL')

  win.destroy()
  app.exit(valid ? 0 : 1)
}

app.whenReady().then(main).catch((err) => {
  console.error('record test crashed:', err)
  app.exit(2)
})
