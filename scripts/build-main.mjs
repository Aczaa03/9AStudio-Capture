import { build } from 'esbuild'
import { rmSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.dirname(fileURLToPath(new URL('.', import.meta.url)))

const shared = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: true,
  logLevel: 'info',
  external: ['electron', 'uiohook-napi', 'ffmpeg-static', 'sql.js'],
}

rmSync(path.join(root, 'dist/main'), { recursive: true, force: true })
mkdirSync(path.join(root, 'dist/main'), { recursive: true })

await build({
  ...shared,
  entryPoints: [path.join(root, 'src/main/index.ts')],
  outfile: path.join(root, 'dist/main/index.js'),
})

await build({
  ...shared,
  entryPoints: [path.join(root, 'src/preload/index.ts')],
  outfile: path.join(root, 'dist/main/preload.js'),
})

console.log('[build:main] done')
