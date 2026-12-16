import { create } from 'zustand'
import type {
  AppSettings,
  DisplayInfo,
  EncoderCapability,
  LibraryItem,
  RecordingOptions,
  RecordingState,
  Rect,
  ScreenshotResult,
  StorageStatus,
  SystemInfo,
  TutorialPreset,
  WindowSourceInfo,
} from '../../shared/types'
import { DEFAULT_SETTINGS, BUILTIN_PRESETS } from '../../shared/defaults'
import { api, type EncoderReport } from '../lib/api'

export type Route =
  | 'home'
  | 'recording'
  | 'screenshot'
  | 'tutorial'
  | 'library'
  | 'settings'

export interface Toast {
  id: string
  level: 'info' | 'success' | 'error'
  message: string
}

interface AppState {
  /* navigation */
  route: Route
  setRoute: (route: Route) => void

  /* bootstrap */
  ready: boolean
  bootError: string | null
  initialize: () => Promise<void>

  /* data */
  settings: AppSettings
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>
  resetSettings: () => Promise<void>
  savePreset: (preset: TutorialPreset) => Promise<void>
  deletePreset: (id: string) => Promise<void>

  displays: DisplayInfo[]
  windows: WindowSourceInfo[]
  encoders: EncoderCapability[]
  encoderReport: EncoderReport | null
  systemInfo: SystemInfo | null
  storage: StorageStatus | null

  refreshDisplays: () => Promise<void>
  refreshWindows: () => Promise<void>
  refreshStorage: () => Promise<void>

  /* recording */
  recording: RecordingState
  draft: RecordingOptions
  setDraft: (patch: Partial<RecordingOptions>) => void
  applyPreset: (preset: TutorialPreset) => void
  startRecording: () => Promise<void>
  pauseRecording: () => Promise<void>
  resumeRecording: () => Promise<void>
  stopRecording: () => Promise<void>
  applyRecordingState: (state: RecordingState) => void

  /* library */
  libraryItems: LibraryItem[]
  libraryTotal: number
  libraryLoading: boolean
  loadLibrary: (query?: { kind?: 'video' | 'image' | 'all'; search?: string; sort?: string }) => Promise<void>

  /* screenshot */
  lastScreenshot: ScreenshotResult | null
  setLastScreenshot: (result: ScreenshotResult | null) => void

  /* toasts */
  toasts: Toast[]
  pushToast: (level: Toast['level'], message: string) => void
  dismissToast: (id: string) => void
}

const initialRecording: RecordingState = {
  status: 'idle',
  sessionId: null,
  startedAt: null,
  elapsedMs: 0,
  countdownRemaining: 0,
  paused: false,
  fps: 0,
  targetFps: 30,
  droppedFrames: 0,
  encodedFrames: 0,
  bitrateKbps: 0,
  outputPath: null,
  error: null,
  audioLevels: { mic: 0, system: 0 },
  webcamActive: false,
  controlsHidden: false,
}

export const useApp = create<AppState>((set, get) => ({
  route: 'home',
  setRoute: (route) => set({ route }),

  ready: false,
  bootError: null,

  settings: DEFAULT_SETTINGS,
  displays: [],
  windows: [],
  encoders: [],
  encoderReport: null,
  systemInfo: null,
  storage: null,
  recording: initialRecording,
  draft: DEFAULT_SETTINGS.recording,
  libraryItems: [],
  libraryTotal: 0,
  libraryLoading: false,
  lastScreenshot: null,
  setLastScreenshot: (lastScreenshot) => set({ lastScreenshot }),
  toasts: [],

  initialize: async () => {
    try {
      const [settings, displays, systemInfo, encoderReport] = await Promise.all([
        api.settings.get(),
        api.capture.displays(),
        api.system.info(),
        api.capture.encoders(),
      ])

      const primary = displays.find((d) => d.primary) ?? displays[0]

      set({
        settings,
        draft: {
          ...settings.recording,
          displayId: settings.recording.displayId || primary?.id || 0,
        },
        displays,
        systemInfo,
        encoders: encoderReport.encoders,
        encoderReport,
        ready: true,
      })

      void get().refreshStorage()
      void get().loadLibrary({ kind: 'all' })
      void get().refreshWindows()
    } catch (err) {
      console.error('[app] initialise failed:', err)
      set({
        bootError: err instanceof Error ? err.message : String(err),
        ready: true,
      })
    }
  },

  updateSettings: async (patch) => {
    const next = await api.settings.set(patch)
    set({ settings: next })
  },

  resetSettings: async () => {
    const next = await api.settings.reset()
    set({ settings: next, draft: next.recording })
  },

  savePreset: async (preset) => {
    const next = await api.settings.savePreset(preset)
    set({ settings: next })
    get().pushToast('success', `บันทึก Preset "${preset.name}" แล้ว`)
  },

  deletePreset: async (id) => {
    const next = await api.settings.deletePreset(id)
    set({ settings: next })
  },

  refreshDisplays: async () => {
    const displays = await api.capture.displays()
    set({ displays })
  },

  refreshWindows: async () => {
    try {
      const windows = await api.capture.windows(true)
      set({ windows })
    } catch (err) {
      console.error('[app] window enumeration failed:', err)
    }
  },

  refreshStorage: async () => {
    try {
      const storage = await api.system.storageStatus()
      set({ storage })
    } catch (err) {
      console.error('[app] storage status failed:', err)
    }
  },

  setDraft: (patch) => {
    const current = get().draft
    set({
      draft: {
        ...current,
        ...patch,
        audio: { ...current.audio, ...(patch.audio ?? {}) },
        webcam: { ...current.webcam, ...(patch.webcam ?? {}) },
        mouse: { ...current.mouse, ...(patch.mouse ?? {}) },
      },
    })
  },

  applyPreset: (preset) => {
    const current = get().draft
    const options = preset.options
    set({
      draft: {
        ...current,
        ...options,
        audio: { ...current.audio, ...(options.audio ?? {}) },
        webcam: { ...current.webcam, ...(options.webcam ?? {}) },
        mouse: { ...current.mouse, ...(options.mouse ?? {}) },
      },
    })
  },

  startRecording: async () => {
    const { draft, pushToast } = get()
    const result = await api.recording.start(draft)
    if (!result.ok) {
      pushToast('error', result.error ?? 'เริ่มบันทึกไม่สำเร็จ')
      return
    }
    pushToast('info', 'เริ่มบันทึกแล้ว')
  },

  pauseRecording: async () => {
    await api.recording.pause()
  },

  resumeRecording: async () => {
    await api.recording.resume()
  },

  stopRecording: async () => {
    const result = await api.recording.stop()
    if (!result.ok && result.error) {
      get().pushToast('error', result.error)
    }
    void get().loadLibrary({ kind: 'all' })
    void get().refreshStorage()
  },

  applyRecordingState: (state) => {
    const previous = get().recording
    set({ recording: state })
    if (previous.status !== state.status && state.status === 'error' && state.error) {
      get().pushToast('error', state.error)
    }
  },

  loadLibrary: async (query = {}) => {
    set({ libraryLoading: true })
    try {
      const result = await api.library.list({
        kind: (query.kind as 'video' | 'image' | 'all') ?? 'all',
        search: query.search,
        sort: (query.sort as 'newest') ?? 'newest',
        limit: 500,
      })
      set({ libraryItems: result.items, libraryTotal: result.total, libraryLoading: false })
    } catch (err) {
      console.error('[app] library load failed:', err)
      set({ libraryLoading: false })
    }
  },

  pushToast: (level, message) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    set({ toasts: [...get().toasts, { id, level, message }] })
    setTimeout(() => {
      set({ toasts: get().toasts.filter((t) => t.id !== id) })
    }, level === 'error' ? 7000 : 4000)
  },

  dismissToast: (id) => {
    set({ toasts: get().toasts.filter((t) => t.id !== id) })
  },
}))

/** All presets: built-in plus the user's saved ones. */
export function allPresets(settings: AppSettings): TutorialPreset[] {
  return [...BUILTIN_PRESETS, ...settings.customPresets]
}
