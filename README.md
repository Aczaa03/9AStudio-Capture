<p align="center">
  <img src="assets/banner.png" alt="9AStudio Capture — Capture Everything. Create Anything." width="100%" />
</p>

<p align="center">
  <strong>English</strong> · <a href="README.th.md">ภาษาไทย</a>
</p>

# 9AStudio Capture

**Capture Everything. Create Anything.**

A professional desktop screen recorder, screenshot studio, image annotation editor, and tutorial video creator for **Windows 10 / 11 (x64)**.  
**100% Offline & Local-First** — all video, audio, and image processing stays on your machine with zero cloud uploads and zero telemetry.

[![Download Release](https://img.shields.io/badge/Download-v1.0.0%20Windows%20x64-8B5CF6?style=for-the-badge)](https://github.com/Aczaa03/9AStudio-Capture/releases/tag/v1.0.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-22C55E?style=for-the-badge)](LICENSE)

---

## Table of Contents

1. [Overview & Highlights](#1-overview--highlights)
2. [Features](#2-features)
3. [Architecture](#3-architecture)
4. [Tech Stack](#4-tech-stack)
5. [Installation & Quick Start](#5-installation--quick-start)
6. [Default Global Hotkeys](#6-default-global-hotkeys)
7. [Project Structure](#7-project-structure)
8. [Development & Build Commands](#8-development--build-commands)
9. [Verified Test Results](#9-verified-test-results)
10. [Privacy & Local Storage](#10-privacy--local-storage)

---

## 1. Overview & Highlights

**9AStudio Capture** combines screen recording, screenshot capture, built-in image editing, and a unified Tutorial Recording Mode in a clean, deep-black desktop studio:

- **Ready in a few clicks**: Quick Capture, Quick Screenshot, and Tutorial Presets directly on the Dashboard.
- **True Video Compositing**: Webcam overlay, cursor highlight, and click bursts are composited directly into the recorded video frames without altering your desktop cursor.
- **Hardware-Verified Encoding**: Probes `NVIDIA NVENC`, `Intel QSV`, `AMD AMF`, and `Software (x264/x265)` with real 1-frame encodes so only working encoders are shown.
- **Crash-Safe File Handling**: Uses an ordered positional `FileSink` and an 8-second stall watchdog to recover partial recordings on unexpected crashes.

---

## 2. Features

### 2.1 Main Dashboard
- **Quick Capture**: One-click entry to **Full Screen**, **Selected Area**, or **Application Window** recording, plus an instant **Start Recording** button.
- **Quick Screenshot**: Instant access to Full Screen, Selected Area, and Window screenshots.
- **Quick Tutorial**: Jump directly into Tutorial Mode or apply built-in/custom presets.
- **Recent Files & Storage Status**: Live recent captures list with thumbnails, duration, file size, and free disk space indicator.

### 2.2 Screen Recording
Supports 3 capture modes:
1. **Full Screen** — Multi-monitor detection with DPI scaling support, resolution presets (`Original`, `4K`, `1440p`, `1080p`, `720p`), and FPS (`15`, `24`, `30`, `60`).
2. **Selected Area** — Per-display interactive selection overlay:
   - Automatically hides the main window while selecting an area and restores it immediately after confirming or cancelling (`Esc`).
   - Drag to create, move, and resize with corner handles and live physical pixel dimensions.
   - Built-in **Aspect Ratio Presets** (`Free`, `16:9`, `4:3`, `1:1`, `9:16`) plus `Enter` / `Esc` controls.
   - Displays a **click-through outer recording border** around the selected region during capture (turns dashed amber when paused and stays outside the captured pixels).
3. **Application Window** — Enumerates open windows with live thumbnails and app icons; records at the window's true aspect ratio (no forced 16:9 squishing).

**Recording Start Behavior:**
- Automatically minimizes the main window to the taskbar when recording starts.
- Shows a large **floating on-screen countdown (`3 → 2 → 1`)** over the desktop before capture begins (cancellable mid-countdown).

### 2.3 Floating Control Bar
- Always-on-top, draggable, compact frameless bar protected from capture via `setContentProtection(true)`.
- Displays recording status dot, **live elapsed timer** (pause-aware), FPS, dropped frames, and real-time audio meters (Mic + System).
- Controls: **Pause / Resume**, **Stop**, **Transparent Mode**, **Compact Mode**, and **Hide Controls** (keeps recording running; can be shown again from the TitleBar, Recording page, or System Tray).

### 2.4 Screenshot System
- Capture **Full Screen**, **Selected Area** (pixel-accurate DPI crop), or **Application Window**.
- Supports **PNG**, **JPG**, and **WebP** (real RIFF WebP encoding via FFmpeg `libwebp`).
- Supports **Countdown** (`0 / 3 / 5 / 10s`), **Auto Save**, **Copy to Clipboard**, and **Save As**.
- Instant preview after capture with **Edit**, **Copy**, **Save As**, and **Capture Again** buttons.

### 2.5 Built-in Screenshot Editor
Scene-graph image annotation editor (always preserves the original image until you explicitly save a new copy or choose Save As):
- **12 Tools**:
  1. `Select / Move` — Select and reposition annotations
  2. `Crop` — Crop image and shift existing annotations
  3. `Resize` — Resize canvas with aspect-ratio lock and proportional annotation scaling
  4. `Arrow` — Directional arrow
  5. `Line` — Straight line
  6. `Rectangle` — Box outline
  7. `Circle / Ellipse` — Circular/elliptical outline
  8. `Text` — Multi-line text with selectable font family and font size
  9. `Highlighter` — Semi-transparent marker stroke
  10. `Blur` — Clipped real-pixel Gaussian blur (not a fake overlay)
  11. `Pixelate` — Real downscale/upscale mosaic pixelation
  12. `Color Picker` + `Undo / Redo` (full history snapshots including Crop, Resize, Move, and Delete)
- Adjust stroke width, opacity, zoom (`10%–400%` + Fit to Screen), export format (`PNG / JPG / WEBP`), Copy, and Save As.

### 2.6 Mouse Highlight & Click Effects
- OS-level global mouse tracking via `uiohook-napi` (works across all applications).
- **Cursor Visibility**: Show Cursor, Hide Cursor, or **Highlight Cursor** (customizable halo size, color, and opacity).
- **Click Effects**: Independent **Ripple**, **Pulse**, or **Flash** animations with custom color, size, and duration for **Left Click**, **Right Click**, and **Double Click**.

### 2.7 Tutorial Recording Mode
Unified single-page studio combining screen source, audio mixer, webcam overlay, and mouse effects:
- **5 Built-in Presets**: `Software Tutorial`, `Gaming Tutorial`, `Presentation`, `Webcam Commentary`, `Screen Only`.
- **Custom Presets**: Save and manage your own configurations.

### 2.8 Audio Engine & Webcam System
- **System Audio**: Real Windows WASAPI Loopback capture via `setDisplayMediaRequestHandler` + `getDisplayMedia`.
- **Microphone**: Device selection, live Gain (`0–200%`), live Mute/Unmute during recording, Mic Test with level meter, and optional **Noise Gate** with adjustable threshold.
- **Audio Modes**: `System Only`, `Microphone Only`, `Both`, `No Audio`.
- **Webcam Overlay**: Multi-camera detection, live preview, mirror toggle, Circle or Rounded Rectangle shape, **Resolution (`480p / 720p / 1080p`)** & **FPS (`15 / 24 / 30 / 60`)** selection, scale/opacity sliders, 4 corner presets, and **Custom Position** (interactive 16:9 drag pad).

### 2.9 Video Encoding
- Formats: **MP4** (H.264 + AAC), **MKV** (FFmpeg `-c copy` remux or transcode), and **WebM**.
- Quality presets (`Low`, `Medium`, `High`, `Ultra`) + advanced **Bitrate Override** and **Keyframe Interval**.
- Hardware & software encoders: `h264_nvenc`, `hevc_nvenc`, `av1_nvenc`, `h264_qsv`, `hevc_qsv`, `av1_qsv`, `h264_amf`, `hevc_amf`, `av1_amf`, `libx264`, `libx265`, `libaom-av1`.

### 2.10 Recording Library & Settings
- **Recording Library**: Backed by SQLite (`sql.js`), automatic video/image thumbnails, search, sort, media-type filters, built-in video/image preview player, **Edit Image** in editor, rename on disk, **Export**, copy path, open containing folder, and delete.
- **Settings**: UI Language (`Thai / English`), Start with Windows, Minimize to Tray, Notifications, Output Directory, Filename Templates, Minimum Disk Space Guard, **Auto Cleanup (opt-in, off by default)**, Theme (`Deep Black / Dark`), Accent Color, Animation toggle, and customizable Global Hotkeys.

---

## 3. Architecture

```
┌────────────────────────────────────────────────────────────────────┐
│  Main Process (Node.js / Electron)                                 │
│  · Main Window, System Tray & Global Hotkeys                       │
│  · RecordingSession — state machine, preflight, crash watchdog     │
│  · DisplayMediaHandler — WASAPI loopback & screen/window routing   │
│  · Screen Overlays — floating countdown & click-through area frame │
│  · FileSink — ordered positional disk writer                       │
│  · SQLite Library (sql.js WASM) + Auto Cleanup                     │
│  · FFmpeg Engine — encoder probe, remux/transcode, WebP, thumbnail │
│  · uiohook-napi — OS-level global mouse tracking                   │
└─────────────────────────────────┬──────────────────────────────────┘
                                  │ Typed IPC (contextIsolation + preload)
┌─────────────────────────────────▼──────────────────────────────────┐
│  Renderer Windows                                                  │
│  · index.html        → Dashboard UI (React + Zustand + Tailwind)   │
│  · recorder.html     → Off-screen Capture, WebAudio & Compositor   │
│  · overlay.html      → Per-display Area Selector + Aspect Presets  │
│  · floating-bar.html → Always-on-top Recording Control Bar         │
└────────────────────────────────────────────────────────────────────┘
```

---

## 4. Tech Stack

| Layer | Technology |
|---|---|
| Desktop Shell | Electron 45 (x64) |
| Frontend UI | React 19, TypeScript, Tailwind CSS v4, Lucide Icons |
| State Management | Zustand |
| Bundler | Vite + esbuild |
| Database | SQLite via `sql.js` (WASM) |
| Media & Encoding | Chromium MediaRecorder (H.264/AAC, VP9/Opus) + `ffmpeg-static` (6.1.1) |
| Global Input Hook | `uiohook-napi` |
| Packaging | `electron-builder` (NSIS Installer + Portable `.exe`) |

---

## 5. Installation & Quick Start

### End Users (Windows 10 / 11 x64)
Download from [GitHub Releases](https://github.com/Aczaa03/9AStudio-Capture/releases):
- `9AStudio.Capture-1.0.0-x64.exe` — Windows NSIS Installer (creates shortcuts & allows custom install directory)
- `9AStudio.Capture-1.0.0-portable.exe` — Portable executable (double-click to run, no installation required)

### Quick Start
1. Launch **9AStudio Capture**.
2. Choose **Full Screen**, **Selected Area**, or **Application Window** (or click **Start Recording** on Home).
3. The app window minimizes automatically, displays the on-screen countdown, and brings up the Floating Control Bar.
4. Click **Stop** (or press `Ctrl+Shift+S`). Your file is saved to `Videos\9AStudio Capture` and indexed in **Recordings**.

---

## 6. Default Global Hotkeys

| Action | Default Shortcut |
|---|---|
| Start Recording | `Ctrl + Shift + R` |
| Pause / Resume | `Ctrl + Shift + P` |
| Stop Recording | `Ctrl + Shift + S` |
| Full Screen Screenshot | `Ctrl + Shift + 4` |
| Area Screenshot | `Ctrl + Shift + 5` |

All shortcuts can be customized in **Settings → Hotkeys**.

---

## 7. Project Structure

```text
9AStudio Capture/
├── src/
│   ├── main/                       # Electron Main Process
│   │   ├── index.ts                # Entry, IPC handlers, Tray, Hotkeys, Auto-hide
│   │   ├── recorder.ts             # RecordingSession state machine, Countdown & Watchdog
│   │   ├── screen-overlays.ts      # Floating Countdown & Area Frame windows
│   │   ├── capture-sources.ts      # Displays, Windows, DPI scaling helpers
│   │   ├── encoders.ts             # FFmpeg encoder probe, remux, transcode, WebP, thumb
│   │   ├── screenshot.ts           # Full/Area/Window screenshot, clipboard, save
│   │   ├── area-selector.ts        # Multi-display selection overlay controller
│   │   ├── floating-bar.ts         # Floating Control Bar window controller
│   │   ├── mouse-hook.ts           # uiohook-napi OS-level mouse event pipe
│   │   ├── library.ts              # SQLite index (sql.js) & opt-in cleanup
│   │   ├── settings.ts             # Settings store + deep merge + presets
│   │   ├── file-sink.ts            # Ordered positional file writer
│   │   ├── media-utils.ts          # Bitrate, resolution, naming & disk space guard
│   │   └── paths.ts                # AppData & output directory paths
│   ├── preload/index.ts            # Context-isolated typed IPC bridge
│   ├── shared/                     # Shared types, IPC channels & defaults
│   └── renderer/                   # Frontend & Capture Windows
│       ├── recorder/               # Compositor, AudioEngine, MediaRecorderPipeline, MouseEffects
│       ├── overlay/                # Area selection canvas & aspect ratio toolbar
│       ├── floating-bar/           # Floating bar React UI
│       ├── components/             # UI primitives, Shell, Panels, Pickers, ScreenshotEditor
│       ├── pages/                  # Home, Recording, Screenshot, Tutorial, Library, Settings
│       └── store/app.ts            # Zustand application store
├── scripts/                        # Build scripts, icon generator & automated test suites
├── assets/                         # Repository banner & media assets
├── build/                          # App icon (.ico / .png) & license.txt
├── electron-builder.json           # NSIS + Portable Windows build config
├── vite.config.mts                 # Multi-entry Vite config
└── tsconfig.json
```

---

## 8. Development & Build Commands

> **Prerequisites:** Node.js 20+, Windows 10/11 (x64)

```bash
# 1. Install dependencies
npm install
npm approve-scripts esbuild ffmpeg-static uiohook-napi electron-winstaller
npm rebuild esbuild ffmpeg-static uiohook-napi

# 2. Typecheck & build
npm run typecheck
npm run build

# 3. Start in development
npm start

# 4. Run automated verification suites (real Electron + FFmpeg)
npm run test:smoke          # Displays, FFmpeg, hardware encoders, uiohook
npm run test:integration    # IPC recording, Floating Bar timer, FFmpeg frame decode
npm run test:screenshot     # PNG/JPG/WebP capture, clipboard, Screenshot Editor UI
npm run test:features       # Countdown overlay, Area frame, MKV+HEVC, Window aspect, Auto-hide

# 5. Package Windows executables
npm run dist                # Build NSIS installer & Portable .exe in release/
npm run dist:portable       # Build Portable .exe only
```

---

## 9. Verified Test Results

Tested on Windows 11 (x64) at `2560×1080`:

- **`npm run test:smoke`**: Passed — verified `h264_nvenc`, `hevc_nvenc`, `libx264`, `libx265`, FFmpeg `6.1.1`, and `uiohook-napi`.
- **`npm run test:integration`**: **10/10 checks passed** — full IPC recording, live Floating Bar timer (`00:04`), and FFmpeg frame decode (`1706×720` H.264 MP4).
- **`npm run test:screenshot`**: **15/15 checks passed** — full screen `2560×1080`, area crop `400×300`, JPG & real **WebP** output (`Video: webp`), clipboard copy, Screenshot Editor visibility at `1100×720`, and text annotation commit.
- **`npm run test:features`**: **12/12 checks passed** — auto-minimize + floating countdown (`3 → 2 → 1`) + cancel, outer recording area frame (`648×488`) lifecycle, Area `640×480` MKV + `hevc_nvenc`, Window `800×600` native aspect (`784×560`), and `selectArea()` window auto-hide/restore.

---

## 10. Privacy & Local Storage

- **Local Processing Only** — All captures, audio mixes, and edits stay strictly on your PC.
- **No Cloud / No Telemetry** — Zero external analytics or background uploads.
- **Auto Cleanup Off by Default** — Old files are only removed if explicitly enabled in Settings.

Local storage paths:
- Configuration & library database: `%APPDATA%\9astudio-capture\` (`settings.json`, `library.sqlite`, `thumbnails/`)
- Media output folder: `Videos\9AStudio Capture` (configurable in **Settings → Storage**)

---

## 11. License

Licensed under the [MIT License](LICENSE). Third-party components such as FFmpeg (`ffmpeg-static`) remain under their respective licenses (see [build/license.txt](build/license.txt)).
