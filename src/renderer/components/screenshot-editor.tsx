import { useEffect, useRef, useState, useCallback } from 'react'
import {
  ArrowUpRight,
  Minus,
  Square,
  Circle,
  Type,
  Highlighter,
  Droplet,
  Grid3x3,
  Undo2,
  Redo2,
  Crop,
  Copy,
  Save,
  X,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Trash2,
  Move,
  Check,
  Scaling,
  FolderDown,
  Lock,
  Unlock,
} from 'lucide-react'
import type { ImageFormat } from '../../shared/types'
import { cn } from '../lib/format'
import { Button } from './ui'

/**
 * Annotation editor.
 *
 * Objects are stored as a scene graph and re-rendered onto a canvas at export
 * time, so blur and pixelate are applied to the real pixels underneath rather
 * than faked with an overlay. The original image is never mutated until the
 * user explicitly saves.
 */

export type ToolId =
  | 'select'
  | 'crop'
  | 'resize'
  | 'arrow'
  | 'line'
  | 'rect'
  | 'ellipse'
  | 'text'
  | 'highlight'
  | 'blur'
  | 'pixelate'

interface BaseObject {
  id: string
  tool: ToolId
  color: string
  strokeWidth: number
  opacity: number
}

interface ShapeObject extends BaseObject {
  kind: 'shape'
  x1: number
  y1: number
  x2: number
  y2: number
}

interface TextObject extends BaseObject {
  kind: 'text'
  x: number
  y: number
  text: string
  fontSize: number
  fontFamily: string
}

interface RegionObject extends BaseObject {
  kind: 'region'
  x: number
  y: number
  width: number
  height: number
  /** Blur radius or pixel block size. */
  strength: number
}

type SceneObject = ShapeObject | TextObject | RegionObject

export interface EditorResult {
  dataUrl: string
  width: number
  height: number
  format: ImageFormat
}

interface HistorySnapshot {
  imageSrc: string
  objects: SceneObject[]
}

const COLORS = ['#FF4545', '#F59E0B', '#22C55E', '#3B82F6', '#8B5CF6', '#EC4899', '#FFFFFF', '#000000']
const FONTS = ['Noto Sans Thai', 'Segoe UI', 'Inter', 'Tahoma', 'Consolas']

const TOOLS: Array<{ id: ToolId; label: string; icon: typeof Square }> = [
  { id: 'select', label: 'เลือก/ย้าย', icon: Move },
  { id: 'crop', label: 'ครอป', icon: Crop },
  { id: 'resize', label: 'ปรับขนาด', icon: Scaling },
  { id: 'arrow', label: 'ลูกศร', icon: ArrowUpRight },
  { id: 'line', label: 'เส้น', icon: Minus },
  { id: 'rect', label: 'สี่เหลี่ยม', icon: Square },
  { id: 'ellipse', label: 'วงกลม', icon: Circle },
  { id: 'text', label: 'ข้อความ', icon: Type },
  { id: 'highlight', label: 'ไฮไลต์', icon: Highlighter },
  { id: 'blur', label: 'เบลอ', icon: Droplet },
  { id: 'pixelate', label: 'พิกเซล', icon: Grid3x3 },
]

export function ScreenshotEditor({
  imageDataUrl,
  defaultFormat = 'png',
  onClose,
  onSave,
  onSaveAs,
  onCopy,
}: {
  imageDataUrl: string
  defaultFormat?: ImageFormat
  onClose: () => void
  onSave: (result: EditorResult) => Promise<void>
  onSaveAs?: (result: EditorResult) => Promise<void>
  onCopy: (result: EditorResult) => Promise<void>
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const sourceRef = useRef<HTMLImageElement | null>(null)
  const textAreaRef = useRef<HTMLTextAreaElement>(null)

  const [currentImageSrc, setCurrentImageSrc] = useState(imageDataUrl)
  const [exportFormat, setExportFormat] = useState<ImageFormat>(defaultFormat)
  const [tool, setTool] = useState<ToolId>('arrow')
  const [color, setColor] = useState('#FF4545')
  const [strokeWidth, setStrokeWidth] = useState(3)
  const [opacity, setOpacity] = useState(1)
  const [fontSize, setFontSize] = useState(20)
  const [fontFamily, setFontFamily] = useState('Noto Sans Thai')
  const [strength, setStrength] = useState(14)

  const [objects, setObjects] = useState<SceneObject[]>([])
  const [history, setHistory] = useState<HistorySnapshot[]>([])
  const [redoHistory, setRedoHistory] = useState<HistorySnapshot[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [fitZoom, setFitZoom] = useState(1)
  const [cropRect, setCropRect] = useState<{ x: number; y: number; width: number; height: number } | null>(
    null,
  )
  const [resizeModal, setResizeModal] = useState<{
    width: number
    height: number
    lockAspect: boolean
    aspect: number
  } | null>(null)
  const [saving, setSaving] = useState(false)
  const [ready, setReady] = useState(false)

  const [drag, setDrag] = useState<{
    mode: 'draw' | 'move' | 'resize' | 'crop'
    startX: number
    startY: number
    origin?: SceneObject
  } | null>(null)

  const [textInput, setTextInput] = useState<{
    x: number
    y: number
    value: string
    openedAt: number
  } | null>(null)

  useEffect(() => {
    if (!textInput) return
    const raf = requestAnimationFrame(() => {
      textAreaRef.current?.focus()
    })
    return () => cancelAnimationFrame(raf)
  }, [textInput?.openedAt])

  /* ------------------------------------------------------------- load image */

  useEffect(() => {
    setCurrentImageSrc(imageDataUrl)
    setObjects([])
    setHistory([])
    setRedoHistory([])
  }, [imageDataUrl])

  useEffect(() => {
    const image = new Image()
    image.onload = () => {
      sourceRef.current = image
      setReady(true)
      // Fit the image into the available area.
      const container = containerRef.current
      if (container) {
        const available = container.getBoundingClientRect()
        const scale = Math.min(
          (available.width - 64) / image.naturalWidth,
          (available.height - 64) / image.naturalHeight,
          1,
        )
        setFitZoom(scale)
        setZoom(scale)
      }
    }
    image.src = currentImageSrc
  }, [currentImageSrc])

  /* ---------------------------------------------------------------- render */

  const renderScene = useCallback(
    (target?: CanvasRenderingContext2D, forExport = false) => {
      const image = sourceRef.current
      const canvas = canvasRef.current
      if (!image || !canvas) return

      const ctx = target ?? canvas.getContext('2d')
      if (!ctx) return

      const width = image.naturalWidth
      const height = image.naturalHeight

      if (!target) {
        canvas.width = width
        canvas.height = height
      }

      ctx.clearRect(0, 0, width, height)
      ctx.drawImage(image, 0, 0, width, height)

      for (const object of objects) {
        ctx.save()
        ctx.globalAlpha = object.opacity

        if (object.kind === 'shape') {
          ctx.strokeStyle = object.color
          ctx.fillStyle = object.color
          ctx.lineWidth = object.strokeWidth
          ctx.lineCap = 'round'
          ctx.lineJoin = 'round'

          if (object.tool === 'arrow') {
            drawArrow(ctx, object.x1, object.y1, object.x2, object.y2, object.strokeWidth)
          } else if (object.tool === 'line') {
            ctx.beginPath()
            ctx.moveTo(object.x1, object.y1)
            ctx.lineTo(object.x2, object.y2)
            ctx.stroke()
          } else if (object.tool === 'rect') {
            const x = Math.min(object.x1, object.x2)
            const y = Math.min(object.y1, object.y2)
            const w = Math.abs(object.x2 - object.x1)
            const h = Math.abs(object.y2 - object.y1)
            ctx.strokeRect(x, y, w, h)
          } else if (object.tool === 'ellipse') {
            const cx = (object.x1 + object.x2) / 2
            const cy = (object.y1 + object.y2) / 2
            const rx = Math.abs(object.x2 - object.x1) / 2
            const ry = Math.abs(object.y2 - object.y1) / 2
            ctx.beginPath()
            ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
            ctx.stroke()
          } else if (object.tool === 'highlight') {
            ctx.globalAlpha = object.opacity * 0.38
            ctx.lineWidth = object.strokeWidth * 4
            ctx.lineCap = 'square'
            ctx.beginPath()
            ctx.moveTo(object.x1, object.y1)
            ctx.lineTo(object.x2, object.y2)
            ctx.stroke()
          }
        } else if (object.kind === 'text') {
          ctx.fillStyle = object.color
          ctx.font = `600 ${object.fontSize}px "${object.fontFamily}", sans-serif`
          ctx.textBaseline = 'top'
          const lines = object.text.split('\n')
          lines.forEach((line, index) => {
            ctx.fillText(line, object.x, object.y + index * object.fontSize * 1.3)
          })
        } else if (object.kind === 'region') {
          // Real pixel processing: read the region from the source and re-draw it
          // with a clipped canvas filter or a downscale/upscale pass.
          const rx = Math.max(0, Math.min(width - 1, object.x))
          const ry = Math.max(0, Math.min(height - 1, object.y))
          const rw = Math.max(1, Math.min(width - rx, object.width))
          const rh = Math.max(1, Math.min(height - ry, object.height))

          if (object.tool === 'blur') {
            ctx.beginPath()
            ctx.rect(rx, ry, rw, rh)
            ctx.clip()
            ctx.filter = `blur(${object.strength}px)`
            ctx.drawImage(image, rx, ry, rw, rh, rx, ry, rw, rh)
            ctx.filter = 'none'
          } else {
            const blockSize = Math.max(2, Math.round(object.strength / 2))
            const tiny = document.createElement('canvas')
            tiny.width = Math.max(1, Math.round(rw / blockSize))
            tiny.height = Math.max(1, Math.round(rh / blockSize))
            const tinyCtx = tiny.getContext('2d')
            if (tinyCtx) {
              tinyCtx.imageSmoothingEnabled = false
              tinyCtx.drawImage(image, rx, ry, rw, rh, 0, 0, tiny.width, tiny.height)
              ctx.imageSmoothingEnabled = false
              ctx.drawImage(tiny, 0, 0, tiny.width, tiny.height, rx, ry, rw, rh)
              ctx.imageSmoothingEnabled = true
            }
          }
        }
        ctx.restore()
      }

      // Selection outline is editor chrome only, never exported.
      if (!forExport && selectedId) {
        const selected = objects.find((o) => o.id === selectedId)
        if (selected) {
          ctx.save()
          ctx.strokeStyle = '#8B5CF6'
          ctx.lineWidth = 1.5 / zoom
          ctx.setLineDash([6 / zoom, 4 / zoom])
          const box = boundsOf(selected)
          ctx.strokeRect(box.x, box.y, box.width, box.height)
          ctx.restore()
        }
      }

      // Crop preview.
      if (!forExport && cropRect) {
        ctx.save()
        ctx.fillStyle = 'rgba(6, 7, 10, 0.6)'
        const w = image.naturalWidth
        const h = image.naturalHeight
        ctx.fillRect(0, 0, w, cropRect.y)
        ctx.fillRect(0, cropRect.y + cropRect.height, w, h - cropRect.y - cropRect.height)
        ctx.fillRect(0, cropRect.y, cropRect.x, cropRect.height)
        ctx.fillRect(
          cropRect.x + cropRect.width,
          cropRect.y,
          w - cropRect.x - cropRect.width,
          cropRect.height,
        )
        ctx.strokeStyle = '#8B5CF6'
        ctx.lineWidth = 2 / zoom
        ctx.strokeRect(cropRect.x, cropRect.y, cropRect.width, cropRect.height)
        ctx.restore()
      }
    },
    [objects, selectedId, cropRect, zoom],
  )

  useEffect(() => {
    if (ready) renderScene()
  }, [ready, renderScene])

  /* -------------------------------------------------------------- pointers */

  const toImageCoords = (event: React.PointerEvent | React.MouseEvent) => {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    }
  }

  const pushHistory = useCallback(
    (nextImageSrc = currentImageSrc, nextObjects = objects) => {
      setHistory((prev) => [...prev.slice(-39), { imageSrc: nextImageSrc, objects: nextObjects }])
      setRedoHistory([])
    },
    [currentImageSrc, objects],
  )

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!ready) return
    const { x, y } = toImageCoords(event)

    if (tool === 'select') {
      const hit = [...objects].reverse().find((object) => hitTest(object, x, y))
      setSelectedId(hit?.id ?? null)
      if (hit) {
        pushHistory(currentImageSrc, objects)
        setDrag({ mode: 'move', startX: x, startY: y, origin: { ...hit } })
        event.currentTarget.setPointerCapture(event.pointerId)
      }
      return
    }

    if (tool === 'text') {
      event.preventDefault()
      if (textInput) {
        if (textInput.value.trim()) {
          pushHistory(currentImageSrc, objects)
          const committed: TextObject = {
            id: `obj-${Date.now()}`,
            kind: 'text',
            tool: 'text',
            color,
            strokeWidth,
            opacity,
            x: textInput.x,
            y: textInput.y,
            text: textInput.value,
            fontSize,
            fontFamily,
          }
          setObjects((prev) => [...prev, committed])
        }
        setTextInput(null)
        return
      }
      setTextInput({ x, y, value: '', openedAt: Date.now() })
      return
    }

    if (tool === 'crop') {
      setCropRect({ x, y, width: 0, height: 0 })
      setDrag({ mode: 'crop', startX: x, startY: y })
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }

    if (tool === 'blur' || tool === 'pixelate') {
      setDrag({ mode: 'draw', startX: x, startY: y })
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }

    setDrag({ mode: 'draw', startX: x, startY: y })
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drag) return
    const { x, y } = toImageCoords(event)

    if (drag.mode === 'crop') {
      setCropRect({
        x: Math.min(drag.startX, x),
        y: Math.min(drag.startY, y),
        width: Math.abs(x - drag.startX),
        height: Math.abs(y - drag.startY),
      })
      return
    }

    if (drag.mode === 'move' && drag.origin) {
      const dx = x - drag.startX
      const dy = y - drag.startY
      setObjects((prev) =>
        prev.map((object) => {
          if (object.id !== drag.origin!.id) return object
          if (object.kind === 'shape') {
            return {
              ...object,
              x1: (drag.origin as ShapeObject).x1 + dx,
              y1: (drag.origin as ShapeObject).y1 + dy,
              x2: (drag.origin as ShapeObject).x2 + dx,
              y2: (drag.origin as ShapeObject).y2 + dy,
            }
          }
          if (object.kind === 'text') {
            return {
              ...object,
              x: (drag.origin as TextObject).x + dx,
              y: (drag.origin as TextObject).y + dy,
            }
          }
          return {
            ...object,
            x: (drag.origin as RegionObject).x + dx,
            y: (drag.origin as RegionObject).y + dy,
          }
        }),
      )
      return
    }

    if (drag.mode === 'draw') {
      // Live preview handled on pointer up to keep the scene graph clean.
      const canvas = canvasRef.current
      if (!canvas) return
      renderScene()
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.save()
      ctx.strokeStyle = color
      ctx.globalAlpha = opacity
      ctx.lineWidth = strokeWidth
      if (tool === 'arrow') drawArrow(ctx, drag.startX, drag.startY, x, y, strokeWidth)
      else if (tool === 'line') {
        ctx.beginPath()
        ctx.moveTo(drag.startX, drag.startY)
        ctx.lineTo(x, y)
        ctx.stroke()
      } else if (tool === 'rect') {
        ctx.strokeRect(drag.startX, drag.startY, x - drag.startX, y - drag.startY)
      } else if (tool === 'ellipse') {
        ctx.beginPath()
        ctx.ellipse(
          (drag.startX + x) / 2,
          (drag.startY + y) / 2,
          Math.abs(x - drag.startX) / 2,
          Math.abs(y - drag.startY) / 2,
          0,
          0,
          Math.PI * 2,
        )
        ctx.stroke()
      } else if (tool === 'highlight') {
        ctx.globalAlpha = opacity * 0.38
        ctx.lineWidth = strokeWidth * 4
        ctx.lineCap = 'square'
        ctx.beginPath()
        ctx.moveTo(drag.startX, drag.startY)
        ctx.lineTo(x, y)
        ctx.stroke()
      } else if (tool === 'blur' || tool === 'pixelate') {
        ctx.strokeStyle = 'rgba(139,92,246,0.9)'
        ctx.setLineDash([5, 4])
        ctx.strokeRect(drag.startX, drag.startY, x - drag.startX, y - drag.startY)
      }
      ctx.restore()
    }
  }

  const onPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drag) return
    const { x, y } = toImageCoords(event)

    if (drag.mode === 'crop') {
      setDrag(null)
      return
    }

    if (drag.mode === 'move') {
      setDrag(null)
      return
    }

    const width = Math.abs(x - drag.startX)
    const height = Math.abs(y - drag.startY)
    if (width < 4 && height < 4) {
      setDrag(null)
      renderScene()
      return
    }

    const id = `obj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    pushHistory(currentImageSrc, objects)

    if (tool === 'blur' || tool === 'pixelate') {
      const region: RegionObject = {
        id,
        kind: 'region',
        tool,
        color,
        strokeWidth,
        opacity: 1,
        x: Math.min(drag.startX, x),
        y: Math.min(drag.startY, y),
        width,
        height,
        strength,
      }
      setObjects((prev) => [...prev, region])
    } else {
      const shape: ShapeObject = {
        id,
        kind: 'shape',
        tool,
        color,
        strokeWidth,
        opacity,
        x1: drag.startX,
        y1: drag.startY,
        x2: x,
        y2: y,
      }
      setObjects((prev) => [...prev, shape])
    }

    setDrag(null)
  }

  const commitText = () => {
    if (!textInput || !textInput.value.trim()) {
      setTextInput(null)
      return
    }
    pushHistory(currentImageSrc, objects)
    const object: TextObject = {
      id: `obj-${Date.now()}`,
      kind: 'text',
      tool: 'text',
      color,
      strokeWidth,
      opacity,
      x: textInput.x,
      y: textInput.y,
      text: textInput.value,
      fontSize,
      fontFamily,
    }
    setObjects((prev) => [...prev, object])
    setTextInput(null)
  }

  /* ---------------------------------------------------------------- actions */

  const undo = () => {
    if (!history.length) return
    const previous = history[history.length - 1]
    setRedoHistory((prev) => [...prev, { imageSrc: currentImageSrc, objects }])
    setHistory((prev) => prev.slice(0, -1))
    setCurrentImageSrc(previous.imageSrc)
    setObjects(previous.objects)
    setSelectedId(null)
    setCropRect(null)
  }

  const redo = () => {
    if (!redoHistory.length) return
    const next = redoHistory[redoHistory.length - 1]
    setHistory((prev) => [...prev, { imageSrc: currentImageSrc, objects }])
    setRedoHistory((prev) => prev.slice(0, -1))
    setCurrentImageSrc(next.imageSrc)
    setObjects(next.objects)
    setSelectedId(null)
    setCropRect(null)
  }

  const deleteSelected = () => {
    if (!selectedId) return
    pushHistory(currentImageSrc, objects)
    setObjects((prev) => prev.filter((o) => o.id !== selectedId))
    setSelectedId(null)
  }

  const applyCrop = () => {
    const image = sourceRef.current
    if (!cropRect || !image || cropRect.width < 8 || cropRect.height < 8) return

    const cropped = document.createElement('canvas')
    cropped.width = Math.round(cropRect.width)
    cropped.height = Math.round(cropRect.height)
    const ctx = cropped.getContext('2d')
    if (!ctx) return
    ctx.drawImage(
      image,
      cropRect.x,
      cropRect.y,
      cropRect.width,
      cropRect.height,
      0,
      0,
      cropped.width,
      cropped.height,
    )

    pushHistory(currentImageSrc, objects)
    const nextSrc = cropped.toDataURL('image/png')
    setObjects((prev) =>
      prev.map((object) => {
        if (object.kind === 'shape') {
          return {
            ...object,
            x1: object.x1 - cropRect.x,
            y1: object.y1 - cropRect.y,
            x2: object.x2 - cropRect.x,
            y2: object.y2 - cropRect.y,
          }
        }
        return { ...object, x: object.x - cropRect.x, y: object.y - cropRect.y }
      }),
    )
    setCurrentImageSrc(nextSrc)
    setCropRect(null)
    setTool('select')
  }

  const applyResize = () => {
    const image = sourceRef.current
    if (!resizeModal || !image) return
    const targetW = Math.max(16, Math.min(8192, Math.round(resizeModal.width)))
    const targetH = Math.max(16, Math.min(8192, Math.round(resizeModal.height)))
    if (targetW === image.naturalWidth && targetH === image.naturalHeight) {
      setResizeModal(null)
      setTool('select')
      return
    }

    const resized = document.createElement('canvas')
    resized.width = targetW
    resized.height = targetH
    const ctx = resized.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, targetW, targetH)

    const sx = targetW / image.naturalWidth
    const sy = targetH / image.naturalHeight
    const scaleAvg = (sx + sy) / 2

    pushHistory(currentImageSrc, objects)
    const nextSrc = resized.toDataURL('image/png')
    setObjects((prev) =>
      prev.map((object) => {
        if (object.kind === 'shape') {
          return {
            ...object,
            strokeWidth: Math.max(1, object.strokeWidth * scaleAvg),
            x1: object.x1 * sx,
            y1: object.y1 * sy,
            x2: object.x2 * sx,
            y2: object.y2 * sy,
          }
        }
        if (object.kind === 'text') {
          return {
            ...object,
            x: object.x * sx,
            y: object.y * sy,
            fontSize: Math.max(8, Math.round(object.fontSize * scaleAvg)),
          }
        }
        return {
          ...object,
          x: object.x * sx,
          y: object.y * sy,
          width: object.width * sx,
          height: object.height * sy,
        }
      }),
    )
    setCurrentImageSrc(nextSrc)
    setResizeModal(null)
    setTool('select')
  }

  const exportImage = async (): Promise<EditorResult | null> => {
    const image = sourceRef.current
    if (!image) return null

    const out = document.createElement('canvas')
    out.width = image.naturalWidth
    out.height = image.naturalHeight
    const ctx = out.getContext('2d')
    if (!ctx) return null

    // Render the scene without editor chrome.
    const previousSelected = selectedId
    const previousCrop = cropRect
    setSelectedId(null)
    setCropRect(null)

    // Build a clean pass directly rather than relying on state timing.
    ctx.drawImage(image, 0, 0)
    for (const object of objects) {
      ctx.save()
      ctx.globalAlpha = object.opacity
      if (object.kind === 'shape') {
        ctx.strokeStyle = object.color
        ctx.fillStyle = object.color
        ctx.lineWidth = object.strokeWidth
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        if (object.tool === 'arrow') drawArrow(ctx, object.x1, object.y1, object.x2, object.y2, object.strokeWidth)
        else if (object.tool === 'line') {
          ctx.beginPath()
          ctx.moveTo(object.x1, object.y1)
          ctx.lineTo(object.x2, object.y2)
          ctx.stroke()
        } else if (object.tool === 'rect') {
          ctx.strokeRect(
            Math.min(object.x1, object.x2),
            Math.min(object.y1, object.y2),
            Math.abs(object.x2 - object.x1),
            Math.abs(object.y2 - object.y1),
          )
        } else if (object.tool === 'ellipse') {
          ctx.beginPath()
          ctx.ellipse(
            (object.x1 + object.x2) / 2,
            (object.y1 + object.y2) / 2,
            Math.abs(object.x2 - object.x1) / 2,
            Math.abs(object.y2 - object.y1) / 2,
            0,
            0,
            Math.PI * 2,
          )
          ctx.stroke()
        } else if (object.tool === 'highlight') {
          ctx.globalAlpha = object.opacity * 0.38
          ctx.lineWidth = object.strokeWidth * 4
          ctx.lineCap = 'square'
          ctx.beginPath()
          ctx.moveTo(object.x1, object.y1)
          ctx.lineTo(object.x2, object.y2)
          ctx.stroke()
        }
      } else if (object.kind === 'text') {
        ctx.fillStyle = object.color
        ctx.font = `600 ${object.fontSize}px "${object.fontFamily}", sans-serif`
        ctx.textBaseline = 'top'
        object.text.split('\n').forEach((line, index) => {
          ctx.fillText(line, object.x, object.y + index * object.fontSize * 1.3)
        })
      } else if (object.kind === 'region') {
        const rx = Math.max(0, Math.min(out.width - 1, object.x))
        const ry = Math.max(0, Math.min(out.height - 1, object.y))
        const rw = Math.max(1, Math.min(out.width - rx, object.width))
        const rh = Math.max(1, Math.min(out.height - ry, object.height))

        if (object.tool === 'blur') {
          ctx.beginPath()
          ctx.rect(rx, ry, rw, rh)
          ctx.clip()
          ctx.filter = `blur(${object.strength}px)`
          ctx.drawImage(image, rx, ry, rw, rh, rx, ry, rw, rh)
          ctx.filter = 'none'
        } else {
          const blockSize = Math.max(2, Math.round(object.strength / 2))
          const tiny = document.createElement('canvas')
          tiny.width = Math.max(1, Math.round(rw / blockSize))
          tiny.height = Math.max(1, Math.round(rh / blockSize))
          const tinyCtx = tiny.getContext('2d')
          if (tinyCtx) {
            tinyCtx.imageSmoothingEnabled = false
            tinyCtx.drawImage(image, rx, ry, rw, rh, 0, 0, tiny.width, tiny.height)
            ctx.imageSmoothingEnabled = false
            ctx.drawImage(tiny, 0, 0, tiny.width, tiny.height, rx, ry, rw, rh)
            ctx.imageSmoothingEnabled = true
          }
        }
      }
      ctx.restore()
    }

    setSelectedId(previousSelected)
    setCropRect(previousCrop)

    return {
      dataUrl: out.toDataURL('image/png'),
      width: out.width,
      height: out.height,
      format: exportFormat,
    }
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const result = await exportImage()
      if (result) await onSave(result)
    } finally {
      setSaving(false)
    }
  }

  const handleSaveAs = async () => {
    if (!onSaveAs) return
    setSaving(true)
    try {
      const result = await exportImage()
      if (result) await onSaveAs(result)
    } finally {
      setSaving(false)
    }
  }

  const handleCopy = async () => {
    const result = await exportImage()
    if (result) await onCopy(result)
  }

  /* ------------------------------------------------------------------ keys */

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return
      if ((event.ctrlKey || event.metaKey) && event.key === 'z') {
        event.preventDefault()
        if (event.shiftKey) redo()
        else undo()
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        deleteSelected()
      } else if (event.key === 'Escape') {
        if (resizeModal) setResizeModal(null)
        else if (cropRect) setCropRect(null)
        else if (textInput) setTextInput(null)
        else onClose()
      } else if (event.key === 'Enter' && cropRect) {
        applyCrop()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [history, redoHistory, objects, currentImageSrc, selectedId, cropRect, textInput, resizeModal])

  const applyColor = (nextColor: string) => {
    setColor(nextColor)
    if (selectedId) {
      setObjects((prev) => prev.map((o) => (o.id === selectedId ? { ...o, color: nextColor } : o)))
    }
  }

  const applyStrokeWidth = (nextWidth: number) => {
    setStrokeWidth(nextWidth)
    if (selectedId) {
      setObjects((prev) =>
        prev.map((o) => (o.id === selectedId ? { ...o, strokeWidth: nextWidth } : o)),
      )
    }
  }

  const applyFontFamily = (nextFont: string) => {
    setFontFamily(nextFont)
    if (selectedId) {
      setObjects((prev) =>
        prev.map((o) =>
          o.id === selectedId && o.kind === 'text' ? { ...o, fontFamily: nextFont } : o,
        ),
      )
    }
  }

  const applyFontSize = (nextSize: number) => {
    setFontSize(nextSize)
    if (selectedId) {
      setObjects((prev) =>
        prev.map((o) =>
          o.id === selectedId && o.kind === 'text' ? { ...o, fontSize: nextSize } : o,
        ),
      )
    }
  }

  const image = sourceRef.current
  const canvasStyle = image
    ? {
        width: image.naturalWidth * zoom,
        height: image.naturalHeight * zoom,
      }
    : undefined

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-[#08090b]">
      {/* row 1: action bar (always visible at any window width) */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-4">
        <div className="flex items-center gap-2.5">
          <span className="text-[13px] font-semibold tracking-tight text-[var(--color-text)]">
            แก้ไขภาพ (Editor)
          </span>
          <span className="rounded bg-white/[0.06] px-2 py-0.5 text-[10.5px] tabular-nums text-[var(--color-muted)]">
            {image ? `${image.naturalWidth} × ${image.naturalHeight}` : '—'}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {cropRect && (
            <Button size="sm" variant="primary" icon={<Check size={12} />} onClick={applyCrop}>
              ใช้ครอป
            </Button>
          )}
          <button
            onClick={undo}
            disabled={!history.length}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--color-muted)] transition-colors hover:bg-white/[0.06] hover:text-white disabled:opacity-35"
            title="ย้อนกลับ (Ctrl+Z)"
          >
            <Undo2 size={15} />
          </button>
          <button
            onClick={redo}
            disabled={!redoHistory.length}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--color-muted)] transition-colors hover:bg-white/[0.06] hover:text-white disabled:opacity-35"
            title="ทำซ้ำ (Ctrl+Shift+Z)"
          >
            <Redo2 size={15} />
          </button>
          <button
            onClick={deleteSelected}
            disabled={!selectedId}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--color-muted)] transition-colors hover:bg-[rgba(255,69,69,0.14)] hover:text-[#ff8a8a] disabled:opacity-35"
            title="ลบวัตถุที่เลือก (Delete)"
          >
            <Trash2 size={15} />
          </button>

          <div className="mx-1 h-5 w-px bg-[var(--color-border)]" />

          <button
            onClick={() => setZoom((z) => Math.max(0.1, z - 0.15))}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--color-muted)] hover:bg-white/[0.06] hover:text-white"
            title="ซูมออก"
          >
            <ZoomOut size={15} />
          </button>
          <span className="w-10 text-center text-[10.5px] tabular-nums text-[var(--color-muted)]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            onClick={() => setZoom((z) => Math.min(4, z + 0.15))}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--color-muted)] hover:bg-white/[0.06] hover:text-white"
            title="ซูมเข้า"
          >
            <ZoomIn size={15} />
          </button>
          <button
            onClick={() => setZoom(fitZoom)}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--color-muted)] hover:bg-white/[0.06] hover:text-white"
            title="พอดีหน้าจอ"
          >
            <Maximize2 size={15} />
          </button>

          <div className="mx-1 h-5 w-px bg-[var(--color-border)]" />

          <select
            value={exportFormat}
            onChange={(e) => setExportFormat(e.target.value as ImageFormat)}
            className="rounded-lg border border-[var(--color-border)] bg-[#0d0f13] px-2 py-1 text-[11px] font-medium text-[var(--color-text)] outline-none"
            title="รูปแบบไฟล์ส่งออก"
          >
            <option value="png">PNG</option>
            <option value="jpg">JPG</option>
            <option value="webp">WEBP</option>
          </select>

          <Button size="sm" variant="secondary" icon={<Copy size={12} />} onClick={() => void handleCopy()}>
            คัดลอก
          </Button>
          {onSaveAs && (
            <Button
              size="sm"
              variant="secondary"
              icon={<FolderDown size={12} />}
              onClick={() => void handleSaveAs()}
              disabled={saving}
            >
              บันทึกเป็น
            </Button>
          )}
          <Button
            size="sm"
            variant="primary"
            icon={<Save size={12} />}
            onClick={() => void handleSave()}
            disabled={saving}
          >
            {saving ? 'กำลังบันทึก…' : 'บันทึก'}
          </Button>
          <button
            onClick={onClose}
            className="ml-1 flex h-8 w-8 items-center justify-center rounded-lg text-[var(--color-muted)] transition-colors hover:bg-[rgba(255,69,69,0.14)] hover:text-[#ff8a8a]"
            title="ปิด (Esc)"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* row 2: tools & properties bar */}
      <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-[var(--color-border)] bg-[#0d0f13] px-4 py-1.5">
        <div className="flex items-center gap-0.5">
          {TOOLS.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                onClick={() => {
                  if (item.id === 'resize') {
                    const img = sourceRef.current
                    if (img) {
                      setResizeModal({
                        width: img.naturalWidth,
                        height: img.naturalHeight,
                        lockAspect: true,
                        aspect: img.naturalWidth / Math.max(1, img.naturalHeight),
                      })
                    }
                    return
                  }
                  setTool(item.id)
                  if (item.id !== 'select') setSelectedId(null)
                }}
                title={item.label}
                className={cn(
                  'flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] transition-colors',
                  tool === item.id || (item.id === 'resize' && resizeModal)
                    ? 'bg-[rgba(139,92,246,0.2)] text-[var(--color-accent)] font-medium'
                    : 'text-[var(--color-muted)] hover:bg-white/[0.06] hover:text-[var(--color-text)]',
                )}
              >
                <Icon size={14} />
                <span className="hidden xl:inline">{item.label}</span>
              </button>
            )
          })}
        </div>

        <div className="h-5 w-px bg-[var(--color-border)]" />

        <div className="flex items-center gap-1.5">
          {COLORS.map((c) => (
            <button
              key={c}
              onClick={() => applyColor(c)}
              className={cn(
                'h-4.5 w-4.5 rounded-full border-2 transition-transform hover:scale-110',
                color === c ? 'border-white' : 'border-transparent',
              )}
              style={{ background: c }}
            />
          ))}
          <input
            type="color"
            value={color}
            onChange={(e) => applyColor(e.target.value)}
            className="ml-0.5 h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
            title="เลือกสีเอง"
          />
        </div>

        <div className="h-5 w-px bg-[var(--color-border)]" />

        <div className="flex items-center gap-1.5">
          <span className="text-[10.5px] text-[var(--color-dim)]">เส้น</span>
          <input
            type="range"
            min={1}
            max={20}
            value={strokeWidth}
            onChange={(e) => applyStrokeWidth(Number(e.target.value))}
            className="h-1 w-14 cursor-pointer appearance-none rounded-full bg-[#242a34] [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[var(--color-accent)]"
          />
          <span className="w-4 text-[10.5px] tabular-nums text-[var(--color-muted)]">{strokeWidth}</span>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[10.5px] text-[var(--color-dim)]">ทึบ</span>
          <input
            type="range"
            min={10}
            max={100}
            step={5}
            value={Math.round(opacity * 100)}
            onChange={(e) => {
              const nextOpacity = Number(e.target.value) / 100
              setOpacity(nextOpacity)
              if (selectedId) {
                setObjects((prev) =>
                  prev.map((o) => (o.id === selectedId ? { ...o, opacity: nextOpacity } : o)),
                )
              }
            }}
            className="h-1 w-14 cursor-pointer appearance-none rounded-full bg-[#242a34] [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[var(--color-accent)]"
          />
          <span className="w-7 text-[10.5px] tabular-nums text-[var(--color-muted)]">
            {Math.round(opacity * 100)}%
          </span>
        </div>

        {(tool === 'text' || objects.find((o) => o.id === selectedId)?.kind === 'text') && (
          <div className="flex items-center gap-2">
            <select
              value={fontFamily}
              onChange={(e) => applyFontFamily(e.target.value)}
              className="rounded-md border border-[var(--color-border)] bg-[#171a21] px-1.5 py-0.5 text-[11px] text-[var(--color-text)] outline-none"
              title="เลือกฟอนต์"
            >
              {FONTS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            <span className="text-[10.5px] text-[var(--color-dim)]">ขนาด</span>
            <input
              type="range"
              min={10}
              max={96}
              value={fontSize}
              onChange={(e) => applyFontSize(Number(e.target.value))}
              className="h-1 w-14 cursor-pointer appearance-none rounded-full bg-[#242a34] [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[var(--color-accent)]"
            />
            <span className="w-5 text-[10.5px] tabular-nums text-[var(--color-muted)]">{fontSize}</span>
          </div>
        )}

        {(tool === 'blur' || tool === 'pixelate') && (
          <div className="flex items-center gap-2">
            <span className="text-[10.5px] text-[var(--color-dim)]">ความแรง</span>
            <input
              type="range"
              min={2}
              max={40}
              value={strength}
              onChange={(e) => setStrength(Number(e.target.value))}
              className="h-1 w-14 cursor-pointer appearance-none rounded-full bg-[#242a34] [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[var(--color-accent)]"
            />
            <span className="w-5 text-[10.5px] tabular-nums text-[var(--color-muted)]">{strength}</span>
          </div>
        )}
      </div>

      {/* resize dialog */}
      {resizeModal && image && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs">
          <div className="w-[340px] rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-[14px] font-semibold">ปรับขนาดภาพ (Resize)</h3>
              <button
                onClick={() => setResizeModal(null)}
                className="text-[var(--color-dim)] hover:text-white"
              >
                <X size={14} />
              </button>
            </div>
            <p className="mb-3 text-[11px] text-[var(--color-dim)]">
              ขนาดปัจจุบัน: {image.naturalWidth} × {image.naturalHeight} px
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="label">ความกว้าง (px)</label>
                <input
                  type="number"
                  min={16}
                  max={8192}
                  className="input"
                  value={resizeModal.width}
                  onChange={(e) => {
                    const w = Math.max(1, Number(e.target.value) || 1)
                    setResizeModal((prev) =>
                      prev
                        ? {
                            ...prev,
                            width: w,
                            height: prev.lockAspect ? Math.max(1, Math.round(w / prev.aspect)) : prev.height,
                          }
                        : null,
                    )
                  }}
                />
              </div>
              <div>
                <label className="label">ความสูง (px)</label>
                <input
                  type="number"
                  min={16}
                  max={8192}
                  className="input"
                  value={resizeModal.height}
                  onChange={(e) => {
                    const h = Math.max(1, Number(e.target.value) || 1)
                    setResizeModal((prev) =>
                      prev
                        ? {
                            ...prev,
                            height: h,
                            width: prev.lockAspect ? Math.max(1, Math.round(h * prev.aspect)) : prev.width,
                          }
                        : null,
                    )
                  }}
                />
              </div>
            </div>
            <button
              onClick={() =>
                setResizeModal((prev) => (prev ? { ...prev, lockAspect: !prev.lockAspect } : null))
              }
              className="mt-3 flex items-center gap-2 text-[11.5px] text-[var(--color-muted)] hover:text-white"
            >
              {resizeModal.lockAspect ? <Lock size={12} className="text-[var(--color-accent)]" /> : <Unlock size={12} />}
              คงสัดส่วนภาพอัตโนมัติ
            </button>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[0.5, 0.75, 1.5].map((factor) => (
                <button
                  key={factor}
                  onClick={() =>
                    setResizeModal((prev) =>
                      prev
                        ? {
                            ...prev,
                            width: Math.round(image.naturalWidth * factor),
                            height: Math.round(image.naturalHeight * factor),
                          }
                        : null,
                    )
                  }
                  className="rounded-md border border-[var(--color-border)] bg-[#0d0f13] px-2 py-1 text-[10.5px] text-[var(--color-muted)] hover:text-white"
                >
                  {Math.round(factor * 100)}%
                </button>
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setResizeModal(null)}>
                ยกเลิก
              </Button>
              <Button size="sm" variant="primary" onClick={applyResize}>
                ปรับขนาด
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* canvas area */}
      <div
        ref={containerRef}
        className="relative flex flex-1 overflow-auto bg-[#0b0c0f] p-8"
      >
        <div className="relative m-auto shadow-[0_20px_60px_rgba(0,0,0,0.6)]">
          <canvas
            ref={canvasRef}
            style={canvasStyle}
            className={cn(
              'block',
              tool === 'select'
                ? 'cursor-default'
                : tool === 'text'
                  ? 'cursor-text'
                  : 'cursor-crosshair',
            )}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
          />

          {textInput && image && (
            <div
              className="absolute z-20 flex flex-col gap-1"
              style={{
                left: Math.max(0, Math.min(image.naturalWidth * zoom - 150, textInput.x * zoom)),
                top: Math.max(0, Math.min(image.naturalHeight * zoom - 48, textInput.y * zoom)),
              }}
            >
              <textarea
                ref={textAreaRef}
                value={textInput.value}
                onChange={(e) => setTextInput({ ...textInput, value: e.target.value })}
                onBlur={() => {
                  if (Date.now() - textInput.openedAt < 180) {
                    requestAnimationFrame(() => textAreaRef.current?.focus())
                    return
                  }
                  commitText()
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    commitText()
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    setTextInput(null)
                  }
                }}
                className="resize rounded border border-[var(--color-accent)] bg-black/80 px-2 py-1 font-semibold outline-none"
                style={{
                  color,
                  fontSize: Math.max(12, fontSize * zoom),
                  fontFamily,
                  lineHeight: 1.3,
                  minWidth: 160,
                  minHeight: Math.max(32, fontSize * zoom * 1.4),
                }}
                placeholder="พิมพ์ข้อความ…"
              />
              <div className="flex items-center gap-1 self-start rounded-md border border-[var(--color-border)] bg-[#111318] px-1.5 py-0.5 shadow-lg">
                <button
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={commitText}
                  className="flex items-center gap-1 rounded bg-[var(--color-accent)] px-2 py-0.5 text-[10.5px] font-medium text-white"
                >
                  <Check size={10} />
                  ตกลง (Enter)
                </button>
                <button
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setTextInput(null)}
                  className="rounded px-1.5 py-0.5 text-[10.5px] text-[var(--color-muted)] hover:text-white"
                >
                  ยกเลิก
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* status bar */}
      <div className="flex h-8 shrink-0 items-center gap-4 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 text-[10.5px] text-[var(--color-dim)]">
        <span>
          {image ? `${image.naturalWidth} × ${image.naturalHeight} px` : '—'}
        </span>
        <span>{objects.length} วัตถุ</span>
        {selectedId && <span className="text-[var(--color-accent)]">เลือกอยู่ 1 ชิ้น</span>}
        <span className="ml-auto">
          {tool === 'blur' || tool === 'pixelate'
            ? 'ลากกรอบเพื่อประมวลผลภาพจริง (ไม่ใช่ overlay)'
            : tool === 'crop'
              ? 'ลากกรอบแล้วกด Enter หรือ "ใช้ครอป"'
              : 'Ctrl+Z ย้อนกลับ · Delete ลบ · Esc ปิด'}
        </span>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ helpers */

function drawArrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
): void {
  const angle = Math.atan2(y2 - y1, x2 - x1)
  const headLength = Math.max(12, width * 4.5)

  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(x2, y2)
  ctx.lineTo(
    x2 - headLength * Math.cos(angle - Math.PI / 7),
    y2 - headLength * Math.sin(angle - Math.PI / 7),
  )
  ctx.lineTo(
    x2 - headLength * Math.cos(angle + Math.PI / 7),
    y2 - headLength * Math.sin(angle + Math.PI / 7),
  )
  ctx.closePath()
  ctx.fill()
}

let measureCtx: CanvasRenderingContext2D | null = null

function boundsOf(object: SceneObject): { x: number; y: number; width: number; height: number } {
  if (object.kind === 'shape') {
    return {
      x: Math.min(object.x1, object.x2),
      y: Math.min(object.y1, object.y2),
      width: Math.abs(object.x2 - object.x1),
      height: Math.abs(object.y2 - object.y1),
    }
  }
  if (object.kind === 'text') {
    if (!measureCtx && typeof document !== 'undefined') {
      measureCtx = document.createElement('canvas').getContext('2d')
    }
    const lines = object.text.split('\n')
    let maxW = 40
    if (measureCtx) {
      measureCtx.font = `600 ${object.fontSize}px "${object.fontFamily}", sans-serif`
      for (const line of lines) {
        maxW = Math.max(maxW, measureCtx.measureText(line).width)
      }
    }
    return {
      x: object.x,
      y: object.y,
      width: maxW,
      height: Math.max(object.fontSize * 1.3, lines.length * object.fontSize * 1.3),
    }
  }
  return { x: object.x, y: object.y, width: object.width, height: object.height }
}

function hitTest(object: SceneObject, x: number, y: number): boolean {
  const box = boundsOf(object)
  const pad = 8
  return (
    x >= box.x - pad &&
    x <= box.x + box.width + pad &&
    y >= box.y - pad &&
    y <= box.y + box.height + pad
  )
}