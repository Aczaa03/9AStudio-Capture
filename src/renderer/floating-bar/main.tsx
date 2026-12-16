import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Pause, Play, Square, EyeOff, Minimize2, Maximize2, GripVertical, Mic, Volume2, Blend } from 'lucide-react'
import type { RecordingState } from '../../shared/types'
import './floating-bar.css'

const api = (window as unknown as {
  api: {
    recording: { state: () => Promise<RecordingState> }
    floatingBar: { action: (action: string) => void }
    on: (channel: string, handler: (...args: unknown[]) => void) => () => void
  }
}).api

function formatTime(ms: number): string {
  const total = Math.floor(ms / 1000)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`
}

function FloatingBar() {
  const [state, setState] = useState<RecordingState | null>(null)
  const [compact, setCompact] = useState(false)
  const [transparent, setTransparent] = useState(false)
  const [localElapsedMs, setLocalElapsedMs] = useState(0)

  useEffect(() => {
    void api.recording.state().then((initial) => {
      if (initial) {
        setState(initial)
        setLocalElapsedMs(initial.elapsedMs ?? 0)
      }
    })
    const offState = api.on('floatingbar:state', (payload) => {
      const next = payload as RecordingState
      setState(next)
      setLocalElapsedMs(next.elapsedMs ?? 0)
    })
    const offCompact = api.on('floatingbar:compact', (value) => {
      setCompact(Boolean(value))
    })
    const offTransparent = api.on('floatingbar:transparent', (value) => {
      setTransparent(Boolean(value))
    })
    return () => {
      offState()
      offCompact()
      offTransparent()
    }
  }, [])

  useEffect(() => {
    if (state?.status !== 'recording') return
    let lastTick = Date.now()
    const timer = window.setInterval(() => {
      const now = Date.now()
      const delta = now - lastTick
      lastTick = now
      setLocalElapsedMs((prev) => prev + delta)
    }, 250)
    return () => window.clearInterval(timer)
  }, [state?.status])

  const paused = state?.status === 'paused'
  const elapsed = Math.max(state?.elapsedMs ?? 0, localElapsedMs)

  return (
    <div className={`bar ${transparent ? 'bar--transparent' : ''} ${compact ? 'bar--compact' : ''}`}>
      <div className="bar__grip">
        <GripVertical size={13} />
      </div>

      <div className="bar__status">
        <span className={`dot ${paused ? 'dot--paused' : ''}`} />
        <div className="bar__meta">
          <span className="bar__time">{formatTime(elapsed)}</span>
          {!compact && (
            <span className="bar__sub">
              {paused ? 'หยุดชั่วคราว' : `${state?.fps ?? 0} FPS`}
              {state?.droppedFrames ? ` · drop ${state.droppedFrames}` : ''}
            </span>
          )}
        </div>
      </div>

      {!compact && (
        <div className="bar__levels">
          <div className="level">
            <Mic size={10} />
            <div className="level__track">
              <div
                className="level__fill"
                style={{ width: `${Math.round((state?.audioLevels.mic ?? 0) * 100)}%` }}
              />
            </div>
          </div>
          <div className="level">
            <Volume2 size={10} />
            <div className="level__track">
              <div
                className="level__fill level__fill--sys"
                style={{ width: `${Math.round((state?.audioLevels.system ?? 0) * 100)}%` }}
              />
            </div>
          </div>
        </div>
      )}

      <div className="bar__actions">
        <button
          className="btn-icon"
          title={paused ? 'บันทึกต่อ' : 'หยุดชั่วคราว'}
          onClick={() => api.floatingBar.action(paused ? 'resume' : 'pause')}
        >
          {paused ? <Play size={13} /> : <Pause size={13} />}
        </button>

        <button
          className="btn-icon btn-icon--stop"
          title="หยุดบันทึก"
          onClick={() => api.floatingBar.action('stop')}
        >
          <Square size={11} fill="currentColor" />
        </button>

        <button
          className={`btn-icon ${transparent ? 'btn-icon--active' : ''}`}
          title={transparent ? 'ปิดโหมดโปร่งใส' : 'โหมดโปร่งใส'}
          onClick={() => api.floatingBar.action('transparent')}
        >
          <Blend size={13} />
        </button>

        <button
          className="btn-icon"
          title="ซ่อนแถบควบคุม (บันทึกต่อ)"
          onClick={() => api.floatingBar.action('hide')}
        >
          <EyeOff size={13} />
        </button>

        <button
          className="btn-icon"
          title={compact ? 'ขยายแถบ' : 'ย่อแถบ'}
          onClick={() => api.floatingBar.action('compact')}
        >
          {compact ? <Maximize2 size={12} /> : <Minimize2 size={12} />}
        </button>
      </div>
    </div>
  )
}

const container = document.getElementById('root')
if (container) {
  createRoot(container).render(
    <StrictMode>
      <FloatingBar />
    </StrictMode>,
  )
}
