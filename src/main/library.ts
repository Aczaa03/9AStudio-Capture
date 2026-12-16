import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js'
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { LibraryItem, LibraryQuery, MediaKind } from '../shared/types'
import { paths } from './paths'

/**
 * Library index backed by SQLite (sql.js / WASM, so no native build step).
 * The database file is the source of truth; it is persisted after each write.
 */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  path TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  duration_ms INTEGER,
  width INTEGER,
  height INTEGER,
  fps INTEGER,
  format TEXT NOT NULL,
  thumbnail TEXT,
  tags TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_media_created ON media(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_kind ON media(kind);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
`

interface Row {
  [key: string]: unknown
}

export class Library {
  private SQL: SqlJsStatic | null = null
  private db: Database | null = null
  private persistTimer: NodeJS.Timeout | null = null

  async init(): Promise<void> {
    this.SQL = await initSqlJs({
      locateFile: (file: string) => {
        // sql.js ships sql-wasm.wasm next to its dist entry.
        const base = path.dirname(require.resolve('sql.js'))
        return path.join(base, file)
      },
    })

    if (fs.existsSync(paths.databaseFile)) {
      try {
        this.db = new this.SQL.Database(fs.readFileSync(paths.databaseFile))
      } catch (err) {
        console.error('[library] corrupt database, starting fresh:', err)
        const backup = `${paths.databaseFile}.bak-${Date.now()}`
        try {
          fs.renameSync(paths.databaseFile, backup)
        } catch {
          /* ignore */
        }
        this.db = new this.SQL.Database()
      }
    } else {
      this.db = new this.SQL.Database()
    }

    this.db.run(SCHEMA)
    this.persist()
  }

  private require(): Database {
    if (!this.db) throw new Error('Library not initialised')
    return this.db
  }

  private schedulePersist(): void {
    if (this.persistTimer) clearTimeout(this.persistTimer)
    this.persistTimer = setTimeout(() => this.persist(), 400)
  }

  persist(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer)
      this.persistTimer = null
    }
    if (!this.db) return
    try {
      const data = this.db.export()
      const tmp = `${paths.databaseFile}.tmp`
      fs.writeFileSync(tmp, Buffer.from(data))
      fs.renameSync(tmp, paths.databaseFile)
    } catch (err) {
      console.error('[library] persist failed:', err)
    }
  }

  private rowToItem(row: Row): LibraryItem {
    return {
      id: String(row.id),
      kind: String(row.kind) as MediaKind,
      path: String(row.path),
      filename: String(row.filename),
      sizeBytes: Number(row.size_bytes ?? 0),
      createdAt: Number(row.created_at ?? 0),
      durationMs: row.duration_ms == null ? null : Number(row.duration_ms),
      width: row.width == null ? null : Number(row.width),
      height: row.height == null ? null : Number(row.height),
      fps: row.fps == null ? null : Number(row.fps),
      format: String(row.format ?? ''),
      thumbnail: row.thumbnail == null ? null : String(row.thumbnail),
      tags: (() => {
        try {
          return JSON.parse(String(row.tags ?? '[]')) as string[]
        } catch {
          return []
        }
      })(),
    }
  }

  upsert(item: LibraryItem): void {
    const db = this.require()
    db.run(
      `INSERT INTO media (id, kind, path, filename, size_bytes, created_at, duration_ms, width, height, fps, format, thumbnail, tags)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(path) DO UPDATE SET
         filename=excluded.filename,
         size_bytes=excluded.size_bytes,
         duration_ms=excluded.duration_ms,
         width=excluded.width,
         height=excluded.height,
         fps=excluded.fps,
         format=excluded.format,
         thumbnail=COALESCE(excluded.thumbnail, media.thumbnail)`,
      [
        item.id,
        item.kind,
        item.path,
        item.filename,
        item.sizeBytes,
        item.createdAt,
        item.durationMs,
        item.width,
        item.height,
        item.fps,
        item.format,
        item.thumbnail,
        JSON.stringify(item.tags),
      ],
    )
    this.schedulePersist()
  }

  updateThumbnail(id: string, thumbnail: string): void {
    this.require().run('UPDATE media SET thumbnail = ? WHERE id = ?', [thumbnail, id])
    this.schedulePersist()
  }

  get(id: string): LibraryItem | null {
    const stmt = this.require().prepare('SELECT * FROM media WHERE id = ?')
    try {
      stmt.bind([id])
      if (stmt.step()) return this.rowToItem(stmt.getAsObject() as Row)
      return null
    } finally {
      stmt.free()
    }
  }

  list(query: LibraryQuery = {}): { items: LibraryItem[]; total: number } {
    const db = this.require()
    const where: string[] = []
    const params: unknown[] = []

    if (query.kind && query.kind !== 'all') {
      where.push('kind = ?')
      params.push(query.kind)
    }
    if (query.search && query.search.trim()) {
      where.push('(filename LIKE ? OR path LIKE ?)')
      const term = `%${query.search.trim()}%`
      params.push(term, term)
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
    const orderSql =
      query.sort === 'oldest'
        ? 'ORDER BY created_at ASC'
        : query.sort === 'largest'
          ? 'ORDER BY size_bytes DESC'
          : query.sort === 'smallest'
            ? 'ORDER BY size_bytes ASC'
            : query.sort === 'name'
              ? 'ORDER BY filename COLLATE NOCASE ASC'
              : 'ORDER BY created_at DESC'

    const limit = Math.min(Math.max(query.limit ?? 500, 1), 2000)
    const offset = Math.max(query.offset ?? 0, 0)

    const totalStmt = db.prepare(`SELECT COUNT(*) AS c FROM media ${whereSql}`)
    totalStmt.bind(params as never)
    totalStmt.step()
    const total = Number((totalStmt.getAsObject() as Row).c ?? 0)
    totalStmt.free()

    const stmt = db.prepare(`SELECT * FROM media ${whereSql} ${orderSql} LIMIT ? OFFSET ?`)
    const items: LibraryItem[] = []
    try {
      stmt.bind([...(params as never[]), limit as never, offset as never])
      while (stmt.step()) items.push(this.rowToItem(stmt.getAsObject() as Row))
    } finally {
      stmt.free()
    }
    return { items, total }
  }

  rename(id: string, nextFilename: string): LibraryItem | null {
    const item = this.get(id)
    if (!item) return null
    const target = path.join(path.dirname(item.path), nextFilename)
    if (target !== item.path) {
      if (fs.existsSync(target)) throw new Error('FILE_EXISTS')
      fs.renameSync(item.path, target)
    }
    this.require().run('UPDATE media SET path = ?, filename = ? WHERE id = ?', [
      target,
      nextFilename,
      id,
    ])
    this.schedulePersist()
    return this.get(id)
  }

  remove(id: string, deleteFile: boolean): boolean {
    const item = this.get(id)
    if (!item) return false
    if (deleteFile) {
      try {
        if (fs.existsSync(item.path)) fs.unlinkSync(item.path)
      } catch (err) {
        console.error('[library] could not delete file:', err)
      }
    }
    this.require().run('DELETE FROM media WHERE id = ?', [id])
    this.schedulePersist()
    return true
  }

  /** Reconcile the index with what is actually on disk. */
  syncFromDisk(dirs: string[]): { added: number; removed: number } {
    const db = this.require()
    let added = 0
    let removed = 0

    const existing = new Map<string, LibraryItem>()
    const stmt = db.prepare('SELECT * FROM media')
    while (stmt.step()) {
      const item = this.rowToItem(stmt.getAsObject() as Row)
      existing.set(path.normalize(item.path).toLowerCase(), item)
    }
    stmt.free()

    const videoExt = new Set(['.mp4', '.mkv', '.webm', '.mov'])
    const imageExt = new Set(['.png', '.jpg', '.jpeg', '.webp'])

    const seen = new Set<string>()
    for (const dir of dirs) {
      if (!dir || !fs.existsSync(dir)) continue
      let entries: fs.Dirent[] = []
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const entry of entries) {
        if (!entry.isFile()) continue
        const ext = path.extname(entry.name).toLowerCase()
        const isVideo = videoExt.has(ext)
        const isImage = imageExt.has(ext)
        if (!isVideo && !isImage) continue

        const full = path.join(dir, entry.name)
        const key = path.normalize(full).toLowerCase()
        seen.add(key)
        if (existing.has(key)) continue

        let stat: fs.Stats
        try {
          stat = fs.statSync(full)
        } catch {
          continue
        }
        this.upsert({
          id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`,
          kind: isVideo ? 'video' : 'image',
          path: full,
          filename: entry.name,
          sizeBytes: stat.size,
          createdAt: stat.birthtimeMs || stat.mtimeMs,
          durationMs: null,
          width: null,
          height: null,
          fps: null,
          format: ext.replace('.', ''),
          thumbnail: null,
          tags: [],
        })
        added++
      }
    }

    for (const [key, item] of existing) {
      if (!fs.existsSync(item.path)) {
        db.run('DELETE FROM media WHERE id = ?', [item.id])
        removed++
      } else if (!seen.has(key) && dirs.some((d) => path.normalize(item.path).toLowerCase().startsWith(path.normalize(d).toLowerCase()))) {
        // File exists but is outside the scanned set: keep it.
      }
    }

    if (added || removed) this.schedulePersist()
    return { added, removed }
  }

  stats(): { count: number; bytes: number; videos: number; images: number } {
    const stmt = this.require().prepare(
      `SELECT COUNT(*) AS c,
              COALESCE(SUM(size_bytes),0) AS b,
              COALESCE(SUM(CASE WHEN kind='video' THEN 1 ELSE 0 END),0) AS v,
              COALESCE(SUM(CASE WHEN kind='image' THEN 1 ELSE 0 END),0) AS i
       FROM media`,
    )
    stmt.step()
    const row = stmt.getAsObject() as Row
    stmt.free()
    return {
      count: Number(row.c ?? 0),
      bytes: Number(row.b ?? 0),
      videos: Number(row.v ?? 0),
      images: Number(row.i ?? 0),
    }
  }

  /** Delete media older than `days` inside allowed dirs when autoCleanup is opted in. */
  cleanupOlderThan(days: number, dirs: string[]): number {
    if (!Number.isFinite(days) || days < 1) return 0
    const cutoff = Date.now() - days * 86_400_000
    const normalizedDirs = dirs.filter(Boolean).map((d) => path.normalize(d).toLowerCase())
    const stmt = this.require().prepare('SELECT * FROM media WHERE created_at < ?')
    const victims: LibraryItem[] = []
    try {
      stmt.bind([cutoff])
      while (stmt.step()) victims.push(this.rowToItem(stmt.getAsObject() as Row))
    } finally {
      stmt.free()
    }
    let deleted = 0
    for (const item of victims) {
      const normPath = path.normalize(item.path).toLowerCase()
      if (!normalizedDirs.some((d) => normPath.startsWith(d))) continue
      if (this.remove(item.id, true)) deleted++
    }
    return deleted
  }

  close(): void {
    this.persist()
    this.db?.close()
    this.db = null
  }
}

export const library = new Library()

export function userDataPath(): string {
  return app.getPath('userData')
}
