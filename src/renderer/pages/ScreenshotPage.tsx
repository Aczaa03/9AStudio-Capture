import { useState } from 'react'
import {
  Camera,
  Copy,
  Save,
  RotateCcw,
  Pencil,
  Check,
  Image as ImageIcon,
  Loader2,
} from 'lucide-react'
import { useApp } from '../store/app'
import { api } from '../lib/api'
import { cn, formatBytes } from '../lib/format'
import { Button, Card, Field, SectionHeader, Select, Badge, EmptyState } from '../components/ui'
import { DisplayPicker, WindowPicker, AreaPicker, ModeSelector } from '../components/source-pickers'
import { ScreenshotEditor, type EditorResult } from '../components/screenshot-editor'
import type { ImageFormat, ScreenshotResult } from '../../shared/types'

export function ScreenshotPage() {
  const {
    displays,
    draft,
    settings,
    updateSettings,
    pushToast,
    lastScreenshot,
    setLastScreenshot,
  } = useApp()

  const [mode, setMode] = useState<'fullscreen' | 'area' | 'window'>(draft.mode)
  const [displayId, setDisplayId] = useState(draft.displayId || displays[0]?.id || 0)
  const [area, setArea] = useState(draft.area)
  const [windowSourceId, setWindowSourceId] = useState<string | null>(draft.windowSourceId)
  const [countdown, setCountdown] = useState(settings.screenshot.countdown)
  const [capturing, setCapturing] = useState(false)
  const [countdownLeft, setCountdownLeft] = useState<number | null>(null)
  const [result, setResult] = useState<ScreenshotResult | null>(lastScreenshot)
  const [editing, setEditing] = useState(false)
  const [copied, setCopied] = useState(false)

  const screenshotSettings = settings.screenshot

  // Sync if a hotkey capture landed while or before opening ScreenshotPage.
  if (lastScreenshot && lastScreenshot !== result && !result) {
    setResult(lastScreenshot)
  }

  const updateScreenshotSettings = (patch: Partial<typeof screenshotSettings>) => {
    void updateSettings({ screenshot: { ...screenshotSettings, ...patch } })
  }

  const capture = async () => {
    if (mode === 'area' && !area) {
      pushToast('error', 'กรุณาเลือกพื้นที่ก่อนจับภาพ')
      return
    }
    if (mode === 'window' && !windowSourceId) {
      pushToast('error', 'กรุณาเลือกหน้าต่างก่อนจับภาพ')
      return
    }

    // Countdown runs in the UI so the user sees it, then capture fires.
    if (countdown > 0) {
      for (let i = countdown; i > 0; i--) {
        setCountdownLeft(i)
        await new Promise((resolve) => setTimeout(resolve, 1000))
      }
      setCountdownLeft(null)
    }

    setCapturing(true)
    try {
      const response = await api.screenshot.capture({
        mode,
        displayId,
        area: mode === 'area' ? area : null,
        windowSourceId: mode === 'window' ? windowSourceId : null,
        format: screenshotSettings.format,
        quality: screenshotSettings.quality,
        countdown: 0,
        copyToClipboard: screenshotSettings.copyToClipboard,
        autoSave: screenshotSettings.autoSave,
        savePath: null,
      })

      if (!response.ok) {
        pushToast('error', response.error ?? 'จับภาพไม่สำเร็จ')
        return
      }
      setResult(response)
      setLastScreenshot(response)
      pushToast('success', response.savedPath ? 'จับภาพและบันทึกแล้ว' : 'จับภาพแล้ว')
    } finally {
      setCapturing(false)
    }
  }

  const copyAgain = async () => {
    if (!result?.dataUrl) return
    const response = await api.screenshot.copy(result.dataUrl)
    if (response.ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    }
  }

  const saveAs = async () => {
    if (!result?.dataUrl) return
    const name = `9AStudio_screenshot_${Date.now()}.${screenshotSettings.format}`
    const picked = await api.system.pickSavePath(name, screenshotSettings.format)
    if (!picked.ok || !picked.path) return
    const response = await api.screenshot.save({
      dataUrl: result.dataUrl,
      format: screenshotSettings.format,
      quality: screenshotSettings.quality,
      path: picked.path,
    })
    if (response.ok) pushToast('success', `บันทึกที่ ${response.path}`)
    else pushToast('error', response.error ?? 'บันทึกไม่สำเร็จ')
  }

  const handleEditorSave = async (edited: EditorResult) => {
    const response = await api.screenshot.save({
      dataUrl: edited.dataUrl,
      format: edited.format,
      quality: screenshotSettings.quality,
      path: null,
    })
    if (response.ok) {
      pushToast('success', `บันทึกภาพที่แก้ไขแล้ว: ${response.path}`)
      setResult((prev) =>
        prev
          ? {
              ...prev,
              dataUrl: edited.dataUrl,
              width: edited.width,
              height: edited.height,
              savedPath: response.path ?? prev.savedPath,
            }
          : prev,
      )
      setEditing(false)
    } else {
      pushToast('error', response.error ?? 'บันทึกไม่สำเร็จ')
    }
  }

  const handleEditorSaveAs = async (edited: EditorResult) => {
    const name = `9AStudio_edited_${Date.now()}.${edited.format}`
    const picked = await api.system.pickSavePath(name, edited.format)
    if (!picked.ok || !picked.path) return
    const response = await api.screenshot.save({
      dataUrl: edited.dataUrl,
      format: edited.format,
      quality: screenshotSettings.quality,
      path: picked.path,
    })
    if (response.ok) {
      pushToast('success', `บันทึกที่ ${response.path}`)
      setResult((prev) =>
        prev
          ? {
              ...prev,
              dataUrl: edited.dataUrl,
              width: edited.width,
              height: edited.height,
              savedPath: response.path ?? prev.savedPath,
            }
          : prev,
      )
      setEditing(false)
    } else {
      pushToast('error', response.error ?? 'บันทึกไม่สำเร็จ')
    }
  }

  const handleEditorCopy = async (edited: EditorResult) => {
    const response = await api.screenshot.copy(edited.dataUrl)
    if (response.ok) pushToast('success', 'คัดลอกภาพที่แก้ไขแล้วลงคลิปบอร์ด')
  }

  return (
    <div className="flex h-full">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="border-b border-[var(--color-border)] px-7 py-6">
          <SectionHeader
            title="จับภาพหน้าจอ"
            description="จับภาพเต็มจอ เลือกพื้นที่ หรือเฉพาะหน้าต่าง พร้อมแก้ไขทันที"
          />
        </div>

        <div className="flex-1 overflow-y-auto px-7 py-5">
          <div className="mb-5">
            <span className="label">รูปแบบการจับภาพ</span>
            <ModeSelector value={mode} onChange={setMode} />
          </div>

          {mode === 'fullscreen' && (
            <div className="mb-5">
              <span className="label">เลือกจอภาพ</span>
              <DisplayPicker displays={displays} value={displayId} onChange={setDisplayId} />
            </div>
          )}

          {mode === 'area' && (
            <div className="mb-5">
              <span className="label">พื้นที่ที่ต้องการ</span>
              <AreaPicker area={area} displayId={displayId} onSelect={setArea} />
            </div>
          )}

          {mode === 'window' && (
            <div className="mb-5">
              <span className="label">เลือกหน้าต่าง</span>
              <WindowPicker value={windowSourceId} onChange={setWindowSourceId} />
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <Field label="รูปแบบไฟล์">
              <Select
                value={screenshotSettings.format}
                onChange={(value) => updateScreenshotSettings({ format: value as ImageFormat })}
                options={[
                  { value: 'png', label: 'PNG (ไม่สูญเสีย)' },
                  { value: 'jpg', label: 'JPG' },
                  { value: 'webp', label: 'WebP' },
                ]}
              />
            </Field>
            <Field label="นับถอยหลัง">
              <Select
                value={String(countdown)}
                onChange={(value) => {
                  setCountdown(Number(value))
                  updateScreenshotSettings({ countdown: Number(value) })
                }}
                options={[
                  { value: '0', label: 'ไม่นับ' },
                  { value: '3', label: '3 วินาที' },
                  { value: '5', label: '5 วินาที' },
                  { value: '10', label: '10 วินาที' },
                ]}
              />
            </Field>
            <Field label="คุณภาพ (JPG/WebP)">
              <Select
                value={String(screenshotSettings.quality)}
                onChange={(value) => updateScreenshotSettings({ quality: Number(value) })}
                options={[
                  { value: '100', label: '100%' },
                  { value: '92', label: '92% (แนะนำ)' },
                  { value: '80', label: '80%' },
                  { value: '60', label: '60% (ไฟล์เล็ก)' },
                ]}
              />
            </Field>
          </div>

          <div className="mt-4 flex items-center gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] px-4 py-3">
            <label className="flex cursor-pointer items-center gap-2 text-[12px]">
              <input
                type="checkbox"
                checked={screenshotSettings.autoSave}
                onChange={(e) => updateScreenshotSettings({ autoSave: e.target.checked })}
                className="h-3.5 w-3.5 accent-[var(--color-accent)]"
              />
              บันทึกอัตโนมัติ
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-[12px]">
              <input
                type="checkbox"
                checked={screenshotSettings.copyToClipboard}
                onChange={(e) => updateScreenshotSettings({ copyToClipboard: e.target.checked })}
                className="h-3.5 w-3.5 accent-[var(--color-accent)]"
              />
              คัดลอกลงคลิปบอร์ด
            </label>
          </div>

          {/* preview */}
          <div className="mt-5">
            {result?.dataUrl ? (
              <Card padding={false} className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <ImageIcon size={13} className="text-[var(--color-accent)]" />
                    <span className="text-[12px] font-medium">ภาพที่จับได้</span>
                    <Badge>{`${result.width} × ${result.height}`}</Badge>
                    {result.savedPath && (
                      <span className="text-[10.5px] text-[var(--color-dim)]">
                        {formatBytes(result.dataUrl.length * 0.75)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<Pencil size={11} />}
                      onClick={() => setEditing(true)}
                    >
                      แก้ไข
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={copied ? <Check size={11} /> : <Copy size={11} />}
                      onClick={() => void copyAgain()}
                    >
                      {copied ? 'คัดลอกแล้ว' : 'คัดลอก'}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<Save size={11} />}
                      onClick={() => void saveAs()}
                    >
                      บันทึกเป็น
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<RotateCcw size={11} />}
                      onClick={() => void capture()}
                    >
                      จับใหม่
                    </Button>
                  </div>
                </div>
                <div className="flex max-h-[380px] items-center justify-center overflow-auto bg-[#0b0c0f] p-4">
                  <img
                    src={result.dataUrl}
                    alt="Screenshot"
                    className="max-h-[340px] max-w-full rounded border border-[var(--color-border)] object-contain"
                  />
                </div>
                {result.savedPath && (
                  <div className="flex items-center justify-between border-t border-[var(--color-border)] px-4 py-2">
                    <span className="truncate text-[10.5px] text-[var(--color-dim)]" title={result.savedPath}>
                      {result.savedPath}
                    </span>
                    <button
                      className="shrink-0 text-[10.5px] text-[var(--color-accent)] hover:underline"
                      onClick={() => void api.system.showItemInFolder(result.savedPath!)}
                    >
                      เปิดโฟลเดอร์
                    </button>
                  </div>
                )}
              </Card>
            ) : (
              <Card padding={false}>
                <EmptyState
                  icon={<Camera size={22} />}
                  title="ยังไม่มีภาพ"
                  description="เลือกโหมดแล้วกดปุ่มจับภาพ ภาพจะแสดงที่นี่พร้อมตัวเลือกแก้ไขและบันทึก"
                />
              </Card>
            )}
          </div>
        </div>

        <div className="border-t border-[var(--color-border)] px-7 py-4">
          <Button
            variant="primary"
            size="lg"
            icon={capturing ? <Loader2 size={15} className="animate-spin" /> : <Camera size={15} />}
            onClick={() => void capture()}
            disabled={capturing || countdownLeft !== null}
          >
            {countdownLeft !== null
              ? `จับภาพใน ${countdownLeft}…`
              : capturing
                ? 'กำลังจับภาพ…'
                : 'จับภาพ'}
          </Button>
        </div>
      </div>

      {editing && result?.dataUrl && (
        <ScreenshotEditor
          imageDataUrl={result.dataUrl}
          defaultFormat={screenshotSettings.format}
          onClose={() => setEditing(false)}
          onSave={handleEditorSave}
          onSaveAs={handleEditorSaveAs}
          onCopy={handleEditorCopy}
        />
      )}
    </div>
  )
}