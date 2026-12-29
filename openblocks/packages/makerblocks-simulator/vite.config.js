/// <reference types="vitest/config" />
import dts from 'unplugin-dts/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    lib: {
      entry: { index: 'src/index.ts', worker: 'src/worker.ts' },
      // CommonJS for the editor's unit tests, which take the index only
      formats: ['es', 'cjs'],
    },
    minify: false,
    rolldownOptions: {
      // wasm/ is shipped as it is (see wasm/load.mjs).
      external: [/\/wasm\/load\.mjs$/, '@makerblocks/boards', '@mujoco/mujoco'],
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
    testTimeout: 15000,
    reporters: ['default', 'junit', ...(process.env.GITHUB_ACTIONS === 'true' ? ['github-actions'] : [])],
    outputFile: {
      junit: 'test-results/junit.xml',
    },
  },
})
