/// <reference types="vitest/config" />
import dts from 'unplugin-dts/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    lib: {
      entry: { index: 'src/index.ts', worker: 'src/worker.ts' },
      formats: ['es'],
    },
    minify: false,
    rolldownOptions: {
      // wasm/ is shipped as it is (see wasm/load.mjs).
      external: [/\/wasm\/load\.mjs$/, 'yaml'],
    },
  },
  plugins: [
    dts({
      insertTypesEntry: true,
      tsconfigPath: 'tsconfig.json',
    }),
  ],
  test: {
    environment: 'node',
    include: ['test/**/*.test.js'],
    testTimeout: 60000,
    reporters: ['default', 'junit', ...(process.env.GITHUB_ACTIONS === 'true' ? ['github-actions'] : [])],
    outputFile: {
      junit: 'test-results/junit.xml',
    },
  },
})
