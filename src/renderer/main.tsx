import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { useApp } from './store/app'
import { api } from './lib/api'
import { TitleBar, Sidebar, Toasts, useElapsedTicker } from './components/shell'
import { HomePage } from './pages/HomePage'
import { RecordingPage } from './pages/RecordingPage'
import { ScreenshotPage } from './pages/ScreenshotPage'
import { TutorialPage } from './pages/TutorialPage'
import { LibraryPage } from './pages/LibraryPage'
import { SettingsPage } from './pages/SettingsPage'
import { Spinner } from './components/ui'

function App() {
  const {
    route,
    ready,
    bootError,
    settings,
    initialize,
    applyRecordingState,
    loadLibrary,
    refreshStorage,
    pushToast,
    setLastScreenshot,
  } = useApp()

  useEffect(() => {
    void initialize()
  }, [initialize])

  // Apply appearance settings (theme, accent color, animations) live to CSS tokens.
  useEffect(() => {
    const root = document.documentElement
    const { theme, accent, animations } = settings.appearance
    if (theme === 'dark') {
      root.style.setProperty('--color-bg', '#101319')
      root.style.setProperty('--color-surface', '#161a23')
      root.style.setProperty('--color-card', '#1d222d')
      root.style.setProperty('--color-card-hover', '#232937')
    } else {
      root.style.setProperty('--color-bg', '#08090b')
      root.style.setProperty('--color-surface', '#111318')
      root.style.setProperty('--color-card', '#171a21')
      root.style.setProperty('--color-card-hover', '#1d2129')
    }
    root.style.setProperty('--color-accent', accent || '#8b5cf6')
    root.style.setProperty('--color-accent-hover', accent || '#9d75f8')
    root.style.setProperty('--color-accent-soft', hexAlpha(accent || '#8b5cf6', 0.14))
    root.setAttribute('data-animations', animations ? 'true' : 'false')
  }, [settings.appearance])

  // Subscribe once to every event the main process emits.
  useEffect(() => {
    const unsubscribe = api.events.on((event) => {
      switch (event.type) {
        case 'recording:state':
          applyRecordingState(event.state)
          break
        case 'recording:finished':
          void loadLibrary({ kind: 'all' })
          void refreshStorage()
          break
        case 'recording:error':
          pushToast('error', event.message)
          break
        case 'screenshot:captured':
          setLastScreenshot(event.result)
          break
        case 'library:changed':
          void loadLibrary({ kind: 'all' })
          void refreshStorage()
          break
        case 'toast':
          pushToast(event.level, event.message)
          break
        case 'hotkey':
          break
        default:
          break
      }
    })
    return unsubscribe
  }, [applyRecordingState, loadLibrary, refreshStorage, pushToast, setLastScreenshot])

  useElapsedTicker()

  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--color-bg)]">
        <div className="flex flex-col items-center gap-3 text-[var(--color-dim)]">
          <Spinner size={22} />
          <span className="text-[12px]">กำลังเริ่มต้น…</span>
        </div>
      </div>
    )
  }

  if (bootError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-[var(--color-bg)] px-8 text-center">
        <h1 className="text-[16px] font-semibold">เริ่มต้นไม่สำเร็จ</h1>
        <p className="max-w-md text-[12.5px] text-[var(--color-muted)]">{bootError}</p>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col bg-[var(--color-bg)]">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className="min-w-0 flex-1 overflow-hidden">
          {route === 'home' && <HomePage />}
          {route === 'recording' && <RecordingPage />}
          {route === 'screenshot' && <ScreenshotPage />}
          {route === 'tutorial' && <TutorialPage />}
          {route === 'library' && <LibraryPage />}
          {route === 'settings' && <SettingsPage />}
        </main>
      </div>
      <Toasts />
    </div>
  )
}

const container = document.getElementById('root')
if (container) {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

function hexAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return `rgba(139, 92, 246, ${alpha})`
  const r = parseInt(clean.slice(0, 2), 16) || 139
  const g = parseInt(clean.slice(2, 4), 16) || 92
  const b = parseInt(clean.slice(4, 6), 16) || 246
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}
