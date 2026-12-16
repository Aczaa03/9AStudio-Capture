/**
 * Area selection overlay.
 *
 * Runs full-screen on one display. Reports the selection in DIP virtual-desktop
 * coordinates so the main process can crop the physical capture correctly.
 */

interface OverlayApi {
  overlay: {
    confirm: (area: { x: number; y: number; width: number; height: number }, displayId: number) => void
    cancel: () => void
  }
}

const api = (window as unknown as { api: OverlayApi }).api

const params = new URLSearchParams(window.location.search)
const displayId = Number(params.get('displayId') ?? 0)
const originX = Number(params.get('originX') ?? 0)
const originY = Number(params.get('originY') ?? 0)
const displayWidth = Number(params.get('width') ?? window.innerWidth)
const displayHeight = Number(params.get('height') ?? window.innerHeight)

const veil = document.getElementById('veil') as HTMLDivElement
const hole = document.getElementById('hole') as HTMLDivElement
const sizeLabel = document.getElementById('size') as HTMLDivElement
const hint = document.getElementById('hint') as HTMLDivElement
const guide = document.getElementById('guide') as HTMLDivElement
const lineV = document.getElementById('lineV') as HTMLDivElement
const lineH = document.getElementById('lineH') as HTMLDivElement
const handles = ['h-tl', 'h-tr', 'h-bl', 'h-br'].map(
  (id) => document.getElementById(id) as HTMLDivElement,
)
const aspectToolbar = document.getElementById('toolbar') as HTMLDivElement
const btnConfirm = document.getElementById('btn-confirm') as HTMLButtonElement
const btnCancel = document.getElementById('btn-cancel') as HTMLButtonElement
const ratioButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-ratio]'))

type DragMode = 'none' | 'create' | 'move' | 'resize-tl' | 'resize-tr' | 'resize-bl' | 'resize-br'

interface AreaSelection {
  x: number
  y: number
  width: number
  height: number
}

let mode: DragMode = 'none'
let selection: AreaSelection | null = null
let dragStart = { x: 0, y: 0 }
let dragOrigin: AreaSelection | null = null
let aspectRatio: number | null = null
let confirmed = false

const MIN_SIZE = 8

/* --------------------------------------------------------------- rendering */

function render(): void {
  if (!selection || selection.width < 1 || selection.height < 1) {
    hole.style.display = 'none'
    sizeLabel.style.display = 'none'
    for (const h of handles) h.style.display = 'none'
    veil.style.display = 'block'
    btnConfirm.disabled = true
    return
  }

  btnConfirm.disabled = selection.width < MIN_SIZE || selection.height < MIN_SIZE
  veil.style.display = 'none'
  hole.style.display = 'block'
  hole.style.left = `${selection.x}px`
  hole.style.top = `${selection.y}px`
  hole.style.width = `${selection.width}px`
  hole.style.height = `${selection.height}px`

  // Size readout in real (physical) pixels.
  const scale = Number(params.get('scale') ?? 1)
  const physicalWidth = Math.round(selection.width * scale)
  const physicalHeight = Math.round(selection.height * scale)
  sizeLabel.style.display = 'block'
  sizeLabel.textContent = `${physicalWidth} × ${physicalHeight}`

  const labelTop = selection.y > 34 ? selection.y - 30 : selection.y + selection.height + 8
  sizeLabel.style.left = `${Math.max(4, selection.x)}px`
  sizeLabel.style.top = `${labelTop}px`

  const positions: Array<[HTMLDivElement, number, number]> = [
    [handles[0], selection.x, selection.y],
    [handles[1], selection.x + selection.width, selection.y],
    [handles[2], selection.x, selection.y + selection.height],
    [handles[3], selection.x + selection.width, selection.y + selection.height],
  ]
  for (const [el, x, y] of positions) {
    el.style.display = 'block'
    el.style.left = `${x - 5}px`
    el.style.top = `${y - 5}px`
  }
}

function clampSelection(sel: AreaSelection): AreaSelection {
  const x = Math.max(0, Math.min(sel.x, displayWidth))
  const y = Math.max(0, Math.min(sel.y, displayHeight))
  const width = Math.min(sel.width, displayWidth - x)
  const height = Math.min(sel.height, displayHeight - y)
  return { x, y, width, height }
}

function applyAspect(sel: AreaSelection, anchorX: number, anchorY: number): AreaSelection {
  if (!aspectRatio) return sel
  const width = sel.width
  const height = width / aspectRatio
  const x = sel.x + (sel.width - width) / 2
  const y = anchorY < sel.y + sel.height / 2 ? sel.y : sel.y + sel.height - height
  return { x, y, width, height }
}

/* ---------------------------------------------------------------- pointers */

function hitTest(x: number, y: number): DragMode {
  if (!selection) return 'create'
  const edge = 10
  const { x: sx, y: sy, width: sw, height: sh } = selection
  const nearLeft = Math.abs(x - sx) <= edge
  const nearRight = Math.abs(x - (sx + sw)) <= edge
  const nearTop = Math.abs(y - sy) <= edge
  const nearBottom = Math.abs(y - (sy + sh)) <= edge

  if (nearLeft && nearTop) return 'resize-tl'
  if (nearRight && nearTop) return 'resize-tr'
  if (nearLeft && nearBottom) return 'resize-bl'
  if (nearRight && nearBottom) return 'resize-br'

  if (x >= sx && x <= sx + sw && y >= sy && y <= sy + sh) return 'move'
  return 'create'
}

function cursorFor(mode: DragMode): string {
  switch (mode) {
    case 'move':
      return 'move'
    case 'resize-tl':
    case 'resize-br':
      return 'nwse-resize'
    case 'resize-tr':
    case 'resize-bl':
      return 'nesw-resize'
    default:
      return 'crosshair'
  }
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0) return
  const x = event.clientX
  const y = event.clientY
  mode = hitTest(x, y)
  dragStart = { x, y }
  dragOrigin = selection ? { ...selection } : null

  if (mode === 'create') {
    selection = { x, y, width: 0, height: 0 }
    dragOrigin = { x, y, width: 0, height: 0 }
  }

  hint.style.display = 'none'
  guide.style.display = 'none'
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
}

function onPointerMove(event: PointerEvent): void {
  const x = event.clientX
  const y = event.clientY

  if (mode === 'none') {
    document.body.style.cursor = cursorFor(hitTest(x, y))
    return
  }

  if (mode === 'create' && dragOrigin) {
    const left = Math.min(dragStart.x, x)
    const top = Math.min(dragStart.y, y)
    let width = Math.abs(x - dragStart.x)
    let height = Math.abs(y - dragStart.y)

    if (aspectRatio) {
      if (width / height > aspectRatio) width = height * aspectRatio
      else height = width / aspectRatio
    }

    selection = clampSelection({ x: left, y: top, width, height })
  } else if (mode === 'move' && dragOrigin) {
    const dx = x - dragStart.x
    const dy = y - dragStart.y
    selection = clampSelection({
      x: dragOrigin.x + dx,
      y: dragOrigin.y + dy,
      width: dragOrigin.width,
      height: dragOrigin.height,
    })
  } else if (mode.startsWith('resize') && dragOrigin) {
    const o = dragOrigin
    let left = o.x
    let top = o.y
    let right = o.x + o.width
    let bottom = o.y + o.height

    if (mode.includes('l')) left = Math.min(x, right - MIN_SIZE)
    if (mode.includes('r')) right = Math.max(x, left + MIN_SIZE)
    if (mode.includes('t')) top = Math.min(y, bottom - MIN_SIZE)
    if (mode.includes('b')) bottom = Math.max(y, top + MIN_SIZE)

    let width = right - left
    let height = bottom - top

    if (aspectRatio) {
      height = width / aspectRatio
      if (mode.includes('t')) top = bottom - height
      else bottom = top + height
    }

    selection = clampSelection({ x: left, y: top, width, height })
  }

  render()
}

function onPointerUp(): void {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  mode = 'none'

  if (selection && (selection.width < MIN_SIZE || selection.height < MIN_SIZE)) {
    selection = null
    hint.style.display = 'flex'
  }
  render()
}

/* ---------------------------------------------------------------- keyboard */

function confirm(): void {
  if (confirmed || !selection) return
  if (selection.width < MIN_SIZE || selection.height < MIN_SIZE) return
  confirmed = true

  // Convert local overlay coordinates to virtual-desktop DIP coordinates.
  const area = {
    x: originX + selection.x,
    y: originY + selection.y,
    width: selection.width,
    height: selection.height,
  }
  api.overlay.confirm(area, displayId)
}

function cancel(): void {
  if (confirmed) return
  confirmed = true
  api.overlay.cancel()
}

function setAspectRatio(ratioKey: string): void {
  if (ratioKey === '16:9') aspectRatio = 16 / 9
  else if (ratioKey === '4:3') aspectRatio = 4 / 3
  else if (ratioKey === '1:1') aspectRatio = 1
  else if (ratioKey === '9:16') aspectRatio = 9 / 16
  else aspectRatio = null

  for (const btn of ratioButtons) {
    btn.classList.toggle('active', btn.dataset.ratio === ratioKey)
  }

  if (selection && aspectRatio && selection.width >= MIN_SIZE) {
    let nextW = selection.width
    let nextH = Math.round(nextW / aspectRatio)
    if (selection.y + nextH > displayHeight) {
      nextH = displayHeight - selection.y
      nextW = Math.round(nextH * aspectRatio)
    }
    selection = clampSelection({
      x: selection.x,
      y: selection.y,
      width: Math.max(MIN_SIZE, nextW),
      height: Math.max(MIN_SIZE, nextH),
    })
    render()
  }
}

aspectToolbar.addEventListener('pointerdown', (event: PointerEvent) => {
  event.stopPropagation()
})

for (const btn of ratioButtons) {
  btn.addEventListener('click', () => {
    setAspectRatio(btn.dataset.ratio ?? 'free')
  })
}

btnConfirm.addEventListener('click', () => confirm())
btnCancel.addEventListener('click', () => cancel())

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault()
    cancel()
  } else if (event.key === 'Enter') {
    event.preventDefault()
    confirm()
  } else if (event.key === 'a' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    selection = { x: 0, y: 0, width: displayWidth, height: displayHeight }
    render()
  } else if (event.shiftKey && event.code === 'Digit1') {
    setAspectRatio('16:9')
  } else if (event.shiftKey && event.code === 'Digit2') {
    setAspectRatio('4:3')
  } else if (event.shiftKey && event.code === 'Digit3') {
    setAspectRatio('1:1')
  } else if (event.shiftKey && event.code === 'Digit4') {
    setAspectRatio('free')
  } else if (event.shiftKey && event.code === 'Digit5') {
    setAspectRatio('9:16')
  }
})

window.addEventListener('pointerdown', onPointerDown)
window.addEventListener('pointermove', (event) => {
  if (mode === 'none') {
    document.body.style.cursor = cursorFor(hitTest(event.clientX, event.clientY))
  }
})

// Crosshair guide lines before the first drag.
window.addEventListener('pointermove', (event) => {
  if (selection) return
  guide.style.display = 'block'
  lineV.style.left = `${event.clientX}px`
  lineV.style.top = '0px'
  lineV.style.width = '1px'
  lineV.style.height = '100%'
  lineH.style.top = `${event.clientY}px`
  lineH.style.left = '0px'
  lineH.style.height = '1px'
  lineH.style.width = '100%'
})

window.addEventListener('contextmenu', (event) => {
  event.preventDefault()
  cancel()
})

// The overlay must take focus immediately so Escape works without a click.
window.focus()
document.body.focus()
