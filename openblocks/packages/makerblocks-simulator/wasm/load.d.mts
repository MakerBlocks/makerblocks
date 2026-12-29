/** The parts of MicroPython's JavaScript interface the simulator uses. */
export interface MicroPython {
  /** Emscripten's; its memory is another one after it grew. */
  _module: { HEAPU8: Uint8Array }
  FS: { writeFile(path: string, text: string): void; mkdirTree(path: string): void }
  registerJsModule(name: string, module: object): void
  runPython(code: string): unknown
  runPythonAsync(code: string): Promise<unknown>
}

export function loadMicroPython(
  options: {
    heapsize?: number
    pystack?: number
    sim: {
      ms(): number
      due(): boolean
      event(): number
      wait(until: number): Promise<boolean>
      yield(): Promise<void>
    }
    /** false: `stdout` and `stderr` get the bytes as they come. */
    linebuffer: false
    stdout: (bytes: Uint8Array) => void
    stderr: (bytes: Uint8Array) => void
  },
  /** The build with LVGL, for boards that draw with it. */
  hasLvgl?: boolean,
): Promise<MicroPython>
