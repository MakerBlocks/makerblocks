/// <reference types="vitest/config" />
import dts from 'unplugin-dts/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  // the packs' native modules and data files go into the bundle
  assetsInclude: ['**/*.mpy', '**/*.bin'],
  build: {
    lib: {
      entry: 'src/index.ts',
      fileName: 'index',
      // ESM for the GUI and the generator, CommonJS for scratch-vm (`require('@makerblocks/boards')`).
      formats: ['es', 'cjs'],
    },
    minify: false,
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
    testTimeout: 30000,
    reporters: ['default', 'junit', ...(process.env.GITHUB_ACTIONS === 'true' ? ['github-actions'] : [])],
    outputFile: {
      junit: 'test-results/junit.xml',
    },
  },
})
