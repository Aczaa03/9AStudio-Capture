import { useEffect, useMemo, useState } from 'react'
import {
  GraduationCap,
  Play,
  Square,
  Pause,
  Save,
  Plus,
  Check,
  MonitorPlay,
  Gamepad2,
  Presentation,
  Video,
  Square as SquareIcon,
  Sparkles,
  Trash2,
  Mic,
  Camera,
  MousePointer2,
} from 'lucide-react'
import { useApp, allPresets } from '../store/app'
import { cn, formatDuration } from '../lib/format'
import { Button, Card, Field, SectionHeader, Select, Badge, LevelMeter } from '../components/ui'
import { DisplayPicker, WindowPicker, AreaPicker, ModeSelector } from '../components/source-pickers'
import { AudioPanel, WebcamPanel, MouseEffectsPanel } from '../components/panels'
import type { DeviceInfo, TutorialPreset } from '../../shared/types'

const PRESET_ICONS: Record<string, typeof MonitorPlay> = {
  'monitor-play': MonitorPlay,
  'gamepad-2': Gamepad2,
  presentation: Presentation,
  video: Video,
  square: SquareIcon,
  sparkles: Sparkles,
}

export function TutorialPage() {
  const {
    settings,
    draft,
    setDraft,
    displays,
    recording,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    applyPreset,
    savePreset,
    deletePreset,
    pushToast,
  } = useApp()

  const [devices, setDevices] = useState<DeviceInfo[]>([])
  const [presetName, setPresetName] = useState('')
  const [showSave, setShowSave] = useState(false)
  const [activePresetId, setActivePresetId] = useState<string | null>(null)

  const presets = useMemo(() => allPresets(settings), [settings])
  const busy = recording.status !== 'idle' && recording.status !== 'error'
  const isPaused = recording.status === 'paused'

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
        console.error('[tutorial] device enumeration failed:', err)
      }
    }
    void load()
  }, [])

  const selectPreset = (preset: TutorialPreset) => {
    applyPreset(preset)
    setActivePresetId(preset.id)
    pushToast('info', `โหลด Preset "${preset.name}" แล้ว`)
  }

  const handleSavePreset = async () => {
    const name = presetName.trim()
    if (!name) {
      pushToast('error', 'กรุณาตั้งชื่อ Preset')
      return
    }
    await savePreset({
      id: `custom-${Date.now()}`,
      name,
      builtin: false,
      icon: 'sparkles',
      description: 'Preset ที่บันทึกเอง',
      options: {
        fps: draft.fps,
        quality: draft.quality,
        resolution: draft.resolution,
        audio: draft.audio,
        webcam: draft.webcam,
        mouse: draft.mouse,
      },
    })
    setPresetName('')
    setShowSave(false)
  }

  return (
    <div className="flex h-full">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="border-b border-[var(--color-border)] px-7 py-6">
          <SectionHeader
            title="โหมดสอนงาน (Tutorial Mode)"
            description="รวมทุกอย่างไว้ในหน้าเดียว — เลือก Preset แล้วเริ่มบันทึกได้ทันที"
            action={
              <Button
                size="sm"
                variant="secondary"
                icon={<Plus size={12} />}
                onClick={() => setShowSave(!showSave)}
              >
                บันทึก Preset
              </Button>
            }
          />
          {showSave && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-3">
              <input
                className="input flex-1"
                placeholder="ชื่อ Preset ของคุณ"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSavePreset()
                }}
              />
              <Button size="sm" variant="primary" icon={<Save size={12} />} onClick={() => void handleSavePreset()}>
                บันทึก
              </Button>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-7 py-5">
          {/* presets */}
          <div className="mb-6">
            <h3 className="section-title mb-3">Tutorial Presets</h3>
            <div className="grid grid-cols-3 gap-2.5">
              {presets.map((preset) => {
                const Icon = PRESET_ICONS[preset.icon] ?? Sparkles
                const active = activePresetId === preset.id
                return (
                  <div
                    key={preset.id}
                    className={cn(
                      'group relative flex flex-col rounded-xl border p-3.5 transition-all duration-150',
                      active
                        ? 'border-[var(--color-accent)] bg-[rgba(139,92,246,0.1)]'
                        : 'border-[var(--color-border)] bg-[var(--color-card)] hover:border-[var(--color-border-strong)]',
                    )}
                  >
                    <button onClick={() => selectPreset(preset)} className="text-left">
                      <div className="mb-2 flex items-center gap-2">
                        <div
                          className={cn(
                            'flex h-7 w-7 items-center justify-center rounded-lg',
                            active ? 'bg-[rgba(139,92,246,0.2)]' : 'bg-white/[0.05]',
                          )}
                        >
                          <Icon size={14} className={active ? 'text-[var(--color-accent)]' : 'text-[var(--color-muted)]'} />
                        </div>
                        <span className="text-[12px] font-semibold">{preset.name}</span>
                        {active && <Check size={12} className="ml-auto text-[var(--color-accent)]" />}
                      </div>
                      <p className="text-[10.5px] leading-relaxed text-[var(--color-dim)]">
                        {preset.description}
                      </p>
                    </button>
                    {!preset.builtin && (
                      <button
                        onClick={() => void deletePreset(preset.id)}
                        className="absolute right-2 top-2 hidden rounded p-1 text-[var(--color-dim)] hover:text-[var(--color-rec)] group-hover:block"
                        title="ลบ Preset"
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* unified control panel */}
          <div className="grid grid-cols-2 gap-4">
            <Card>
              <div className="mb-3 flex items-center gap-2">
                <MonitorPlay size={14} className="text-[var(--color-accent)]" />
                <h3 className="text-[13px] font-semibold">แหล่งบันทึก</h3>
              </div>
              <div className="space-y-3">
                <ModeSelector value={draft.mode} onChange={(mode) => setDraft({ mode })} />
                {draft.mode === 'fullscreen' && (
                  <DisplayPicker
                    displays={displays}
                    value={draft.displayId}
                    onChange={(displayId) => setDraft({ displayId })}
                  />
                )}
                {draft.mode === 'area' && (
                  <AreaPicker
                    area={draft.area}
                    displayId={draft.displayId}
                    onSelect={(area) => setDraft({ area })}
                  />
                )}
                {draft.mode === 'window' && (
                  <WindowPicker
                    value={draft.windowSourceId}
                    onChange={(windowSourceId) => setDraft({ windowSourceId })}
                  />
                )}
                <div className="grid grid-cols-2 gap-2">
                  <Field label="FPS">
                    <Select
                      value={String(draft.fps)}
                      onChange={(value) => setDraft({ fps: Number(value) })}
                      options={[
                        { value: '24', label: '24' },
                        { value: '30', label: '30' },
                        { value: '60', label: '60' },
                      ]}
                    />
                  </Field>
                  <Field label="คุณภาพ">
                    <Select
                      value={draft.quality}
                      onChange={(value) => setDraft({ quality: value as typeof draft.quality })}
                      options={[
                        { value: 'medium', label: 'ปานกลาง' },
                        { value: 'high', label: 'สูง' },
                        { value: 'ultra', label: 'สูงสุด' },
                      ]}
                    />
                  </Field>
                </div>
              </div>
            </Card>

            <Card>
              <div className="mb-3 flex items-center gap-2">
                <Mic size={14} className="text-[var(--color-accent)]" />
                <h3 className="text-[13px] font-semibold">เสียง</h3>
              </div>
              <AudioPanel
                options={draft.audio}
                update={(patch) => setDraft({ audio: { ...draft.audio, ...patch } })}
                devices={devices}
              />
            </Card>

            <Card>
              <div className="mb-3 flex items-center gap-2">
                <Camera size={14} className="text-[var(--color-accent)]" />
                <h3 className="text-[13px] font-semibold">เว็บแคม</h3>
              </div>
              <WebcamPanel
                options={draft.webcam}
                update={(patch) => setDraft({ webcam: { ...draft.webcam, ...patch } })}
                devices={devices}
              />
            </Card>

            <Card>
              <div className="mb-3 flex items-center gap-2">
                <MousePointer2 size={14} className="text-[var(--color-accent)]" />
                <h3 className="text-[13px] font-semibold">เอฟเฟกต์เมาส์</h3>
              </div>
              <MouseEffectsPanel
                options={draft.mouse}
                update={(patch) => setDraft({ mouse: { ...draft.mouse, ...patch } })}
              />
            </Card>
          </div>
        </div>

        <div className="border-t border-[var(--color-border)] px-7 py-4">
          <div className="flex items-center gap-3">
            {!busy ? (
              <Button
                variant="primary"
                size="lg"
                icon={<Play size={15} />}
                onClick={() => void startRecording()}
              >
                เริ่มบันทึกโหมดสอนงาน
              </Button>
            ) : (
              <>
                <Button
                  variant="secondary"
                  icon={isPaused ? <Play size={14} /> : <Pause size={14} />}
                  onClick={() => (isPaused ? void resumeRecording() : void pauseRecording())}
                >
                  {isPaused ? 'บันทึกต่อ' : 'หยุดชั่วคราว'}
                </Button>
                <Button variant="rec" icon={<Square size={13} />} onClick={() => void stopRecording()}>
                  หยุดบันทึก
                </Button>
              </>
            )}

            {busy && (
              <div className="ml-auto flex items-center gap-4">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[var(--color-rec)] animate-pulse-rec" />
                  <span className="text-[13px] font-semibold tabular-nums">
                    {formatDuration(recording.elapsedMs)}
                  </span>
                </div>
                <div className="w-32 space-y-1">
                  <LevelMeter level={recording.audioLevels.mic} label="ไมค์" />
                  <LevelMeter level={recording.audioLevels.system} label="ระบบ" />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}