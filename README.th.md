<p align="center">
  <img src="assets/banner.png" alt="9AStudio Capture — Capture Everything. Create Anything." width="100%" />
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>ภาษาไทย</strong>
</p>

# 9AStudio Capture

**Capture Everything. Create Anything.**

[![Download Release](https://img.shields.io/badge/Download-v1.0.0%20Windows%20x64-8B5CF6?style=for-the-badge)](https://github.com/Aczaa03/9AStudio-Capture/releases/tag/v1.0.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-22C55E?style=for-the-badge)](LICENSE)

โปรแกรมบันทึกหน้าจอ จับภาพหน้าจอ แก้ไขภาพ และสร้างวิดีโอสอนการใช้งานระดับมืออาชีพสำหรับ **Windows 10 / 11 (x64)**  
ทำงานแบบ **Offline 100%** ประมวลผลภายในเครื่องทั้งหมด ไม่อัปโหลดข้อมูลขึ้นคลาวด์ และไม่มี Telemetry

---

## สารบัญ

1. [ภาพรวมและจุดเด่นของโปรแกรม](#1-ภาพรวมและจุดเด่นของโปรแกรม)
2. [ฟังก์ชันการทำงานทั้งหมด](#2-ฟังก์ชันการทำงานทั้งหมด)
3. [สถาปัตยกรรมระบบ (Architecture)](#3-สถาปัตยกรรมระบบ-architecture)
4. [เทคโนโลยีที่ใช้ (Tech Stack)](#4-เทคโนโลยีที่ใช้-tech-stack)
5. [การติดตั้งและการใช้งาน](#5-การติดตั้งและการใช้งาน)
6. [คีย์ลัดเริ่มต้น (Global Hotkeys)](#6-คีย์ลัดเริ่มต้น-global-hotkeys)
7. [โครงสร้างโปรเจกต์](#7-โครงสร้างโปรเจกต์)
8. [คำสั่งสำหรับนักพัฒนาและการ Build](#8-คำสั่งสำหรับนักพัฒนาและการ-build)
9. [ผลการทดสอบจริง](#9-ผลการทดสอบจริง)
10. [ความเป็นส่วนตัวและข้อมูลในเครื่อง](#10-ความเป็นส่วนตัวและข้อมูลในเครื่อง)

---

## 1. ภาพรวมและจุดเด่นของโปรแกรม

**9AStudio Capture** ออกแบบมาเพื่อตอบโจทย์ทั้งการบันทึกวิดีโอหน้าจอ การจับภาพและตกแต่งภาพทันที รวมถึงการทำวิดีโอสอนการใช้งาน (Tutorial Mode) โดยรวมเครื่องมือที่จำเป็นไว้ในหน้าจอเดียว:

- **พร้อมใช้งานในไม่กี่คลิก**: มีหน้า Dashboard พร้อม Quick Capture, Quick Screenshot และ Tutorial Presets
- **Composite จริงลงในวิดีโอ**: เว็บแคม, ไฮไลต์เมาส์ และเอฟเฟกต์คลิก ถูกผสานลงในเฟรมวิดีโอจริงโดยไม่รบกวนเคอร์เซอร์บนเดสก์ท็อป
- **ประหยัดทรัพยากร & ตรวจสอบ Hardware Encoder จริง**: ทดสอบเข้ารหัสจริงกับ `NVIDIA NVENC`, `Intel QSV`, `AMD AMF` และ `Software (x264/x265)` แสดงเฉพาะตัวที่ใช้งานได้จริงบนเครื่อง
- **ป้องกันไฟล์เสียหาย**: มี FileSink และ Watchdog กู้คืนไฟล์บางส่วนอัตโนมัติหากเกิดข้อผิดพลาดระหว่างบันทึก

---

## 2. ฟังก์ชันการทำงานทั้งหมด

### 2.1 หน้าหลัก (Dashboard)
- **Quick Capture**: เริ่มตั้งค่าบันทึกได้ทันที 3 รูปแบบ (Full Screen, Selected Area, Application Window) พร้อมปุ่ม **เริ่มบันทึกทันที**
- **Quick Screenshot**: ทางลัดจับภาพหน้าจอทั้ง 3 โหมด พร้อมคัดลอกลงคลิปบอร์ดและบันทึกอัตโนมัติ
- **Quick Tutorial**: ปุ่มลัดเข้าสู่โหมดสอนงานและโหลด Preset ยอดนิยมทันที
- **Recent Files**: แสดงไฟล์วิดีโอและภาพล่าสุดพร้อม Thumbnail, ความยาว และขนาดไฟล์
- **Storage Status**: แสดงพื้นที่ว่างคงเหลือบนดิสก์และโฟลเดอร์ปลายทางแบบเรียลไทม์

### 2.2 การบันทึกวิดีโอหน้าจอ (Screen Recording)
รองรับ 3 โหมดหลัก:
1. **Full Screen** — ตรวจจับหน้าจอทั้งหมดบนเครื่อง รองรับ Multi-Monitor และ DPI Scaling เลือกความละเอียด (`Original`, `4K`, `1440p`, `1080p`, `720p`) และ FPS (`15`, `24`, `30`, `60`)
2. **Selected Area** — ระบบ Overlay เลือกพื้นที่:
   - ซ่อนหน้าต่างโปรแกรมหลักอัตโนมัติขณะลากเลือกพื้นที่ และคืนหน้าต่างกลับมาเมื่อเลือกเสร็จ
   - ลากสร้างกรอบ, ย้ายตำแหน่ง, ปรับขนาดจากมุมทั้ง 4 ด้าน พร้อมแสดงขนาดเป็น Pixel จริง
   - มีแถบ **Aspect Ratio Presets** (`Free`, `16:9`, `4:3`, `1:1`, `9:16`) ยืนยันด้วย `Enter` / ยกเลิกด้วย `Esc`
   - ระหว่างบันทึกจะแสดง **กรอบพื้นที่แบบทะลุเมาส์ (Click-through Border)** รอบนอกพื้นที่ที่กำลังบันทึก (เปลี่ยนเป็นสีส้มเมื่อ Pause และไม่ติดเข้าไปในวิดีโอ)
3. **Application Window** — ตรวจจับหน้าต่างโปรแกรมที่เปิดอยู่ พร้อมแสดง Icon และ Preview จริง บันทึกเฉพาะหน้าต่างนั้นตามสัดส่วนความละเอียดจริงของหน้าต่าง (ไม่บีบเข้ากรอบ 16:9)

**พฤติกรรมขณะเริ่มบันทึก:**
- ยุบหน้าต่างโปรแกรมหลักลง Taskbar อัตโนมัติเมื่อเริ่มบันทึก
- แสดง **ตัวเลขนับถอยหลังลอยตัวขนาดใหญ่ (`3 → 2 → 1`)** บนหน้าจอก่อนเริ่มจับภาพจริง (ยกเลิกได้ทันที)

### 2.3 แถบควบคุมลอย (Floating Control Bar)
- ลอยอยู่เหนือหน้าต่างอื่นตลอดเวลา (`Always on Top`), ลากย้ายตำแหน่งได้อิสระ และมี `setContentProtection(true)` กันติดเข้าไปในวิดีโอ
- แสดงไฟสถานะบันทึก/Pause, **ตัวจับเวลาแบบเรียลไทม์**, FPS, Dropped Frames และ Audio Level Meter (Mic + System)
- ปุ่มควบคุม: **Pause / Resume**, **Stop**, **โหมดโปร่งใส (Transparent Mode)**, **โหมดกะทัดรัด (Compact Mode)** และ **ซ่อนแถบควบคุม (Hide Controls)** โดยการบันทึกยังทำงานต่อเนื่อง (เรียกกลับมาแสดงได้จาก TitleBar, หน้าบันทึก หรือ System Tray)

### 2.4 ระบบจับภาพหน้าจอ (Screenshot System)
- รองรับ **Full Screen**, **Selected Area** (ครอปแม่นยำระดับ Pixel) และ **Application Window**
- บันทึกได้ทั้ง **PNG**, **JPG** และ **WebP** (เข้ารหัส WebP จริงผ่าน FFmpeg `libwebp`)
- รองรับ **Countdown** (`0 / 3 / 5 / 10` วินาที), **Auto Save**, **Copy to Clipboard** และ **Save As**
- แสดงภาพตัวอย่างทันทีหลังจับภาพ พร้อมปุ่ม **แก้ไข (Edit)**, **คัดลอก**, **บันทึกเป็น** และ **จับใหม่**

### 2.5 โปรแกรมแก้ไขภาพ (Screenshot Editor)
Image Annotation Editor ในตัวแบบ Scene Graph (รักษาภาพต้นฉบับไว้เสมอจนกว่าจะสั่งบันทึกไฟล์ใหม่/Save As):
- **เครื่องมือครบ 12 รายการ**:
  1. `Select / Move` (เลือกและลากย้ายวัตถุ)
  2. `Crop` (ครอปภาพพร้อมปรับพิกัดวัตถุตาม)
  3. `Resize` (ปรับขนาดภาพพร้อมตัวเลือกล็อกสัดส่วนและสเกลวัตถุตามอัตโนมัติ)
  4. `Arrow` (ลูกศร)
  5. `Line` (เส้นตรง)
  6. `Rectangle` (สี่เหลี่ยม)
  7. `Circle / Ellipse` (วงกลม/วงรี)
  8. `Text` (ข้อความ — เลือก Font และขนาดตัวอักษรได้)
  9. `Highlighter` (ปากกาเน้นข้อความ)
  10. `Blur` (เบลอภาพจริงในระดับพิกเซลแบบมี Clipping ไม่ใช่แค่ Overlay)
  11. `Pixelate` (ทำโมเสกพิกเซลจริงจากภาพต้นฉบับ)
  12. `Color Picker` + `Undo / Redo` (History Snapshot ครบทุกคำสั่ง รวมถึง Crop, Resize และ Delete)
- ปรับสี, ความหนาเส้น, ความทึบ (Opacity), Zoom (`10%–400%` + Fit to Screen), เลือกฟอร์แมตส่งออก (`PNG / JPG / WEBP`), คัดลอกลงคลิปบอร์ด และบันทึกเป็น (Save As)

### 2.6 เอฟเฟกต์เมาส์ (Mouse Highlight & Click Effects)
- จับตำแหน่งและเหตุการณ์คลิกเมาส์ระดับ OS ด้วย `uiohook-napi` ทำงานได้แม้ใช้งานอยู่บนโปรแกรมอื่น
- **Cursor Visibility**: แสดงเคอร์เซอร์, ซ่อนเคอร์เซอร์ หรือ **ไฮไลต์เคอร์เซอร์** (วงกลมเรืองแสง ปรับขนาด/สี/Opacity ได้)
- **Click Effects**: แยกปรับสี ขนาด ระยะเวลา และสไตล์ (**Ripple**, **Pulse**, **Flash**) สำหรับ **Left Click**, **Right Click** และ **Double Click**

### 2.7 โหมดสอนงาน (Tutorial Mode)
รวมทุกแหล่งบันทึกและเอฟเฟกต์ไว้ในหน้าเดียว:
- เลือกแหล่งภาพ, Audio Mixer, Webcam Overlay และ Mouse Effects พร้อมกัน
- **5 Built-in Presets**: `Software Tutorial`, `Gaming Tutorial`, `Presentation`, `Webcam Commentary`, `Screen Only`
- **Custom Presets**: บันทึกการตั้งค่าของตัวเองเก็บไว้ใช้งานซ้ำหรือลบได้

### 2.8 ระบบเสียงและเว็บแคม (Audio Engine & Webcam System)
- **System Audio**: จับเสียงระบบจริงผ่าน WASAPI Loopback (`setDisplayMediaRequestHandler` + `getDisplayMedia`)
- **Microphone**: เลือกอุปกรณ์, ปรับ Gain (`0–200%`) และ Mute/Unmute แบบเรียลไทม์ระหว่างอัด, ปุ่มทดสอบไมค์พร้อม Level Meter และ **Noise Gate** ตัดเสียงรบกวนเบาๆ อัตโนมัติ
- **Audio Modes**: `System Only`, `Microphone Only`, `Both`, `No Audio`
- **Webcam Overlay**: ตรวจจับกล้องหลายตัว, Live Preview, Mirror, ทรงวงกลม/สี่เหลี่ยมมน, เลือกความละเอียด (`480p / 720p / 1080p`) และ FPS (`15 / 24 / 30 / 60`), ปรับขนาด/Opacity และเลือกตำแหน่งได้ทั้ง 4 มุม หรือลากวาง **ตำแหน่งกำหนดเอง (Custom Position)** บนกรอบ 16:9 (กล้องหลุดระหว่างอัดไม่ทำให้การบันทึกหยุด)

### 2.9 การเข้ารหัสวิดีโอ (Video Encoding)
- รูปแบบไฟล์: **MP4** (H.264 + AAC), **MKV** (Remux `-c copy` หรือ Transcode ด้วย FFmpeg) และ **WebM**
- คุณภาพ: `Low`, `Medium`, `High`, `Ultra` + ตั้งค่าขั้นสูง **Bitrate Override** และ **Keyframe Interval**
- ตรวจจับ Encoder ที่ใช้ได้จริงด้วย 1-frame encode probe: `h264_nvenc`, `hevc_nvenc`, `av1_nvenc`, `h264_qsv`, `hevc_qsv`, `av1_qsv`, `h264_amf`, `hevc_amf`, `av1_amf`, `libx264`, `libx265`, `libaom-av1`

### 2.10 คลังไฟล์และการตั้งค่า (Recording Library & Settings)
- **Recording Library**: จัดเก็บ index ด้วย SQLite (`sql.js`) สร้าง Thumbnail อัตโนมัติ, ค้นหา, เรียงลำดับ, แยกดูเฉพาะวิดีโอ/ภาพ, Preview Player ในตัว, แก้ไขภาพจากคลังด้วย Editor, เปลี่ยนชื่อไฟล์จริงบนดิสก์, ส่งออก (Export), คัดลอกพาธ, เปิดโฟลเดอร์ และลบไฟล์
- **Settings**: ภาษา (`ไทย / English`), เปิดพร้อม Windows, ย่อลง System Tray, แจ้งเตือน, โฟลเดอร์บันทึก, Template ชื่อไฟล์, Minimum Free Space Guard, **Auto Cleanup (Opt-in, ปิดเป็นค่าเริ่มต้น)**, ธีม (`Deep Black / Dark`), Accent Color, Animation toggle และตั้งค่า Hotkeys ได้เอง

---

## 3. สถาปัตยกรรมระบบ (Architecture)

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

## 4. เทคโนโลยีที่ใช้ (Tech Stack)

| ชั้นงาน | เทคโนโลยี |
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

## 5. การติดตั้งและการใช้งาน

### สำหรับผู้ใช้ทั่วไป
ดาวน์โหลดไฟล์ติดตั้งจากหน้า [Releases](https://github.com/Aczaa03/9AStudio-Capture/releases):
- `9AStudio.Capture-1.0.0-x64.exe` — ตัวติดตั้ง Windows (NSIS) เลือกโฟลเดอร์ติดตั้งได้และสร้าง Shortcut อัตโนมัติ
- `9AStudio.Capture-1.0.0-portable.exe` — เวอร์ชันพกพา ดับเบิลคลิกใช้งานได้ทันทีไม่ต้องติดตั้ง

### ขั้นตอนใช้งานด่วน
1. เปิดโปรแกรม **9AStudio Capture**
2. เลือกโหมดที่ต้องการจากหน้าหลัก (`Full Screen`, `Selected Area`, `Application Window`) หรือกด **เริ่มบันทึกทันที**
3. หน้าต่างโปรแกรมจะยุบลงและนับถอยหลังบนหน้าจอ จากนั้นแถบควบคุมลอยจะปรากฏขึ้น
4. กด **Stop** (หรือ `Ctrl+Shift+S`) เพื่อสิ้นสุดการบันทึก ไฟล์จะถูกบันทึกใน `Videos\9AStudio Capture` และแสดงในเมนู **ไฟล์ของฉัน** ทันที

---

## 6. คีย์ลัดเริ่มต้น (Global Hotkeys)

| การทำงาน | คีย์ลัดเริ่มต้น |
|---|---|
| เริ่มบันทึกหน้าจอ | `Ctrl + Shift + R` |
| หยุดชั่วคราว / บันทึกต่อ | `Ctrl + Shift + P` |
| หยุดบันทึก | `Ctrl + Shift + S` |
| จับภาพหน้าจอเต็มจอ | `Ctrl + Shift + 4` |
| จับภาพแบบเลือกพื้นที่ | `Ctrl + Shift + 5` |

สามารถปรับแต่งคีย์ลัดทั้งหมดได้ที่เมนู **ตั้งค่า → คีย์ลัด**

---

## 7. โครงสร้างโปรเจกต์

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

## 8. คำสั่งสำหรับนักพัฒนาและการ Build

> **ความต้องการระบบสำหรับ Build:** Node.js 20+, Windows 10/11 (x64)

```bash
# 1. ติดตั้ง Dependencies
npm install
npm approve-scripts esbuild ffmpeg-static uiohook-napi electron-winstaller
npm rebuild esbuild ffmpeg-static uiohook-napi

# 2. ตรวจสอบ TypeScript และ Build โปรเจกต์
npm run typecheck
npm run build

# 3. เปิดใช้งานในโหมดพัฒนา
npm start

# 4. รันชุดทดสอบอัตโนมัติ (ทดสอบการทำงานจริงผ่าน Electron + FFmpeg)
npm run test:smoke          # ตรวจจอภาพ, FFmpeg, Hardware Encoders, uiohook
npm run test:integration    # ทดสอบบันทึกผ่าน IPC จริง + เวลาบน Floating Bar + FFmpeg decode
npm run test:screenshot     # ทดสอบจับภาพ PNG/JPG/WebP, Clipboard และ Screenshot Editor UI
npm run test:features       # ทดสอบ Countdown, กรอบ Area Frame, MKV+HEVC, Window mode และ Auto-hide

# 5. สร้างไฟล์ติดตั้ง Windows (.exe)
npm run dist                # สร้างทั้ง NSIS Installer และ Portable .exe ใน release/
npm run dist:portable       # สร้างเฉพาะ Portable .exe
```

---

## 9. ผลการทดสอบจริง

ทดสอบบน Windows 11 (x64) ความละเอียด `2560×1080`:

- **`npm run test:smoke`**: ผ่าน — ตรวจจับ `h264_nvenc`, `hevc_nvenc`, `libx264`, `libx265`, FFmpeg `6.1.1` และ `uiohook-napi`
- **`npm run test:integration`**: **10/10 checks passed** — บันทึกวิดีโอผ่าน IPC จริง, ยืนยันตัวนับเวลาบน Floating Bar (`00:04`), ถอดเฟรม `.mp4` (`1706×720`) ด้วย FFmpeg ผ่าน
- **`npm run test:screenshot`**: **15/15 checks passed** — จับภาพเต็มจอ `2560×1080`, Area crop `400×300`, บันทึก JPG, บันทึก **WebP จริง** (`Video: webp`), คัดลอกคลิปบอร์ด, เปิด Screenshot Editor ที่ขนาดหน้าต่าง `1100×720` (ปุ่มบันทึกไม่ถูกบัง) และพิมพ์ข้อความลงภาพได้จริง
- **`npm run test:features`**: **12/12 checks passed** — ย่อหน้าต่าง + นับถอยหลังลอยตัว (`3 → 2 → 1`) + ยกเลิกได้, แสดง/ปิดกรอบพื้นที่รอบนอก (`648×488`) ขณะอัด Area `640×480` แบบ MKV + `hevc_nvenc`, บันทึก Window `800×600` ได้ความละเอียดจริง `784×560` (ไม่บีบสัดส่วน) และซ่อน/คืนหน้าต่างหลักอัตโนมัติขณะเรียก `selectArea()`

---

## 10. ความเป็นส่วนตัวและข้อมูลในเครื่อง

- **Local Processing Only** — วิดีโอ เสียง และภาพหน้าจอทั้งหมดประมวลผลภายในเครื่องเท่านั้น
- **No Cloud / No Telemetry** — ไม่มีการส่งข้อมูลหรือสถิติออกนอกเครื่อง
- **Auto Cleanup ปิดเป็นค่าเริ่มต้น** — จะลบไฟล์เก่าเฉพาะเมื่อผู้ใช้เปิดใช้งานเองในหน้าตั้งค่า

ตำแหน่งเก็บข้อมูลภายในเครื่อง:
- การตั้งค่าและฐานข้อมูล: `%APPDATA%\9astudio-capture\` (`settings.json`, `library.sqlite`, `thumbnails/`)
- ไฟล์วิดีโอและภาพหน้าจอ: `Videos\9AStudio Capture` (เปลี่ยนได้ใน **ตั้งค่า → พื้นที่จัดเก็บ**)

---

## 11. สัญญาอนุญาต (License)

เผยแพร่ภายใต้สัญญาอนุญาต **[MIT License](LICENSE)** ส่วนไลบรารี Third-party เช่น FFmpeg (`ffmpeg-static`) อยู่ภายใต้สัญญาอนุญาตของแต่ละโปรเจกต์ (ดูรายละเอียดใน [build/license.txt](build/license.txt))
