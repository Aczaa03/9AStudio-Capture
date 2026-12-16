/**
 * Generates build/icon.ico from scratch (no external assets needed).
 * Draws the 9AStudio mark: a filled core inside a ring, on a deep-black tile.
 *
 * Run with: node scripts/make-icon.mjs
 */

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const OUT_DIR = path.join(process.cwd(), 'build')
fs.mkdirSync(OUT_DIR, { recursive: true })

const SIZES = [16, 24, 32, 48, 64, 128, 256]

/** Render one square RGBA bitmap of the logo at the given size. */
function renderIcon(size) {
  const pixels = Buffer.alloc(size * size * 4)
  const cx = size / 2
  const cy = size / 2
  const radius = size * 0.5

  // Accent colour #8B5CF6
  const accent = [0x8b, 0x5c, 0xf6]
  const white = [0xf5, 0xf5, 0xf5]
  const bg = [0x0d, 0x0f, 0x13]

  const ringOuter = radius * 0.86
  const ringInner = radius * 0.66
  const coreRadius = radius * 0.30
  const cornerRadius = size * 0.22

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      const dx = x - cx + 0.5
      const dy = y - cy + 0.5
      const dist = Math.sqrt(dx * dx + dy * dy)

      // Rounded-square tile mask.
      const insideTile = insideRoundedRect(x, y, size, cornerRadius)
      if (!insideTile) {
        pixels[i + 3] = 0
        continue
      }

      let colour = bg
      let alpha = 255

      if (dist <= coreRadius) {
        colour = white
      } else if (dist >= ringInner && dist <= ringOuter) {
        colour = accent
      } else if (dist > ringOuter) {
        // Subtle vignette toward the tile edge.
        const t = Math.min(1, (dist - ringOuter) / (radius - ringOuter))
        colour = [
          Math.round(bg[0] + (accent[0] - bg[0]) * 0.06 * (1 - t)),
          Math.round(bg[1] + (accent[1] - bg[1]) * 0.06 * (1 - t)),
          Math.round(bg[2] + (accent[2] - bg[2]) * 0.06 * (1 - t)),
        ]
      }

      // Anti-alias the ring and core edges.
      const edge = 1.1
      if (Math.abs(dist - coreRadius) < edge) {
        alpha = Math.round(255 * (1 - Math.abs(dist - coreRadius) / edge))
        colour = white
      } else if (Math.abs(dist - ringInner) < edge || Math.abs(dist - ringOuter) < edge) {
        alpha = Math.round(255 * (1 - Math.min(
          Math.abs(dist - ringInner),
          Math.abs(dist - ringOuter),
        ) / edge))
        colour = accent
      }

      pixels[i] = colour[0]
      pixels[i + 1] = colour[1]
      pixels[i + 2] = colour[2]
      pixels[i + 3] = alpha
    }
  }

  return pixels
}

function insideRoundedRect(x, y, size, r) {
  const inset = 0.5
  const minX = inset
  const minY = inset
  const maxX = size - inset
  const maxY = size - inset

  if (x < minX || x > maxX || y < minY || y > maxY) return false

  const corners = [
    [minX + r, minY + r],
    [maxX - r, minY + r],
    [minX + r, maxY - r],
    [maxX - r, maxY - r],
  ]

  const nearLeft = x < minX + r
  const nearRight = x > maxX - r
  const nearTop = y < minY + r
  const nearBottom = y > maxY - r

  if ((nearLeft || nearRight) && (nearTop || nearBottom)) {
    const [ccx, ccy] = corners[(nearTop ? 0 : 2) + (nearLeft ? 0 : 1)]
    const d = Math.sqrt((x - ccx) ** 2 + (y - ccy) ** 2)
    return d <= r
  }
  return true
}

/** Encode RGBA pixels as a PNG (single IDAT, filter type 0). */
function encodePng(size, pixels) {
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0 // filter: none
    pixels.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }

  const idat = zlib.deflateSync(raw, { level: 9 })

  const chunks = []
  chunks.push(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // colour type RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  chunks.push(pngChunk('IHDR', ihdr))
  chunks.push(pngChunk('IDAT', idat))
  chunks.push(pngChunk('IEND', Buffer.alloc(0)))

  return Buffer.concat(chunks)
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])) >>> 0, 0)
  return Buffer.concat([length, typeBuf, data, crcBuf])
}

let crcTable = null
function crc32(buf) {
  if (!crcTable) {
    crcTable = new Int32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      }
      crcTable[n] = c
    }
  }
  let crc = -1
  for (let i = 0; i < buf.length; i++) {
    crc = (crc ^ buf[i]) & 0xff
    crc = (crc >>> 8) ^ crcTable[crc]
  }
  return (crc ^ -1) >>> 0
}

/* --------------------------------------------------------------- ICO writer */

function buildIco(entries) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(entries.length, 4)

  const directory = Buffer.alloc(16 * entries.length)
  let offset = 6 + 16 * entries.length
  const blobs = []

  entries.forEach((entry, index) => {
    const base = index * 16
    directory[base] = entry.size >= 256 ? 0 : entry.size
    directory[base + 1] = entry.size >= 256 ? 0 : entry.size
    directory[base + 2] = 0 // palette
    directory[base + 3] = 0
    directory.writeUInt16LE(1, base + 4) // colour planes
    directory.writeUInt16LE(32, base + 6) // bits per pixel
    directory.writeUInt32LE(entry.png.length, base + 8)
    directory.writeUInt32LE(offset, base + 12)
    offset += entry.png.length
    blobs.push(entry.png)
  })

  return Buffer.concat([header, directory, ...blobs])
}

/* -------------------------------------------------------------------- build */

const entries = SIZES.map((size) => ({ size, png: encodePng(size, renderIcon(size)) }))
const ico = buildIco(entries)
fs.writeFileSync(path.join(OUT_DIR, 'icon.ico'), ico)

// Also emit a 512px PNG for documentation / store listings.
fs.writeFileSync(path.join(OUT_DIR, 'icon.png'), encodePng(512, renderIcon(512)))

console.log(`[make-icon] wrote build/icon.ico (${SIZES.join(', ')} px, ${(ico.length / 1024).toFixed(1)} KB)`)
console.log('[make-icon] wrote build/icon.png (512 px)')
