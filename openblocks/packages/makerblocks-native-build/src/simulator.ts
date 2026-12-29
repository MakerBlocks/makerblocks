// MakeCode extension C++ -> a WebAssembly module for the simulator (@makerblocks/simulator, src/native.ts): the same
// bridge units as for a board, compiled with clang's WebAssembly back end and linked by wasm-ld with the runtime
// library in the header bundle (scripts/make-simulator.ts). What the module calls that is not in it becomes an import,
// which the simulator gives, or says that it does not have. There is no MicroPython glue: `functions` describes the
// functions, and the simulator converts what goes in and comes out.
import { BuildError, findExposed } from './build.ts'
import type { Clang } from './clang.ts'
import { baseType, cName, genBridge, knownKind, requiredArgs, VALUE_TYPES, type SkippedFunction } from './glue.ts'
import { reachedBy, stripped } from './wasm-refs.ts'

/** The description of the header bundle for the simulator (makerblocks-simulator.json). */
export interface SimulatorInfo {
  name: string
  config: {
    /** clang flags for the extension's C++, with the header bundle's paths. */
    cxxflags: string[]
    /** clang flags for the extension's C files. */
    cflags: string[]
    /** wasm-ld's flags and the libraries. */
    ldflags: string[]
    libraries: string[]
  }
  /** What its headers say that the simulator does not have (see refusals.ts). */
  refusals: string[]
}

/** What an argument or the value returned is made of (see glue.ts). */
export type ArgKind = 'int' | 'bool' | 'float' | 'void' | 'any' | 'string' | 'buffer' | 'action' | 'number' | 'array'

const VALUE_KINDS: ArgKind[] = ['any', 'string', 'buffer', 'action', 'number']

export interface SimulatorFunction {
  /** Its name in the Python module. */
  python: string
  /** Its name in the C++. */
  cpp: string
  /** The module's export; null when the file it is in did not compile. */
  symbol: string | null
  args: ArgKind[]
  /** How many arguments it needs; with fewer than all it takes their number as one more. */
  required: number
  returns: ArgKind
  /** The imports it may reach, sorted. */
  imports: string[]
  /** Those of `refusals` it may reach. */
  lacks: string[]
}

export interface SimulatorModule {
  wasm: Uint8Array
  functions: SimulatorFunction[]
  skipped: SkippedFunction[]
  /** Functions left out, as messages, and compiler warnings. */
  warnings: string[]
  /** The files that did not compile, and the compiler's messages. */
  failed: { file: string; log: string }[]
}

/** What the simulator uses of a module besides its functions. */
const EXPORTS = [
  '__wasm_call_ctors',
  '__stack_pointer',
  'malloc',
  'makerblocks_pxt_kind',
  'makerblocks_pxt_new_string',
  'makerblocks_pxt_new_buffer',
  'makerblocks_pxt_new_number',
  'makerblocks_pxt_new_bool',
  'makerblocks_pxt_new_array',
  'makerblocks_pxt_array_push',
  'makerblocks_pxt_set_last_event',
]

const SRC = '/work/src'
const UNITS = '/work/units'
const OUT = '/work/out'

/**
 * Builds an extension's C++ for the simulator. A file that does not compile does not keep the others from it.
 * @param options what to build, and with what
 * @param options.cpp the extension's C and C++ files, by path relative to the extension
 * @param options.module the Python module name
 * @param options.info the description of the header bundle
 * @param options.clang the compiler and linker (the `wasm` back end)
 * @returns the module; a BuildError when nothing of it compiles
 */
export async function buildSimulatorModule(options: {
  cpp: Record<string, string>
  module: string
  info: SimulatorInfo
  clang: Clang
}): Promise<SimulatorModule> {
  const { cpp, module, info, clang } = options
  if (!/^[A-Za-z_]\w*$/.test(module)) throw new BuildError(`not a Python module name: ${module}`)
  const { functions, byFile, skipped, warnings, enums, cppFiles } = findExposed(cpp, true)

  const inputs: Record<string, string> = {}
  for (const [file, text] of Object.entries(cpp)) inputs[`${SRC}/${file}`] = text
  for (const file of cppFiles)
    inputs[`${UNITS}/${file}`] = genBridge([`${SRC}/${file}`], module, byFile.get(file) ?? [], enums)

  const failed: SimulatorModule['failed'] = []
  const objects: Record<string, Uint8Array> = {}
  const compile = async (file: string, driver: string, flags: string[], source: string) => {
    const out = `${OUT}/${file}.o`
    const { exitCode, stderr, outputs } = await clang.run([driver, ...flags, '-c', source, '-o', out], inputs, [out])
    const object = outputs[out] as Uint8Array | undefined
    if (exitCode !== 0 || !object) failed.push({ file, log: stderr.trim() })
    else {
      if (stderr.trim()) warnings.push(stderr.trim())
      objects[out] = object
    }
  }
  for (const file of cppFiles) await compile(file, 'clang++', info.config.cxxflags, `${UNITS}/${file}`)
  for (const file of Object.keys(cpp)
    .filter((name) => name.endsWith('.c'))
    .sort()) {
    const source = `${SRC}/${file}`
    const folder = source.slice(0, source.lastIndexOf('/'))
    await compile(file, 'clang', [...info.config.cflags, `-I${folder}`, `-I${SRC}`], source)
  }
  const isBuilt = (file: string) => `${OUT}/${file}.o` in objects
  const built = new Set(cppFiles.filter(isBuilt).flatMap((file) => byFile.get(file) ?? []))
  if (built.size === 0) {
    const log = failed.map((failure) => `${failure.file}:\n${failure.log}`).join('\n')
    throw new BuildError(functions.length ? 'its C++ does not compile' : 'no //% functions', log)
  }

  const out = `${OUT}/${module}.wasm`
  const names = [...built].map((fn) => cName(module, fn))
  const linked = await clang.run(
    [
      'wasm-ld',
      ...info.config.ldflags,
      ...[...EXPORTS, ...names].map((name) => `--export=${name}`),
      ...Object.keys(objects),
      ...info.config.libraries,
      '-o',
      out,
    ],
    objects,
    [out],
  )
  const wasm = linked.outputs[out] as Uint8Array | undefined
  if (linked.exitCode !== 0 || !wasm) throw new BuildError(`${module}: wasm-ld failed`, linked.stderr)

  const reached = reachedBy(wasm, names)
  return {
    wasm: stripped(wasm),
    functions: functions.map((fn) => {
      const symbol = built.has(fn) ? cName(module, fn) : null
      const { imports, texts } = symbol ? reached[symbol] : { imports: [], texts: [] }
      const kindOf = (type: string, isReturn: boolean): ArgKind => {
        const kind = knownKind(type, enums, isReturn)
        return kind === 'value' ? VALUE_KINDS[isReturn ? 0 : VALUE_TYPES[baseType(type)]] : kind
      }
      return {
        python: fn.python,
        cpp: fn.namespace ? `${fn.namespace}::${fn.name}` : fn.name,
        symbol,
        args: fn.args.map(({ type }) => kindOf(type, false)),
        required: requiredArgs(fn),
        returns: kindOf(fn.returns, true),
        imports,
        lacks: texts.filter((text) => info.refusals.includes(text)),
      }
    }),
    skipped,
    warnings,
    failed,
  }
}
