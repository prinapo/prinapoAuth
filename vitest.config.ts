import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@prinapo/auth-core': fileURLToPath(new URL('./packages/auth-core/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['packages/**/test/**/*.test.{ts,js}'],
    environment: 'node',
    testTimeout: 15_000,
  },
})
