import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { DEFAULT_SETTINGS } from '../shared/defaults'
import type { AppSettings, TutorialPreset } from '../shared/types'
import { paths } from './paths'

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Recursively merge stored settings over defaults so new keys always exist. */
function mergeDeep<T>(base: T, patch: unknown): T {
  if (!isPlainObject(patch)) return base
  const out: Record<string, unknown> = Array.isArray(base)
    ? [...(base as unknown as unknown[])] as unknown as Record<string, unknown>
    : { ...(base as unknown as Record<string, unknown>) }

  for (const [key, value] of Object.entries(patch)) {
    const current = (base as unknown as Record<string, unknown>)[key]
    if (isPlainObject(current) && isPlainObject(value)) {
      out[key] = mergeDeep(current, value)
    } else if (value !== undefined) {
      out[key] = value
    }
  }
  return out as unknown as T
}

class SettingsStore {
  private cache: AppSettings | null = null
  private writeTimer: NodeJS.Timeout | null = null

  private load(): AppSettings {
    if (this.cache) return this.cache
    let loaded: AppSettings = structuredClone(DEFAULT_SETTINGS)
    try {
      if (fs.existsSync(paths.settingsFile)) {
        const raw = JSON.parse(fs.readFileSync(paths.settingsFile, 'utf-8'))
        loaded = mergeDeep(structuredClone(DEFAULT_SETTINGS), raw)
      }
    } catch (err) {
      console.error('[settings] failed to read settings, using defaults:', err)
    }
    if (!loaded.storage.outputDir) {
      loaded.storage.outputDir = paths.defaultOutputDir
    }
    this.cache = loaded
    return loaded
  }

  get(): AppSettings {
    return structuredClone(this.load())
  }

  set(patch: DeepPartial<AppSettings>): AppSettings {
    const merged = mergeDeep(this.load(), patch)
    this.cache = merged
    this.scheduleWrite()
    return structuredClone(merged)
  }

  reset(): AppSettings {
    const fresh = structuredClone(DEFAULT_SETTINGS)
    fresh.storage.outputDir = paths.defaultOutputDir
    this.cache = fresh
    this.scheduleWrite()
    return structuredClone(fresh)
  }

  savePreset(preset: TutorialPreset): AppSettings {
    const settings = this.load()
    const existing = settings.customPresets.findIndex((p) => p.id === preset.id)
    if (existing >= 0) settings.customPresets[existing] = preset
    else settings.customPresets.push(preset)
    this.scheduleWrite()
    return structuredClone(settings)
  }

  deletePreset(id: string): AppSettings {
    const settings = this.load()
    settings.customPresets = settings.customPresets.filter((p) => p.id !== id)
    this.scheduleWrite()
    return structuredClone(settings)
  }

  private scheduleWrite(): void {
    if (this.writeTimer) clearTimeout(this.writeTimer)
    this.writeTimer = setTimeout(() => this.flush(), 220)
  }

  flush(): void {
    if (this.writeTimer) {
      clearTimeout(this.writeTimer)
      this.writeTimer = null
    }
    if (!this.cache) return
    try {
      fs.mkdirSync(path.dirname(paths.settingsFile), { recursive: true })
      const tmp = `${paths.settingsFile}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(this.cache, null, 2), 'utf-8')
      fs.renameSync(tmp, paths.settingsFile)
    } catch (err) {
      console.error('[settings] write failed:', err)
    }
  }

  /** Path where recordings should land, guaranteed to exist. */
  outputDir(): string {
    const dir = this.load().storage.outputDir || paths.defaultOutputDir
    try {
      fs.mkdirSync(dir, { recursive: true })
      return dir
    } catch {
      fs.mkdirSync(paths.defaultOutputDir, { recursive: true })
      return paths.defaultOutputDir
    }
  }
}

export const settings = new SettingsStore()

export function appInfo() {
  return {
    version: app.getVersion(),
    userData: paths.userData,
  }
}
