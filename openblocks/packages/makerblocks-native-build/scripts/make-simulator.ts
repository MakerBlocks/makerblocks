// Makes the header bundle that extensions' C++ is compiled with for the simulator (src/simulator.ts), and its
// description: MakeCode's and the CODAL-shaped runtime's headers as for the ESP32 boards (make-esp.ts), wasi-libc's and
// libc++'s headers, and libraries: those two, clang's builtins, and the runtime of the firmware's side that a module
// has in itself (pxt_esp.cpp, the radio's objects, simulator/).
//
// node --experimental-strip-types scripts/make-simulator.ts --sdk WASI_SDK_DIR --pxt PXT_HEADERS_DIR \
//   --headers ../makerblocks-simulator/wasm/makerblocks-simulator.headers.tar.gz \
//   --info ../makerblocks-simulator/wasm/makerblocks-simulator.json
//
// --sdk: the wasi-sdk that tools/makecode-import/clang-wasm/build.sh downloads (its version is there). --pxt: MakeCode's
// pxt.h, pxtcore.h, pxtbase.h and configkeys.h (board-firmware's `make pxt-headers`).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'
import { refusalNames } from '../src/refusals.ts'
import type { SimulatorInfo } from '../src/simulator.ts'
import { deps, pool, tar } from './bundle.ts'

const { values } = parseArgs({
  options: {
    sdk: { type: 'string' },
    pxt: { type: 'string' },
    headers: { type: 'string' },
    info: { type: 'string' },
    work: { type: 'string' },
  },
})
if (!values.sdk || !values.pxt || !values.headers || !values.info) {
  throw new Error('usage: make-simulator.ts --sdk DIR --pxt DIR --headers FILE.tar.gz --info FILE.json [--work DIR]')
}
const sdk = resolve(values.sdk)
const pxt = resolve(values.pxt)
const root = resolve(import.meta.dirname, '../../../..')
const codal = join(root, 'board-firmware/cmodules/makerblocks_codal')
const compat = join(root, 'board-firmware/compat')
const own = resolve(import.meta.dirname, '../simulator')
const sysroot = join(sdk, 'share/wasi-sysroot')
const TRIPLE = 'wasm32-wasip1'
const clangVersion = readdirSync(join(sdk, 'lib/clang'))[0]
const resources = join(sdk, 'lib/clang', clangVersion)

const PXTCONFIG = "// pxtconfig.h: MakeCode generates it from an extension's settings; none are used here.\n"
const PXT_HEADERS = ['pxt.h', 'pxtcore.h', 'pxtbase.h', 'configkeys.h']
const STD =
  'stdint.h inttypes.h stdbool.h stddef.h stdarg.h stdlib.h stdio.h string.h math.h limits.h ctype.h assert.h errno.h float.h strings.h alloca.h time.h cstdint cstddef cstdlib cstring cmath cstdio climits cstdarg cctype cassert cfloat new vector map set list deque queue stack array string algorithm utility functional memory iterator numeric bitset tuple type_traits initializer_list limits'.split(
    ' ',
  )

/** The folders the headers come from, and where they go in the bundle; the first that has a file counts. */
const FOLDERS: [string, string][] = [
  [own, '/simulator'],
  [join(codal, 'include'), '/codal'],
  [join(compat, 'backends/esp32/include'), '/compat/backends/esp32/include'],
  [join(compat, 'include'), '/compat/include'],
  [pxt, '/pxt'],
  [join(root, 'tools/makecode-import/cpp'), '/makerblocks'],
  [join(sysroot, 'include', TRIPLE, 'c++/v1'), '/sys/c++'],
  [join(resources, 'include'), '/clang/include'],
  [join(sysroot, 'include', TRIPLE), '/sys/libc'],
]
const COMMON = ['--target=wasm32-unknown-wasip1', '-mcpu=lime1', '-Os', '-DNDEBUG', '-fwrapv', '-fno-common']
const CXX = [
  ...COMMON,
  '-std=gnu++11',
  '-fno-rtti',
  '-fno-exceptions',
  '-fno-threadsafe-statics',
  '-Wall',
  '-Wno-unused-variable',
  '-Wno-unused-parameter',
  '-Wno-unknown-warning-option',
  // GCC, which MakeCode builds extensions with, only warns about narrowing in an initializer list.
  '-Wno-c++11-narrowing',
]
/**
 * The compiler's flags for the headers.
 * @param of gives a folder its path: on this machine, or in the bundle
 * @returns the flags
 */
const includes = (of: (folder: [string, string]) => string): string[] => {
  const [simulator, runtime, esp32, shared, makecode, makerblocks, ...system] = FOLDERS.map(of)
  return [
    '-nostdinc',
    '-include',
    `${makerblocks}/clang-compat.h`,
    `-I${makecode}`,
    // as system headers: their own warnings would bury the extension's
    ...[simulator, runtime, esp32, shared, ...system].flatMap((folder) => ['-isystem', folder]),
  ]
}
const local = includes(([folder]) => folder)

const work = resolve(values.work ?? mkdtempSync(join(homedir(), '.cache/makerblocks/simulator-')))
mkdirSync(work, { recursive: true })
for (const name of PXT_HEADERS) if (!existsSync(join(pxt, name))) throw new Error(`--pxt: no ${name} in ${pxt}`)

const tool = (name: string) => join(sdk, 'bin', name)
const objects = [
  ['pxt', join(codal, 'pxt_esp.cpp')],
  ['radio', join(compat, 'backends/esp32/makerblocks_radio_objects.cpp')],
  ['runtime', join(own, 'runtime.cpp')],
  ['stdio', join(own, 'stdio.cpp')],
].map(([name, source]) => {
  const out = join(work, `${name}.o`)
  execFileSync(tool('clang++'), [...CXX, ...local, `-I${codal}`, '-w', '-c', source, '-o', out], { stdio: 'inherit' })
  return out
})
const library = join(work, 'libmakerblocks.a')
rmSync(library, { force: true })
execFileSync(tool('llvm-ar'), ['rcsD', library, ...objects])

const found = new Set<string>()
const isHeader = (name: string) => name.endsWith('.h')
const headers = [
  ...FOLDERS.slice(1, 4).flatMap(([folder]) => readdirSync(folder).filter(isHeader)),
  ...PXT_HEADERS,
  ...STD.map((name) => `<${name}>`),
]
await pool(headers, 8, async (header) => {
  const probe = join(work, `probe-${header.replace(/\W/g, '_')}.cpp`)
  writeFileSync(probe, `#include ${header.startsWith('<') ? header : `"${header}"`}\n`)
  const reached = await deps(tool('clang++'), [...CXX, ...local], probe)
  if (!reached.length) throw new Error(`could not preprocess ${header}`)
  for (const file of reached) if (!file.startsWith(work)) found.add(file)
})

const files = new Map<string, Uint8Array>()
for (const file of [...found].map((path) => resolve(path))) {
  const from = FOLDERS.find(([folder]) => file.startsWith(`${folder}/`))
  if (!from) throw new Error(`a header outside the known folders: ${file}`)
  files.set(from[1] + file.slice(from[0].length), readFileSync(file))
}
files.set('/pxt/pxtconfig.h', new TextEncoder().encode(PXTCONFIG))
const libraries = [
  library,
  join(sysroot, 'lib', TRIPLE, 'libc.a'),
  join(sysroot, 'lib', TRIPLE, 'libc++.a'),
  join(sysroot, 'lib', TRIPLE, 'libc++abi.a'),
  join(resources, 'lib/wasm32-unknown-wasip1/libclang_rt.builtins.a'),
].map((file) => {
  const to = `/lib/${file.slice(file.lastIndexOf('/') + 1)}`
  // without what only a debugger reads
  const small = join(work, `small-${to.slice(5)}`)
  execFileSync(tool('llvm-strip'), ['--strip-debug', '-o', small, file])
  files.set(to, readFileSync(small))
  return to
})
const archive = gzipSync(tar(files), { level: 9 })
writeFileSync(values.headers, archive)

const inBundle = includes(([, to]) => to)
const info: SimulatorInfo = {
  name: 'MakerBlocks simulator',
  config: {
    cxxflags: [...CXX, ...inBundle],
    cflags: [...COMMON, '-std=gnu99', '-w', '-nostdinc', '-isystem', '/clang/include', '-isystem', '/sys/libc'],
    ldflags: [
      '-m',
      'wasm32',
      '--no-entry',
      '--gc-sections',
      '--emit-relocs',
      '--allow-undefined',
      '--export-table',
      '--growable-table',
      '--max-memory=268435456',
      '--stack-first',
      '-z',
      'stack-size=65536',
      // stdio.cpp
      ...['vprintf', 'printf', 'fprintf', 'fputs', 'puts', 'fputc', 'putchar', 'fwrite'].map(
        (name) => `--wrap=${name}`,
      ),
    ],
    libraries,
  },
  refusals: refusalNames(files),
}
writeFileSync(values.info, `${JSON.stringify(info, null, 2)}\n`)
if (!values.work) rmSync(work, { recursive: true, force: true })
const total = [...files.values()].reduce((sum, data) => sum + data.length, 0)
console.log(`${values.headers}: ${files.size} files, ${total} bytes, ${archive.length} bytes compressed`)
