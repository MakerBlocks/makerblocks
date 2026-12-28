import { loadMicroPython } from '../wasm/load.mjs'
import { Machine } from './machine'
import type { Circuit } from './types'

/** How a program ended. */
export interface RunResult {
  /** The traceback, or null when it ran to its end. */
  error: string | null
  /** The program restarted the board. */
  reset: boolean
}

const boardFiles: Partial<Record<string, () => Promise<unknown>>> = import.meta.glob('./generated/boards/*.json')

/**
 * Run a program on a machine. One at a time in a worker: MicroPython's JavaScript side is global.
 * @param machine - the hardware it runs on
 * @param options - what to run
 * @param options.board - the id of the board it was made for
 * @param options.program - the text of main.py
 * @param options.files - further modules: name -> text
 * @param options.onPrint - called with each line the program prints
 * @returns how it ended
 */
export async function runProgram(
  machine: Machine,
  options: {
    board: Circuit['board']
    program: string
    files?: Record<string, string>
    onPrint: (text: string) => void
  },
): Promise<RunResult> {
  const load = boardFiles[`./generated/boards/${options.board}.json`]
  if (!load) throw new Error(`simulator: no board "${options.board}"`)
  const { default: board } = (await load()) as { default: Record<string, string> }
  const micropython = await loadMicroPython({
    heapsize: 4 * 1024 * 1024,
    sim: machine.interpreter,
    stdout: options.onPrint,
    stderr: options.onPrint,
  })
  micropython.registerJsModule('_sim', machine.python)
  for (const [name, text] of Object.entries({ ...board, ...options.files, 'main.py': options.program })) {
    const folder = name.split('/').slice(0, -1).join('/')
    if (folder) micropython.FS.mkdirTree(`/${folder}`)
    micropython.FS.writeFile(`/${name}`, text)
  }
  // A plain traceback of main.py, without the lines of this start.
  const start =
    'import sys\nsys.path[:] = ["/", "/lib"]\nexec(compile(open("/main.py").read(), "main.py", "exec"), globals())\n'
  machine.clock.restart()
  try {
    await micropython.runPythonAsync(start)
    return { error: null, reset: machine.resetAsked }
  } catch (error) {
    const text = String((error as Error).message || error).trim()
    if (/(^|\n)SystemExit\b/.test(text)) return { error: null, reset: machine.resetAsked }
    return { error: text.replace(/\n\s*File "<stdin>", line \d+, in <module>/, ''), reset: false }
  }
}
