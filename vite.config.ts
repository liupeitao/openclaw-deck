import { defineConfig } from 'vite'
export default defineConfig({
  build: {
    chunkSizeWarningLimit: 600,
    target: 'es2022',
    rollupOptions: {
      output: { manualChunks: { three: ['three'], markdown: ['react-markdown', 'remark-gfm'] } },
    },
    license: { fileName: 'bundled-licenses.md' },
  },
})
