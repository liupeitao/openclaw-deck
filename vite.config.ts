import { defineConfig } from 'vite'
export default defineConfig({
  build: {
    chunkSizeWarningLimit: 600,
    target: 'es2022',
    rollupOptions: { output: { manualChunks: { three: ['three'] } } },
    license: { fileName: 'bundled-licenses.md' },
  },
})
