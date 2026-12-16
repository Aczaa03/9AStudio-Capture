import { desktopCapturer, clipboard, nativeImage, ClipboardItem, BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { ImageFormat, ScreenshotRequest, ScreenshotResult } from '../shared/types'
import { settings } from './settings'
import { ensureDir } from './paths'
import { buildFilename, uniquePath } from './media-utils'
import { getDisplay, listDisplays } from './capture-sources'
import { library } from './library'
import { encodeWebpFromPng } from './encoders'

/**
 * Screenshot capture.
 *
 * desktopCapturer thumbnails are capped by the requested size, so the capture is
 * requested at the display's full physical resolution and cropped afterwards.
 * Cropping happens on the NativeImage, which keeps it lossless.
 */

interface CaptureOutcome {
  image: Electron.NativeImage | null
  error: string | null
}

async function captureFullDisplay(displayId: number): Promise<CaptureOutcome> {
  const displays = listDisplays()
  const display = displays.find((d) => d.id === displayId) ?? displays[0]
  if (!display) return { image: null, error: 'ไม่พบจอภาพ' }

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: {
      width: display.physicalSize.width,
      height: display.physicalSize.height,
    },
  })

  const source =
    sources.find((s) => Number(s.id.split(':')[1]) === display.id) ?? sources[0]

  if (!source || source.thumbnail.isEmpty()) {
    return { image: null, error: 'ไม่สามารถจับภาพหน้าจอได้' }
  }

  return { image: source.thumbnail, error: null }
}

async function captureWindow(sourceId: string): Promise<CaptureOutcome> {
  const sources = await desktopCapturer.getSources({
    types: ['window'],
    thumbnailSize: { width: 3840, height: 2160 },
    fetchWindowIcons: false,
  })
  const source = sources.find((s) => s.id === sourceId)
  if (!source || source.thumbnail.isEmpty()) {
    return { image: null, error: 'หน้าต่างที่เลือกถูกปิดหรือไม่สามารถจับภาพได้' }
  }
  return { image: source.thumbnail, error: null }
}

/** Crop a full-display capture down to the requested DIP area. */
function cropToArea(
  image: Electron.NativeImage,
  area: { x: number; y: number; width: number; height: number },
  display: { bounds: { x: number; y: number }; scaleFactor: number },
): Electron.NativeImage {
  const s = display.scaleFactor
  const cropRect = {
    x: Math.max(0, Math.round((area.x - display.bounds.x) * s)),
    y: Math.max(0, Math.round((area.y - display.bounds.y) * s)),
    width: Math.round(area.width * s),
    height: Math.round(area.height * s),
  }

  const size = image.getSize()
  const width = Math.min(cropRect.width, size.width - cropRect.x)
  const height = Math.min(cropRect.height, size.height - cropRect.y)

  if (width <= 0 || height <= 0) return image
  return image.crop({ x: cropRect.x, y: cropRect.y, width, height })
}

async function encode(image: Electron.NativeImage, format: ImageFormat, quality: number): Promise<Buffer> {
  if (format === 'jpg') return image.toJPEG(Math.min(100, Math.max(1, quality)))
  const png = image.toPNG()
  if (format === 'webp') {
    const webp = await encodeWebpFromPng(png, quality)
    if (webp) return webp
  }
  return png
}

export async function captureScreenshot(
  request: ScreenshotRequest,
): Promise<ScreenshotResult> {
  const stored = settings.get()
  const format = request.format ?? stored.screenshot.format
  const quality = request.quality ?? stored.screenshot.quality

  try {
    let outcome: CaptureOutcome

    if (request.mode === 'window') {
      if (!request.windowSourceId) {
        return fail('ยังไม่ได้เลือกหน้าต่าง')
      }
      outcome = await captureWindow(request.windowSourceId)
    } else {
      const display = getDisplay(request.displayId)
      if (!display) return fail('ไม่พบจอภาพที่เลือก')
      outcome = await captureFullDisplay(display.id)

      if (outcome.image && request.mode === 'area' && request.area) {
        outcome.image = cropToArea(outcome.image, request.area, display)
      }
    }

    if (!outcome.image) return fail(outcome.error ?? 'จับภาพไม่สำเร็จ')

    const size = outcome.image.getSize()
    const dataUrl = outcome.image.toDataURL()

    // Clipboard copy is explicit and immediate.
    if (request.copyToClipboard ?? stored.screenshot.copyToClipboard) {
      await writeImageToClipboard(outcome.image)
    }

    let savedPath: string | null = null
    const shouldSave = request.autoSave ?? stored.screenshot.autoSave

    if (request.savePath) {
      ensureDir(path.dirname(request.savePath))
      const buffer = await encode(outcome.image, format, quality)
      fs.writeFileSync(request.savePath, buffer)
      savedPath = request.savePath
    } else if (shouldSave) {
      const dir = settings.outputDir()
      ensureDir(dir)
      const filename = buildFilename(stored.storage.imageNaming, 'screenshot', format)
      const target = uniquePath(dir, filename)
      const buffer = await encode(outcome.image, format, quality)
      fs.writeFileSync(target, buffer)
      savedPath = target
    }

    if (savedPath) {
      registerImage(savedPath, size.width, size.height, outcome.image)
    }

    return {
      ok: true,
      dataUrl,
      width: size.width,
      height: size.height,
      savedPath,
      error: null,
    }
  } catch (err) {
    console.error('[screenshot] capture failed:', err)
    return fail(err instanceof Error ? err.message : String(err))
  }
}

function fail(error: string): ScreenshotResult {
  return { ok: false, dataUrl: null, width: 0, height: 0, savedPath: null, error }
}

function registerImage(
  filePath: string,
  width: number,
  height: number,
  image: Electron.NativeImage,
): void {
  try {
    const stat = fs.statSync(filePath)
    const thumb = image.resize({ width: 480, quality: 'good' })
    library.upsert({
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      kind: 'image',
      path: filePath,
      filename: path.basename(filePath),
      sizeBytes: stat.size,
      createdAt: Date.now(),
      durationMs: null,
      width,
      height,
      fps: null,
      format: path.extname(filePath).replace('.', ''),
      thumbnail: thumb.toDataURL(),
      tags: [],
    })
  } catch (err) {
    console.error('[screenshot] library registration failed:', err)
  }
}

/** Save an edited image coming back from the annotation editor. */
export async function saveEditedImage(
  dataUrl: string,
  format: ImageFormat,
  quality: number,
  targetPath: string | null,
): Promise<{ ok: boolean; path: string | null; error: string | null }> {
  try {
    const image = nativeImage.createFromDataURL(dataUrl)
    if (image.isEmpty()) return { ok: false, path: null, error: 'ภาพที่แก้ไขไม่ถูกต้อง' }

    let destination = targetPath
    if (!destination) {
      const stored = settings.get()
      const dir = settings.outputDir()
      ensureDir(dir)
      const filename = buildFilename(stored.storage.imageNaming, 'screenshot', format)
      destination = uniquePath(dir, filename)
    } else {
      ensureDir(path.dirname(destination))
    }

    const buffer = await encode(image, format, quality)
    fs.writeFileSync(destination, buffer)

    const size = image.getSize()
    registerImage(destination, size.width, size.height, image)

    return { ok: true, path: destination, error: null }
  } catch (err) {
    return {
      ok: false,
      path: null,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

/**
 * Write a NativeImage to the system clipboard.
 * Electron 45 exposes the W3C-style async clipboard, so the image is wrapped in
 * a ClipboardItem backed by a PNG Blob.
 */
export async function writeImageToClipboard(image: Electron.NativeImage): Promise<boolean> {
  try {
    if (image.isEmpty()) return false
    const png = image.toPNG()
    const blob = new Blob([new Uint8Array(png)], { type: 'image/png' })
    await clipboard.write([new ClipboardItem({ 'image/png': blob })])
    return true
  } catch (err) {
    console.error('[screenshot] clipboard write failed:', err)
    return false
  }
}

/** Copy an arbitrary data URL to the clipboard. */
export async function copyImageToClipboard(dataUrl: string): Promise<boolean> {
  try {
    const image = nativeImage.createFromDataURL(dataUrl)
    if (image.isEmpty()) return false
    return await writeImageToClipboard(image)
  } catch {
    return false
  }
}

export function windowForPreview(): BrowserWindow | null {
  return BrowserWindow.getAllWindows()[0] ?? null
}
