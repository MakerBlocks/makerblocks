import { loadMicroPython } from '../wasm/load.mjs'
import boards from './boards.json'
import { Machine } from './machine'
import { Native, type NativeModule } from './native'
import type { Circuit, WebBlock } from './types'
import { Web } from './web'

/** How a program ended. */
export interface RunResult {
  /** The traceback, or null when it ran to its end. */
  error: string | null
  /** The program restarted the board. */
  reset: boolean
}

/** What the programs of most boards have for themselves, in megabytes. */
const MEMORY = 4

/** What scripts/bundle-boards.mjs writes. */
interface Firmware {
  hasLvgl: boolean
  start: string
  /** Megabytes, for a board whose programs need more than usual. */
  memory?: number
  files: Record<string, string>
}

/** Which firmware each board runs. */
const firmwareOf: Partial<Record<string, string>> = boards
const firmwareFiles: Partial<Record<string, () => Promise<unknown>>> = import.meta.glob('./generated/firmware/*.json')

/**
 * Run a program on a machine. One at a time in a worker: MicroPython's JavaScript side is global.
 * @param machine - the hardware it runs on
 * @param options - what to run
 * @param options.board - the id of the board it was made for
 * @param options.program - the text of main.py
 * @param options.files - further modules: name -> text
 * @param options.natives - the C++ of extensions: the name of the Python module -> what was built of it
 * @param options.settings - the board's settings its modules read
 * @param options.onPrint - called with what the program prints, piece by piece
 * @param options.onBlocked - called with each server the program gets nothing from, and why
 * @returns how it ended
 */
export async function runProgram(
  machine: Machine,
  options: {
    board: Circuit['board']
    program: string
    files?: Record<string, string | Uint8Array>
    natives?: Record<string, NativeModule>
    settings?: Record<string, string>
    onPrint: (text: string) => void
    onBlocked: (host: string, why: WebBlock) => void
  },
): Promise<RunResult> {
  const load = firmwareFiles[`./generated/firmware/${firmwareOf[options.board] ?? ''}.json`]
  if (!load) throw new Error(`simulator: no board "${options.board}"`)
  const { hasLvgl, start: boot, memory = MEMORY, files: board } = ((await load()) as { default: Firmware }).default
  const decoder = new TextDecoder()
  const onOutput = (bytes: Uint8Array) => {
    options.onPrint(decoder.decode(bytes, { stream: true }))
  }
  const micropython = await loadMicroPython(
    {
      heapsize: memory * 1024 * 1024,
      sim: machine.interpreter,
      linebuffer: false,
      stdout: onOutput,
      stderr: onOutput,
    },
    hasLvgl,
  )
  machine.heap.bytes = () => micropython._module.HEAPU8
  micropython.registerJsModule('_sim', machine.python)
  micropython.registerJsModule('_sound', machine.sound.python)
  micropython.registerJsModule('_mic', machine.ears.python)
  const native = new Native(machine, options.natives ?? {}, options.onPrint)
  micropython.registerJsModule('_native', native.python)
  const web = new Web(options.onPrint, options.onBlocked)
  micropython.registerJsModule('_web', web.python)
  const files = { ...board, ...native.files(), ...options.files, 'main.py': options.program }
  for (const [name, text] of Object.entries(files)) {
    const folder = name.split('/').slice(0, -1).join('/')
    if (folder) micropython.FS.mkdirTree(`/${folder}`)
    micropython.FS.writeFile(`/${name}`, text)
  }
  // A plain traceback of main.py, without the lines of this start.
  const start =
    'import sys\nsys.path[:] = ["/", "/lib", ".frozen"]\nexec(compile(open("/main.py").read(), "main.py", "exec"), globals())\n'
  for (const [id, value] of Object.entries(options.settings ?? {})) {
    micropython.runPython(
      `import makerblocks_settings\nmakerblocks_settings.set(${JSON.stringify(id)}, ${JSON.stringify(value)})`,
    )
  }
  // A servo arrives also when the program that sent it is over, or stopped by an error.
  const arrive = () =>
    micropython.runPythonAsync(
      'import time, _sim, sim_screen\nsim_screen.finish()\nwhile _sim.moving():\n  time.sleep_ms(10)',
    )
  machine.clock.restart()
  machine.hasBegun = true
  try {
    if (boot) await micropython.runPythonAsync(boot)
    await micropython.runPythonAsync(start)
    // A board goes on answering interrupts and timers after the last line of its program.
    await micropython.runPythonAsync(
      'import time, _sim, sim_screen\nwhile sim_screen.is_moving() or _sim.listening():\n  time.sleep_ms(50)',
    )
    await arrive()
    return { error: null, reset: machine.resetAsked }
  } catch (error) {
    const text = String((error as Error).message || error).trim()
    await arrive()
    if (/(^|\n)SystemExit\b/.test(text)) return { error: null, reset: machine.resetAsked }
    return { error: text.replace(/\n\s*File "<stdin>", line \d+, in <module>/, ''), reset: false }
  } finally {
    web.close()
  }
}
