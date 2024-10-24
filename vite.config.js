import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'path'

export default defineConfig(async ({ command, mode }) => {
  const isElectron = process.env.ELECTRON === "true"
  return {
    plugins: [vue()],
    base: isElectron ? './' : '/',
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src'),
      },
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      commonjsOptions: {
        include: [/node_modules/],
      },
      rollupOptions: {
        external: ['@lancedb/lancedb'],
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              return 'vendor';
            }
          },
        },
      },
      assetsInlineLimit: 0,
      chunkSizeWarningLimit: 1000,
    },
    optimizeDeps: {
      include: ['pdfjs-dist/build/pdf', 'pdfjs-dist/build/pdf.worker'],
      exclude: ['@lancedb/lancedb']
    },
    worker: {
      format: 'es'
    },
  }
})
