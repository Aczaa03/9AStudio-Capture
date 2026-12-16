/**
 * MediaRecorder-based encoding pipeline.
 *
 * Why MediaRecorder and not WebCodecs: this Electron build ships without the
 * WebCodecs VideoEncoder/AudioEncoder interfaces, but its MediaRecorder does
 * support real H.264 + AAC in MP4 (verified on this machine). MediaRecorder is
 * therefore the primary path, and it produces a file that plays everywhere.
 *
 * The composited canvas is captured with canvas.captureStream(), the mixed audio
 * graph is added as a second track, and the resulting MediaStream is recorded.
 */

import type { RecordingOptions, VideoFormat } from '../../shared/types'

export interface RecorderConfig {
  width: number
  height: number
  fps: number
  bitrateKbps: number
  format: VideoFormat
  audioEnabled: boolean
  audioBitrateKbps: number
}

export interface RecorderStats {
  encodedFrames: number
  droppedFrames: number
  bitrateKbps: number
  durationMs: number
}

export interface RecordedFile {
  bytes: Uint8Array
  mimeType: string
  extension: string
}

/** Ordered mime preferences per output format. First supported wins. */
const MIME_CANDIDATES: Record<VideoFormat, string[]> = {
  mp4: [
    'video/mp4;codecs=avc1.640028,mp4a.40.2',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1.640028',
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4',
  ],
  mkv: [
    // MediaRecorder cannot write Matroska; record MP4 and remux with ffmpeg.
    'video/mp4;codecs=avc1.640028,mp4a.40.2',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
  ],
  webm: [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ],
}

export function pickMimeType(format: VideoFormat, withAudio: boolean): string | null {
  const candidates = MIME_CANDIDATES[format] ?? MIME_CANDIDATES.mp4
  for (const mime of candidates) {
    if (!withAudio && /mp4a|opus/.test(mime)) continue
    if (typeof MediaRecorder === 'undefined') return null
    if (MediaRecorder.isTypeSupported(mime)) return mime
  }
  // Last resort: let the browser choose.
  return typeof MediaRecorder !== 'undefined' ? '' : null
}

export function extensionForMime(mime: string, fallback: VideoFormat): string {
  if (mime.includes('mp4')) return 'mp4'
  if (mime.includes('webm')) return 'webm'
  return fallback === 'webm' ? 'webm' : 'mp4'
}

export class MediaRecorderPipeline {
  private recorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  private config: RecorderConfig
  private startedAt = 0
  private pausedTotal = 0
  private pausedAt: number | null = null
  private bytesSoFar = 0
  private mimeType = ''
  private stopped = false
  private stopResolve: ((file: RecordedFile | null) => void) | null = null
  private lastError: string | null = null

  constructor(config: RecorderConfig) {
    this.config = config
  }

  get mime(): string {
    return this.mimeType
  }

  get isRecording(): boolean {
    return this.recorder?.state === 'recording'
  }

  get error(): string | null {
    return this.lastError
  }

  /**
   * Start recording the given stream. The stream must already carry the video
   * track from the composited canvas and, optionally, the mixed audio track.
   */
  start(stream: MediaStream): void {
    const withAudio = this.config.audioEnabled && stream.getAudioTracks().length > 0
    const mime = pickMimeType(this.config.format, withAudio)

    if (mime === null) {
      throw new Error('อุปกรณ์นี้ไม่รองรับการบันทึกวิดีโอ (MediaRecorder ไม่พร้อมใช้งาน)')
    }

    this.mimeType = mime

    const options: MediaRecorderOptions = {
      videoBitsPerSecond: Math.max(500_000, this.config.bitrateKbps * 1000),
      audioBitsPerSecond: Math.max(64_000, this.config.audioBitrateKbps * 1000),
    }
    if (mime) options.mimeType = mime

    this.recorder = new MediaRecorder(stream, options)
    this.chunks = []
    this.bytesSoFar = 0
    this.stopped = false

    this.recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data)
        this.bytesSoFar += event.data.size
      }
    }

    this.recorder.onerror = (event) => {
      const err = (event as unknown as { error?: DOMException }).error
      this.lastError = err?.message ?? 'เกิดข้อผิดพลาดระหว่างการบันทึก'
      console.error('[media-recorder] error:', err)
    }

    this.recorder.onstop = () => {
      void this.finish()
    }

    // A 500 ms timeslice keeps memory flat and gives the main process data early.
    this.recorder.start(500)
    this.startedAt = performance.now()
    this.pausedTotal = 0
    this.pausedAt = null
  }

  pause(): void {
    if (!this.recorder || this.recorder.state !== 'recording') return
    try {
      this.recorder.pause()
      this.pausedAt = performance.now()
    } catch (err) {
      console.error('[media-recorder] pause failed:', err)
    }
  }

  resume(): void {
    if (!this.recorder || this.recorder.state !== 'paused') return
    try {
      this.recorder.resume()
      if (this.pausedAt) {
        this.pausedTotal += performance.now() - this.pausedAt
        this.pausedAt = null
      }
    } catch (err) {
      console.error('[media-recorder] resume failed:', err)
    }
  }

  /** Stop and resolve with the complete file bytes. */
  stop(): Promise<RecordedFile | null> {
    if (!this.recorder) return Promise.resolve(null)
    if (this.stopped) {
      return new Promise((resolve) => {
        this.stopResolve = resolve
      })
    }
    this.stopped = true

    return new Promise<RecordedFile | null>((resolve) => {
      this.stopResolve = resolve
      try {
        if (this.recorder && this.recorder.state !== 'inactive') {
          this.recorder.stop()
        } else {
          void this.finish()
        }
      } catch (err) {
        console.error('[media-recorder] stop failed:', err)
        void this.finish()
      }
    })
  }

  private async finish(): Promise<void> {
    const resolve = this.stopResolve
    this.stopResolve = null

    try {
      const blob = new Blob(this.chunks, { type: this.mimeType || 'video/mp4' })
      this.chunks = []

      if (!blob.size) {
        console.error('[media-recorder] produced an empty file')
        resolve?.(null)
        return
      }

      const buffer = await blob.arrayBuffer()
      const file: RecordedFile = {
        bytes: new Uint8Array(buffer),
        mimeType: this.mimeType,
        extension: extensionForMime(this.mimeType, this.config.format),
      }
      resolve?.(file)
    } catch (err) {
      console.error('[media-recorder] finalise failed:', err)
      this.lastError = err instanceof Error ? err.message : String(err)
      resolve?.(null)
    }
  }

  stats(): RecorderStats {
    const elapsed =
      this.startedAt === 0
        ? 0
        : performance.now() - this.startedAt - this.pausedTotal - (this.pausedAt ? performance.now() - this.pausedAt : 0)
    const seconds = Math.max(0.001, elapsed / 1000)
    return {
      encodedFrames: Math.round(seconds * this.config.fps),
      droppedFrames: 0,
      bitrateKbps: Math.round((this.bytesSoFar * 8) / 1000 / seconds),
      durationMs: Math.round(elapsed),
    }
  }

  /** Abort without producing a file. */
  abort(): void {
    this.stopped = true
    try {
      if (this.recorder && this.recorder.state !== 'inactive') {
        this.recorder.stop()
      }
    } catch {
      /* ignore */
    }
    this.chunks = []
  }
}
