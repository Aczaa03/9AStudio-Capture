import type {
  AppEvent,
  AppSettings,
  DisplayInfo,
  EncoderCapability,
  FloatingBarState,
  ImageFormat,
  LibraryItem,
  LibraryQuery,
  RecordingOptions,
  RecordingResult,
  RecordingState,
  Rect,
  ScreenshotRequest,
  ScreenshotResult,
  StorageStatus,
  SystemInfo,
  TutorialPreset,
  WindowSourceInfo,
} from '../../shared/types'

export interface EncoderReport {
  encoders: EncoderCapability[]
  ffmpeg: boolean
  ffmpegVersion: string | null
  mouseHook: { available: boolean; error: string | null }
}

export interface Api {
  system: {
    info: () => Promise<SystemInfo>
    storageStatus: () => Promise<StorageStatus>
    openPath: (target: string) => Promise<{ ok: boolean; error: string | null }>
    showItemInFolder: (target: string) => Promise<{ ok: boolean }>
    copyPath: (target: string) => Promise<{ ok: boolean }>
    pickDirectory: () => Promise<{ ok: boolean; path: string | null; error?: string }>
    pickSavePath: (
      defaultName: string,
      format: string,
    ) => Promise<{ ok: boolean; path: string | null }>
    openExternal: (url: string) => Promise<{ ok: boolean }>
  }
  capture: {
    displays: () => Promise<DisplayInfo[]>
    windows: (withThumbnails?: boolean) => Promise<WindowSourceInfo[]>
    thumbnail: (sourceId: string) => Promise<string | null>
    encoders: () => Promise<EncoderReport>
    devices: () => Promise<{ loopbackSupported: boolean }>
    selectArea: () => Promise<Rect | null>
  }
  recording: {
    start: (
      overrides: Partial<RecordingOptions>,
    ) => Promise<{ ok: boolean; error: string | null; sessionId: string | null }>
    pause: () => Promise<{ ok: boolean }>
    resume: () => Promise<{ ok: boolean }>
    stop: () => Promise<RecordingResult>
    state: () => Promise<RecordingState>
    setAudioGain: (payload: {
      mic?: number
      system?: number
      micMuted?: boolean
      systemMuted?: boolean
    }) => void
    pushFrame: (data: ArrayBuffer, position: number) => void
    ready: () => void
    reportState: (patch: Partial<RecordingState>) => void
    reportFailure: (message: string) => void
    finalized: (ok: boolean, error?: string) => void
  }
  floatingBar: {
    show: () => Promise<FloatingBarState>
    hide: () => Promise<FloatingBarState>
    update: (payload: { compact?: boolean; transparent?: boolean }) => Promise<FloatingBarState>
    action: (action: string) => void
  }
  screenshot: {
    capture: (request: ScreenshotRequest) => Promise<ScreenshotResult>
    save: (payload: {
      dataUrl: string
      format: ImageFormat
      quality: number
      path: string | null
    }) => Promise<{ ok: boolean; path: string | null; error: string | null }>
    copy: (dataUrl: string) => Promise<{ ok: boolean }>
  }
  library: {
    list: (query: LibraryQuery) => Promise<{ items: LibraryItem[]; total: number }>
    refresh: () => Promise<{ added: number; removed: number }>
    rename: (
      id: string,
      filename: string,
    ) => Promise<{ ok: boolean; item: LibraryItem | null; error: string | null }>
    remove: (id: string, deleteFile: boolean) => Promise<{ ok: boolean }>
    readImage: (filePath: string) => Promise<{ ok: boolean; dataUrl: string | null; error?: string }>
    exportFile: (
      id: string,
      targetPath: string,
    ) => Promise<{ ok: boolean; path: string | null; error: string | null }>
  }
  settings: {
    get: () => Promise<AppSettings>
    set: (patch: Partial<AppSettings>) => Promise<AppSettings>
    reset: () => Promise<AppSettings>
    savePreset: (preset: TutorialPreset) => Promise<AppSettings>
    deletePreset: (id: string) => Promise<AppSettings>
  }
  window: {
    minimize: () => Promise<{ ok: boolean }>
    maximize: () => Promise<{ ok: boolean; maximized: boolean }>
    close: () => Promise<{ ok: boolean }>
    fullscreen: () => Promise<{ ok: boolean }>
  }
  overlay: {
    confirm: (area: Rect, displayId: number) => void
    cancel: () => void
  }
  events: {
    on: (handler: (event: AppEvent) => void) => () => void
  }
  on: (channel: string, handler: (...args: unknown[]) => void) => () => void
  emit: (channel: string, ...args: unknown[]) => void
}

declare global {
  interface Window {
    api: Api
  }
}

export const api: Api = window.api
