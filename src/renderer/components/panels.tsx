import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Video,
  Square,
  CircleDot,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Camera,
  CameraOff,
  MousePointer2,
  Palette,
  Monitor,
  Sparkles,
  ChevronDown,
} from 'lucide-react'
import type {
  AudioMode,
  DeviceInfo,
  EncoderCapability,
  MouseEffectOptions,
  RecordingOptions,
  WebcamOptions,
} from '../../shared/types'
import { api } from '../lib/api'
import { useApp } from '../store/app'
import { cn } from '../lib/format'
import { Button, Field, Select, Slider, Toggle, LevelMeter, Badge } from './ui'

/* ------------------------------------------------------------- format table */

export function compatibleEncoders(
  encoders: EncoderCapability[],
  format: string,
): EncoderCapability[] {
  return encoders.filter((e) => e.formats.includes(format as 'mp4'))
}

/* -------------------------------------------------------------- video card */

export function RecordingFormatPanel({
  draft,
  encoders,
  update,
}: {
  draft: RecordingOptions
  encoders: EncoderCapability[]
  update: (patch: Partial<RecordingOptions>) => void
}) {
  const usable = useMemo(() => compatibleEncoders(encoders, draft.format), [encoders, draft.format])

  // If the current encoder cannot produce the chosen format, snap to the first that can.
  useEffect(() => {
    if (draft.encoder === 'auto') return
    if (usable.length && !usable.some((e) => e.id === draft.encoder)) {
      update({ encoder: 'auto' })
    }
  }, [draft.format, draft.encoder, usable, update])

  const encoderOptions = [
    { value: 'auto', label: 'อัตโนมัติ (เลือกดีที่สุด)' },
    ...usable.map((e) => ({
      value: e.id,
      label: `${e.label}${e.hardware ? ' ⚡' : ''}`,
    })),
  ]

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label="รูปแบบไฟล์">
          <Select
            value={draft.format}
            onChange={(value) => update({ format: value as RecordingOptions['format'] })}
            options={[
              { value: 'mp4', label: 'MP4 (แนะนำ)' },
              { value: 'mkv', label: 'MKV' },
              { value: 'webm', label: 'WebM' },
            ]}
          />
        </Field>

        <Field label="ความละเอียด">
          <Select
            value={String(draft.resolution)}
            onChange={(value) =>
              update({
                resolution:
                  value === 'original' ? 'original' : (Number(value) as RecordingOptions['resolution']),
              })
            }
            options={[
              { value: 'original', label: 'ต้นฉบับ (Original)' },
              { value: '2160', label: '4K · 2160p' },
              { value: '1440', label: '1440p' },
              { value: '1080', label: '1080p' },
              { value: '720', label: '720p' },
            ]}
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="เฟรมเรต">
          <Select
            value={String(draft.fps)}
            onChange={(value) => update({ fps: Number(value) })}
            options={[
              { value: '15', label: '15 FPS' },
              { value: '24', label: '24 FPS' },
              { value: '30', label: '30 FPS (แนะนำ)' },
              { value: '60', label: '60 FPS' },
            ]}
          />
        </Field>

        <Field label="คุณภาพ">
          <Select
            value={draft.quality}
            onChange={(value) => update({ quality: value as RecordingOptions['quality'] })}
            options={[
              { value: 'low', label: 'ต่ำ (ไฟล์เล็ก)' },
              { value: 'medium', label: 'ปานกลาง' },
              { value: 'high', label: 'สูง (แนะนำ)' },
              { value: 'ultra', label: 'สูงสุด' },
            ]}
          />
        </Field>
      </div>

      <Field
        label="ตัวเข้ารหัส (Encoder)"
        hint={
          usable.length
            ? `${usable.filter((e) => e.hardware).length} ตัวเร่งฮาร์ดแวร์พร้อมใช้ · ตรวจสอบจากการเข้ารหัสจริงแล้ว`
            : 'ไม่พบ encoder สำหรับรูปแบบนี้'
        }
      >
        <Select
          value={draft.encoder}
          onChange={(value) => update({ encoder: value })}
          options={encoderOptions}
        />
      </Field>
    </div>
  )
}

/* -------------------------------------------------------------- audio card */

export function AudioPanel({
  options,
  update,
  devices,
}: {
  options: RecordingOptions['audio']
  update: (patch: Partial<RecordingOptions['audio']>) => void
  devices: DeviceInfo[]
}) {
  const recordingStatus = useApp((s) => s.recording.status)
  const isLive = recordingStatus === 'recording' || recordingStatus === 'paused'

  const updateAudio = (patch: Partial<RecordingOptions['audio']>) => {
    update(patch)
    if (
      isLive &&
      (patch.micGain !== undefined ||
        patch.systemGain !== undefined ||
        patch.micMuted !== undefined ||
        patch.systemMuted !== undefined)
    ) {
      api.recording.setAudioGain({
        mic: patch.micGain,
        system: patch.systemGain,
        micMuted: patch.micMuted,
        systemMuted: patch.systemMuted,
      })
    }
  }
  const [testing, setTesting] = useState(false)
  const [testLevel, setTestLevel] = useState(0)
  const streamRef = useRef<MediaStream | null>(null)
  const ctxRef = useRef<AudioContext | null>(null)
  const rafRef = useRef<number | null>(null)

  const modes: Array<{ id: AudioMode; label: string; icon: typeof Mic }> = [
    { id: 'none', label: 'ไม่มีเสียง', icon: VolumeX },
    { id: 'system', label: 'เสียงระบบ', icon: Monitor },
    { id: 'mic', label: 'ไมโครโฟน', icon: Mic },
    { id: 'both', label: 'ทั้งสอง', icon: Volume2 },
  ]

  const mics = devices.filter((d) => d.kind === 'audioinput')
  const outputs = devices.filter((d) => d.kind === 'audiooutput')

  const stopTest = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    void ctxRef.current?.close()
    ctxRef.current = null
    setTesting(false)
    setTestLevel(0)
  }

  const startTest = async () => {
    if (testing) {
      stopTest()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: options.micDeviceId ? { deviceId: { exact: options.micDeviceId } } : true,
        video: false,
      })
      streamRef.current = stream
      const ctx = new AudioContext()
      ctxRef.current = ctx
      const source = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 512
      source.connect(analyser)
      const buffer = new Float32Array(analyser.fftSize)
      setTesting(true)

      const tick = () => {
        analyser.getFloatTimeDomainData(buffer)
        let sum = 0
        for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i]
        setTestLevel(Math.min(1, Math.pow(Math.sqrt(sum / buffer.length) * 3.2, 0.7)))
        rafRef.current = requestAnimationFrame(tick)
      }
      rafRef.current = requestAnimationFrame(tick)
    } catch (err) {
      console.error('[audio] mic test failed:', err)
      setTesting(false)
    }
  }

  useEffect(() => stopTest, [])

  const needsMic = options.mode === 'mic' || options.mode === 'both'
  const needsSystem = options.mode === 'system' || options.mode === 'both'

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-2">
        {modes.map((mode) => {
          const Icon = mode.icon
          const selected = options.mode === mode.id
          return (
            <button
              key={mode.id}
              onClick={() => update({ mode: mode.id })}
              className={cn(
                'flex flex-col items-center gap-1.5 rounded-xl border px-1.5 py-2.5 transition-all duration-150',
                selected
                  ? 'border-[var(--color-accent)] bg-[rgba(139,92,246,0.1)] text-[var(--color-text)]'
                  : 'border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-muted)] hover:border-[var(--color-border-strong)]',
              )}
            >
              <Icon size={14} className={selected ? 'text-[var(--color-accent)]' : ''} />
              <span className="text-[10.5px] font-medium">{mode.label}</span>
            </button>
          )
        })}
      </div>

      {needsMic && (
        <div className="space-y-3 rounded-xl border border-[var(--color-border)] bg-[#0d0f13] p-3.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[12px] font-medium">
              <Mic size={12} className="text-[var(--color-accent)]" />
              ไมโครโฟน
            </span>
            <button
              onClick={() => updateAudio({ micMuted: !options.micMuted })}
              className={cn(
                'flex items-center gap-1 rounded-md px-2 py-1 text-[11px] transition-colors',
                options.micMuted
                  ? 'bg-[rgba(255,69,69,0.16)] text-[#ff8a8a]'
                  : 'bg-white/[0.06] text-[var(--color-muted)] hover:bg-white/[0.1]',
              )}
            >
              {options.micMuted ? <MicOff size={11} /> : <Mic size={11} />}
              {options.micMuted ? 'ปิดเสียง' : 'เปิดเสียง'}
            </button>
          </div>

          <Select
            value={options.micDeviceId ?? ''}
            onChange={(value) => updateAudio({ micDeviceId: value || null })}
            options={[
              { value: '', label: 'อุปกรณ์เริ่มต้นของระบบ' },
              ...mics.map((m) => ({ value: m.id, label: m.label })),
            ]}
          />

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[11px] text-[var(--color-dim)]">ระดับเสียงไมค์</span>
              <button
                onClick={() => void startTest()}
                className={cn(
                  'rounded px-1.5 py-0.5 text-[10.5px] transition-colors',
                  testing
                    ? 'bg-[rgba(255,69,69,0.18)] text-[#ff8a8a]'
                    : 'bg-white/[0.06] text-[var(--color-muted)] hover:bg-white/[0.1]',
                )}
              >
                {testing ? 'หยุดทดสอบ' : 'ทดสอบไมค์'}
              </button>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="w-14 shrink-0 text-[11px] text-[var(--color-dim)]">Input</span>
              <div className="flex flex-1 items-center gap-[2px]">
                {Array.from({ length: 14 }).map((_, i) => {
                  const level = testing ? testLevel : 0
                  const on = !options.micMuted && i < Math.round(level * 14)
                  return (
                    <span
                      key={i}
                      className="h-2.5 flex-1 rounded-[1.5px] transition-colors duration-75"
                      style={{
                        background: on
                          ? i > 11
                            ? 'var(--color-rec)'
                            : i > 8
                              ? 'var(--color-warning)'
                              : 'var(--color-success)'
                          : '#242a34',
                      }}
                    />
                  )
                })}
              </div>
            </div>
          </div>

          <Slider
            value={Math.round(options.micGain * 100)}
            min={0}
            max={200}
            onChange={(value) => updateAudio({ micGain: value / 100 })}
            suffix="%"
            disabled={options.micMuted}
          />

          <div className="border-t border-[var(--color-border)] pt-2.5 space-y-2">
            <Toggle
              checked={Boolean(options.noiseGate)}
              onChange={(noiseGate) => updateAudio({ noiseGate })}
              label="Noise Gate (ตัดเสียงรบกวนเบาๆ)"
              description="ปิดเสียงไมค์อัตโนมัติเมื่อไม่ได้พูด"
            />
            {options.noiseGate && (
              <Field label={`ระดับตัดเสียง · ${Math.round((options.noiseGateThreshold ?? 0.02) * 1000)}`}>
                <Slider
                  value={Math.round((options.noiseGateThreshold ?? 0.02) * 1000)}
                  min={5}
                  max={80}
                  onChange={(v) => updateAudio({ noiseGateThreshold: v / 1000 })}
                />
              </Field>
            )}
          </div>
        </div>
      )}

      {needsSystem && (
        <div className="space-y-3 rounded-xl border border-[var(--color-border)] bg-[#0d0f13] p-3.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[12px] font-medium">
              <Monitor size={12} className="text-[var(--color-accent)]" />
              เสียงระบบ (WASAPI Loopback)
            </span>
            <button
              onClick={() => updateAudio({ systemMuted: !options.systemMuted })}
              className={cn(
                'flex items-center gap-1 rounded-md px-2 py-1 text-[11px] transition-colors',
                options.systemMuted
                  ? 'bg-[rgba(255,69,69,0.16)] text-[#ff8a8a]'
                  : 'bg-white/[0.06] text-[var(--color-muted)] hover:bg-white/[0.1]',
              )}
            >
              {options.systemMuted ? <VolumeX size={11} /> : <Volume2 size={11} />}
              {options.systemMuted ? 'ปิดเสียง' : 'เปิดเสียง'}
            </button>
          </div>

          {outputs.length > 0 && (
            <Select
              value={options.systemDeviceId ?? ''}
              onChange={(value) => updateAudio({ systemDeviceId: value || null })}
              options={[
                { value: '', label: 'อุปกรณ์ส่งออกเริ่มต้น' },
                ...outputs.map((d) => ({ value: d.id, label: d.label })),
              ]}
            />
          )}

          <Slider
            value={Math.round(options.systemGain * 100)}
            min={0}
            max={200}
            onChange={(value) => updateAudio({ systemGain: value / 100 })}
            suffix="%"
            disabled={options.systemMuted}
          />

          <p className="text-[10.5px] leading-relaxed text-[var(--color-dim)]">
            ระบบจะจับเสียงจากลำโพง/หูฟังจริงผ่าน WASAPI Loopback ไม่ใช่เสียงจำลอง
          </p>
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------- webcam card */

export function WebcamPanel({
  options,
  update,
  devices,
}: {
  options: WebcamOptions
  update: (patch: Partial<WebcamOptions>) => void
  devices: DeviceInfo[]
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)

  const cameras = devices.filter((d) => d.kind === 'videoinput')

  useEffect(() => {
    let cancelled = false

    const start = async () => {
      if (!options.enabled) {
        streamRef.current?.getTracks().forEach((t) => t.stop())
        streamRef.current = null
        if (videoRef.current) videoRef.current.srcObject = null
        return
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: options.deviceId ? { deviceId: { exact: options.deviceId } } : true,
          audio: false,
        })
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play().catch(() => undefined)
        }
        setPreviewError(null)
      } catch (err) {
        if (!cancelled) {
          setPreviewError('ไม่สามารถเปิดกล้องได้')
          console.error('[webcam] preview failed:', err)
        }
      }
    }

    void start()
    return () => {
      cancelled = true
    }
  }, [options.enabled, options.deviceId])

  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((t) => t.stop())
    },
    [],
  )

  const corners: Array<{ id: WebcamOptions['corner']; label: string }> = [
    { id: 'top-left', label: 'บนซ้าย' },
    { id: 'top-right', label: 'บนขวา' },
    { id: 'bottom-left', label: 'ล่างซ้าย' },
    { id: 'bottom-right', label: 'ล่างขวา' },
    { id: 'custom', label: 'กำหนดเอง' },
  ]

  return (
    <div className="space-y-4">
      <Toggle
        checked={options.enabled}
        onChange={(enabled) => update({ enabled })}
        label="เปิดใช้เว็บแคม"
        description="กล้องจะถูกผสานเข้ากับวิดีโอที่บันทึกจริง"
      />

      {options.enabled && (
        <>
          {cameras.length === 0 && (
            <p className="rounded-lg border border-[rgba(245,158,11,0.28)] bg-[rgba(245,158,11,0.08)] px-3 py-2 text-[11.5px] text-[#fbbf24]">
              ไม่พบกล้องในระบบ
            </p>
          )}

          <Select
            value={options.deviceId ?? ''}
            onChange={(value) => update({ deviceId: value || null })}
            options={[
              { value: '', label: 'กล้องเริ่มต้น' },
              ...cameras.map((c) => ({ value: c.id, label: c.label })),
            ]}
          />

          <div className="flex gap-3">
            <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-full border-2 border-[var(--color-accent)] bg-[#0d0f13]">
              <video
                ref={videoRef}
                muted
                playsInline
                className={cn(
                  'h-full w-full object-cover',
                  options.mirror && 'scale-x-[-1]',
                )}
              />
              {previewError && (
                <div className="absolute inset-0 flex items-center justify-center bg-[#0d0f13] text-[9px] text-[var(--color-rec)]">
                  ไม่มีสัญญาณ
                </div>
              )}
            </div>

            <div className="flex-1 space-y-2.5">
              <div className="grid grid-cols-2 gap-1.5">
                {(['circle', 'rounded'] as const).map((shape) => (
                  <button
                    key={shape}
                    onClick={() => update({ shape })}
                    className={cn(
                      'rounded-lg border px-2 py-1.5 text-[11px] transition-colors',
                      options.shape === shape
                        ? 'border-[var(--color-accent)] bg-[rgba(139,92,246,0.12)] text-[var(--color-text)]'
                        : 'border-[var(--color-border)] text-[var(--color-muted)] hover:border-[var(--color-border-strong)]',
                    )}
                  >
                    {shape === 'circle' ? 'วงกลม' : 'สี่เหลี่ยมมน'}
                  </button>
                ))}
              </div>
              <Toggle
                checked={options.mirror}
                onChange={(mirror) => update({ mirror })}
                label="กระจกเงา"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <Field label="ความละเอียดกล้อง">
              <Select
                value={options.resolution ?? '720p'}
                onChange={(value) => update({ resolution: value as WebcamOptions['resolution'] })}
                options={[
                  { value: '480p', label: '480p' },
                  { value: '720p', label: '720p (แนะนำ)' },
                  { value: '1080p', label: '1080p' },
                ]}
              />
            </Field>
            <Field label="เฟรมเรตกล้อง">
              <Select
                value={String(options.fps ?? 30)}
                onChange={(value) => update({ fps: Number(value) })}
                options={[
                  { value: '15', label: '15 FPS' },
                  { value: '24', label: '24 FPS' },
                  { value: '30', label: '30 FPS' },
                  { value: '60', label: '60 FPS' },
                ]}
              />
            </Field>
          </div>

          <div>
            <span className="label">ตำแหน่งบนวิดีโอ</span>
            <div className="grid grid-cols-5 gap-1.5">
              {corners.map((corner) => (
                <button
                  key={corner.id}
                  onClick={() => update({ corner: corner.id })}
                  className={cn(
                    'rounded-lg border px-1 py-1.5 text-[10.5px] transition-colors',
                    options.corner === corner.id
                      ? 'border-[var(--color-accent)] bg-[rgba(139,92,246,0.12)] text-[var(--color-text)]'
                      : 'border-[var(--color-border)] text-[var(--color-muted)] hover:border-[var(--color-border-strong)]',
                  )}
                >
                  {corner.label}
                </button>
              ))}
            </div>
          </div>

          {options.corner === 'custom' && (
            <div className="space-y-2 rounded-xl border border-[var(--color-border)] bg-[#0d0f13] p-3">
              <p className="text-[11px] text-[var(--color-muted)]">
                คลิกหรือลากบนกรอบด้านล่างเพื่อกำหนดตำแหน่ง (X: {Math.round(options.customX * 100)}%, Y: {Math.round(options.customY * 100)}%)
              </p>
              <div
                className="relative aspect-video w-full cursor-crosshair overflow-hidden rounded-lg border border-[var(--color-border)] bg-[#08090b]"
                onPointerDown={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect()
                  const move = (ev: PointerEvent) => {
                    const nx = Math.max(0.08, Math.min(0.92, (ev.clientX - rect.left) / rect.width))
                    const ny = Math.max(0.08, Math.min(0.92, (ev.clientY - rect.top) / rect.height))
                    update({ customX: nx, customY: ny })
                  }
                  const up = () => {
                    window.removeEventListener('pointermove', move)
                    window.removeEventListener('pointerup', up)
                  }
                  const nx = Math.max(0.08, Math.min(0.92, (e.clientX - rect.left) / rect.width))
                  const ny = Math.max(0.08, Math.min(0.92, (e.clientY - rect.top) / rect.height))
                  update({ customX: nx, customY: ny })
                  window.addEventListener('pointermove', move)
                  window.addEventListener('pointerup', up)
                }}
              >
                <div
                  className={cn(
                    'absolute -translate-x-1/2 -translate-y-1/2 border-2 border-[var(--color-accent)] bg-[rgba(139,92,246,0.3)]',
                    options.shape === 'circle' ? 'h-8 w-8 rounded-full' : 'h-7 w-10 rounded-md',
                  )}
                  style={{
                    left: `${options.customX * 100}%`,
                    top: `${options.customY * 100}%`,
                  }}
                />
              </div>
            </div>
          )}

          <Field label={`ขนาด · ${Math.round(options.scale * 100)}% ของความกว้าง`}>
            <Slider
              value={Math.round(options.scale * 100)}
              min={8}
              max={45}
              onChange={(value) => update({ scale: value / 100 })}
              suffix="%"
            />
          </Field>

          <Field label={`ความทึบ · ${Math.round(options.opacity * 100)}%`}>
            <Slider
              value={Math.round(options.opacity * 100)}
              min={30}
              max={100}
              onChange={(value) => update({ opacity: value / 100 })}
              suffix="%"
            />
          </Field>
        </>
      )}
    </div>
  )
}

/* ------------------------------------------------------------- mouse effects */

const EFFECT_COLORS = ['#8B5CF6', '#22C55E', '#F59E0B', '#EC4899', '#3B82F6', '#EF4444', '#FFFFFF']

export function MouseEffectsPanel({
  options,
  update,
}: {
  options: MouseEffectOptions
  update: (patch: Partial<MouseEffectOptions>) => void
}) {
  const [expanded, setExpanded] = useState<'leftClick' | 'rightClick' | 'doubleClick' | null>('leftClick')

  const updateClick = (
    key: 'leftClick' | 'rightClick' | 'doubleClick',
    patch: Partial<MouseEffectOptions['leftClick']>,
  ) => {
    update({ [key]: { ...options[key], ...patch } } as Partial<MouseEffectOptions>)
  }

  const visibility: Array<{ id: MouseEffectOptions['cursorVisibility']; label: string }> = [
    { id: 'show', label: 'แสดงเคอร์เซอร์' },
    { id: 'hide', label: 'ซ่อนเคอร์เซอร์' },
    { id: 'highlight', label: 'ไฮไลต์เคอร์เซอร์' },
  ]

  const effects: Array<{ key: 'leftClick' | 'rightClick' | 'doubleClick'; label: string; color: string }> = [
    { key: 'leftClick', label: 'คลิกซ้าย', color: options.leftClick.color },
    { key: 'rightClick', label: 'คลิกขวา', color: options.rightClick.color },
    { key: 'doubleClick', label: 'ดับเบิลคลิก', color: options.doubleClick.color },
  ]

  return (
    <div className="space-y-4">
      <div>
        <span className="label">การแสดงเคอร์เซอร์</span>
        <div className="grid grid-cols-3 gap-1.5">
          {visibility.map((item) => (
            <button
              key={item.id}
              onClick={() => update({ cursorVisibility: item.id })}
              className={cn(
                'rounded-lg border px-1.5 py-2 text-[10.5px] transition-colors',
                options.cursorVisibility === item.id
                  ? 'border-[var(--color-accent)] bg-[rgba(139,92,246,0.12)] text-[var(--color-text)]'
                  : 'border-[var(--color-border)] text-[var(--color-muted)] hover:border-[var(--color-border-strong)]',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {options.cursorVisibility === 'highlight' && (
        <div className="space-y-3 rounded-xl border border-[var(--color-border)] bg-[#0d0f13] p-3.5">
          <Toggle
            checked={options.highlight.enabled}
            onChange={(enabled) => update({ highlight: { ...options.highlight, enabled } })}
            label="วงกลมไฮไลต์รอบเคอร์เซอร์"
          />
          {options.highlight.enabled && (
            <>
              <Field label={`ขนาดวงกลม · ${options.highlight.size}px`}>
                <Slider
                  value={options.highlight.size}
                  min={12}
                  max={90}
                  onChange={(size) => update({ highlight: { ...options.highlight, size } })}
                  suffix="px"
                />
              </Field>
              <Field label={`ความทึบ · ${Math.round(options.highlight.opacity * 100)}%`}>
                <Slider
                  value={Math.round(options.highlight.opacity * 100)}
                  min={10}
                  max={100}
                  onChange={(value) =>
                    update({ highlight: { ...options.highlight, opacity: value / 100 } })
                  }
                  suffix="%"
                />
              </Field>
              <ColorRow
                value={options.highlight.color}
                onChange={(color) => update({ highlight: { ...options.highlight, color } })}
              />
            </>
          )}
        </div>
      )}

      <div className="space-y-2">
        {effects.map((effect) => {
          const config = options[effect.key]
          const isOpen = expanded === effect.key
          return (
            <div
              key={effect.key}
              className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[#0d0f13]"
            >
              <button
                onClick={() => setExpanded(isOpen ? null : effect.key)}
                className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left"
              >
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ background: effect.color }}
                />
                <span className="flex-1 text-[12px] font-medium">{effect.label}</span>
                <Toggle
                  checked={config.enabled}
                  onChange={(enabled) => {
                    updateClick(effect.key, { enabled })
                  }}
                />
                <ChevronDown
                  size={13}
                  className={cn(
                    'text-[var(--color-dim)] transition-transform',
                    isOpen && 'rotate-180',
                  )}
                />
              </button>

              {isOpen && config.enabled && (
                <div className="space-y-3 border-t border-[var(--color-border)] px-3.5 py-3">
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['ripple', 'pulse', 'flash'] as const).map((style) => (
                      <button
                        key={style}
                        onClick={() => updateClick(effect.key, { style })}
                        className={cn(
                          'rounded-lg border py-1.5 text-[10.5px] transition-colors',
                          config.style === style
                            ? 'border-[var(--color-accent)] bg-[rgba(139,92,246,0.12)] text-[var(--color-text)]'
                            : 'border-[var(--color-border)] text-[var(--color-muted)] hover:border-[var(--color-border-strong)]',
                        )}
                      >
                        {style === 'ripple' ? 'Ripple' : style === 'pulse' ? 'Pulse' : 'Flash'}
                      </button>
                    ))}
                  </div>
                  <ColorRow
                    value={config.color}
                    onChange={(color) => updateClick(effect.key, { color })}
                  />
                  <Field label={`ขนาด · ${config.size}px`}>
                    <Slider
                      value={config.size}
                      min={40}
                      max={180}
                      onChange={(size) => updateClick(effect.key, { size })}
                      suffix="px"
                    />
                  </Field>
                  <Field label={`ระยะเวลา · ${config.durationMs}ms`}>
                    <Slider
                      value={config.durationMs}
                      min={200}
                      max={1400}
                      step={20}
                      onChange={(durationMs) => updateClick(effect.key, { durationMs })}
                      suffix="ms"
                    />
                  </Field>
                </div>
              )}
            </div>
          )
        })}
      </div>
      <p className="text-[10.5px] leading-relaxed text-[var(--color-dim)]">
        เอฟเฟกต์ถูกวาดลงในวิดีโอจริงด้วยพิกัดเมาส์ระดับระบบ ไม่กระทบเคอร์เซอร์บนเดสก์ท็อปของคุณ
      </p>
    </div>
  )
}

function ColorRow({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div className="flex items-center gap-1.5">
      {EFFECT_COLORS.map((color) => (
        <button
          key={color}
          onClick={() => onChange(color)}
          className={cn(
            'h-5 w-5 rounded-full border-2 transition-transform hover:scale-110',
            value.toLowerCase() === color.toLowerCase()
              ? 'border-white'
              : 'border-transparent',
          )}
          style={{ background: color }}
          title={color}
        />
      ))}
      <div className="ml-1 flex items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[#0d0f13] px-1.5 py-0.5">
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
        />
        <span className="text-[10px] tabular-nums text-[var(--color-dim)]">{value}</span>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------- source summary */

export function SourceSummaryCard({
  mode,
  displayName,
  area,
  windowName,
  fps,
  resolution,
  encoder,
}: {
  mode: string
  displayName: string
  area: { width: number; height: number } | null
  windowName: string | null
  fps: number
  resolution: string
  encoder: string | null
}) {
  const label =
    mode === 'fullscreen'
      ? displayName
      : mode === 'area' && area
        ? `พื้นที่ ${area.width} × ${area.height}`
        : windowName || 'ยังไม่เลือกหน้าต่าง'

  return (
    <div className="flex items-center gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] px-4 py-3">
      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[rgba(139,92,246,0.14)]">
        <Monitor size={16} className="text-[var(--color-accent)]" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12.5px] font-medium">{label}</p>
        <p className="mt-0.5 text-[11px] text-[var(--color-dim)]">
          {fps} FPS · {resolution === 'original' ? 'ต้นฉบับ' : `${resolution}p`}
          {encoder ? ` · ${encoder}` : ''}
        </p>
      </div>
    </div>
  )
}