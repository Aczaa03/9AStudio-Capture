import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import path from 'node:path'

// Vite runs with the project root as cwd, so resolve paths from process.cwd().
const projectRoot = process.cwd()

export default defineConfig({
  root: path.join(projectRoot, 'src/renderer'),
  base: './',
  plugins: [react(), tailwind()],
  resolve: {
    alias: {
      '@': path.join(projectRoot, 'src/renderer'),
      '@shared': path.join(projectRoot, 'src/shared'),
    },
  },
  server: { port: 5173, strictPort: false },
  build: {
    outDir: path.join(projectRoot, 'dist/renderer'),
    emptyOutDir: true,
    target: 'chrome130',
    sourcemap: false,
    rollupOptions: {
      input: {
        main: path.join(projectRoot, 'src/renderer/index.html'),
        recorder: path.join(projectRoot, 'src/renderer/recorder.html'),
        overlay: path.join(projectRoot, 'src/renderer/overlay.html'),
        floatingBar: path.join(projectRoot, 'src/renderer/floating-bar.html'),
      },
    },
  },
})