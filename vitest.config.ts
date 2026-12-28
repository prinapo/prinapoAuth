import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@prinapo/auth-core': fileURLToPath(new URL('./packages/auth-core/src/index.ts', import.meta.url)),
      quasar: fileURLToPath(new URL('./node_modules/quasar/dist/quasar.client.js', import.meta.url)),
    },
  },
  test: {
    include: ['packages/**/test/**/*.test.{ts,js}'],
    environment: 'node',
    testTimeout: 15_000,
    server: {
      deps: {
        inline: ['quasar'],
      },
    },
  },
})
