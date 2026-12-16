import { useEffect, useMemo, useState } from 'react'
import {
  Play,
  Pause,
  Square,
  Settings2,
  ChevronDown,
  Monitor,
  Mic,
  Camera,
  MousePointer2,
  AlertTriangle,
  CheckCircle2,
  Zap,
} from 'lucide-react'
import { useApp } from '../store/app'
import { api } from '../lib/api'
import { cn, formatDuration } from '../lib/format'
import { Button, Card, Field, SectionHeader, Select, Slider, Badge, LevelMeter } from '../components/ui'
import { DisplayPicker, WindowPicker, AreaPicker, ModeSelector } from '../components/source-pickers'
import {
  RecordingFormatPanel,
  AudioPanel,
  WebcamPanel,
  MouseEffectsPanel,
  compatibleEncoders,
} from '../components/panels'
import type { DeviceInfo } from '../../shared/types'

type Tab = 'source' | 'video' | 'audio' | 'webcam' | 'mouse'

export function RecordingPage() {
  const {
    draft,
    setDraft,
    displays,
    encoders,
    encoderReport,
    recording,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    settings,
  } = useApp()

  const [tab, setTab] = useState<Tab>('source')
  const [devices, setDevices] = useState<DeviceInfo[]>([])
  const [advanced, setAdvanced] = useState(false)

  const busy = recording.status !== 'idle' && recording.status !== 'error'
  const isRecording = recording.status === 'recording'
  const isPaused = recording.status === 'paused'

  useEffect(() => {
    const load = async () => {
      try {
        // Device labels only appear after permission is granted once.
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true }).catch(
          () => null,
        )
        const list = await navigator.mediaDevices.enumerateDevices()
        stream?.getTracks().forEach((t) => t.stop())

        const defaults = {
          audioinput: stream?.getAudioTracks()[0]?.label,
          videoinput: stream?.getVideoTracks()[0]?.label,
        }

        setDevices(
          list
            .filter((d) => d.kind === 'audioinput' || d.kind === 'audiooutput' || d.kind === 'videoinput')
            .map((d) => ({
              id: d.deviceId,
              label:
                d.label ||
                `${d.kind === 'audioinput' ? 'ไมโครโฟน' : d.kind === 'videoinput' ? 'กล้อง' : 'ลำโพง'} ${
                  d.deviceId.slice(0, 4)
                }`,
              kind: d.kind as DeviceInfo['kind'],
              isDefault:
                d.label === defaults[d.kind as 'audioinput' | 'videoinput'] || d.deviceId === 'default',
            })),
        )
      } catch (err) {
        console.error('[recording] device enumeration failed:', err)
      }
    }
    void load()
  }, [])

  const currentDisplay = displays.find((d) => d.id === draft.displayId) ?? displays[0]
  const selectedWindow = useApp((s) =>
    s.windows.find((w) => w.id === draft.windowSourceId),
  )

  const usableEncoders = useMemo(
    () => compatibleEncoders(encoders, draft.format),
    [encoders, draft.format],
  )
  const activeEncoder = useMemo(() => {
    if (draft.encoder !== 'auto') {
      return usableEncoders.find((e) => e.id === draft.encoder) ?? null
    }
    return usableEncoders.find((e) => e.hardware && e.codec === 'h264') ?? usableEncoders[0] ?? null
  }, [draft.encoder, usableEncoders])

  const canStart =
    !busy &&
    (draft.mode !== 'area' || Boolean(draft.area)) &&
    (draft.mode !== 'window' || Boolean(draft.windowSourceId)) &&
    Boolean(encoderReport?.ffmpeg !== false)

  const tabs: Array<{ id: Tab; label: string; icon: typeof Monitor }> = [
    { id: 'source', label: 'แหล่งภาพ', icon: Monitor },
    { id: 'video', label: 'วิดีโอ', icon: Settings2 },
    { id: 'audio', label: 'เสียง', icon: Mic },
    { id: 'webcam', label: 'เว็บแคม', icon: Camera },
    { id: 'mouse', label: 'เอฟเฟกต์เมาส์', icon: MousePointer2 },
  ]

  return (
    <div className="flex h-full">
      {/* left: configuration */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="border-b border-[var(--color-border)] px-7 pt-6">
          <SectionHeader
            title="บันทึกหน้าจอ"
            description="เลือกแหล่งภาพ ตั้งค่า แล้วกดบันทึก"
          />
          <div className="flex gap-1">
            {tabs.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={cn(
                    'relative flex items-center gap-1.5 px-3 pb-2.5 pt-1 text-[12.5px] font-medium transition-colors',
                    tab === item.id
                      ? 'text-[var(--color-text)]'
                      : 'text-[var(--color-muted)] hover:text-[var(--color-text)]',
                  )}
                >
                  <Icon size={13} />
                  {item.label}
                  {tab === item.id && (
                    <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-[var(--color-accent)]" />
                  )}
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-7 py-5">
          {tab === 'source' && (
            <div className="space-y-5">
              <div>
                <span className="label">รูปแบบการบันทึก</span>
                <ModeSelector
                  value={draft.mode}
                  onChange={(mode) => setDraft({ mode })}
                />
              </div>

              {draft.mode === 'fullscreen' && (
                <div>
                  <span className="label">เลือกจอภาพ</span>
                  <DisplayPicker
                    displays={displays}
                    value={draft.displayId}
                    onChange={(displayId) => setDraft({ displayId })}
                  />
                </div>
              )}

              {draft.mode === 'area' && (
                <div>
                  <span className="label">พื้นที่ที่ต้องการบันทึก</span>
                  <AreaPicker
                    area={draft.area}
                    displayId={draft.displayId}
                    onSelect={(area) => setDraft({ area })}
                  />
                </div>
              )}

              {draft.mode === 'window' && (
                <div>
                  <span className="label">เลือกหน้าต่าง</span>
                  <WindowPicker
                    value={draft.windowSourceId}
                    onChange={(windowSourceId) => setDraft({ windowSourceId })}
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <Field label="นับถอยหลังก่อนบันทึก">
                  <Select
                    value={String(draft.countdown)}
                    onChange={(value) => setDraft({ countdown: Number(value) })}
                    options={[
                      { value: '0', label: 'ไม่นับถอยหลัง' },
                      { value: '3', label: '3 วินาที' },
                      { value: '5', label: '5 วินาที' },
                      { value: '10', label: '10 วินาที' },
                    ]}
                  />
                </Field>
                <Field label="โฟลเดอร์บันทึก">
                  <button
                    onClick={async () => {
                      const result = await api.system.pickDirectory()
                      if (result.ok && result.path) setDraft({ outputDir: result.path })
                    }}
                    className="input truncate text-left text-[11.5px]"
                    title={draft.outputDir ?? settings.storage.outputDir}
                  >
                    {draft.outputDir ?? settings.storage.outputDir}
                  </button>
                </Field>
              </div>
            </div>
          )}

          {tab === 'video' && (
            <div className="space-y-5">
              <RecordingFormatPanel draft={draft} encoders={encoders} update={setDraft} />

              <div className="rounded-xl border border-[var(--color-border)] bg-[#0d0f13]">
                <button
                  className="flex w-full items-center justify-between px-3.5 py-2.5"
                  onClick={() => setAdvanced(!advanced)}
                >
                  <span className="text-[12px] font-medium">ตั้งค่าขั้นสูง</span>
                  <ChevronDown
                    size={13}
                    className={cn('text-[var(--color-dim)] transition-transform', advanced && 'rotate-180')}
                  />
                </button>
                {advanced && (
                  <div className="space-y-3 border-t border-[var(--color-border)] px-3.5 py-3">
                    <Field
                      label={`บิทเรต · ${draft.bitrateKbps ?? 'อัตโนมัติ'}${draft.bitrateKbps ? ' kbps' : ''}`}
                      hint="ปล่อยว่างเพื่อให้ระบบคำนวณจากความละเอียดและคุณภาพ"
                    >
                      <Slider
                        value={draft.bitrateKbps ?? 0}
                        min={0}
                        max={80000}
                        step={500}
                        onChange={(value) => setDraft({ bitrateKbps: value === 0 ? null : value })}
                        suffix={draft.bitrateKbps ? 'k' : ''}
                      />
                    </Field>
                    <Field label={`Keyframe interval · ${draft.keyframeInterval} วินาที`}>
                      <Slider
                        value={draft.keyframeInterval}
                        min={1}
                        max={10}
                        onChange={(keyframeInterval) => setDraft({ keyframeInterval })}
                        suffix="s"
                      />
                    </Field>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'audio' && (
            <AudioPanel
              options={draft.audio}
              update={(patch) => setDraft({ audio: { ...draft.audio, ...patch } })}
              devices={devices}
            />
          )}

          {tab === 'webcam' && (
            <WebcamPanel
              options={draft.webcam}
              update={(patch) => setDraft({ webcam: { ...draft.webcam, ...patch } })}
              devices={devices}
            />
          )}

          {tab === 'mouse' && (
            <MouseEffectsPanel
              options={draft.mouse}
              update={(patch) => setDraft({ mouse: { ...draft.mouse, ...patch } })}
            />
          )}
        </div>
      </div>

      {/* right: summary + action */}
      <div className="flex w-[320px] shrink-0 flex-col border-l border-[var(--color-border)] bg-[var(--color-surface)]">
        <div className="flex-1 overflow-y-auto p-5">
          <h3 className="section-title mb-3">สรุปการตั้งค่า</h3>

          <div className="space-y-2.5">
            <SummaryRow
              icon={<Monitor size={13} />}
              label="แหล่งภาพ"
              value={
                draft.mode === 'fullscreen'
                  ? currentDisplay?.label ?? 'ทั้งหน้าจอ'
                  : draft.mode === 'area'
                    ? draft.area
                      ? `${draft.area.width} × ${draft.area.height}`
                      : 'ยังไม่เลือก'
                    : selectedWindow?.name ?? 'ยังไม่เลือก'
              }
              warn={
                (draft.mode === 'area' && !draft.area) ||
                (draft.mode === 'window' && !draft.windowSourceId)
              }
            />
            <SummaryRow
              icon={<Settings2 size={13} />}
              label="วิดีโอ"
              value={`${draft.resolution === 'original' ? 'ต้นฉบับ' : `${draft.resolution}p`} · ${draft.fps} FPS · ${draft.format.toUpperCase()}`}
            />
            <SummaryRow
              icon={<Zap size={13} />}
              label="Encoder"
              value={activeEncoder?.label ?? 'ไม่พบ'}
              warn={!activeEncoder}
              badge={activeEncoder?.hardware ? 'GPU' : undefined}
            />
            <SummaryRow
              icon={<Mic size={13} />}
              label="เสียง"
              value={
                draft.audio.mode === 'none'
                  ? 'ไม่มีเสียง'
                  : draft.audio.mode === 'both'
                    ? 'ระบบ + ไมโครโฟน'
                    : draft.audio.mode === 'mic'
                      ? 'ไมโครโฟน'
                      : 'เสียงระบบ'
              }
            />
            <SummaryRow
              icon={<Camera size={13} />}
              label="เว็บแคม"
              value={draft.webcam.enabled ? `${draft.webcam.shape === 'circle' ? 'วงกลม' : 'สี่เหลี่ยม'} · ${Math.round(draft.webcam.scale * 100)}%` : 'ปิด'}
            />
            <SummaryRow
              icon={<MousePointer2 size={13} />}
              label="เอฟเฟกต์เมาส์"
              value={
                draft.mouse.cursorVisibility === 'highlight'
                  ? 'ไฮไลต์ + คลิก'
                  : draft.mouse.cursorVisibility === 'hide'
                    ? 'ซ่อนเคอร์เซอร์'
                    : 'แสดงเคอร์เซอร์'
              }
            />
          </div>

          {encoderReport && !encoderReport.ffmpeg && (
            <div className="mt-4 flex gap-2 rounded-lg border border-[rgba(255,69,69,0.3)] bg-[rgba(255,69,69,0.08)] p-2.5">
              <AlertTriangle size={13} className="mt-0.5 shrink-0 text-[var(--color-rec)]" />
              <p className="text-[11px] leading-relaxed text-[#ff9a9a]">
                ไม่พบ FFmpeg — การบันทึกจะใช้ WebCodecs ภายในเครื่องแทน
              </p>
            </div>
          )}

          {encoderReport?.mouseHook && !encoderReport.mouseHook.available && (
            <div className="mt-2 flex gap-2 rounded-lg border border-[rgba(245,158,11,0.3)] bg-[rgba(245,158,11,0.08)] p-2.5">
              <AlertTriangle size={13} className="mt-0.5 shrink-0 text-[var(--color-warning)]" />
              <p className="text-[11px] leading-relaxed text-[#fbbf24]">
                ตัวติดตามเมาส์ระดับระบบไม่พร้อม — เอฟเฟกต์คลิกอาจไม่ทำงาน
              </p>
            </div>
          )}

          {busy && (
            <div className="mt-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-3.5">
              <div className="mb-2 flex items-center gap-2">
                <span
                  className={cn(
                    'h-2 w-2 rounded-full',
                    isPaused
                      ? 'bg-[var(--color-warning)]'
                      : recording.status === 'countdown'
                        ? 'bg-[var(--color-accent)]'
                        : 'bg-[var(--color-rec)] animate-pulse-rec',
                  )}
                />
                <span className="text-[12px] font-medium">
                  {recording.status === 'countdown'
                    ? `กำลังนับถอยหลัง ${recording.countdownRemaining}…`
                    : recording.status === 'preparing'
                      ? 'กำลังเตรียมบันทึก…'
                      : isPaused
                        ? 'หยุดชั่วคราว'
                        : 'กำลังบันทึก'}
                </span>
                <span className="ml-auto text-[15px] font-semibold tabular-nums">
                  {recording.status === 'countdown'
                    ? `${recording.countdownRemaining}s`
                    : formatDuration(recording.elapsedMs)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[10.5px] text-[var(--color-dim)]">
                <span>FPS: <b className="text-[var(--color-text)]">{recording.fps}</b></span>
                <span>เฟรม: <b className="text-[var(--color-text)]">{recording.encodedFrames}</b></span>
                <span>Bitrate: <b className="text-[var(--color-text)]">{recording.bitrateKbps}k</b></span>
                <span>Drop: <b className="text-[var(--color-text)]">{recording.droppedFrames}</b></span>
              </div>
              <div className="mt-2.5 space-y-1.5">
                <LevelMeter level={recording.audioLevels.mic} label="ไมค์" />
                <LevelMeter level={recording.audioLevels.system} label="ระบบ" />
              </div>
              {(isRecording || isPaused) && (
                <button
                  onClick={() =>
                    void (recording.controlsHidden ? api.floatingBar.show() : api.floatingBar.hide())
                  }
                  className="mt-3 w-full rounded-lg border border-[var(--color-border)] bg-[#0d0f13] py-1.5 text-[11px] text-[var(--color-muted)] transition-colors hover:text-white"
                >
                  {recording.controlsHidden ? 'แสดงแถบควบคุมลอย' : 'ซ่อนแถบควบคุมลอย'}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="border-t border-[var(--color-border)] p-4">
          {!busy ? (
            <Button
              variant="primary"
              size="lg"
              full
              disabled={!canStart}
              icon={<Play size={15} />}
              onClick={() => void startRecording()}
            >
              เริ่มบันทึก
            </Button>
          ) : (
            <div className="flex gap-2">
              <Button
                variant="secondary"
                full
                icon={isPaused ? <Play size={14} /> : <Pause size={14} />}
                onClick={() => (isPaused ? void resumeRecording() : void pauseRecording())}
                disabled={recording.status === 'stopping' || recording.status === 'processing'}
              >
                {isPaused ? 'บันทึกต่อ' : 'หยุดชั่วคราว'}
              </Button>
              <Button
                variant="rec"
                full
                icon={<Square size={13} />}
                onClick={() => void stopRecording()}
                disabled={recording.status === 'stopping' || recording.status === 'processing'}
              >
                {recording.status === 'countdown' ? 'ยกเลิก' : 'หยุด'}
              </Button>
            </div>
          )}

          {!canStart && !busy && (
            <p className="mt-2 text-center text-[10.5px] text-[var(--color-dim)]">
              {draft.mode === 'area' && !draft.area
                ? 'เลือกพื้นที่ก่อนเริ่มบันทึก'
                : draft.mode === 'window' && !draft.windowSourceId
                  ? 'เลือกหน้าต่างก่อนเริ่มบันทึก'
                  : 'ไม่พร้อมบันทึก'}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

function SummaryRow({
  icon,
  label,
  value,
  warn,
  badge,
}: {
  icon: React.ReactNode
  label: string
  value: string
  warn?: boolean
  badge?: string
}) {
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-2">
      <span className={cn('mt-0.5 shrink-0', warn ? 'text-[var(--color-warning)]' : 'text-[var(--color-dim)]')}>
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] uppercase tracking-wide text-[var(--color-dim)]">{label}</p>
        <p
          className={cn(
            'truncate text-[11.5px] font-medium',
            warn ? 'text-[var(--color-warning)]' : 'text-[var(--color-text)]',
          )}
          title={value}
        >
          {value}
        </p>
      </div>
      {badge && <Badge tone="success">{badge}</Badge>}
    </div>
  )
}