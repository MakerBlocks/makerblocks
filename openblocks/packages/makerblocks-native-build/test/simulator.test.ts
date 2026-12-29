import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { BuildError, createWasiClang } from '../src/index.ts'
import { buildSimulatorModule, type SimulatorInfo } from '../src/simulator.ts'

// NATIVE_BUILD_WASM_CLANG_WASM is the clang.wasm build for WebAssembly (tools/makecode-import/clang-wasm).
const { NATIVE_BUILD_WASM_CLANG_WASM: wasm } = process.env
const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../../makerblocks-simulator/${name}`, import.meta.url)))

describe.skipIf(!wasm)('modules for the simulator, with the clang.wasm build', () => {
  const info = JSON.parse(read('wasm/makerblocks-simulator.json').toString()) as SimulatorInfo
  const clang = createWasiClang({
    wasm: () => Promise.resolve(readFileSync(wasm ?? '')),
    headers: () => Promise.resolve(read('wasm/makerblocks-simulator.headers.tar.gz')),
  })
  const build = (cpp: Record<string, string>) => buildSimulatorModule({ cpp, module: 'probe', info, clang })

  test("the simulator's own test extension: its functions, and what each one calls", async () => {
    const { functions, failed } = await build({ 'probe.cpp': read('test/fixtures/native/probe.cpp').toString() })
    expect(failed).toEqual([])
    expect(functions).toEqual(JSON.parse(read('test/fixtures/native/probe.json').toString()))
  }, 120_000)

  test('a file that does not compile leaves the others', async () => {
    const { functions, failed } = await build({
      'good.cpp': '#include "pxt.h"\nnamespace good {\n//%\nint one() { return 1; }\n}\n',
      'bad.cpp': '#include "pxt.h"\nnamespace bad {\n//%\nint two() { return nothing; }\n}\n',
    })
    expect(failed.map(({ file }) => file)).toEqual(['bad.cpp'])
    expect(failed[0].log).toContain('nothing')
    expect(functions.map(({ python, symbol }) => [python, symbol !== null])).toEqual([
      ['two', false],
      ['one', true],
    ])
  }, 120_000)

  test('nothing compiles', async () => {
    await expect(build({ 'bad.cpp': '#include "none.h"\n//%\nint two() { return 2; }\n' })).rejects.toThrow(
      BuildError,
    )
  }, 120_000)
})
