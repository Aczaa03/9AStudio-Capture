import { useEffect, useMemo, useState } from 'react'
import {
  Search,
  Play,
  Pencil,
  Trash2,
  FolderOpen,
  Copy,
  FileVideo,
  FileImage,
  X,
  RefreshCw,
  Film,
  Image as ImageIcon,
  Download,
  Check,
} from 'lucide-react'
import { useApp } from '../store/app'
import { api } from '../lib/api'
import {
  cn,
  formatBytes,
  formatDate,
  formatDuration,
  formatResolution,
  formatTime,
  fileUrl,
} from '../lib/format'
import { Button, Card, EmptyState, Select, Badge, Spinner } from '../components/ui'
import { ScreenshotEditor, type EditorResult } from '../components/screenshot-editor'
import type { LibraryItem } from '../../shared/types'

type KindFilter = 'all' | 'video' | 'image'

export function LibraryPage() {
  const {
    libraryItems,
    libraryTotal,
    libraryLoading,
    loadLibrary,
    pushToast,
    refreshStorage,
    storage,
    settings,
  } = useApp()

  const [kind, setKind] = useState<KindFilter>('all')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('newest')
  const [selected, setSelected] = useState<LibraryItem | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [editingImageUrl, setEditingImageUrl] = useState<string | null>(null)

  useEffect(() => {
    void loadLibrary({ kind, search, sort })
  }, [kind, sort])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadLibrary({ kind, search, sort })
    }, 260)
    return () => clearTimeout(timer)
  }, [search])

  const refresh = async () => {
    setRefreshing(true)
    try {
      const result = await api.library.refresh()
      await loadLibrary({ kind, search, sort })
      void refreshStorage()
      pushToast('info', `สแกนโฟลเดอร์แล้ว: เพิ่ม ${result.added} · ลบ ${result.removed}`)
    } finally {
      setRefreshing(false)
    }
  }

  const handleRename = async (item: LibraryItem) => {
    const name = renameValue.trim()
    if (!name || name === item.filename) {
      setRenaming(null)
      return
    }
    const result = await api.library.rename(item.id, name)
    if (result.ok) {
      pushToast('success', 'เปลี่ยนชื่อไฟล์แล้ว')
      await loadLibrary({ kind, search, sort })
      if (selected?.id === item.id && result.item) setSelected(result.item)
    } else {
      pushToast('error', result.error ?? 'เปลี่ยนชื่อไม่สำเร็จ')
    }
    setRenaming(null)
  }

  const handleDelete = async (item: LibraryItem) => {
    const result = await api.library.remove(item.id, true)
    if (result.ok) {
      pushToast('success', 'ลบไฟล์แล้ว')
      if (selected?.id === item.id) setSelected(null)
      await loadLibrary({ kind, search, sort })
      void refreshStorage()
    } else {
      pushToast('error', 'ลบไฟล์ไม่สำเร็จ')
    }
  }

  const copyPath = async (item: LibraryItem) => {
    await api.system.copyPath(item.path)
    setCopiedId(item.id)
    setTimeout(() => setCopiedId(null), 1600)
  }

  const openImageEditor = async (item: LibraryItem) => {
    const res = await api.library.readImage(item.path)
    if (!res.ok || !res.dataUrl) {
      pushToast('error', res.error ?? 'ไม่สามารถเปิดภาพเพื่อแก้ไขได้')
      return
    }
    setEditingImageUrl(res.dataUrl)
  }

  const exportItem = async (item: LibraryItem) => {
    const ext = item.format || (item.kind === 'video' ? 'mp4' : 'png')
    const picked = await api.system.pickSavePath(item.filename, ext)
    if (!picked.ok || !picked.path) return
    const res = await api.library.exportFile(item.id, picked.path)
    if (res.ok) pushToast('success', `ส่งออกไฟล์ไปที่ ${res.path}`)
    else pushToast('error', res.error ?? 'ส่งออกไฟล์ไม่สำเร็จ')
  }

  const videos = storage?.videoCount ?? libraryItems.filter((i) => i.kind === 'video').length
  const images = storage?.imageCount ?? libraryItems.filter((i) => i.kind === 'image').length
  const totalDisplay = storage?.itemCount ?? libraryTotal

  return (
    <div className="flex h-full">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="border-b border-[var(--color-border)] px-7 py-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h1 className="text-[19px] font-semibold tracking-tight">ไฟล์ของฉัน</h1>
              <p className="mt-0.5 text-[12px] text-[var(--color-muted)]">
                {totalDisplay} ไฟล์ · {videos} วิดีโอ · {images} ภาพ
              </p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              icon={<RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />}
              onClick={() => void refresh()}
              disabled={refreshing}
            >
              สแกนโฟลเดอร์
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-dim)]"
              />
              <input
                className="input pl-9"
                placeholder="ค้นหาชื่อไฟล์…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--color-dim)] hover:text-white"
                  onClick={() => setSearch('')}
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="flex gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-0.5">
              {[
                { id: 'all' as const, label: 'ทั้งหมด', icon: null },
                { id: 'video' as const, label: 'วิดีโอ', icon: Film },
                { id: 'image' as const, label: 'ภาพ', icon: ImageIcon },
              ].map((item) => {
                const Icon = item.icon
                return (
                  <button
                    key={item.id}
                    onClick={() => setKind(item.id)}
                    className={cn(
                      'flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11.5px] transition-colors',
                      kind === item.id
                        ? 'bg-[rgba(139,92,246,0.16)] text-[#c4b1ff]'
                        : 'text-[var(--color-muted)] hover:text-[var(--color-text)]',
                    )}
                  >
                    {Icon && <Icon size={11} />}
                    {item.label}
                  </button>
                )
              })}
            </div>

            <Select
              className="w-[150px]"
              value={sort}
              onChange={setSort}
              options={[
                { value: 'newest', label: 'ใหม่สุดก่อน' },
                { value: 'oldest', label: 'เก่าสุดก่อน' },
                { value: 'largest', label: 'ไฟล์ใหญ่สุด' },
                { value: 'smallest', label: 'ไฟล์เล็กสุด' },
                { value: 'name', label: 'ชื่อ A-Z' },
              ]}
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-7 py-5">
          {libraryLoading && libraryItems.length === 0 ? (
            <div className="flex items-center justify-center py-20 text-[var(--color-dim)]">
              <Spinner size={20} />
            </div>
          ) : libraryItems.length === 0 ? (
            <EmptyState
              icon={<FolderOpen size={22} />}
              title="ยังไม่มีไฟล์ในคลัง"
              description="เมื่อคุณบันทึกวิดีโอหรือจับภาพหน้าจอ ไฟล์จะปรากฏที่นี่โดยอัตโนมัติ"
            />
          ) : (
            <div className="grid grid-cols-3 gap-3">
              {libraryItems.map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    'group overflow-hidden rounded-xl border bg-[var(--color-card)] transition-all duration-150',
                    selected?.id === item.id
                      ? 'border-[var(--color-accent)]'
                      : 'border-[var(--color-border)] hover:border-[var(--color-border-strong)]',
                  )}
                >
                  <button
                    onClick={() => setSelected(item)}
                    className="relative block aspect-video w-full overflow-hidden bg-[#0d0f13]"
                  >
                    {item.thumbnail ? (
                      <img
                        src={item.thumbnail}
                        alt={item.filename}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-[var(--color-dim)]">
                        {item.kind === 'video' ? <FileVideo size={22} /> : <FileImage size={22} />}
                      </div>
                    )}

                    <div className="absolute left-2 top-2">
                      <Badge tone={item.kind === 'video' ? 'accent' : 'neutral'}>
                        {item.kind === 'video' ? 'VIDEO' : 'IMAGE'}
                      </Badge>
                    </div>

                    {item.durationMs !== null && (
                      <div className="absolute bottom-2 right-2 rounded bg-black/75 px-1.5 py-0.5 text-[10px] tabular-nums text-white">
                        {formatDuration(item.durationMs)}
                      </div>
                    )}

                    <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--color-accent)]">
                        <Play size={16} className="ml-0.5 text-white" fill="white" />
                      </div>
                    </div>
                  </button>

                  <div className="p-3">
                    {renaming === item.id ? (
                      <input
                        autoFocus
                        className="input mb-1 py-1 text-[11.5px]"
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onBlur={() => void handleRename(item)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleRename(item)
                          if (e.key === 'Escape') setRenaming(null)
                        }}
                      />
                    ) : (
                      <p className="mb-1 truncate text-[12px] font-medium" title={item.filename}>
                        {item.filename}
                      </p>
                    )}
                    <p className="text-[10.5px] text-[var(--color-dim)]">
                      {formatResolution(item.width, item.height)}
                      {item.fps ? ` · ${item.fps}fps` : ''} · {formatBytes(item.sizeBytes)}
                    </p>
                    <p className="mt-0.5 text-[10px] text-[var(--color-dim)]">
                      {formatDate(item.createdAt)} · {formatTime(item.createdAt)}
                    </p>

                    <div className="mt-2 flex items-center gap-0.5 border-t border-[var(--color-border)] pt-2">
                      <IconAction
                        icon={<Play size={11} />}
                        title="เล่น"
                        onClick={() => setSelected(item)}
                      />
                      <IconAction
                        icon={<Pencil size={11} />}
                        title="เปลี่ยนชื่อ"
                        onClick={() => {
                          setRenaming(item.id)
                          setRenameValue(item.filename)
                        }}
                      />
                      <IconAction
                        icon={<FolderOpen size={11} />}
                        title="เปิดโฟลเดอร์"
                        onClick={() => void api.system.showItemInFolder(item.path)}
                      />
                      <IconAction
                        icon={copiedId === item.id ? <Check size={11} /> : <Copy size={11} />}
                        title="คัดลอกพาธ"
                        onClick={() => void copyPath(item)}
                      />
                      <div className="ml-auto">
                        <IconAction
                          icon={<Trash2 size={11} />}
                          title="ลบ"
                          danger
                          onClick={() => void handleDelete(item)}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* preview panel */}
      {selected && (
        <div className="flex w-[380px] shrink-0 flex-col border-l border-[var(--color-border)] bg-[var(--color-surface)]">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
            <h3 className="text-[12.5px] font-semibold">ตัวอย่าง</h3>
            <button
              className="text-[var(--color-dim)] hover:text-white"
              onClick={() => setSelected(null)}
            >
              <X size={15} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto">
            <div className="bg-[#0b0c0f] p-3">
              {selected.kind === 'video' ? (
                <video
                  key={selected.id}
                  src={fileUrl(selected.path)}
                  controls
                  autoPlay
                  className="w-full rounded-lg border border-[var(--color-border)]"
                />
              ) : (
                <img
                  key={selected.id}
                  src={fileUrl(selected.path)}
                  alt={selected.filename}
                  className="w-full rounded-lg border border-[var(--color-border)]"
                />
              )}
            </div>

            <div className="space-y-2 p-4">
              <InfoRow label="ชื่อไฟล์" value={selected.filename} wrap />
              <InfoRow label="ประเภท" value={selected.kind === 'video' ? 'วิดีโอ' : 'ภาพ'} />
              <InfoRow label="ความละเอียด" value={formatResolution(selected.width, selected.height)} />
              {selected.fps && <InfoRow label="เฟรมเรต" value={`${selected.fps} FPS`} />}
              {selected.durationMs !== null && (
                <InfoRow label="ความยาว" value={formatDuration(selected.durationMs)} />
              )}
              <InfoRow label="ขนาดไฟล์" value={formatBytes(selected.sizeBytes)} />
              <InfoRow label="รูปแบบ" value={selected.format.toUpperCase()} />
              <InfoRow
                label="สร้างเมื่อ"
                value={`${formatDate(selected.createdAt)} ${formatTime(selected.createdAt)}`}
              />
              <InfoRow label="พาธ" value={selected.path} wrap mono />
            </div>
          </div>

          <div className="space-y-2 border-t border-[var(--color-border)] p-4">
            {selected.kind === 'image' && (
              <Button
                full
                variant="primary"
                icon={<Pencil size={13} />}
                onClick={() => void openImageEditor(selected)}
              >
                แก้ไขภาพ (Editor)
              </Button>
            )}
            <Button
              full
              variant={selected.kind === 'video' ? 'primary' : 'secondary'}
              icon={<Play size={13} />}
              onClick={() => void api.system.openPath(selected.path)}
            >
              เปิดด้วยโปรแกรมภายนอก
            </Button>
            <div className="flex gap-2">
              <Button
                full
                size="sm"
                variant="secondary"
                icon={<FolderOpen size={12} />}
                onClick={() => void api.system.showItemInFolder(selected.path)}
              >
                โฟลเดอร์
              </Button>
              <Button
                full
                size="sm"
                variant="secondary"
                icon={<Download size={12} />}
                onClick={() => void exportItem(selected)}
              >
                ส่งออก
              </Button>
              <Button
                full
                size="sm"
                variant="secondary"
                icon={<Copy size={12} />}
                onClick={() => void copyPath(selected)}
              >
                คัดลอกพาธ
              </Button>
            </div>
            <Button
              full
              size="sm"
              variant="danger"
              icon={<Trash2 size={12} />}
              onClick={() => void handleDelete(selected)}
            >
              ลบไฟล์นี้
            </Button>
          </div>
        </div>
      )}

      {editingImageUrl && (
        <ScreenshotEditor
          imageDataUrl={editingImageUrl}
          defaultFormat={settings.screenshot.format}
          onClose={() => setEditingImageUrl(null)}
          onSave={async (edited: EditorResult) => {
            const res = await api.screenshot.save({
              dataUrl: edited.dataUrl,
              format: edited.format,
              quality: settings.screenshot.quality,
              path: null,
            })
            if (res.ok) {
              pushToast('success', `บันทึกภาพใหม่แล้ว: ${res.path}`)
              setEditingImageUrl(null)
              await loadLibrary({ kind, search, sort })
              void refreshStorage()
            } else {
              pushToast('error', res.error ?? 'บันทึกไม่สำเร็จ')
            }
          }}
          onSaveAs={async (edited: EditorResult) => {
            const picked = await api.system.pickSavePath(
              `9AStudio_edited_${Date.now()}.${edited.format}`,
              edited.format,
            )
            if (!picked.ok || !picked.path) return
            const res = await api.screenshot.save({
              dataUrl: edited.dataUrl,
              format: edited.format,
              quality: settings.screenshot.quality,
              path: picked.path,
            })
            if (res.ok) {
              pushToast('success', `บันทึกที่ ${res.path}`)
              setEditingImageUrl(null)
              await loadLibrary({ kind, search, sort })
              void refreshStorage()
            } else {
              pushToast('error', res.error ?? 'บันทึกไม่สำเร็จ')
            }
          }}
          onCopy={async (edited: EditorResult) => {
            const res = await api.screenshot.copy(edited.dataUrl)
            if (res.ok) pushToast('success', 'คัดลอกภาพที่แก้ไขแล้วลงคลิปบอร์ด')
          }}
        />
      )}
    </div>
  )
}

function IconAction({
  icon,
  title,
  onClick,
  danger,
}: {
  icon: React.ReactNode
  title: string
  onClick: () => void
  danger?: boolean
}) {
  return (
    <button
      title={title}
      onClick={onClick}
      className={cn(
        'flex h-6 w-6 items-center justify-center rounded transition-colors',
        danger
          ? 'text-[var(--color-dim)] hover:bg-[rgba(255,69,69,0.14)] hover:text-[#ff8a8a]'
          : 'text-[var(--color-dim)] hover:bg-white/[0.07] hover:text-[var(--color-text)]',
      )}
    >
      {icon}
    </button>
  )
}

function InfoRow({
  label,
  value,
  wrap,
  mono,
}: {
  label: string
  value: string
  wrap?: boolean
  mono?: boolean
}) {
  return (
    <div className="flex items-start justify-between gap-3 text-[11.5px]">
      <span className="shrink-0 text-[var(--color-dim)]">{label}</span>
      <span
        className={cn(
          'text-right text-[var(--color-text)]',
          wrap ? 'break-all' : 'truncate',
          mono && 'font-mono text-[10px]',
        )}
        title={value}
      >
        {value}
      </span>
    </div>
  )
}