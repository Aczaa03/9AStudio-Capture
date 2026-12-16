import fs from 'node:fs'
import path from 'node:path'

/**
 * Ordered, back-pressured file writer.
 *
 * The recorder renderer streams muxed chunks here. Writes are queued so the main
 * process never blocks on disk I/O, and every write is positional so a muxer that
 * seeks (MP4 moov atom) still lands correctly.
 */
export class FileSink {
  private fd: number | null = null
  private queue: Array<{ data: Uint8Array; position: number }> = []
  private writing = false
  private closed = false
  private error: Error | null = null
  private bytesWritten = 0

  constructor(private readonly filePath: string) {}

  open(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
    this.fd = fs.openSync(this.filePath, 'w')
  }

  get path(): string {
    return this.filePath
  }

  get size(): number {
    return this.bytesWritten
  }

  get lastError(): Error | null {
    return this.error
  }

  write(data: Uint8Array, position: number): void {
    if (this.closed || this.fd === null) return
    this.queue.push({ data, position })
    this.drain()
  }

  private drain(): void {
    if (this.writing || this.fd === null) return
    const next = this.queue.shift()
    if (!next) return

    this.writing = true
    const buffer = Buffer.from(next.data.buffer, next.data.byteOffset, next.data.byteLength)

    fs.write(this.fd, buffer, 0, buffer.length, next.position, (err) => {
      this.writing = false
      if (err) {
        this.error = err
        console.error('[file-sink] write failed:', err)
        return
      }
      this.bytesWritten = Math.max(this.bytesWritten, next.position + buffer.length)
      this.drain()
    })
  }

  /** Flush pending writes and close. Resolves once the file is on disk. */
  async close(): Promise<void> {
    this.closed = true
    // Wait for the in-flight write and the queue to settle.
    while (this.writing || this.queue.length > 0) {
      await new Promise((resolve) => setTimeout(resolve, 12))
    }
    if (this.fd !== null) {
      try {
        fs.fsyncSync(this.fd)
      } catch {
        /* fsync is best-effort */
      }
      try {
        fs.closeSync(this.fd)
      } catch (err) {
        console.error('[file-sink] close failed:', err)
      }
      this.fd = null
    }
  }

  /** Force-close without waiting (used when the renderer died mid-write). */
  abort(): void {
    this.closed = true
    this.queue = []
    if (this.fd !== null) {
      try {
        fs.closeSync(this.fd)
      } catch {
        /* ignore */
      }
      this.fd = null
    }
  }
}
