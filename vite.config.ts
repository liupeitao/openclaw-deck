import { defineConfig } from 'vite'
export default defineConfig({
  build: {
    chunkSizeWarningLimit: 600,
    target: 'es2022',
    license: { fileName: 'bundled-licenses.md' },
  },
})
