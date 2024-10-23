import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'path'

export default defineConfig(async () => {
  return {
    plugins: [vue()],
    base: process.env.ELECTRON=="true" ? './' : '.',
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src'),
      },
    },
    build: {
      outDir: 'dist',
      commonjsOptions: {
        include: [/node_modules/],
      },
    },
    optimizeDeps: {
      include: ['pdfjs-dist/build/pdf', 'pdfjs-dist/build/pdf.worker'],
    },
    // 添加这个配置来处理 worker 文件
    worker: {
      format: 'es'
    },
  }
})
