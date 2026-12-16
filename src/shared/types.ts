/**
 * Shared domain contract between the Electron main process, the preload bridge
 * and the React renderer. Everything here is plain serialisable data so it can
 * cross the IPC boundary unchanged.
 */

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Size {
  width: number
  height: number
}

/* ------------------------------------------------------------------ displays */

export interface DisplayInfo {
  id: number
  label: string
  bounds: Rect
  workArea: Rect
  /** Physical pixels per DIP. 1.5 == 150% Windows scaling. */
  scaleFactor: number
  rotation: number
  primary: boolean
  /** Physical pixel size of the display. */
  physicalSize: Size
}

/* ------------------------------------------------------------------- windows */

export interface WindowSourceInfo {
  /** Electron desktopCapturer source id, e.g. "window:1234:0" */
  id: string
  name: string
  appName: string
  iconDataUrl: string | null
  thumbnailDataUrl: string | null
  bounds: Rect
  minimized: boolean
}

/* -------------------------------------------------------------------- audio */

export type AudioMode = 'none' | 'system' | 'mic' | 'both'

export interface DeviceInfo {
  id: string
  label: string
  kind: 'audioinput' | 'audiooutput' | 'videoinput'
  isDefault: boolean
}

/* ------------------------------------------------------------------- webcam */

export type WebcamShape = 'circle' | 'rounded'
export type OverlayCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'custom'

export interface WebcamOptions {
  enabled: boolean
  deviceId: string | null
  /** Width as a fraction of the recorded frame width (0.08 - 0.45). */
  scale: number
  corner: OverlayCorner
  /** Normalised 0..1 position of the overlay centre, used when corner === 'custom'. */
  customX: number
  customY: number
  shape: WebcamShape
  opacity: number
  mirror: boolean
  /** Margin from the frame edge in px at 1080p reference, scaled at render. */
  margin: number
  resolution: '480p' | '720p' | '1080p'
  fps: number
}

/* ------------------------------------------------------------ mouse effects */

export type ClickStyle = 'ripple' | 'pulse' | 'flash'

export interface CursorHighlightOptions {
  enabled: boolean
  /** Radius in px at 1080p reference. */
  size: number
  color: string
  opacity: number
}

export interface ClickEffectOptions {
  enabled: boolean
  style: ClickStyle
  color: string
  /** Effect radius in px at 1080p reference. */
  size: number
  durationMs: number
}

export interface MouseEffectOptions {
  cursorVisibility: 'show' | 'hide' | 'highlight'
  highlight: CursorHighlightOptions
  leftClick: ClickEffectOptions
  rightClick: ClickEffectOptions
  doubleClick: ClickEffectOptions
}

/* ---------------------------------------------------------------- recording */

export type CaptureMode = 'fullscreen' | 'area' | 'window'
export type VideoFormat = 'mp4' | 'mkv' | 'webm'
export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra'
export type ResolutionPreset = 'original' | 2160 | 1440 | 1080 | 720

export interface AudioOptions {
  mode: AudioMode
  micDeviceId: string | null
  /** Output device the system-audio loopback is taken from. */
  systemDeviceId: string | null
  micGain: number
  systemGain: number
  micMuted: boolean
  systemMuted: boolean
  noiseGate: boolean
  noiseGateThreshold: number
  sampleRate: number
  bitrateKbps: number
}

export interface RecordingOptions {
  mode: CaptureMode
  displayId: number
  /** Selected area in DIP screen coordinates (virtual desktop space). */
  area: Rect | null
  windowSourceId: string | null
  fps: number
  resolution: ResolutionPreset
  format: VideoFormat
  /** Encoder id from EncoderCapability, or 'auto'. */
  encoder: string
  quality: QualityPreset
  /** Explicit bitrate override in kbps; null uses the quality preset. */
  bitrateKbps: number | null
  keyframeInterval: number
  audio: AudioOptions
  webcam: WebcamOptions
  mouse: MouseEffectOptions
  countdown: number
  outputDir: string | null
  filename: string | null
}

export interface EncoderCapability {
  id: string
  label: string
  codec: 'h264' | 'hevc' | 'av1'
  vendor: 'nvidia' | 'intel' | 'amd' | 'software'
  hardware: boolean
  available: boolean
  /** Formats this encoder can mux into. */
  formats: VideoFormat[]
}

export type RecordingStatus =
  | 'idle'
  | 'preparing'
  | 'countdown'
  | 'recording'
  | 'paused'
  | 'stopping'
  | 'processing'
  | 'error'

export interface RecordingState {
  status: RecordingStatus
  sessionId: string | null
  startedAt: number | null
  elapsedMs: number
  countdownRemaining: number
  paused: boolean
  fps: number
  targetFps: number
  droppedFrames: number
  encodedFrames: number
  bitrateKbps: number
  outputPath: string | null
  error: string | null
  audioLevels: { mic: number; system: number }
  webcamActive: boolean
  /** True while the floating bar is hidden but capture continues. */
  controlsHidden: boolean
}

export interface RecordingResult {
  ok: boolean
  path: string | null
  durationMs: number
  sizeBytes: number
  width: number
  height: number
  error: string | null
}

/* --------------------------------------------------------------- screenshot */

export type ImageFormat = 'png' | 'jpg' | 'webp'

export interface ScreenshotRequest {
  mode: CaptureMode
  displayId: number
  area: Rect | null
  windowSourceId: string | null
  format: ImageFormat
  quality: number
  countdown: number
  copyToClipboard: boolean
  autoSave: boolean
  savePath: string | null
}

export interface ScreenshotResult {
  ok: boolean
  /** data: URL of the captured image, full resolution. */
  dataUrl: string | null
  width: number
  height: number
  savedPath: string | null
  error: string | null
}

/* ------------------------------------------------------------------ library */

export type MediaKind = 'video' | 'image'

export interface LibraryItem {
  id: string
  kind: MediaKind
  path: string
  filename: string
  sizeBytes: number
  createdAt: number
  durationMs: number | null
  width: number | null
  height: number | null
  fps: number | null
  format: string
  thumbnail: string | null
  tags: string[]
}

export interface LibraryQuery {
  kind?: MediaKind | 'all'
  search?: string
  sort?: 'newest' | 'oldest' | 'largest' | 'smallest' | 'name'
  limit?: number
  offset?: number
}

/* ------------------------------------------------------------------ presets */

export interface TutorialPreset {
  id: string
  name: string
  builtin: boolean
  icon: string
  description: string
  options: Partial<RecordingOptions>
}

/* ----------------------------------------------------------------- settings */

export interface GeneralSettings {
  language: 'th' | 'en'
  startWithWindows: boolean
  minimizeToTray: boolean
  notifications: boolean
  hardwareAcceleration: boolean
}

export interface StorageSettings {
  outputDir: string
  videoNaming: string
  imageNaming: string
  autoCleanup: boolean
  autoCleanupDays: number
  minFreeSpaceGb: number
}

export interface AppearanceSettings {
  theme: 'deep-black' | 'dark'
  accent: string
  animations: boolean
}

export interface HotkeySettings {
  startRecording: string
  pauseRecording: string
  stopRecording: string
  screenshot: string
  areaCapture: string
}

export interface AppSettings {
  general: GeneralSettings
  recording: RecordingOptions
  screenshot: {
    format: ImageFormat
    quality: number
    autoSave: boolean
    copyToClipboard: boolean
    countdown: number
  }
  storage: StorageSettings
  appearance: AppearanceSettings
  hotkeys: HotkeySettings
  /** Saved custom tutorial presets. */
  customPresets: TutorialPreset[]
}

/* -------------------------------------------------------------- system info */

export interface SystemInfo {
  platform: string
  release: string
  arch: string
  cpuModel: string
  cpuCores: number
  totalMemoryGb: number
  freeMemoryGb: number
  appVersion: string
  electronVersion: string
  chromeVersion: string
  isPackaged: boolean
}

export interface StorageStatus {
  outputDir: string
  freeBytes: number
  totalBytes: number
  usedBytes: number
  libraryBytes: number
  itemCount: number
  videoCount?: number
  imageCount?: number
}

/* ------------------------------------------------------------ floating bar */

export interface FloatingBarState {
  visible: boolean
  compact: boolean
  transparent: boolean
  position: { x: number; y: number } | null
}

/* --------------------------------------------------------------- app events */

export type AppEvent =
  | { type: 'recording:state'; state: RecordingState }
  | { type: 'recording:finished'; result: RecordingResult }
  | { type: 'recording:error'; message: string }
  | { type: 'screenshot:captured'; result: ScreenshotResult }
  | { type: 'library:changed' }
  | { type: 'hotkey'; action: keyof HotkeySettings }
  | { type: 'area:selected'; area: Rect; displayId: number }
  | { type: 'area:cancelled' }
  | { type: 'toast'; level: 'info' | 'success' | 'error'; message: string }
