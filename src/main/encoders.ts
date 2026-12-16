import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { EncoderCapability, VideoFormat } from '../shared/types'

/**
 * Encoder detection.
 *
 * ffmpeg-static is compiled with NVENC / QSV / AMF / libx264 / libx265 / libaom,
 * but "compiled in" does not mean "works on this machine" — the GPU may be absent,
 * the driver may be too old, or the session may be occupied. So every hardware
 * encoder is verified with a real one-frame encode before it is offered to the UI.
 */

let ffmpegPathCache: string | null = null

export function ffmpegPath(): string {
  if (ffmpegPathCache) return ffmpegPathCache
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  let resolved: string | null = null
  try {
    resolved = require('ffmpeg-static') as unknown as string
  } catch {
    resolved = null
  }

  if (resolved) {
    // In a packaged build the binary is unpacked out of the asar archive.
    const unpacked = resolved.replace('app.asar', 'app.asar.unpacked')
    if (fs.existsSync(unpacked)) {
      ffmpegPathCache = unpacked
      return unpacked
    }
    if (fs.existsSync(resolved)) {
      ffmpegPathCache = resolved
      return resolved
    }
  }

  // Last resort: a binary shipped next to the executable.
  const local = path.join(path.dirname(app.getPath('exe')), 'ffmpeg.exe')
  if (fs.existsSync(local)) {
    ffmpegPathCache = local
    return local
  }

  throw new Error('FFMPEG_NOT_FOUND')
}

export function ffmpegAvailable(): boolean {
  try {
    return fs.existsSync(ffmpegPath())
  } catch {
    return false
  }
}

interface RunResult {
  code: number | null
  stdout: string
  stderr: string
}

function runFfmpeg(args: string[], timeoutMs = 15000): Promise<RunResult> {
  return new Promise((resolve) => {
    let bin: string
    try {
      bin = ffmpegPath()
    } catch {
      resolve({ code: -1, stdout: '', stderr: 'FFMPEG_NOT_FOUND' })
      return
    }

    const child = spawn(bin, args, { windowsHide: true })
    let stdout = ''
    let stderr = ''
    let settled = false

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        try {
          child.kill('SIGKILL')
        } catch {
          /* ignore */
        }
        resolve({ code: -2, stdout, stderr: `${stderr}\n[timeout]` })
      }
    }, timeoutMs)

    child.stdout?.on('data', (d) => {
      stdout += d.toString()
    })
    child.stderr?.on('data', (d) => {
      stderr += d.toString()
    })
    child.on('error', (err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code: -1, stdout, stderr: String(err) })
    })
    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    })
  })
}

/** Candidate encoders in preference order, with the formats each can mux into. */
const CANDIDATES: Array<Omit<EncoderCapability, 'available'>> = [
  {
    id: 'h264_nvenc',
    label: 'NVIDIA NVENC (H.264)',
    codec: 'h264',
    vendor: 'nvidia',
    hardware: true,
    formats: ['mp4', 'mkv'],
  },
  {
    id: 'hevc_nvenc',
    label: 'NVIDIA NVENC (H.265)',
    codec: 'hevc',
    vendor: 'nvidia',
    hardware: true,
    formats: ['mp4', 'mkv'],
  },
  {
    id: 'av1_nvenc',
    label: 'NVIDIA NVENC (AV1)',
    codec: 'av1',
    vendor: 'nvidia',
    hardware: true,
    formats: ['mp4', 'mkv', 'webm'],
  },
  {
    id: 'h264_qsv',
    label: 'Intel Quick Sync (H.264)',
    codec: 'h264',
    vendor: 'intel',
    hardware: true,
    formats: ['mp4', 'mkv'],
  },
  {
    id: 'hevc_qsv',
    label: 'Intel Quick Sync (H.265)',
    codec: 'hevc',
    vendor: 'intel',
    hardware: true,
    formats: ['mp4', 'mkv'],
  },
  {
    id: 'av1_qsv',
    label: 'Intel Quick Sync (AV1)',
    codec: 'av1',
    vendor: 'intel',
    hardware: true,
    formats: ['mp4', 'mkv', 'webm'],
  },
  {
    id: 'h264_amf',
    label: 'AMD AMF (H.264)',
    codec: 'h264',
    vendor: 'amd',
    hardware: true,
    formats: ['mp4', 'mkv'],
  },
  {
    id: 'hevc_amf',
    label: 'AMD AMF (H.265)',
    codec: 'hevc',
    vendor: 'amd',
    hardware: true,
    formats: ['mp4', 'mkv'],
  },
  {
    id: 'av1_amf',
    label: 'AMD AMF (AV1)',
    codec: 'av1',
    vendor: 'amd',
    hardware: true,
    formats: ['mp4', 'mkv', 'webm'],
  },
  {
    id: 'libx264',
    label: 'Software (H.264 / x264)',
    codec: 'h264',
    vendor: 'software',
    hardware: false,
    formats: ['mp4', 'mkv'],
  },
  {
    id: 'libx265',
    label: 'Software (H.265 / x265)',
    codec: 'hevc',
    vendor: 'software',
    hardware: false,
    formats: ['mp4', 'mkv'],
  },
  {
    id: 'libaom-av1',
    label: 'Software (AV1 / libaom)',
    codec: 'av1',
    vendor: 'software',
    hardware: false,
    formats: ['mp4', 'mkv', 'webm'],
  },
]

/** Probe a single encoder with a real 1-frame encode to a null sink. */
async function probeEncoder(id: string, codec: string): Promise<boolean> {
  const args = [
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
  ]

  if (codec === 'av1' && id === 'libaom-av1') {
    args.splice(args.indexOf('-c:v'), 0, '-cpu-used', '8')
  }

  const result = await runFfmpeg(args, 12000)
  return result.code === 0
}

let cache: { at: number; encoders: EncoderCapability[] } | null = null
const CACHE_TTL = 60_000

export async function detectEncoders(force = false): Promise<EncoderCapability[]> {
  if (!force && cache && Date.now() - cache.at < CACHE_TTL) return cache.encoders

  if (!ffmpegAvailable()) {
    // Without ffmpeg the UI still needs something to show; software H.264 via
    // WebCodecs is the guaranteed path.
    const fallback: EncoderCapability[] = [
      {
        id: 'libx264',
        label: 'Software (H.264 / x264)',
        codec: 'h264',
        vendor: 'software',
        hardware: false,
        available: true,
        formats: ['mp4', 'mkv'],
      },
    ]
    cache = { at: Date.now(), encoders: fallback }
    return fallback
  }

  const results = await Promise.all(
    CANDIDATES.map(async (candidate) => {
      const available = await probeEncoder(candidate.id, candidate.codec)
      return { ...candidate, available }
    }),
  )

  const encoders = results.filter((e) => e.available)
  cache = { at: Date.now(), encoders }
  return encoders
}

export function encodersForFormat(
  encoders: EncoderCapability[],
  format: VideoFormat,
): EncoderCapability[] {
  return encoders.filter((e) => e.formats.includes(format))
}

/** Pick the best available encoder for a format, preferring hardware. */
export function pickBestEncoder(
  encoders: EncoderCapability[],
  format: VideoFormat,
  preferredId: string,
): EncoderCapability | null {
  const usable = encodersForFormat(encoders, format)
  if (!usable.length) return null
  if (preferredId && preferredId !== 'auto') {
    const match = usable.find((e) => e.id === preferredId)
    if (match) return match
  }
  const hardware = usable.find((e) => e.hardware && e.codec === 'h264')
  if (hardware) return hardware
  const anyHardware = usable.find((e) => e.hardware)
  if (anyHardware) return anyHardware
  return usable.find((e) => e.id === 'libx264') ?? usable[0]
}

export interface MediaProbeResult {
  durationMs: number | null
  width: number | null
  height: number | null
  fps: number | null
  codec: string | null
}

/** Read duration / dimensions / fps out of a media file. */
export async function probeMedia(filePath: string): Promise<MediaProbeResult> {
  const empty: MediaProbeResult = { durationMs: null, width: null, height: null, fps: null, codec: null }
  if (!ffmpegAvailable() || !fs.existsSync(filePath)) return empty

  const result = await runFfmpeg(['-hide_banner', '-i', filePath], 20000)
  const text = result.stderr

  const durationMatch = text.match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/)
  const videoMatch = text.match(/Video:\s*([a-zA-Z0-9_\-]+).*?(\d{2,5})x(\d{2,5})/)
  const fpsMatch = text.match(/([\d.]+)\s*fps/)

  let durationMs: number | null = null
  if (durationMatch) {
    const [, h, m, s] = durationMatch
    durationMs = Math.round(
      (Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000,
    )
  }

  return {
    durationMs,
    width: videoMatch ? Number(videoMatch[2]) : null,
    height: videoMatch ? Number(videoMatch[3]) : null,
    fps: fpsMatch ? Math.round(Number(fpsMatch[1])) : null,
    codec: videoMatch ? videoMatch[1] : null,
  }
}

/** Generate a JPEG thumbnail at the given timestamp. Returns a file path. */
export async function generateThumbnail(
  videoPath: string,
  outPath: string,
  atSeconds = 1,
): Promise<string | null> {
  if (!ffmpegAvailable() || !fs.existsSync(videoPath)) return null
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-ss',
    String(Math.max(atSeconds, 0)),
    '-i',
    videoPath,
    '-frames:v',
    '1',
    '-vf',
    'scale=480:-2',
    '-q:v',
    '4',
    outPath,
  ]
  const result = await runFfmpeg(args, 30000)
  if (result.code === 0 && fs.existsSync(outPath)) return outPath
  return null
}

/**
 * Remux a finished recording into another container without re-encoding.
 * Used for MKV output, which the in-renderer muxer does not produce.
 */
export async function remux(
  input: string,
  output: string,
  format: VideoFormat,
): Promise<{ ok: boolean; error?: string }> {
  if (!ffmpegAvailable()) return { ok: false, error: 'FFMPEG_NOT_FOUND' }
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-i',
    input,
    '-c',
    'copy',
  ]
  if (format === 'mp4') {
    args.push('-movflags', '+faststart')
  } else if (format === 'webm') {
    args.push('-f', 'webm')
  }
  args.push(output)
  const result = await runFfmpeg(args, 180000)
  if (result.code === 0 && fs.existsSync(output)) return { ok: true }
  return { ok: false, error: result.stderr.slice(-800) }
}

/**
 * Transcode a recorded stream using the user-selected encoder (e.g. hevc_nvenc,
 * libx265, av1_nvenc, libaom-av1) so non-H.264 encoder selections produce real
 * output in that codec.
 */
export async function transcodeVideo(
  input: string,
  output: string,
  opts: {
    encoderId: string
    bitrateKbps: number
    keyframeFrames: number
    format: VideoFormat
  },
): Promise<{ ok: boolean; error?: string }> {
  if (!ffmpegAvailable()) return { ok: false, error: 'FFMPEG_NOT_FOUND' }
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-i',
    input,
    '-c:v',
    opts.encoderId,
    '-b:v',
    `${Math.max(800, opts.bitrateKbps)}k`,
    '-g',
    String(Math.max(15, opts.keyframeFrames)),
  ]
  if (opts.encoderId === 'libaom-av1') {
    args.push('-cpu-used', '6')
  }
  if (opts.format === 'webm') {
    args.push('-c:a', 'libopus', '-f', 'webm')
  } else {
    args.push('-c:a', 'copy')
    if (opts.format === 'mp4') args.push('-movflags', '+faststart')
  }
  args.push(output)

  const result = await runFfmpeg(args, 300000)
  if (result.code === 0 && fs.existsSync(output)) return { ok: true }
  return { ok: false, error: result.stderr.slice(-800) }
}

/** Convert a PNG buffer into real WebP bytes using ffmpeg's libwebp encoder. */
export function encodeWebpFromPng(pngBuffer: Buffer, quality: number): Promise<Buffer | null> {
  return new Promise((resolve) => {
    let bin: string
    try {
      bin = ffmpegPath()
    } catch {
      resolve(null)
      return
    }

    const child = spawn(
      bin,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'image2pipe',
        '-vcodec',
        'png',
        '-i',
        'pipe:0',
        '-c:v',
        'libwebp',
        '-quality',
        String(Math.min(100, Math.max(1, quality))),
        '-f',
        'webp',
        'pipe:1',
      ],
      { windowsHide: true },
    )

    const chunks: Buffer[] = []
    let settled = false
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        try {
          child.kill('SIGKILL')
        } catch {
          /* ignore */
        }
        resolve(null)
      }
    }, 15000)

    child.stdout?.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.on('error', () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(null)
    })
    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      const out = Buffer.concat(chunks)
      resolve(code === 0 && out.length > 0 ? out : null)
    })
    child.stdin?.end(pngBuffer)
  })
}

export async function ffmpegVersion(): Promise<string | null> {
  const result = await runFfmpeg(['-hide_banner', '-version'], 10000)
  const match = result.stdout.match(/ffmpeg version (\S+)/)
  return match ? match[1] : null
}
