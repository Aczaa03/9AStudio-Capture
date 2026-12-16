import { app } from 'electron'
import path from 'node:path'
import fs from 'node:fs'

/**
 * All writable application state lives under userData.
 * Media output defaults to the user's Videos folder.
 */
export const paths = {
  get userData(): string {
    return app.getPath('userData')
  },
  get settingsFile(): string {
    return path.join(this.userData, 'settings.json')
  },
  get databaseFile(): string {
    return path.join(this.userData, 'library.sqlite')
  },
  get thumbsDir(): string {
    return path.join(this.userData, 'thumbnails')
  },
  get logsDir(): string {
    return path.join(this.userData, 'logs')
  },
  get defaultOutputDir(): string {
    return path.join(app.getPath('videos'), '9AStudio Capture')
  },
  get tempDir(): string {
    return path.join(this.userData, 'temp')
  },
}

export function ensureDirs(): void {
  for (const dir of [paths.userData, paths.thumbsDir, paths.logsDir, paths.tempDir]) {
    fs.mkdirSync(dir, { recursive: true })
  }
}

export function ensureDir(dir: string): string {
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function isDirectoryWritable(dir: string): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true })
    const probe = path.join(dir, `.write-probe-${Date.now()}`)
    fs.writeFileSync(probe, 'ok')
    fs.unlinkSync(probe)
    return true
  } catch {
    return false
  }
}
