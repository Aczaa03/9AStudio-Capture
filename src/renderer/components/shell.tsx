import { useEffect, useState } from 'react'
import {
  Home,
  MonitorPlay,
  Camera,
  GraduationCap,
  FolderOpen,
  Settings as SettingsIcon,
  Minus,
  Square,
  X,
  Circle,
  Pause,
  Play,
  Square as StopIcon,
  Eye,
} from 'lucide-react'
import { useApp, type Route } from '../store/app'
import { api } from '../lib/api'
import { cn, formatDuration } from '../lib/format'

const NAV: Array<{ id: Route; labelTh: string; labelEn: string; icon: typeof Home }> = [
  { id: 'home', labelTh: 'หน้าหลัก', labelEn: 'Home', icon: Home },
  { id: 'recording', labelTh: 'บันทึกหน้าจอ', labelEn: 'Screen Recording', icon: MonitorPlay },
  { id: 'screenshot', labelTh: 'จับภาพหน้าจอ', labelEn: 'Screenshot', icon: Camera },
  { id: 'tutorial', labelTh: 'โหมดสอนงาน', labelEn: 'Tutorial Mode', icon: GraduationCap },
  { id: 'library', labelTh: 'ไฟล์ของฉัน', labelEn: 'Recordings', icon: FolderOpen },
  { id: 'settings', labelTh: 'ตั้งค่า', labelEn: 'Settings', icon: SettingsIcon },
]

export function TitleBar() {
  const { recording, pauseRecording, resumeRecording, stopRecording, settings } = useApp()
  const [maximized, setMaximized] = useState(false)
  const active = recording.status === 'recording' || recording.status === 'paused'
  const counting = recording.status === 'countdown'
  const en = settings.general.language === 'en'

  return (
    <div className="app-drag flex h-11 shrink-0 items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-surface)] px-4">
      <div className="flex items-center gap-3">
        <div className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--color-accent)]">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="4" fill="#fff" />
            <circle cx="12" cy="12" r="9" stroke="#fff" strokeWidth="1.8" strokeOpacity="0.55" />
          </svg>
        </div>
        <span className="text-[13px] font-semibold tracking-tight">9AStudio Capture</span>
        <span className="text-[10.5px] text-[var(--color-dim)]">v1.0.0</span>
      </div>

      {counting && (
        <div className="app-no-drag flex items-center gap-2.5 rounded-full border border-[rgba(139,92,246,0.35)] bg-[rgba(139,92,246,0.12)] px-3 py-1">
          <span className="text-[12px] font-medium tabular-nums text-[#c4b1ff]">
            {en ? `Starting in ${recording.countdownRemaining}s` : `เริ่มใน ${recording.countdownRemaining}…`}
          </span>
          <button
            className="text-[11px] text-[var(--color-muted)] hover:text-white"
            onClick={() => void stopRecording()}
          >
            {en ? 'Cancel' : 'ยกเลิก'}
          </button>
        </div>
      )}

      {active && (
        <div className="app-no-drag flex items-center gap-3 rounded-full border border-[rgba(255,69,69,0.28)] bg-[rgba(255,69,69,0.1)] px-3 py-1">
          <span className="h-2 w-2 rounded-full bg-[var(--color-rec)] animate-pulse-rec" />
          <span className="text-[12px] font-medium tabular-nums text-[#ff9a9a]">
            {recording.status === 'paused'
              ? en
                ? 'Paused'
                : 'หยุดชั่วคราว'
              : en
                ? 'Recording'
                : 'กำลังบันทึก'}{' '}
            · {formatDuration(recording.elapsedMs)}
          </span>
          <button
            className="text-[var(--color-muted)] transition-colors hover:text-white"
            onClick={() => (recording.status === 'paused' ? resumeRecording() : pauseRecording())}
            title={recording.status === 'paused' ? 'บันทึกต่อ' : 'หยุดชั่วคราว'}
          >
            {recording.status === 'paused' ? <Play size={12} /> : <Pause size={12} />}
          </button>
          <button
            className="text-[var(--color-rec)] transition-colors hover:text-[#ff8080]"
            onClick={() => void stopRecording()}
            title="หยุดบันทึก"
          >
            <StopIcon size={12} />
          </button>
          {recording.controlsHidden && (
            <button
              className="text-[var(--color-muted)] transition-colors hover:text-white"
              onClick={() => void api.floatingBar.show()}
              title="แสดงแถบควบคุมลอย"
            >
              <Eye size={12} />
            </button>
          )}
        </div>
      )}

      <div className="app-no-drag flex items-center gap-1">
        <button
          className="flex h-7 w-9 items-center justify-center rounded text-[var(--color-muted)] transition-colors hover:bg-white/[0.07] hover:text-white"
          onClick={() => void api.window.minimize()}
          title="ย่อหน้าต่าง"
        >
          <Minus size={13} />
        </button>
        <button
          className="flex h-7 w-9 items-center justify-center rounded text-[var(--color-muted)] transition-colors hover:bg-white/[0.07] hover:text-white"
          onClick={async () => {
            const result = await api.window.maximize()
            setMaximized(Boolean(result.maximized))
          }}
          title={maximized ? 'คืนขนาด' : 'ขยายเต็มจอ'}
        >
          <Square size={11} />
        </button>
        <button
          className="flex h-7 w-9 items-center justify-center rounded text-[var(--color-muted)] transition-colors hover:bg-[var(--color-rec)] hover:text-white"
          onClick={() => void api.window.close()}
          title="ปิด"
        >
          <X size={13} />
        </button>
      </div>
    </div>
  )
}

export function Sidebar() {
  const { route, setRoute, storage, recording, settings } = useApp()
  const busy = recording.status !== 'idle' && recording.status !== 'error'
  const en = settings.general.language === 'en'

  return (
    <aside className="flex w-[212px] shrink-0 flex-col border-r border-[var(--color-border)] bg-[var(--color-surface)]">
      <nav className="flex-1 space-y-1 p-3">
        {NAV.map((item) => {
          const Icon = item.icon
          return (
            <button
              key={item.id}
              className="nav-item"
              data-active={route === item.id}
              onClick={() => setRoute(item.id)}
            >
              <Icon size={16} strokeWidth={1.9} />
              <span className="flex-1">{en ? item.labelEn : item.labelTh}</span>
              {item.id === 'recording' && busy && (
                <Circle size={7} className="fill-[var(--color-rec)] text-[var(--color-rec)]" />
              )}
            </button>
          )
        })}
      </nav>

      <div className="border-t border-[var(--color-border)] p-3">
        <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--color-dim)]">
              {en ? 'Storage' : 'พื้นที่จัดเก็บ'}
            </span>
            <span className="text-[10.5px] text-[var(--color-muted)]">
              {storage ? `${(storage.freeBytes / 1024 ** 3).toFixed(1)} GB ${en ? 'free' : 'ว่าง'}` : '—'}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-[#242a34]">
            <div
              className={cn(
                'h-full rounded-full transition-all duration-500',
                storage && storage.freeBytes / Math.max(1, storage.totalBytes) < 0.1
                  ? 'bg-[var(--color-rec)]'
                  : 'bg-[var(--color-accent)]',
              )}
              style={{
                width: storage
                  ? `${Math.min(100, Math.max(2, (storage.usedBytes / Math.max(1, storage.totalBytes)) * 100))}%`
                  : '2%',
              }}
            />
          </div>
          <p className="mt-2 truncate text-[10.5px] text-[var(--color-dim)]" title={storage?.outputDir}>
            {storage?.outputDir ?? '—'}
          </p>
        </div>
      </div>
    </aside>
  )
}

export function Toasts() {
  const { toasts, dismissToast } = useApp()

  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-50 flex w-[340px] flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={cn(
            'pointer-events-auto animate-slide-up rounded-xl border px-4 py-3 shadow-2xl backdrop-blur-sm',
            toast.level === 'error'
              ? 'border-[rgba(255,69,69,0.35)] bg-[rgba(40,16,18,0.96)]'
              : toast.level === 'success'
                ? 'border-[rgba(34,197,94,0.32)] bg-[rgba(14,32,20,0.96)]'
                : 'border-[var(--color-border)] bg-[rgba(23,26,33,0.97)]',
          )}
        >
          <div className="flex items-start gap-2.5">
            <span
              className={cn(
                'mt-1 h-1.5 w-1.5 shrink-0 rounded-full',
                toast.level === 'error'
                  ? 'bg-[var(--color-rec)]'
                  : toast.level === 'success'
                    ? 'bg-[var(--color-success)]'
                    : 'bg-[var(--color-accent)]',
              )}
            />
            <p className="flex-1 text-[12.5px] leading-relaxed text-[var(--color-text)]">
              {toast.message}
            </p>
            <button
              className="text-[var(--color-dim)] transition-colors hover:text-white"
              onClick={() => dismissToast(toast.id)}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}

/** Ticks smoothly between main-process state pushes while recording. */
export function useElapsedTicker(): void {
  const status = useApp((s) => s.recording.status)
  const applyRecordingState = useApp((s) => s.applyRecordingState)

  useEffect(() => {
    if (status !== 'recording') return
    let last = Date.now()
    const timer = setInterval(() => {
      const now = Date.now()
      const delta = now - last
      last = now
      const current = useApp.getState().recording
      if (current.status === 'recording') {
        applyRecordingState({ ...current, elapsedMs: current.elapsedMs + delta })
      }
    }, 500)
    return () => clearInterval(timer)
  }, [status, applyRecordingState])
}
