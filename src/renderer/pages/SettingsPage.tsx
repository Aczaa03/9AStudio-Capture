import { useEffect, useState } from 'react'
import {
  Settings as SettingsIcon,
  Monitor,
  Mic,
  Camera,
  MousePointer2,
  HardDrive,
  Palette,
  Keyboard,
  Info,
  RotateCcw,
  Check,
  AlertTriangle,
  FolderOpen,
} from 'lucide-react'
import { useApp } from '../store/app'
import { api } from '../lib/api'
import { cn, formatBytes } from '../lib/format'
import { Button, Card, Field, SectionHeader, Select, Slider, Toggle, Badge } from '../components/ui'
import { RecordingFormatPanel, AudioPanel, WebcamPanel, MouseEffectsPanel } from '../components/panels'
import type { AppSettings, DeviceInfo } from '../../shared/types'

type Tab = 'general' | 'recording' | 'audio' | 'screenshot' | 'mouse' | 'storage' | 'appearance' | 'hotkeys' | 'about'

const TABS: Array<{ id: Tab; label: string; icon: typeof SettingsIcon }> = [
  { id: 'general', label: 'ทั่วไป', icon: SettingsIcon },
  { id: 'recording', label: 'การบันทึก', icon: Monitor },
  { id: 'audio', label: 'เสียง', icon: Mic },
  { id: 'screenshot', label: 'จับภาพ', icon: Camera },
  { id: 'mouse', label: 'เอฟเฟกต์เมาส์', icon: MousePointer2 },
  { id: 'storage', label: 'พื้นที่จัดเก็บ', icon: HardDrive },
  { id: 'appearance', label: 'ธีม', icon: Palette },
  { id: 'hotkeys', label: 'คีย์ลัด', icon: Keyboard },
  { id: 'about', label: 'เกี่ยวกับ', icon: Info },
]

export function SettingsPage() {
  const {
    settings,
    updateSettings,
    resetSettings,
    draft,
    setDraft,
    encoders,
    encoderReport,
    systemInfo,
    storage,
    pushToast,
    refreshStorage,
  } = useApp()

  const [tab, setTab] = useState<Tab>('general')
  const [devices, setDevices] = useState<DeviceInfo[]>([])
  const [recordingHotkey, setRecordingHotkey] = useState<string | null>(null)

  useEffect(() => {
    const load = async () => {
      try {
        const stream = await navigator.mediaDevices
          .getUserMedia({ audio: true, video: true })
          .catch(() => null)
        const list = await navigator.mediaDevices.enumerateDevices()
        stream?.getTracks().forEach((t) => t.stop())
        setDevices(
          list
            .filter((d) => ['audioinput', 'audiooutput', 'videoinput'].includes(d.kind))
            .map((d) => ({
              id: d.deviceId,
              label:
                d.label ||
                `${d.kind === 'audioinput' ? 'ไมโครโฟน' : d.kind === 'videoinput' ? 'กล้อง' : 'ลำโพง'} ${d.deviceId.slice(0, 4)}`,
              kind: d.kind as DeviceInfo['kind'],
              isDefault: d.deviceId === 'default',
            })),
        )
      } catch (err) {
        console.error('[settings] device enumeration failed:', err)
      }
    }
    void load()
  }, [])

  const patch = (key: keyof AppSettings, value: unknown) => {
    void updateSettings({ [key]: value } as Partial<AppSettings>)
  }

  const updateRecordingDefault = (recPatch: Partial<AppSettings['recording']>) => {
    setDraft(recPatch)
    const nextRecording = {
      ...settings.recording,
      ...recPatch,
      audio: { ...settings.recording.audio, ...(recPatch.audio ?? {}) },
      webcam: { ...settings.recording.webcam, ...(recPatch.webcam ?? {}) },
      mouse: { ...settings.recording.mouse, ...(recPatch.mouse ?? {}) },
    }
    void updateSettings({ recording: nextRecording })
  }

  return (
    <div className="flex h-full">
      <div className="w-[190px] shrink-0 border-r border-[var(--color-border)] bg-[var(--color-surface)] p-3">
        <div className="space-y-0.5">
          {TABS.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className="nav-item"
                data-active={tab === item.id}
              >
                <Icon size={15} strokeWidth={1.9} />
                <span>{item.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto px-7 py-6">
          <div className="mx-auto max-w-[720px]">
            {tab === 'general' && (
              <div className="space-y-5">
                <SectionHeader title="ทั่วไป" description="การตั้งค่าพื้นฐานของโปรแกรม" />
                <Card className="space-y-4">
                  <Field label="ภาษา">
                    <Select
                      value={settings.general.language}
                      onChange={(value) =>
                        patch('general', { ...settings.general, language: value as 'th' | 'en' })
                      }
                      options={[
                        { value: 'th', label: 'ไทย (Thai)' },
                        { value: 'en', label: 'English' },
                      ]}
                    />
                  </Field>
                  <div className="h-px bg-[var(--color-border)]" />
                  <Toggle
                    checked={settings.general.startWithWindows}
                    onChange={(startWithWindows) =>
                      patch('general', { ...settings.general, startWithWindows })
                    }
                    label="เปิดพร้อม Windows"
                    description="เริ่มโปรแกรมอัตโนมัติเมื่อเข้าสู่ระบบ"
                  />
                  <Toggle
                    checked={settings.general.minimizeToTray}
                    onChange={(minimizeToTray) =>
                      patch('general', { ...settings.general, minimizeToTray })
                    }
                    label="ย่อลงถาดระบบเมื่อปิดหน้าต่าง"
                    description="โปรแกรมยังทำงานอยู่เบื้องหลังเพื่อรอคีย์ลัด"
                  />
                  <Toggle
                    checked={settings.general.notifications}
                    onChange={(notifications) =>
                      patch('general', { ...settings.general, notifications })
                    }
                    label="การแจ้งเตือน"
                    description="แสดงการแจ้งเตือนเมื่อบันทึกเสร็จหรือเกิดข้อผิดพลาด"
                  />
                  <Toggle
                    checked={settings.general.hardwareAcceleration}
                    onChange={(hardwareAcceleration) =>
                      patch('general', { ...settings.general, hardwareAcceleration })
                    }
                    label="เร่งความเร็วฮาร์ดแวร์"
                    description="ใช้ GPU ช่วยประมวลผลภาพ (ต้องรีสตาร์ทโปรแกรม)"
                  />
                </Card>

                <Card className="border-[rgba(255,69,69,0.24)] bg-[rgba(255,69,69,0.04)]">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-[13px] font-semibold">คืนค่าเริ่มต้นทั้งหมด</h3>
                      <p className="mt-1 text-[11.5px] text-[var(--color-muted)]">
                        รีเซ็ตการตั้งค่าทุกหมวดกลับเป็นค่าเริ่มต้น (ไฟล์ที่บันทึกไว้ไม่ถูกลบ)
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="danger"
                      icon={<RotateCcw size={12} />}
                      onClick={async () => {
                        await resetSettings()
                        pushToast('success', 'คืนค่าเริ่มต้นแล้ว')
                      }}
                    >
                      คืนค่า
                    </Button>
                  </div>
                </Card>
              </div>
            )}

            {tab === 'recording' && (
              <div className="space-y-5">
                <SectionHeader title="การบันทึก" description="ค่าเริ่มต้นสำหรับการบันทึกวิดีโอ" />
                <Card>
                  <RecordingFormatPanel
                    draft={settings.recording}
                    encoders={encoders}
                    update={updateRecordingDefault}
                  />
                </Card>
                <Card>
                  <Field label="โหมดเริ่มต้น">
                    <Select
                      value={settings.recording.mode}
                      onChange={(value) =>
                        updateRecordingDefault({ mode: value as typeof draft.mode })
                      }
                      options={[
                        { value: 'fullscreen', label: 'เต็มหน้าจอ' },
                        { value: 'area', label: 'เลือกพื้นที่' },
                        { value: 'window', label: 'หน้าต่าง' },
                      ]}
                    />
                  </Field>
                </Card>
              </div>
            )}

            {tab === 'audio' && (
              <div className="space-y-5">
                <SectionHeader title="เสียง" description="อุปกรณ์และระดับเสียงเริ่มต้น" />
                <Card>
                  <AudioPanel
                    options={settings.recording.audio}
                    update={(p) =>
                      updateRecordingDefault({ audio: { ...settings.recording.audio, ...p } })
                    }
                    devices={devices}
                  />
                </Card>
              </div>
            )}

            {tab === 'screenshot' && (
              <div className="space-y-5">
                <SectionHeader title="การจับภาพ" description="รูปแบบและพฤติกรรมการบันทึกภาพ" />
                <Card className="space-y-4">
                  <Field label="รูปแบบไฟล์เริ่มต้น">
                    <Select
                      value={settings.screenshot.format}
                      onChange={(value) =>
                        patch('screenshot', {
                          ...settings.screenshot,
                          format: value as 'png' | 'jpg' | 'webp',
                        })
                      }
                      options={[
                        { value: 'png', label: 'PNG' },
                        { value: 'jpg', label: 'JPG' },
                        { value: 'webp', label: 'WebP' },
                      ]}
                    />
                  </Field>
                  <Field label={`คุณภาพ · ${settings.screenshot.quality}%`}>
                    <Slider
                      value={settings.screenshot.quality}
                      min={40}
                      max={100}
                      onChange={(quality) => patch('screenshot', { ...settings.screenshot, quality })}
                      suffix="%"
                    />
                  </Field>
                  <div className="h-px bg-[var(--color-border)]" />
                  <Toggle
                    checked={settings.screenshot.autoSave}
                    onChange={(autoSave) => patch('screenshot', { ...settings.screenshot, autoSave })}
                    label="บันทึกอัตโนมัติ"
                    description="บันทึกภาพลงโฟลเดอร์ที่กำหนดทันทีหลังจับภาพ"
                  />
                  <Toggle
                    checked={settings.screenshot.copyToClipboard}
                    onChange={(copyToClipboard) =>
                      patch('screenshot', { ...settings.screenshot, copyToClipboard })
                    }
                    label="คัดลอกลงคลิปบอร์ด"
                  />
                </Card>
              </div>
            )}

            {tab === 'mouse' && (
              <div className="space-y-5">
                <SectionHeader title="เอฟเฟกต์เมาส์" description="ค่าเริ่มต้นของไฮไลต์และเอฟเฟกต์คลิก" />
                <Card>
                  <MouseEffectsPanel
                    options={settings.recording.mouse}
                    update={(p) =>
                      updateRecordingDefault({ mouse: { ...settings.recording.mouse, ...p } })
                    }
                  />
                </Card>
              </div>
            )}

            {tab === 'storage' && (
              <div className="space-y-5">
                <SectionHeader title="พื้นที่จัดเก็บ" description="ตำแหน่งไฟล์และการจัดการพื้นที่" />
                <Card className="space-y-4">
                  <Field label="โฟลเดอร์บันทึก">
                    <div className="flex gap-2">
                      <input
                        className="input flex-1 text-[11.5px]"
                        value={settings.storage.outputDir}
                        readOnly
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<FolderOpen size={12} />}
                        onClick={async () => {
                          const result = await api.system.pickDirectory()
                          if (result.ok && result.path) {
                            patch('storage', { ...settings.storage, outputDir: result.path })
                            setDraft({ outputDir: result.path })
                            void refreshStorage()
                          }
                        }}
                      >
                        เปลี่ยน
                      </Button>
                    </div>
                  </Field>

                  <Field label="รูปแบบชื่อไฟล์วิดีโอ" hint="ใช้ {type} {date} {time} {counter} เป็นตัวแปร">
                    <input
                      className="input"
                      value={settings.storage.videoNaming}
                      onChange={(e) =>
                        patch('storage', { ...settings.storage, videoNaming: e.target.value })
                      }
                    />
                  </Field>

                  <Field label="รูปแบบชื่อไฟล์ภาพ" hint="ใช้ {type} {date} {time} เป็นตัวแปร">
                    <input
                      className="input"
                      value={settings.storage.imageNaming}
                      onChange={(e) =>
                        patch('storage', { ...settings.storage, imageNaming: e.target.value })
                      }
                    />
                  </Field>

                  <Field
                    label={`พื้นที่ว่างขั้นต่ำก่อนเริ่มบันทึก · ${settings.storage.minFreeSpaceGb} GB`}
                  >
                    <Slider
                      value={settings.storage.minFreeSpaceGb}
                      min={1}
                      max={50}
                      onChange={(minFreeSpaceGb) =>
                        patch('storage', { ...settings.storage, minFreeSpaceGb })
                      }
                      suffix="GB"
                    />
                  </Field>

                  <div className="h-px bg-[var(--color-border)]" />

                  <Toggle
                    checked={settings.storage.autoCleanup}
                    onChange={(autoCleanup) => patch('storage', { ...settings.storage, autoCleanup })}
                    label="ลบไฟล์เก่าอัตโนมัติ (ต้องเลือกเอง)"
                    description="ปิดไว้เป็นค่าเริ่มต้น — เปิดเฉพาะเมื่อคุณต้องการ"
                  />

                  {settings.storage.autoCleanup && (
                    <Field label={`ลบไฟล์ที่เก่ากว่า · ${settings.storage.autoCleanupDays} วัน`}>
                      <Slider
                        value={settings.storage.autoCleanupDays}
                        min={7}
                        max={365}
                        onChange={(autoCleanupDays) =>
                          patch('storage', { ...settings.storage, autoCleanupDays })
                        }
                        suffix="วัน"
                      />
                    </Field>
                  )}
                </Card>

                {storage && (
                  <Card>
                    <h3 className="mb-3 text-[13px] font-semibold">สถานะปัจจุบัน</h3>
                    <div className="space-y-1.5 text-[11.5px]">
                      <div className="flex justify-between">
                        <span className="text-[var(--color-dim)]">พื้นที่ว่าง</span>
                        <span className="tabular-nums">{formatBytes(storage.freeBytes)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--color-dim)]">ไฟล์ในคลัง</span>
                        <span className="tabular-nums">{storage.itemCount} ไฟล์</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--color-dim)]">ขนาดรวม</span>
                        <span className="tabular-nums">{formatBytes(storage.libraryBytes)}</span>
                      </div>
                    </div>
                  </Card>
                )}
              </div>
            )}

            {tab === 'appearance' && (
              <div className="space-y-5">
                <SectionHeader title="ธีม" description="รูปลักษณ์ของโปรแกรม" />
                <Card className="space-y-4">
                  <Field label="ธีม">
                    <Select
                      value={settings.appearance.theme}
                      onChange={(value) =>
                        patch('appearance', {
                          ...settings.appearance,
                          theme: value as 'deep-black' | 'dark',
                        })
                      }
                      options={[
                        { value: 'deep-black', label: 'Deep Black (ค่าเริ่มต้น)' },
                        { value: 'dark', label: 'Dark' },
                      ]}
                    />
                  </Field>

                  <Field label="สีหลัก (Accent)">
                    <div className="flex items-center gap-2">
                      {['#8B5CF6', '#3B82F6', '#22C55E', '#F59E0B', '#EC4899', '#EF4444'].map((c) => (
                        <button
                          key={c}
                          onClick={() => patch('appearance', { ...settings.appearance, accent: c })}
                          className={cn(
                            'h-7 w-7 rounded-full border-2 transition-transform hover:scale-110',
                            settings.appearance.accent === c ? 'border-white' : 'border-transparent',
                          )}
                          style={{ background: c }}
                        />
                      ))}
                    </div>
                  </Field>

                  <Toggle
                    checked={settings.appearance.animations}
                    onChange={(animations) => patch('appearance', { ...settings.appearance, animations })}
                    label="เปิดแอนิเมชัน"
                    description="ปิดเพื่อประหยัดทรัพยากรเครื่อง"
                  />
                </Card>
              </div>
            )}

            {tab === 'hotkeys' && (
              <div className="space-y-5">
                <SectionHeader
                  title="คีย์ลัด"
                  description="คลิกที่ช่องแล้วกดชุดคีย์ที่ต้องการเพื่อเปลี่ยน"
                />
                <Card className="space-y-3">
                  {(
                    [
                      ['startRecording', 'เริ่มบันทึก'],
                      ['pauseRecording', 'หยุด/บันทึกต่อ'],
                      ['stopRecording', 'หยุดบันทึก'],
                      ['screenshot', 'จับภาพเต็มจอ'],
                      ['areaCapture', 'จับภาพเลือกพื้นที่'],
                    ] as Array<[keyof AppSettings['hotkeys'], string]>
                  ).map(([key, label]) => (
                    <div key={key} className="flex items-center justify-between gap-3">
                      <span className="text-[12.5px]">{label}</span>
                      <button
                        className={cn(
                          'min-w-[170px] rounded-lg border px-3 py-1.5 text-center text-[11.5px] tabular-nums transition-colors',
                          recordingHotkey === key
                            ? 'border-[var(--color-accent)] bg-[rgba(139,92,246,0.12)] text-[var(--color-accent)]'
                            : 'border-[var(--color-border)] bg-[#0d0f13] text-[var(--color-muted)] hover:border-[var(--color-border-strong)]',
                        )}
                        onClick={() => setRecordingHotkey(key)}
                        onKeyDown={(e) => {
                          if (recordingHotkey !== key) return
                          e.preventDefault()
                          const parts: string[] = []
                          if (e.ctrlKey || e.metaKey) parts.push('CommandOrControl')
                          if (e.shiftKey) parts.push('Shift')
                          if (e.altKey) parts.push('Alt')
                          const keyName = e.key.length === 1 ? e.key.toUpperCase() : e.key
                          if (!['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) {
                            parts.push(keyName)
                            const accelerator = parts.join('+')
                            patch('hotkeys', { ...settings.hotkeys, [key]: accelerator })
                            setRecordingHotkey(null)
                            pushToast('success', `ตั้งคีย์ลัดเป็น ${accelerator}`)
                          }
                        }}
                        onBlur={() => setRecordingHotkey(null)}
                      >
                        {recordingHotkey === key ? 'กดชุดคีย์…' : settings.hotkeys[key]}
                      </button>
                    </div>
                  ))}
                </Card>
                <p className="text-[11px] text-[var(--color-dim)]">
                  คีย์ลัดทำงานทั่วทั้งระบบ แม้โปรแกรมจะถูกย่อลงถาดระบบ
                </p>
              </div>
            )}

            {tab === 'about' && (
              <div className="space-y-5">
                <SectionHeader title="เกี่ยวกับ" description="ข้อมูลระบบและสถานะเอนจิน" />

                <Card>
                  <div className="mb-4 flex items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--color-accent)]">
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                        <circle cx="12" cy="12" r="4.5" fill="#fff" />
                        <circle cx="12" cy="12" r="9" stroke="#fff" strokeWidth="1.8" strokeOpacity="0.55" />
                      </svg>
                    </div>
                    <div>
                      <h3 className="text-[15px] font-semibold">9AStudio Capture</h3>
                      <p className="text-[11.5px] text-[var(--color-muted)]">
                        Capture Everything. Create Anything.
                      </p>
                    </div>
                    <Badge tone="accent">v{systemInfo?.appVersion ?? '1.0.0'}</Badge>
                  </div>

                  <div className="space-y-1.5 border-t border-[var(--color-border)] pt-3 text-[11.5px]">
                    <Row label="ระบบปฏิบัติการ" value={`${systemInfo?.platform} ${systemInfo?.release}`} />
                    <Row label="สถาปัตยกรรม" value={systemInfo?.arch ?? '—'} />
                    <Row label="CPU" value={systemInfo?.cpuModel ?? '—'} />
                    <Row label="จำนวนคอร์" value={String(systemInfo?.cpuCores ?? '—')} />
                    <Row
                      label="หน่วยความจำ"
                      value={
                        systemInfo
                          ? `${systemInfo.freeMemoryGb} GB ว่าง / ${systemInfo.totalMemoryGb} GB`
                          : '—'
                      }
                    />
                    <Row label="Electron" value={systemInfo?.electronVersion ?? '—'} />
                    <Row label="Chromium" value={systemInfo?.chromeVersion ?? '—'} />
                  </div>
                </Card>

                <Card>
                  <h3 className="mb-3 text-[13px] font-semibold">สถานะเอนจิน</h3>
                  <div className="space-y-2">
                    <StatusRow
                      label="FFmpeg"
                      ok={Boolean(encoderReport?.ffmpeg)}
                      detail={encoderReport?.ffmpegVersion ?? 'ไม่พบ'}
                    />
                    <StatusRow
                      label="ตัวติดตามเมาส์ระดับระบบ"
                      ok={Boolean(encoderReport?.mouseHook.available)}
                      detail={encoderReport?.mouseHook.available ? 'พร้อมใช้งาน' : 'ไม่พร้อม'}
                    />
                    <StatusRow
                      label="Hardware encoders"
                      ok={Boolean(encoderReport?.encoders.some((e) => e.hardware))}
                      detail={`${encoderReport?.encoders.filter((e) => e.hardware).length ?? 0} ตัว`}
                    />
                  </div>

                  <div className="mt-3 border-t border-[var(--color-border)] pt-3">
                    <p className="mb-2 text-[11px] text-[var(--color-dim)]">Encoder ที่ใช้งานได้จริง</p>
                    <div className="flex flex-wrap gap-1.5">
                      {encoderReport?.encoders.map((encoder) => (
                        <Badge key={encoder.id} tone={encoder.hardware ? 'success' : 'neutral'}>
                          {encoder.id}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </Card>

                <Card className="border-[rgba(34,197,94,0.24)] bg-[rgba(34,197,94,0.04)]">
                  <div className="flex items-start gap-2.5">
                    <Check size={15} className="mt-0.5 shrink-0 text-[var(--color-success)]" />
                    <div>
                      <h3 className="text-[12.5px] font-semibold">ความเป็นส่วนตัว</h3>
                      <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--color-muted)]">
                        ทุกอย่างประมวลผลในเครื่องของคุณ 100% ไม่มีการอัปโหลดภาพหรือวิดีโอขึ้นคลาวด์
                        ไม่มี telemetry และไม่มีการบันทึกเบื้องหลังโดยไม่ได้รับอนุญาต
                      </p>
                    </div>
                  </div>
                </Card>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="shrink-0 text-[var(--color-dim)]">{label}</span>
      <span className="truncate text-right" title={value}>
        {value}
      </span>
    </div>
  )
}

function StatusRow({ label, ok, detail }: { label: string; ok: boolean; detail: string }) {
  return (
    <div className="flex items-center justify-between gap-3 text-[11.5px]">
      <span className="flex items-center gap-2">
        {ok ? (
          <Check size={12} className="text-[var(--color-success)]" />
        ) : (
          <AlertTriangle size={12} className="text-[var(--color-warning)]" />
        )}
        {label}
      </span>
      <span className="text-[var(--color-dim)]">{detail}</span>
    </div>
  )
}