import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc'
import type {
  AppEvent,
  AppSettings,
  EncoderCapability,
  DisplayInfo,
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
} from '../shared/types'

/**
 * The single, explicit surface the renderer is allowed to touch.
 * No Node APIs leak into the renderer — everything is a typed IPC call.
 */

const invoke = <T>(channel: string, ...args: unknown[]): Promise<T> =>
  ipcRenderer.invoke(channel, ...args) as Promise<T>

const send = (channel: string, ...args: unknown[]): void => {
  ipcRenderer.send(channel, ...args)
}

const api = {
  system: {
    info: () => invoke<SystemInfo>(IPC.systemInfo),
    storageStatus: () => invoke<StorageStatus>(IPC.storageStatus),
    openPath: (target: string) => invoke<{ ok: boolean; error: string | null }>(IPC.openPath, target),
    showItemInFolder: (target: string) => invoke<{ ok: boolean }>(IPC.showItemInFolder, target),
    copyPath: (target: string) => invoke<{ ok: boolean }>(IPC.copyPath, target),
    pickDirectory: () =>
      invoke<{ ok: boolean; path: string | null; error?: string }>(IPC.pickDirectory),
    pickSavePath: (defaultName: string, format: string) =>
      invoke<{ ok: boolean; path: string | null }>(IPC.pickSavePath, { defaultName, format }),
    openExternal: (url: string) => invoke<{ ok: boolean }>(IPC.openExternal, url),
  },

  capture: {
    displays: () => invoke<DisplayInfo[]>(IPC.listDisplays),
    windows: (withThumbnails = true) =>
      invoke<WindowSourceInfo[]>(IPC.listWindows, withThumbnails),
    thumbnail: (sourceId: string) => invoke<string | null>(IPC.captureThumbnail, sourceId),
    encoders: () =>
      invoke<{
        encoders: EncoderCapability[]
        ffmpeg: boolean
        ffmpegVersion: string | null
        mouseHook: { available: boolean; error: string | null }
      }>(IPC.listEncoders),
    devices: () => invoke<{ loopbackSupported: boolean }>(IPC.listDevices),
    selectArea: () => invoke<Rect | null>(IPC.selectArea),
  },

  recording: {
    start: (overrides: Partial<RecordingOptions>) =>
      invoke<{ ok: boolean; error: string | null; sessionId: string | null }>(
        IPC.recordingStart,
        overrides,
      ),
    pause: () => invoke<{ ok: boolean }>(IPC.recordingPause),
    resume: () => invoke<{ ok: boolean }>(IPC.recordingResume),
    stop: () => invoke<RecordingResult>(IPC.recordingStop),
    state: () => invoke<RecordingState>(IPC.recordingState),
    setAudioGain: (payload: {
      mic?: number
      system?: number
      micMuted?: boolean
      systemMuted?: boolean
    }) => send(IPC.recordingSetAudioGain, payload),

    // Used by the recorder window only.
    pushFrame: (data: ArrayBuffer, position: number) =>
      send(IPC.recordingPushFrame, { data, position }),
    ready: () => send(IPC.recordingReady),
    reportState: (patch: Partial<RecordingState>) => send(IPC.recordingState, patch),
    reportFailure: (message: string) => send(IPC.recordingFailed, { message }),
    /** Hand the finished file to the main process in one atomic call. */
    finalize: (ok: boolean, bytes?: ArrayBuffer, error?: string) =>
      invoke<{ ok: boolean; path: string | null; error: string | null }>(IPC.recordingFinalize, {
        ok,
        bytes,
        error,
      }),
  },

  floatingBar: {
    show: () => invoke<FloatingBarState>(IPC.floatingBarShow),
    hide: () => invoke<FloatingBarState>(IPC.floatingBarHide),
    update: (payload: { compact?: boolean; transparent?: boolean }) =>
      invoke<FloatingBarState>(IPC.floatingBarUpdate, payload),
    action: (action: string) => send(IPC.floatingBarAction, action),
  },

  screenshot: {
    capture: (request: ScreenshotRequest) =>
      invoke<ScreenshotResult>(IPC.screenshotCapture, request),
    save: (payload: { dataUrl: string; format: ImageFormat; quality: number; path: string | null }) =>
      invoke<{ ok: boolean; path: string | null; error: string | null }>(IPC.screenshotSave, payload),
    copy: (dataUrl: string) => invoke<{ ok: boolean }>(IPC.screenshotCopy, dataUrl),
  },

  library: {
    list: (query: LibraryQuery) =>
      invoke<{ items: LibraryItem[]; total: number }>(IPC.libraryList, query),
    refresh: () => invoke<{ added: number; removed: number }>(IPC.libraryRefresh),
    rename: (id: string, filename: string) =>
      invoke<{ ok: boolean; item: LibraryItem | null; error: string | null }>(
        IPC.libraryRename,
        { id, filename },
      ),
    remove: (id: string, deleteFile: boolean) =>
      invoke<{ ok: boolean }>(IPC.libraryDelete, { id, deleteFile }),
    readImage: (filePath: string) =>
      invoke<{ ok: boolean; dataUrl: string | null; error?: string }>(IPC.libraryReadImage, filePath),
    exportFile: (id: string, targetPath: string) =>
      invoke<{ ok: boolean; path: string | null; error: string | null }>(IPC.libraryExport, {
        id,
        targetPath,
      }),
  },

  settings: {
    get: () => invoke<AppSettings>(IPC.settingsGet),
    set: (patch: Partial<AppSettings>) => invoke<AppSettings>(IPC.settingsSet, patch),
    reset: () => invoke<AppSettings>(IPC.settingsReset),
    savePreset: (preset: TutorialPreset) => invoke<AppSettings>(IPC.presetsSave, preset),
    deletePreset: (id: string) => invoke<AppSettings>(IPC.presetsDelete, id),
  },

  window: {
    minimize: () => invoke<{ ok: boolean }>(IPC.windowControl, 'minimize'),
    maximize: () => invoke<{ ok: boolean; maximized: boolean }>(IPC.windowControl, 'maximize'),
    close: () => invoke<{ ok: boolean }>(IPC.windowControl, 'close'),
    fullscreen: () => invoke<{ ok: boolean }>(IPC.windowControl, 'fullscreen'),
  },

  overlay: {
    confirm: (area: Rect, displayId: number) => send(IPC.selectArea, { area, displayId }),
    cancel: () => send(IPC.cancelArea),
  },

  events: {
    on: (handler: (event: AppEvent) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, payload: AppEvent) => handler(payload)
      ipcRenderer.on(IPC.event, listener)
      return () => ipcRenderer.removeListener(IPC.event, listener)
    },
  },

  /** Raw channel subscription, used by the recorder / floating bar windows. */
  on: (channel: string, handler: (...args: unknown[]) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, ...args: unknown[]) => handler(...args)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  },

  /** Raw channel emit, used by the recorder window. */
  emit: (channel: string, ...args: unknown[]) => send(channel, ...args),
}

export type PerchApi = typeof api

contextBridge.exposeInMainWorld('api', api)
