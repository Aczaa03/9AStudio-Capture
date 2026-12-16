/**
 * Mouse effect renderer.
 *
 * Draws the cursor highlight and click effects onto a canvas that is
 * composited over the captured frame. Effects are driven by real OS-level
 * events forwarded from the main process, so they stay in sync with the
 * frame timeline rather than with DOM events.
 */

export interface PointerSample {
  x: number
  y: number
  t: number
}

export interface ClickBurst {
  x: number
  y: number
  t: number
  kind: 'left' | 'right' | 'double'
}

export interface EffectStyle {
  cursorVisibility: 'show' | 'hide' | 'highlight'
  highlight: { enabled: boolean; size: number; color: string; opacity: number }
  leftClick: { enabled: boolean; style: string; color: string; size: number; durationMs: number }
  rightClick: { enabled: boolean; style: string; color: string; size: number; durationMs: number }
  doubleClick: { enabled: boolean; style: string; color: string; size: number; durationMs: number }
}

const MAX_BURSTS = 24

export class MouseEffectRenderer {
  private samples: PointerSample[] = []
  private bursts: ClickBurst[] = []
  private style: EffectStyle
  /** Scale factor from the 1080p reference to the actual output height. */
  private scale: number

  constructor(style: EffectStyle, outputHeight: number) {
    this.style = style
    this.scale = Math.max(0.35, outputHeight / 1080)
  }

  setStyle(style: EffectStyle): void {
    this.style = style
  }

  pushPointer(sample: PointerSample): void {
    this.samples.push(sample)
    // Keep a short history — we only need the sample nearest a frame time.
    if (this.samples.length > 240) {
      this.samples.splice(0, this.samples.length - 240)
    }
  }

  pushClick(burst: ClickBurst): void {
    this.bursts.push(burst)
    if (this.bursts.length > MAX_BURSTS) {
      this.bursts.splice(0, this.bursts.length - MAX_BURSTS)
    }
  }

  clear(): void {
    this.samples = []
    this.bursts = []
  }

  /** Nearest recorded pointer position to a given timestamp. */
  private pointerAt(t: number): PointerSample | null {
    if (!this.samples.length) return null
    let best = this.samples[0]
    let bestDelta = Math.abs(best.t - t)
    for (let i = this.samples.length - 1; i >= 0; i--) {
      const delta = Math.abs(this.samples[i].t - t)
      if (delta < bestDelta) {
        best = this.samples[i]
        bestDelta = delta
      }
      if (this.samples[i].t < t - 400) break
    }
    // Ignore stale pointers so the highlight does not linger after the mouse stops.
    return bestDelta > 900 ? null : best
  }

  private styleFor(kind: ClickBurst['kind']) {
    if (kind === 'left') return this.style.leftClick
    if (kind === 'right') return this.style.rightClick
    return this.style.doubleClick
  }

  /**
   * Draw all active effects for a frame timestamp.
   * `toCanvas` maps screen coordinates into canvas coordinates.
   */
  draw(
    ctx: CanvasRenderingContext2D,
    frameTimeMs: number,
    toCanvas: (x: number, y: number) => { x: number; y: number },
  ): void {
    const pointer = this.pointerAt(frameTimeMs)

    // Cursor highlight ring.
    if (
      pointer &&
      this.style.cursorVisibility === 'highlight' &&
      this.style.highlight.enabled
    ) {
      const p = toCanvas(pointer.x, pointer.y)
      const radius = this.style.highlight.size * this.scale
      const gradient = ctx.createRadialGradient(p.x, p.y, radius * 0.15, p.x, p.y, radius)
      gradient.addColorStop(0, hexToRgba(this.style.highlight.color, 0.05))
      gradient.addColorStop(0.72, hexToRgba(this.style.highlight.color, this.style.highlight.opacity * 0.5))
      gradient.addColorStop(1, hexToRgba(this.style.highlight.color, 0))

      ctx.save()
      ctx.beginPath()
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2)
      ctx.fillStyle = gradient
      ctx.fill()

      ctx.beginPath()
      ctx.arc(p.x, p.y, radius * 0.92, 0, Math.PI * 2)
      ctx.strokeStyle = hexToRgba(this.style.highlight.color, this.style.highlight.opacity)
      ctx.lineWidth = Math.max(1.5, 2.4 * this.scale)
      ctx.stroke()
      ctx.restore()
    }

    // Click bursts.
    for (const burst of this.bursts) {
      const style = this.styleFor(burst.kind)
      if (!style.enabled) continue

      const age = frameTimeMs - burst.t
      if (age < 0 || age > style.durationMs) continue

      const progress = age / style.durationMs
      const p = toCanvas(burst.x, burst.y)
      const maxRadius = style.size * this.scale

      ctx.save()
      if (style.style === 'flash') {
        const alpha = (1 - progress) * 0.55
        const radius = maxRadius * (0.35 + progress * 0.65)
        const gradient = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius)
        gradient.addColorStop(0, hexToRgba(style.color, alpha))
        gradient.addColorStop(1, hexToRgba(style.color, 0))
        ctx.beginPath()
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2)
        ctx.fillStyle = gradient
        ctx.fill()
      } else if (style.style === 'pulse') {
        // Three staggered rings for a heartbeat feel.
        for (let ring = 0; ring < 3; ring++) {
          const ringProgress = Math.min(1, Math.max(0, progress - ring * 0.16))
          if (ringProgress <= 0) continue
          const radius = maxRadius * ringProgress
          const alpha = (1 - ringProgress) * 0.75
          ctx.beginPath()
          ctx.arc(p.x, p.y, radius, 0, Math.PI * 2)
          ctx.strokeStyle = hexToRgba(style.color, alpha)
          ctx.lineWidth = Math.max(1.5, 4 * this.scale * (1 - ringProgress * 0.6))
          ctx.stroke()
        }
      } else {
        // ripple: expanding ring plus a soft core.
        const eased = 1 - Math.pow(1 - progress, 2.2)
        const radius = maxRadius * eased
        const alpha = (1 - progress) * 0.85

        ctx.beginPath()
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2)
        ctx.strokeStyle = hexToRgba(style.color, alpha)
        ctx.lineWidth = Math.max(2, 5 * this.scale * (1 - progress * 0.5))
        ctx.stroke()

        const coreRadius = maxRadius * 0.32 * (1 - progress)
        if (coreRadius > 0.5) {
          const gradient = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, coreRadius)
          gradient.addColorStop(0, hexToRgba(style.color, alpha * 0.8))
          gradient.addColorStop(1, hexToRgba(style.color, 0))
          ctx.beginPath()
          ctx.arc(p.x, p.y, coreRadius, 0, Math.PI * 2)
          ctx.fillStyle = gradient
          ctx.fill()
        }
      }
      ctx.restore()
    }

    // Drop bursts that can no longer be visible.
    const longest = Math.max(
      this.style.leftClick.durationMs,
      this.style.rightClick.durationMs,
      this.style.doubleClick.durationMs,
    )
    if (this.bursts.length && frameTimeMs - this.bursts[0].t > longest + 500) {
      this.bursts = this.bursts.filter((b) => frameTimeMs - b.t <= longest + 500)
    }
  }
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '')
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean
  const r = parseInt(full.slice(0, 2), 16) || 0
  const g = parseInt(full.slice(2, 4), 16) || 0
  const b = parseInt(full.slice(4, 6), 16) || 0
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`
}
