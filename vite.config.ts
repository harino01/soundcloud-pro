import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Сборка в папку dist. Service Worker и manifest лежат в public/ и копируются как есть.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
  server: {
    port: 5173,
    host: true,
  },
})
