import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Vite emits `<script type="module" crossorigin src="...">`. Under the file://
 * protocol Chromium refuses to execute a crossorigin module, which silently
 * breaks every page loaded from disk. Strip the attribute from the built HTML.
 */

const rendererDir = path.join(process.cwd(), 'dist', 'renderer')

let patched = 0
for (const entry of readdirSync(rendererDir)) {
  if (!entry.endsWith('.html')) continue
  const file = path.join(rendererDir, entry)
  const before = readFileSync(file, 'utf-8')
  const after = before.replace(/\s+crossorigin(?=[\s>])/g, '')
  if (after !== before) {
    writeFileSync(file, after, 'utf-8')
    patched++
  }
}

console.log(`[fix-html] stripped crossorigin from ${patched} html file(s)`)
