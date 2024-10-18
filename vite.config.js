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
  }
})
