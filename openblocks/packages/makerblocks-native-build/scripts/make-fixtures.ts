// Builds the C++ that the simulator's tests run (makerblocks-simulator/test/fixtures/native) again, with the browser's
// compiler; needed after a change of the bridge or of the simulator's header bundle.
//
// node --experimental-strip-types scripts/make-fixtures.ts --clang-wasm clang.wasm
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { createWasiClang, type Clang } from '../src/clang.ts'
import { buildSimulatorModule, type SimulatorInfo } from '../src/simulator.ts'

const packages = resolve(import.meta.dirname, '../..')
const bundle = join(packages, 'makerblocks-simulator/wasm/makerblocks-simulator')
const out = join(packages, 'makerblocks-simulator/test/fixtures/native')

/**
 * Builds the modules and writes them beside the C++.
 * @param clang the compiler
 */
export async function makeFixtures(clang: Clang): Promise<void> {
  const info = JSON.parse(readFileSync(`${bundle}.json`, 'utf8')) as SimulatorInfo
  const pybit = join(packages, 'makerblocks-makecode-import/test/fixtures/siyeenove_pxt_pybit/IR.cpp')
  for (const [module, file] of [
    ['probe', join(out, 'probe.cpp')],
    ['pybit_infrared', pybit],
  ]) {
    const cpp = { [file.slice(file.lastIndexOf('/') + 1)]: readFileSync(file, 'utf8') }
    const { wasm, functions } = await buildSimulatorModule({ cpp, module, info, clang })
    writeFileSync(join(out, `${module}.wasm`), wasm)
    writeFileSync(join(out, `${module}.json`), `${JSON.stringify(functions)}\n`)
    console.log(`${module}: ${wasm.length} bytes, ${functions.length} functions`)
  }
}

const { values } = parseArgs({ options: { 'clang-wasm': { type: 'string' } } })
if (values['clang-wasm']) {
  const clangWasm = readFileSync(values['clang-wasm'])
  await makeFixtures(
    createWasiClang({
      wasm: () => Promise.resolve(clangWasm),
      headers: () => Promise.resolve(readFileSync(`${bundle}.headers.tar.gz`)),
    }),
  )
}
