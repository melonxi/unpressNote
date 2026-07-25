import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { resolve } from 'path'

export default defineConfig(async ({ command, mode }) => {
  const isElectron = process.env.ELECTRON === "true"
  const base = isElectron ? './' : '/'

  return {
    plugins: [
      tailwindcss(),
      vue({
        template: {
          compilerOptions: {
            isCustomElement: tag => ['webview'].includes(tag)
          }
        }
      })
    ],
    base,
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
      chunkSizeWarningLimit: 5000,
    },
    optimizeDeps: {
      include: ['pdfjs-dist/build/pdf', 'pdfjs-dist/build/pdf.worker'],
      exclude: ['@lancedb/lancedb']
    },
    worker: {
      format: 'es',
      // 使用 import.meta.url 来正确解析 worker 路径
      plugins: [
        {
          name: 'resolve-worker-path',
          resolveId(source) {
            if (source.includes('pdf.worker.min.mjs')) {
              return resolve(__dirname, 'dist/pdf-worker/pdf.worker.min.mjs');
            }
            return null;
          }
        }
      ]
    },
  }
})
