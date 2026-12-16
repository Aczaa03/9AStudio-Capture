import { useEffect } from 'react'
import {
  MonitorPlay,
  Camera,
  GraduationCap,
  Maximize,
  Crop,
  AppWindow,
  Play,
  ArrowRight,
  HardDrive,
  FileVideo,
  FileImage,
  Clock,
  Sparkles,
} from 'lucide-react'
import { useApp, allPresets } from '../store/app'
import { api } from '../lib/api'
import {
  formatBytes,
  formatDate,
  formatDuration,
  formatRelative,
  formatResolution,
  cn,
} from '../lib/format'
import { Button, Card, SectionHeader, Badge } from '../components/ui'

export function HomePage() {
  const {
    setRoute,
    setDraft,
    startRecording,
    recording,
    libraryItems,
    storage,
    settings,
    displays,
    draft,
    applyPreset,
  } = useApp()

  const busy = recording.status !== 'idle' && recording.status !== 'error'
  const recent = libraryItems.slice(0, 4)
  const primary = displays.find((d) => d.primary) ?? displays[0]

  useEffect(() => {
    void api.library.refresh()
  }, [])

  const quickCapture = async (mode: 'fullscreen' | 'area' | 'window') => {
    setDraft({ mode })
    if (mode === 'area') {
      const area = await api.capture.selectArea()
      if (!area) return
      setDraft({ mode: 'area', area })
    }
    setRoute('recording')
  }

  const quickScreenshot = async (mode: 'fullscreen' | 'area' | 'window') => {
    if (mode === 'window') {
      setRoute('screenshot')
      setDraft({ mode: 'window' })
      return
    }
    setRoute('screenshot')
    setDraft({ mode })
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1080px] px-8 py-7">
        {/* hero */}
        <div className="mb-7 flex items-center justify-between">
          <div>
            <h1 className="text-[25px] font-semibold tracking-tight">
              Capture Everything. Create Anything.
            </h1>
            <p className="mt-1.5 text-[13px] text-[var(--color-muted)]">
              บันทึกหน้าจอ จับภาพ และสร้างวิดีโอสอนงานได้ในที่เดียว
            </p>
          </div>
          <div className="flex items-center gap-2">
            {busy ? (
              <Button
                variant="rec"
                size="lg"
                icon={<div className="h-2 w-2 rounded-full bg-white animate-pulse-rec" />}
                onClick={() => setRoute('recording')}
              >
                กำลังบันทึก — ดูแผงควบคุม
              </Button>
            ) : (
              <Button
                variant="primary"
                size="lg"
                icon={<Play size={15} />}
                onClick={() => {
                  void startRecording()
                }}
              >
                เริ่มบันทึกทันที
              </Button>
            )}
          </div>
        </div>

        {/* quick capture */}
        <section className="mb-7">
          <SectionHeader title="Quick Capture" description="เริ่มบันทึกด้วยการคลิกครั้งเดียว" />
          <div className="grid grid-cols-3 gap-3">
            {[
              {
                mode: 'fullscreen' as const,
                icon: Maximize,
                title: 'Full Screen',
                sub: primary ? `${primary.label} · ${primary.physicalSize.width}×${primary.physicalSize.height}` : 'ทั้งหน้าจอ',
              },
              {
                mode: 'area' as const,
                icon: Crop,
                title: 'Selected Area',
                sub: 'ลากกรอบเลือกพื้นที่เอง',
              },
              {
                mode: 'window' as const,
                icon: AppWindow,
                title: 'Application Window',
                sub: 'บันทึกเฉพาะหน้าต่างที่เลือก',
              },
            ].map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.mode}
                  onClick={() => void quickCapture(item.mode)}
                  className="group flex flex-col items-start gap-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-left transition-all duration-200 hover:border-[var(--color-accent)] hover:bg-[#1b1f28]"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[rgba(139,92,246,0.13)] transition-colors group-hover:bg-[rgba(139,92,246,0.2)]">
                    <Icon size={18} className="text-[var(--color-accent)]" />
                  </div>
                  <div>
                    <p className="text-[13.5px] font-semibold">{item.title}</p>
                    <p className="mt-0.5 text-[11.5px] text-[var(--color-dim)]">{item.sub}</p>
                  </div>
                </button>
              )
            })}
          </div>
        </section>

        {/* screenshot + tutorial row */}
        <div className="mb-7 grid grid-cols-5 gap-3">
          <Card className="col-span-3">
            <div className="mb-3 flex items-center gap-2">
              <Camera size={15} className="text-[var(--color-accent)]" />
              <h3 className="text-[13.5px] font-semibold">Quick Screenshot</h3>
              <Badge tone="accent">{settings.screenshot.format.toUpperCase()}</Badge>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[
                { mode: 'fullscreen' as const, label: 'Full Screen' },
                { mode: 'area' as const, label: 'Selected Area' },
                { mode: 'window' as const, label: 'Window' },
              ].map((item) => (
                <button
                  key={item.mode}
                  onClick={() => void quickScreenshot(item.mode)}
                  className="rounded-xl border border-[var(--color-border)] bg-[#0d0f13] px-2.5 py-3 text-[11.5px] text-[var(--color-muted)] transition-colors hover:border-[var(--color-border-strong)] hover:text-[var(--color-text)]"
                >
                  {item.label}
                </button>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-[var(--color-dim)]">
              บันทึกอัตโนมัติที่ {storage?.outputDir ?? 'โฟลเดอร์ Videos'} · คัดลอกลงคลิปบอร์ดทันที
            </p>
          </Card>

          <Card className="col-span-2 flex flex-col">
            <div className="mb-2 flex items-center gap-2">
              <GraduationCap size={15} className="text-[var(--color-accent)]" />
              <h3 className="text-[13.5px] font-semibold">Tutorial Mode</h3>
            </div>
            <p className="mb-3 flex-1 text-[11.5px] leading-relaxed text-[var(--color-muted)]">
              โหมดรวมศูนย์สำหรับทำวิดีโอสอน พร้อมเว็บแคม เสียง และเอฟเฟกต์เมาส์
            </p>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {allPresets(settings)
                .slice(0, 3)
                .map((preset) => (
                  <button
                    key={preset.id}
                    onClick={() => {
                      applyPreset(preset)
                      setRoute('tutorial')
                    }}
                    className="rounded-full bg-white/[0.06] px-2 py-1 text-[10px] text-[var(--color-muted)] transition-colors hover:bg-[rgba(139,92,246,0.16)] hover:text-[#c4b1ff]"
                  >
                    {preset.name}
                  </button>
                ))}
            </div>
            <Button
              size="sm"
              variant="secondary"
              full
              iconRight={<ArrowRight size={13} />}
              onClick={() => setRoute('tutorial')}
            >
              เข้าโหมดสอนงาน
            </Button>
          </Card>
        </div>

        {/* recent + storage */}
        <div className="grid grid-cols-5 gap-3">
          <Card className="col-span-3" padding={false}>
            <div className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Clock size={14} className="text-[var(--color-accent)]" />
                <h3 className="text-[13.5px] font-semibold">Recent Files</h3>
              </div>
              <button
                className="text-[11.5px] text-[var(--color-muted)] transition-colors hover:text-[var(--color-accent)]"
                onClick={() => setRoute('library')}
              >
                ดูทั้งหมด →
              </button>
            </div>

            {recent.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="text-[12.5px] text-[var(--color-dim)]">
                  ยังไม่มีไฟล์ — เริ่มบันทึกครั้งแรกของคุณ
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--color-border)]">
                {recent.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => setRoute('library')}
                    className="flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-white/[0.03]"
                  >
                    <div className="h-11 w-[68px] shrink-0 overflow-hidden rounded-md border border-[var(--color-border)] bg-[#0d0f13]">
                      {item.thumbnail ? (
                        <img
                          src={item.thumbnail}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-[var(--color-dim)]">
                          {item.kind === 'video' ? <FileVideo size={14} /> : <FileImage size={14} />}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-medium">{item.filename}</p>
                      <p className="mt-0.5 text-[10.5px] text-[var(--color-dim)]">
                        {formatResolution(item.width, item.height)}
                        {item.durationMs ? ` · ${formatDuration(item.durationMs)}` : ''} ·{' '}
                        {formatBytes(item.sizeBytes)}
                      </p>
                    </div>
                    <span className="shrink-0 text-[10.5px] text-[var(--color-dim)]">
                      {formatRelative(item.createdAt)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Card>

          <Card className="col-span-2">
            <div className="mb-3 flex items-center gap-2">
              <HardDrive size={14} className="text-[var(--color-accent)]" />
              <h3 className="text-[13.5px] font-semibold">Storage Status</h3>
            </div>

            <div className="mb-3">
              <div className="mb-1.5 flex items-baseline justify-between">
                <span className="text-[19px] font-semibold tabular-nums">
                  {storage ? formatBytes(storage.freeBytes) : '—'}
                </span>
                <span className="text-[10.5px] text-[var(--color-dim)]">ว่าง</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[#242a34]">
                <div
                  className={cn(
                    'h-full rounded-full',
                    storage && storage.freeBytes / Math.max(1, storage.totalBytes) < 0.1
                      ? 'bg-[var(--color-rec)]'
                      : 'bg-[var(--color-accent)]',
                  )}
                  style={{
                    width: storage
                      ? `${Math.min(100, (storage.usedBytes / Math.max(1, storage.totalBytes)) * 100)}%`
                      : '0%',
                  }}
                />
              </div>
            </div>

            <div className="space-y-1.5 border-t border-[var(--color-border)] pt-3 text-[11.5px]">
              <div className="flex justify-between">
                <span className="text-[var(--color-dim)]">ไฟล์ในคลัง</span>
                <span className="tabular-nums">{storage?.itemCount ?? 0} ไฟล์</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--color-dim)]">ขนาดรวม</span>
                <span className="tabular-nums">{formatBytes(storage?.libraryBytes ?? 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--color-dim)]">พื้นที่ดิสก์ทั้งหมด</span>
                <span className="tabular-nums">{formatBytes(storage?.totalBytes ?? 0)}</span>
              </div>
            </div>

            <p className="mt-3 truncate rounded-lg bg-[#0d0f13] px-2.5 py-2 text-[10px] text-[var(--color-dim)]">
              {storage?.outputDir ?? '—'}
            </p>
          </Card>
        </div>

        {/* system strip */}
        <div className="mt-6 flex items-center gap-5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2.5 text-[10.5px] text-[var(--color-dim)]">
          <span className="flex items-center gap-1.5">
            <Sparkles size={11} className="text-[var(--color-accent)]" />
            ประมวลผลในเครื่อง 100% · ไม่อัปโหลดขึ้นคลาวด์
          </span>
          <span className="h-3 w-px bg-[var(--color-border)]" />
          <span>DPI ปัจจุบัน: {primary ? `${Math.round(primary.scaleFactor * 100)}%` : '—'}</span>
          <span className="h-3 w-px bg-[var(--color-border)]" />
          <span>โหมด: {draft.mode === 'fullscreen' ? 'เต็มจอ' : draft.mode === 'area' ? 'เลือกพื้นที่' : 'หน้าต่าง'}</span>
        </div>
      </div>
    </div>
  )
}