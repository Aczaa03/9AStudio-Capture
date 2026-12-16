/** IPC channel names shared by main, preload and renderer. */
export const IPC = {
  // system
  systemInfo: 'system:info',
  storageStatus: 'system:storage-status',
  openPath: 'system:open-path',
  showItemInFolder: 'system:show-item',
  copyPath: 'system:copy-path',
  pickDirectory: 'system:pick-directory',
  pickSavePath: 'system:pick-save-path',
  openExternal: 'system:open-external',

  // displays / sources
  listDisplays: 'capture:list-displays',
  listWindows: 'capture:list-windows',
  listDevices: 'capture:list-devices',
  listEncoders: 'capture:list-encoders',
  captureThumbnail: 'capture:thumbnail',

  // area selection overlay
  selectArea: 'capture:select-area',
  cancelArea: 'capture:cancel-area',

  // recording
  recordingStart: 'recording:start',
  recordingPause: 'recording:pause',
  recordingResume: 'recording:resume',
  recordingStop: 'recording:stop',
  recordingState: 'recording:state',
  recordingPushFrame: 'recording:push-frame',
  recordingPushAudio: 'recording:push-audio',
  recordingPushMouse: 'recording:push-mouse',
  recordingPushWebcam: 'recording:push-webcam',
  /** Recorder page has attached its IPC listeners and can accept a job. */
  recorderListenersReady: 'recorder:listeners-ready',
  recordingReady: 'recording:ready',
  recordingFailed: 'recording:failed',
  recordingFinalize: 'recording:finalize',
  recordingFinalized: 'recording:finalized',
  recordingSetAudioGain: 'recording:set-audio-gain',

  // floating bar
  floatingBarShow: 'floatingbar:show',
  floatingBarHide: 'floatingbar:hide',
  floatingBarUpdate: 'floatingbar:update',
  floatingBarAction: 'floatingbar:action',

  // screenshot
  screenshotCapture: 'screenshot:capture',
  screenshotSave: 'screenshot:save',
  screenshotCopy: 'screenshot:copy',
  screenshotEditorSave: 'screenshot:editor-save',

  // library
  libraryList: 'library:list',
  libraryRename: 'library:rename',
  libraryDelete: 'library:delete',
  libraryRefresh: 'library:refresh',
  libraryThumbnail: 'library:thumbnail',
  libraryReadImage: 'library:read-image',
  libraryExport: 'library:export',

  // settings
  settingsGet: 'settings:get',
  settingsSet: 'settings:set',
  settingsReset: 'settings:reset',
  presetsSave: 'presets:save',
  presetsDelete: 'presets:delete',

  // events
  event: 'app:event',
  windowControl: 'window:control',
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]
