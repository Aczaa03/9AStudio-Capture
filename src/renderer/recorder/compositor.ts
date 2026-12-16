/**
 * Frame compositor.
 *
 * Every captured frame passes through here. It draws, in order:
 *   1. the captured screen region (scaled to the output size)
 *   2. the webcam overlay (circle or rounded rect, mirrored, positioned)
 *   3. mouse highlight + click effects
 *
 * The result is one canvas frame handed to VideoEncoder. Nothing is drawn into
 * the user's real desktop — this canvas exists only inside the recorder window.
 */

import type { WebcamOptions } from '../../shared/types'
import { MouseEffectRenderer, type EffectStyle } from './mouse-effects'

export interface CompositorConfig {
  outputWidth: number
  outputHeight: number
  /** Source region inside the captured video frame, in physical pixels. */
  sourceRect: { x: number; y: number; width: number; height: number } | null
  /** Screen-space origin of the captured region, for mapping mouse coords. */
  screenOrigin: { x: number; y: number }
  /** DIP-to-physical scale of the captured display. */
  scaleFactor: number
  webcam: WebcamOptions
  mouse: EffectStyle
}

export class Compositor {
  readonly canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private config: CompositorConfig
  private mouseRenderer: MouseEffectRenderer
  private webcamVideo: HTMLVideoElement | null = null
  private webcamReady = false

  constructor(config: CompositorConfig) {
    this.config = config
    this.canvas = document.createElement('canvas')
    this.canvas.width = config.outputWidth
    this.canvas.height = config.outputHeight

    const ctx = this.canvas.getContext('2d', {
      alpha: false,
      desynchronized: true,
      willReadFrequently: false,
    })
    if (!ctx) throw new Error('ไม่สามารถสร้าง canvas สำหรับประมวลผลภาพได้')
    this.ctx = ctx
    this.ctx.imageSmoothingEnabled = true
    this.ctx.imageSmoothingQuality = 'high'

    this.mouseRenderer = new MouseEffectRenderer(config.mouse, config.outputHeight)
  }

  setWebcamVideo(video: HTMLVideoElement | null): void {
    this.webcamVideo = video
    this.webcamReady = Boolean(video && video.readyState >= 2)
  }

  markWebcamReady(): void {
    this.webcamReady = Boolean(this.webcamVideo && this.webcamVideo.readyState >= 2)
  }

  updateWebcam(options: WebcamOptions): void {
    this.config.webcam = options
  }

  updateMouse(style: EffectStyle): void {
    this.config.mouse = style
    this.mouseRenderer.setStyle(style)
  }

  pushPointer(x: number, y: number, t: number): void {
    this.mouseRenderer.pushPointer({ x, y, t })
  }

  pushClick(x: number, y: number, t: number, kind: 'left' | 'right' | 'double'): void {
    this.mouseRenderer.pushClick({ x, y, t, kind })
  }

  /** Map a screen-space point to canvas coordinates. */
  private toCanvas = (x: number, y: number): { x: number; y: number } => {
    const { sourceRect, screenOrigin, scaleFactor, outputWidth, outputHeight } = this.config
    const physicalX = (x - screenOrigin.x) * scaleFactor
    const physicalY = (y - screenOrigin.y) * scaleFactor

    if (!sourceRect) {
      // Full display or window: map into the aspect-fitted destination rect.
      const frameWidth = this.lastFrameWidth || outputWidth
      const frameHeight = this.lastFrameHeight || outputHeight
      const scale = Math.min(outputWidth / frameWidth, outputHeight / frameHeight)
      const dw = frameWidth * scale
      const dh = frameHeight * scale
      const dx = (outputWidth - dw) / 2
      const dy = (outputHeight - dh) / 2
      return {
        x: dx + (physicalX / frameWidth) * dw,
        y: dy + (physicalY / frameHeight) * dh,
      }
    }
    return {
      x: ((physicalX - sourceRect.x) / sourceRect.width) * outputWidth,
      y: ((physicalY - sourceRect.y) / sourceRect.height) * outputHeight,
    }
  }

  private lastFrameWidth = 0
  private lastFrameHeight = 0

  /** Compose one frame. `frameTimeMs` is relative to recording start. */
  compose(frame: VideoFrame, frameTimeMs: number): HTMLCanvasElement {
    const { ctx, canvas } = this
    const { outputWidth, outputHeight, sourceRect } = this.config

    this.lastFrameWidth = frame.displayWidth
    this.lastFrameHeight = frame.displayHeight

    ctx.save()
    ctx.globalAlpha = 1
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, outputWidth, outputHeight)

    // 1. Screen.
    try {
      if (sourceRect) {
        // Clamp the crop to the actual frame so a stale rect cannot throw.
        const sx = Math.max(0, Math.min(sourceRect.x, frame.displayWidth - 1))
        const sy = Math.max(0, Math.min(sourceRect.y, frame.displayHeight - 1))
        const sw = Math.max(1, Math.min(sourceRect.width, frame.displayWidth - sx))
        const sh = Math.max(1, Math.min(sourceRect.height, frame.displayHeight - sy))
        ctx.drawImage(frame, sx, sy, sw, sh, 0, 0, outputWidth, outputHeight)
      } else {
        const scale = Math.min(outputWidth / frame.displayWidth, outputHeight / frame.displayHeight)
        const dw = Math.round(frame.displayWidth * scale)
        const dh = Math.round(frame.displayHeight * scale)
        const dx = Math.round((outputWidth - dw) / 2)
        const dy = Math.round((outputHeight - dh) / 2)
        ctx.drawImage(frame, dx, dy, dw, dh)
      }
    } catch (err) {
      console.error('[compositor] drawImage failed:', err)
    }
    ctx.restore()

    // 2. Webcam overlay.
    if (this.config.webcam.enabled && this.webcamReady && this.webcamVideo) {
      this.drawWebcam()
    }

    // 3. Mouse effects.
    const mouse = this.config.mouse
    if (
      mouse.cursorVisibility !== 'show' ||
      mouse.highlight.enabled ||
      mouse.leftClick.enabled ||
      mouse.rightClick.enabled ||
      mouse.doubleClick.enabled
    ) {
      ctx.save()
      this.mouseRenderer.draw(ctx, frameTimeMs, this.toCanvas)
      ctx.restore()
    }

    return canvas
  }

  private drawWebcam(): void {
    const video = this.webcamVideo
    if (!video) return
    const { ctx, canvas } = this
    const opts = this.config.webcam
    const vw = video.videoWidth || 640
    const vh = video.videoHeight || 480
    if (!vw || !vh) return

    // Overlay width as a fraction of the frame, height follows the camera aspect.
    const overlayWidth = canvas.width * opts.scale
    const overlayHeight = overlayWidth * (vh / vw)
    const margin = opts.margin * (canvas.height / 1080)

    let cx: number
    let cy: number
    if (opts.corner === 'custom') {
      cx = opts.customX * canvas.width
      cy = opts.customY * canvas.height
    } else {
      const left = opts.corner === 'top-left' || opts.corner === 'bottom-left'
      const top = opts.corner === 'top-left' || opts.corner === 'top-right'
      const halfW = overlayWidth / 2
      const halfH = overlayHeight / 2
      cx = left ? margin + halfW : canvas.width - margin - halfW
      cy = top ? margin + halfH : canvas.height - margin - halfH
    }

    const x = cx - overlayWidth / 2
    const y = cy - overlayHeight / 2

    ctx.save()
    ctx.globalAlpha = Math.max(0, Math.min(1, opts.opacity))

    // Soft drop shadow so the overlay reads against any background.
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)'
    ctx.shadowBlur = 24 * (canvas.height / 1080)
    ctx.shadowOffsetY = 6 * (canvas.height / 1080)

    ctx.beginPath()
    if (opts.shape === 'circle') {
      const radius = Math.min(overlayWidth, overlayHeight) / 2
      ctx.arc(cx, cy, radius, 0, Math.PI * 2)
    } else {
      const radius = Math.min(overlayWidth, overlayHeight) * 0.16
      roundRect(ctx, x, y, overlayWidth, overlayHeight, radius)
    }
    ctx.closePath()
    ctx.fillStyle = '#0b0c0f'
    ctx.fill()

    // Clip to the shape, then draw the camera feed.
    ctx.shadowColor = 'transparent'
    ctx.shadowBlur = 0
    ctx.shadowOffsetY = 0
    ctx.clip()

    if (opts.shape === 'circle') {
      // Cover-fit the camera into the circle.
      const diameter = Math.min(overlayWidth, overlayHeight)
      const scale = Math.max(diameter / vw, diameter / vh)
      const dw = vw * scale
      const dh = vh * scale
      const dx = cx - dw / 2
      const dy = cy - dh / 2
      this.drawMirrored(video, dx, dy, dw, dh, opts.mirror)
    } else {
      const scale = Math.max(overlayWidth / vw, overlayHeight / vh)
      const dw = vw * scale
      const dh = vh * scale
      const dx = x + (overlayWidth - dw) / 2
      const dy = y + (overlayHeight - dh) / 2
      this.drawMirrored(video, dx, dy, dw, dh, opts.mirror)
    }

    ctx.restore()

    // Accent ring for the circular style.
    if (opts.shape === 'circle') {
      ctx.save()
      ctx.beginPath()
      const radius = Math.min(overlayWidth, overlayHeight) / 2
      ctx.arc(cx, cy, radius - 1, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(139, 92, 246, 0.85)'
      ctx.lineWidth = Math.max(2, 3 * (canvas.height / 1080))
      ctx.stroke()
      ctx.restore()
    }
  }

  private drawMirrored(
    video: HTMLVideoElement,
    x: number,
    y: number,
    width: number,
    height: number,
    mirror: boolean,
  ): void {
    const { ctx } = this
    if (!mirror) {
      ctx.drawImage(video, x, y, width, height)
      return
    }
    ctx.save()
    ctx.translate(x + width, y)
    ctx.scale(-1, 1)
    ctx.drawImage(video, 0, 0, width, height)
    ctx.restore()
  }

  reset(): void {
    this.mouseRenderer.clear()
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2)
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + width - r, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + r)
  ctx.lineTo(x + width, y + height - r)
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height)
  ctx.lineTo(x + r, y + height)
  ctx.quadraticCurveTo(x, y + height, x, y + height - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
}
