import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { RecordingOptions, VideoFormat } from '../shared/types'

/** Bitrate table in kbps, resolved per resolution and quality preset. */
const QUALITY_FACTOR: Record<string, number> = {
  low: 0.45,
  medium: 0.75,
  high: 1,
  ultra: 1.6,
}

/** Baseline bitrate (kbps) for H.264 at 30 fps. */
function baselineBitrate(width: number, height: number, fps: number): number {
  const pixels = width * height
  // ~0.09 bits per pixel per frame is a solid high-quality H.264 target.
  const perFrame = pixels * 0.09
  const perSecond = (perFrame * fps) / 1000
  return Math.round(perSecond)
}

export function resolveBitrate(
  width: number,
  height: number,
  fps: number,
  quality: string,
  override: number | null,
): number {
  if (override && override > 0) return override
  const base = baselineBitrate(width, height, fps)
  const factor = QUALITY_FACTOR[quality] ?? 1
  return Math.max(800, Math.round(base * factor))
}

/** Target output dimensions for a resolution preset, preserving aspect ratio. */
export function resolveDimensions(
  sourceWidth: number,
  sourceHeight: number,
  preset: string,
): { width: number; height: number } {
  if (preset === 'original') {
    return { width: even(sourceWidth), height: even(sourceHeight) }
  }
  const targetHeight = Number(preset)
  if (!Number.isFinite(targetHeight) || targetHeight <= 0) {
    return { width: even(sourceWidth), height: even(sourceHeight) }
  }
  if (sourceHeight <= targetHeight) {
    // Never upscale: keep the native size.
    return { width: even(sourceWidth), height: even(sourceHeight) }
  }
  const ratio = targetHeight / sourceHeight
  return { width: even(Math.round(sourceWidth * ratio)), height: even(targetHeight) }
}

function even(value: number): number {
  return Math.max(2, Math.floor(value / 2) * 2)
}

const THAI_MONTHS = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
]

function pad(n: number, len = 2): string {
  return String(n).padStart(len, '0')
}

/**
 * Build a filename from a naming template.
 * Tokens: {type} {date} {time} {datetime} {counter} {app}
 */
export function buildFilename(
  template: string,
  kind: 'recording' | 'screenshot',
  extension: string,
): string {
  const now = new Date()
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`

  let name = (template || '9AStudio_{type}_{date}_{time}')
    .replace(/\{type\}/g, kind)
    .replace(/\{date\}/g, date)
    .replace(/\{time\}/g, time)
    .replace(/\{datetime\}/g, `${date}-${time}`)
    .replace(/\{counter\}/g, String(Date.now()).slice(-4))
    .replace(/\{app\}/g, '9AStudio')

  // Strip characters Windows rejects in filenames.
  name = name.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-').replace(/\s+/g, ' ').trim()
  if (!name) name = `9AStudio_${kind}_${date}_${time}`

  return `${name}.${extension}`
}

/** Find a non-colliding path by appending (1), (2), ... */
export function uniquePath(dir: string, filename: string): string {
  const ext = path.extname(filename)
  const base = path.basename(filename, ext)
  let candidate = path.join(dir, filename)
  let counter = 1
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base} (${counter})${ext}`)
    counter++
    if (counter > 9999) break
  }
  return candidate
}

export function muxerExtension(format: VideoFormat): string {
  // MKV is produced by remuxing an MP4 afterwards, so the intermediate is MP4.
  return format === 'webm' ? 'webm' : 'mp4'
}

export function newSessionId(): string {
  return `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`
}

export interface DiskCheck {
  ok: boolean
  freeBytes: number
  requiredBytes: number
  message: string | null
}

/**
 * Pre-flight disk space check. Estimates the recording footprint from the
 * bitrate and refuses to start when the drive is too full.
 */
export function checkDiskSpace(
  dir: string,
  bitrateKbps: number,
  audioKbps: number,
  minFreeGb: number,
  plannedSeconds = 60,
): DiskCheck {
  let freeBytes = 0
  try {
    const stat = fs.statfsSync(dir)
    freeBytes = stat.bavail * stat.bsize
  } catch {
    // statfs is unavailable on some Windows configurations; assume there is room.
    return { ok: true, freeBytes: 0, requiredBytes: 0, message: null }
  }

  const bytesPerSecond = ((bitrateKbps + audioKbps) * 1000) / 8
  const requiredBytes = Math.round(bytesPerSecond * plannedSeconds)
  const reserve = minFreeGb * 1024 * 1024 * 1024

  if (freeBytes < reserve) {
    return {
      ok: false,
      freeBytes,
      requiredBytes,
      message: `พื้นที่ว่างไม่พอ: เหลือ ${formatBytes(freeBytes)} ต้องมีอย่างน้อย ${minFreeGb} GB`,
    }
  }
  if (freeBytes - requiredBytes < reserve * 0.5) {
    return {
      ok: false,
      freeBytes,
      requiredBytes,
      message: `พื้นที่ว่างไม่พอสำหรับการบันทึก: เหลือ ${formatBytes(freeBytes)}`,
    }
  }
  return { ok: true, freeBytes, requiredBytes, message: null }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / Math.pow(1024, index)
  return `${value.toFixed(value >= 100 || index === 0 ? 0 : 1)} ${units[index]}`
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '00:00'
  const totalSeconds = Math.floor(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
  return `${pad(minutes)}:${pad(seconds)}`
}

export function thaiDate(ms: number): string {
  const d = new Date(ms)
  return `${d.getDate()} ${THAI_MONTHS[d.getMonth()]} ${d.getFullYear() + 543}`
}

/** Validate that a recording config can actually run. */
export function validateOptions(options: RecordingOptions): string | null {
  if (options.fps < 1 || options.fps > 120) return 'FPS ไม่ถูกต้อง'
  if (options.mode === 'area' && !options.area) return 'ยังไม่ได้เลือกพื้นที่บันทึก'
  if (options.mode === 'window' && !options.windowSourceId) return 'ยังไม่ได้เลือกหน้าต่าง'
  if (options.audio.mode === 'mic' && !options.audio.micDeviceId) {
    // A null mic id means "system default", which is valid.
  }
  return null
}
