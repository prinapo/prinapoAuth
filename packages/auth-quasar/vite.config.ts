import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  build: {
    lib: {
      entry: fileURLToPath(new URL('./src/index.ts', import.meta.url)),
      formats: ['es'],
      fileName: 'index',
    },
    cssCodeSplit: false,
    sourcemap: true,
    rollupOptions: {
      external: ['vue', 'quasar', 'pinia', '@prinapo/auth-core', /^quasar\//, /^@zxcvbn-ts\//],
      output: {
        assetFileNames: 'style.css',
      },
    },
  },
})
