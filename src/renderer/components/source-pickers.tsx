import { useEffect, useState } from 'react'
import { Monitor, AppWindow, Crop, RefreshCw, Check, Loader2, Ruler } from 'lucide-react'
import type { CaptureMode, DisplayInfo, Rect, WindowSourceInfo } from '../../shared/types'
import { api } from '../lib/api'
import { cn } from '../lib/format'
import { Button } from './ui'

/* ------------------------------------------------------------- display pick */

export function DisplayPicker({
  displays,
  value,
  onChange,
}: {
  displays: DisplayInfo[]
  value: number
  onChange: (id: number) => void
}) {
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {displays.map((display, index) => {
        const selected = display.id === value
        return (
          <button
            key={display.id}
            onClick={() => onChange(display.id)}
            className={cn(
              'group relative flex flex-col rounded-xl border p-3 text-left transition-all duration-150',
              selected
                ? 'border-[var(--color-accent)] bg-[rgba(139,92,246,0.1)]'
                : 'border-[var(--color-border)] bg-[var(--color-card)] hover:border-[var(--color-border-strong)]',
            )}
          >
            <div className="mb-2.5 flex items-center gap-2">
              <Monitor size={14} className={selected ? 'text-[var(--color-accent)]' : 'text-[var(--color-muted)]'} />
              <span className="text-[12.5px] font-medium">
                {display.label || `จอภาพ ${index + 1}`}
              </span>
              {display.primary && (
                <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[9.5px] text-[var(--color-dim)]">
                  หลัก
                </span>
              )}
              {selected && <Check size={13} className="ml-auto text-[var(--color-accent)]" />}
            </div>
            {/* Proportion hint of the actual resolution. */}
            <div className="mb-2 flex items-center gap-1.5">
              <div
                className="rounded border border-[var(--color-border-strong)] bg-[#0d0f13]"
                style={{
                  width: 44,
                  height: Math.max(16, (44 * display.bounds.height) / display.bounds.width),
                }}
              />
              <div className="text-[11px] leading-tight text-[var(--color-dim)]">
                <div className="tabular-nums">
                  {display.physicalSize.width} × {display.physicalSize.height}
                </div>
                <div>สเกล {Math.round(display.scaleFactor * 100)}%</div>
              </div>
            </div>
          </button>
        )
      })}
    </div>
  )
}

/* -------------------------------------------------------------- window pick */

export function WindowPicker({
  value,
  onChange,
  onRefresh,
}: {
  value: string | null
  onChange: (sourceId: string | null) => void
  onRefresh?: () => void
}) {
  const [windows, setWindows] = useState<WindowSourceInfo[]>([])
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const list = await api.capture.windows(true)
      setWindows(list)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 6000)
    return () => clearInterval(timer)
  }, [])

  return (
    <div>
      <div className="mb-2.5 flex items-center justify-between">
        <span className="text-[11.5px] text-[var(--color-dim)]">
          {loading ? 'กำลังค้นหาหน้าต่าง…' : `พบ ${windows.length} หน้าต่าง`}
        </span>
        <Button
          size="sm"
          variant="ghost"
          icon={<RefreshCw size={12} className={loading ? 'animate-spin' : ''} />}
          onClick={() => {
            void load()
            onRefresh?.()
          }}
        >
          รีเฟรช
        </Button>
      </div>

      {windows.length === 0 && !loading ? (
        <div className="rounded-xl border border-dashed border-[var(--color-border)] px-4 py-8 text-center text-[12.5px] text-[var(--color-dim)]">
          ไม่พบหน้าต่างที่บันทึกได้ เปิดโปรแกรมที่ต้องการก่อนแล้วกดรีเฟรช
        </div>
      ) : (
        <div className="grid max-h-[260px] grid-cols-2 gap-2.5 overflow-y-auto pr-1">
          {windows.map((win) => {
            const selected = win.id === value
            return (
              <button
                key={win.id}
                onClick={() => onChange(win.id)}
                className={cn(
                  'group relative overflow-hidden rounded-xl border text-left transition-all duration-150',
                  selected
                    ? 'border-[var(--color-accent)] bg-[rgba(139,92,246,0.1)]'
                    : 'border-[var(--color-border)] bg-[var(--color-card)] hover:border-[var(--color-border-strong)]',
                )}
              >
                <div className="relative aspect-video w-full overflow-hidden bg-[#0d0f13]">
                  {win.thumbnailDataUrl ? (
                    <img
                      src={win.thumbnailDataUrl}
                      alt={win.name}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-[var(--color-dim)]">
                      <AppWindow size={20} />
                    </div>
                  )}
                  {selected && (
                    <div className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--color-accent)]">
                      <Check size={9} className="text-white" />
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5 px-2.5 py-2">
                  {win.iconDataUrl ? (
                    <img src={win.iconDataUrl} alt="" className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <AppWindow size={12} className="shrink-0 text-[var(--color-dim)]" />
                  )}
                  <span className="truncate text-[11px] text-[var(--color-text)]" title={win.name}>
                    {win.name}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* ---------------------------------------------------------------- area pick */

export function AreaPicker({
  area,
  onSelect,
  displayId,
}: {
  area: Rect | null
  onSelect: (area: Rect | null) => void
  displayId: number
}) {
  const [picking, setPicking] = useState(false)

  const pick = async () => {
    setPicking(true)
    try {
      const result = await api.capture.selectArea()
      if (result) {
        onSelect(result)
      }
    } finally {
      setPicking(false)
    }
  }

  return (
    <div>
      <div
        className={cn(
          'flex items-center gap-3 rounded-xl border p-3.5',
          area
            ? 'border-[var(--color-accent)] bg-[rgba(139,92,246,0.08)]'
            : 'border-dashed border-[var(--color-border)] bg-[var(--color-card)]',
        )}
      >
        <div
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
            area ? 'bg-[rgba(139,92,246,0.16)]' : 'bg-white/[0.05]',
          )}
        >
          <Crop size={16} className={area ? 'text-[var(--color-accent)]' : 'text-[var(--color-dim)]'} />
        </div>
        <div className="min-w-0 flex-1">
          {area ? (
            <>
              <p className="text-[12.5px] font-medium tabular-nums">
                {area.width} × {area.height} px
              </p>
              <p className="mt-0.5 text-[11px] tabular-nums text-[var(--color-dim)]">
                ตำแหน่ง X {area.x}, Y {area.y}
              </p>
            </>
          ) : (
            <>
              <p className="text-[12.5px] font-medium">ยังไม่ได้เลือกพื้นที่</p>
              <p className="mt-0.5 text-[11px] text-[var(--color-dim)]">
                ลากกรอบบนหน้าจอเพื่อกำหนดพื้นที่
              </p>
            </>
          )}
        </div>
        <Button
          size="sm"
          variant={area ? 'secondary' : 'primary'}
          onClick={() => void pick()}
          disabled={picking}
          icon={picking ? <Loader2 size={12} className="animate-spin" /> : <Ruler size={12} />}
        >
          {area ? 'เลือกใหม่' : 'เลือกพื้นที่'}
        </Button>
      </div>
      {area && (
        <button
          className="mt-2 text-[11px] text-[var(--color-dim)] transition-colors hover:text-[var(--color-rec)]"
          onClick={() => onSelect(null)}
        >
          ล้างพื้นที่ที่เลือก
        </button>
      )}
      <p className="mt-2 text-[10.5px] text-[var(--color-dim)]">
        ระหว่างเลือก: <kbd className="rounded bg-white/[0.07] px-1">Enter</kbd> ยืนยัน ·{' '}
        <kbd className="rounded bg-white/[0.07] px-1">Esc</kbd> ยกเลิก ·{' '}
        <kbd className="rounded bg-white/[0.07] px-1">Ctrl+A</kbd> ทั้งจอ
      </p>
    </div>
  )
}

/* ------------------------------------------------------------- mode selector */

export function ModeSelector({
  value,
  onChange,
  disabledModes = [],
}: {
  value: CaptureMode
  onChange: (mode: CaptureMode) => void
  disabledModes?: CaptureMode[]
}) {
  const modes: Array<{ id: CaptureMode; label: string; icon: typeof Monitor; hint: string }> = [
    { id: 'fullscreen', label: 'เต็มหน้าจอ', icon: Monitor, hint: 'บันทึกทั้งหน้าจอ' },
    { id: 'area', label: 'เลือกพื้นที่', icon: Crop, hint: 'กำหนดกรอบเอง' },
    { id: 'window', label: 'หน้าต่าง', icon: AppWindow, hint: 'เฉพาะหน้าต่างที่เลือก' },
  ]

  return (
    <div className="grid grid-cols-3 gap-2">
      {modes.map((mode) => {
        const Icon = mode.icon
        const selected = value === mode.id
        const disabled = disabledModes.includes(mode.id)
        return (
          <button
            key={mode.id}
            disabled={disabled}
            onClick={() => onChange(mode.id)}
            className={cn(
              'flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 transition-all duration-150',
              selected
                ? 'border-[var(--color-accent)] bg-[rgba(139,92,246,0.1)] text-[var(--color-text)]'
                : 'border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-muted)] hover:border-[var(--color-border-strong)] hover:text-[var(--color-text)]',
              disabled && 'cursor-not-allowed opacity-40',
            )}
          >
            <Icon size={16} className={selected ? 'text-[var(--color-accent)]' : ''} />
            <span className="text-[11.5px] font-medium">{mode.label}</span>
          </button>
        )
      })}
    </div>
  )
}