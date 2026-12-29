/**
 * The C++ of MakeCode extensions, compiled to WebAssembly (`@makerblocks/native-build`, simulator.ts), with the simulated board
 * behind it: what its modules import are the functions of the boards' runtime (makerblocks_codal.h), here on the machine's pins,
 * buses and clock. Python calls it through `makerblocks_native.py`.
 */
import { fromHex, toHex } from './hex'
import type { Machine } from './machine'
import { writtenName, type RuntimeFunction } from './native-names'
import { Values, type Value, type ValueExports } from './native-values'

/** A function of a module (`SimulatorFunction` of `@makerblocks/native-build`). */
export interface NativeFunction {
  /** Its name in Python. */
  python: string
  /** The module's export; null when its file did not compile. */
  symbol: string | null
  /** What each argument is: int, bool, float, any, string, buffer, action, number or array. */
  args: string[]
  /** How many it needs; with fewer than all of them it takes their number as one more. */
  required: number
  /** As the arguments, or void. */
  returns: string
  /** The imports it may reach. */
  imports: string[]
  /** What it may use that the runtime's headers say the simulator does not have. */
  lacks: string[]
}

/** What was built of an extension's C++. */
export interface NativeModule {
  wasm: Uint8Array
  functions: NativeFunction[]
}

interface Exports extends ValueExports {
  __wasm_call_ctors(): void
  __stack_pointer: WebAssembly.Global<'i32'>
  __indirect_function_table: WebAssembly.Table
  makerblocks_pxt_set_last_event(source: number, value: number, at: bigint): void
  [symbol: string]: unknown
}

interface Loaded {
  exports: Exports
  values: Values
}

/** The errors of Python that it raises. */
type ErrorKind = 'RuntimeError' | 'TypeError' | 'ValueError'

class NativeError extends Error {
  readonly kind: ErrorKind

  constructor(message: string, kind: ErrorKind = 'RuntimeError') {
    super(message)
    this.kind = kind
  }
}

/** `_event` in machine.py calls `makerblocks_native.run` for it. */
const HAPPENED = 1901
/** The numbers of the machine's timers from here on are the C++'s. */
const TIMERS = 100000

/** What CODAL calls them (codal_constants.h). */
const OK = 0
const INVALID = -1001
const NO_I2C_ANSWER = -1010
const NO_DATA = -1012
const NO_SPI = -1014
const PIN_ID = 100
const PIN_EVENT = { none: 0, edge: 2, pulse: 3 }
const PIN_HAPPENED = { rise: 2, fall: 3, pulseHigh: 4, pulseLow: 5 }

/** How long the calls take on a board, in simulated milliseconds; about, where it depends on the board. */
const TAKES = { register: 0.00025, time: 0.001, pin: 0.002, analog: 0.03, pixelByte: 0.01 }

/** How the pins are used, as `machine.Pin`'s constants say it. */
const MODE = { in: 1, out: 3, openDrain: 7 }

/** The GPIO registers of nrf.h: what each does, and whether it is for the pins from 32 on. */
const REGISTERS = new Map<number, [what: 'out' | 'set' | 'clear' | 'on' | 'enable' | 'disable' | 'in', from: number]>(
  [
    [0x04, ['out', 0]],
    [0x08, ['set', 0]],
    [0x0c, ['clear', 0]],
    [0x10, ['out', 32]],
    [0x14, ['set', 32]],
    [0x18, ['clear', 32]],
    [0x20, ['on', 0]],
    [0x24, ['enable', 0]],
    [0x28, ['disable', 0]],
    [0x2c, ['on', 32]],
    [0x30, ['enable', 32]],
    [0x34, ['disable', 32]],
    [0x3c, ['in', 0]],
    [0x40, ['in', 32]],
  ],
)
/** The register of GPIO 0's own settings; four bytes on is GPIO 1's. */
const PIN_REGISTERS = 0x74
const OPEN_DRAIN = 4

interface Board {
  /** Its GPIOs, by the numbers of the micro:bit's pins. */
  pins: Record<string, number>
  /** Its I2C bus: the clock and the data pin. */
  i2c: [number, number] | null
}

interface PinUse {
  gpio: number
  use: 'none' | 'in' | 'out' | 'pwm' | 'event'
  /** Of its PWM, in microseconds. */
  period: number
  duty: number
  /** Which changes it tells of, to whom, and the time of the last one. */
  tells: number
  source: number
  changedAt: number | null
}

interface Happening {
  source: number
  value: number
  /** Microseconds: the time, or how long a pulse was. */
  at: bigint
}

interface Listener {
  source: number
  value: number
  of: Loaded
  call: number
  handler: number
  arg: number
}

const isFor = (listens: { source: number; value: number }, { source, value }: Happening): boolean =>
  (listens.source === 0 || listens.source === source) && (listens.value === 0 || listens.value === value)

/** The compiled extensions of a program. */
export class Native {
  readonly #machine: Machine
  readonly #modules: Record<string, NativeModule>
  readonly #print: (text: string) => void
  readonly #loaded = new Map<string, Loaded>()
  /** How many calls into C++ run, one within the other. */
  #depth = 0

  #board: Board = { pins: {}, i2c: null }
  readonly #pins = new Map<number, PinUse>()
  #i2c = { hz: 100000, pins: null as [number, number] | null }
  #spi: { mosi: number; miso: number; sck: number; hz: number } | null = null
  #serial = { baud: 115200, pins: null as [number, number] | null }
  readonly #decoder = new TextDecoder()
  /** What the registers say of the GPIOs. */
  readonly #levels = new Map<number, { level: number; isOn: boolean; isOpenDrain: boolean }>()

  readonly #happenings: Happening[] = []
  #listeners: Listener[] = []
  #isTelling = false
  readonly #timers = new Map<string, { id: number; source: number; value: number; at: number; every: number }>()
  #timersMade = 0
  /** Functions of Python that wait for an event, and those to call next. */
  #bound: { source: number; value: number; of: Loaded; action: number }[] = []
  readonly #calls: { action: number; args: Value[]; event: Happening | null; of: Loaded }[] = []
  readonly #callable = new Set<number>()
  /** Errors in what an event set off: nothing in Python waits for it. */
  readonly #errors: string[] = []
  #noise = 1

  /**
   * @param machine - the hardware it runs on
   * @param modules - the name of each Python module -> its C++
   * @param print - called with what it writes to the serial line
   */
  constructor(machine: Machine, modules: Record<string, NativeModule>, print: (text: string) => void) {
    this.#machine = machine
    this.#modules = modules
    this.#print = print
    machine.onEvent = (code, at) => {
      if (code === HAPPENED) return
      if (code >= 2000 + TIMERS) machine.compiled.tell(HAPPENED)
      else if (code < 2000) this.#pinChanged(code % 1000, code >= 1000, at)
    }
  }

  /**
   * The Python modules in front of them.
   * @returns file name -> text
   */
  files(): Record<string, string> {
    return Object.fromEntries(
      Object.keys(this.#modules).map((name) => [
        `${name}.py`,
        `import makerblocks_native\nmakerblocks_native.bind("${name}", globals())\n`,
      ]),
    )
  }

  /** What `makerblocks_native.py` calls (the Python module `_native`); values as JSON (native-values.ts). */
  readonly python = {
    board: (board: string) => {
      this.#board = JSON.parse(board) as Board
    },
    names: (module: string): string => this.#modules[module].functions.map(({ python }) => python).join(' '),
    callable: (object: number) => {
      this.#callable.add(object)
    },
    /**
     * Call a function.
     * @param module - the Python module
     * @param name - its name there
     * @param given - the arguments, as a list
     * @returns `{value, back}`: what it returned, and the buffers and arrays given as they are now, by their place; or `{error, kind}`
     */
    call: (module: string, name: string, given: string): string => {
      try {
        return JSON.stringify(this.#call(module, name, JSON.parse(given) as Value[]))
      } catch (error) {
        const kind = error instanceof NativeError ? error.kind : 'RuntimeError'
        return JSON.stringify({ error: `${module}.${name}: ${(error as Error).message}`, kind })
      }
    },
    /**
     * Tell the listeners in C++ what happened.
     * @returns the errors of it, as a list
     */
    tell: (): string => {
      this.#tell()
      return JSON.stringify(this.#errors.splice(0))
    },
    /**
     * A function of Python that the C++ wants called.
     * @returns `[object, arguments]`; null when there is none
     */
    next: (): string | null => {
      const call = this.#calls.shift()
      if (!call) return null
      const { action, args, event, of } = call
      if (event) of.exports.makerblocks_pxt_set_last_event(event.source, event.value, event.at)
      return JSON.stringify([action, args])
    },
  }

  #load(name: string): Loaded {
    const found = this.#loaded.get(name)
    if (found) return found
    const module = new WebAssembly.Module(this.#modules[name].wasm as BufferSource)
    const holder: { loaded?: Loaded } = {}
    const own: Partial<Record<string, WebAssembly.ImportValue>> = this.#functions(() => {
      if (!holder.loaded) throw new Error('called before the module was there')
      return holder.loaded
    })
    const imports: Record<string, Record<string, WebAssembly.ImportValue>> = {}
    for (const { module: from, name: symbol } of WebAssembly.Module.imports(module)) {
      imports[from] ??= {}
      imports[from][symbol] =
        own[symbol] ??
        (() => {
          throw new NativeError(`calls ${writtenName(symbol)}, which the simulator does not have`)
        })
    }
    const exports = new WebAssembly.Instance(module, imports).exports as unknown as Exports
    holder.loaded = { exports, values: new Values(exports) }
    this.#run(holder.loaded, () => {
      exports.__wasm_call_ctors()
    })
    this.#loaded.set(name, holder.loaded)
    return holder.loaded
  }

  // Run C++, on the clock of the machine.
  #run<T>({ exports }: Pick<Loaded, 'exports'>, code: () => T): T {
    const stack = exports.__stack_pointer.value
    if (this.#depth++ === 0) this.#machine.compiled.begin()
    try {
      return code()
    } catch (error) {
      exports.__stack_pointer.value = stack
      if (!(error instanceof WebAssembly.RuntimeError)) throw error
      throw new NativeError(
        error.message.includes('unreachable') ? 'its C++ gave up (abort)' : `its C++ failed: ${error.message}`,
      )
    } finally {
      if (--this.#depth === 0) this.#machine.compiled.end()
    }
  }

  #call(module: string, name: string, given: Value[]): { value: Value; back: Record<number, Value> } {
    const fn = this.#modules[module].functions.find(({ python }) => python === name)
    if (!fn?.symbol) throw new NativeError('its C++ does not compile for the simulator')
    const { args: kinds, required, returns, symbol } = fn
    if (given.length < required || given.length > kinds.length) {
      const wanted = required === kinds.length ? String(required) : `${required} to ${kinds.length}`
      throw new NativeError(`takes ${wanted} arguments but ${given.length} were given`, 'TypeError')
    }
    const loaded = this.#load(module)
    const { exports, values } = loaded
    const args = kinds.map((kind, i) => (i < given.length ? this.#argument(values, kind, given[i]) : 0))
    if (required < kinds.length) args.push(given.length)
    const result = this.#run(loaded, () => (exports[symbol] as (...args: number[]) => number | undefined)(...args))
    const back: Record<number, Value> = {}
    given.forEach((value, i) => {
      if (value !== null && (kinds[i] === 'buffer' || kinds[i] === 'array')) back[i] = values.fromModule(args[i])
    })
    if (result === undefined || returns === 'void') return { value: null, back }
    if (returns === 'bool') return { value: result !== 0, back }
    return { value: returns === 'int' || returns === 'float' ? result : values.fromModule(result), back }
  }

  #argument(values: Values, kind: string, value: Value): number {
    const wrong = (wanted: string) => new NativeError(`expected ${wanted}`, 'TypeError')
    if (kind === 'int' || kind === 'bool' || kind === 'float') {
      const number = typeof value === 'boolean' ? Number(value) : value
      if (typeof number !== 'number') throw wrong('a number')
      if (kind !== 'float' && !Number.isInteger(number)) throw wrong('a whole number')
      return number
    }
    if (kind === 'array') {
      if (value !== null && !Array.isArray(value)) throw wrong('a list')
      return values.toModule(value ?? [])
    }
    if (value === null) return 0
    if (kind === 'string' && !(typeof value === 'string' && value.startsWith('s'))) throw wrong('a string')
    if (kind === 'buffer' && !(typeof value === 'string' && value.startsWith('b'))) throw wrong('bytes')
    if (kind === 'number' && typeof value !== 'number') throw wrong('a number')
    if (kind === 'action' && !(typeof value === 'object' && 'o' in value && this.#callable.has(value.o)))
      throw wrong('a function')
    return values.toModule(value)
  }

  #now(): bigint {
    return BigInt(Math.floor(this.#machine.clock.now() * 1000))
  }

  #happened(source: number, value: number, at = this.#now()): void {
    this.#happenings.push({ source, value, at })
    this.#machine.compiled.tell(HAPPENED)
  }

  #pinChanged(gpio: number, isHigh: boolean, at: number): void {
    for (const pin of this.#pins.values()) {
      if (pin.gpio !== gpio || pin.use !== 'event') continue
      if (pin.tells === PIN_EVENT.edge) {
        this.#happened(pin.source, isHigh ? PIN_HAPPENED.rise : PIN_HAPPENED.fall, BigInt(Math.floor(at * 1000)))
      } else if (pin.changedAt !== null) {
        const length = BigInt(Math.round((at - pin.changedAt) * 1000))
        this.#happened(pin.source, isHigh ? PIN_HAPPENED.pulseLow : PIN_HAPPENED.pulseHigh, length)
      }
      pin.changedAt = at
    }
  }

  // The listeners take turns, as on a board: one that waits does not have the others run meanwhile.
  #tell(): void {
    if (this.#isTelling) return
    this.#isTelling = true
    const now = this.#machine.clock.now()
    for (const [key, timer] of this.#timers) {
      if (timer.at > now) continue
      if (timer.every > 0) timer.at = Math.max(timer.at + timer.every, now - timer.every)
      else this.#timers.delete(key)
      this.#happenings.push({ source: timer.source, value: timer.value, at: this.#now() })
    }
    for (const happening of this.#happenings.splice(0)) {
      for (const listener of [...this.#listeners]) {
        if (!isFor(listener, happening) || !this.#listeners.includes(listener)) continue
        const { of, call, handler, arg } = listener
        const run = of.exports.__indirect_function_table.get(call) as (...args: (number | bigint)[]) => void
        try {
          this.#run(of, () => {
            run(handler, arg, happening.source, happening.value, happening.at)
          })
        } catch (error) {
          this.#errors.push((error as Error).message)
        }
      }
    }
    this.#isTelling = false
    if (this.#happenings.length > 0) this.#machine.compiled.tell(HAPPENED)
  }

  #pin(n: number): PinUse {
    const number = n >= PIN_ID ? n - PIN_ID : n
    const found = this.#pins.get(number)
    if (found) return found
    if (number < 0 || number > 20) throw new NativeError(`the micro:bit has no pin P${number}`, 'ValueError')
    const gpio = this.#board.pins[number] as number | undefined
    if (gpio === undefined) throw new NativeError(`the micro:bit's pin P${number}: not on this board`)
    const pin: PinUse = { gpio, use: 'none', period: 20000, duty: 0, tells: 0, source: 0, changedAt: null }
    this.#pins.set(number, pin)
    return pin
  }

  // A pin for a use, after whatever it did.
  #pinFor(n: number, use: PinUse['use']): PinUse {
    const { python } = this.#machine
    const pin = this.#pin(n)
    if (pin.use === 'pwm' && use !== 'pwm') python.pwm(pin.gpio, 0, 0)
    if (pin.use === 'event' && use !== 'event') python.watch(pin.gpio, false)
    pin.use = use
    return pin
  }

  #train(n: number, duty: number): number {
    const pin = this.#pinFor(n, 'pwm')
    pin.duty = duty
    this.#machine.python.pwm(pin.gpio, 1000000 / pin.period, Math.round(duty * 65535))
    return OK
  }

  #bus(): [scl: number, sda: number] {
    const pins = this.#i2c.pins ?? this.#board.i2c
    if (!pins) throw new NativeError('this board has no I2C bus of its own')
    return pins
  }

  #levelOf(gpio: number) {
    const found = this.#levels.get(gpio)
    if (found) return found
    const made = { level: 0, isOn: false, isOpenDrain: false }
    this.#levels.set(gpio, made)
    return made
  }

  #setMode(gpio: number): void {
    const { isOn, isOpenDrain } = this.#levelOf(gpio)
    this.#machine.python.mode(gpio, isOn ? (isOpenDrain ? MODE.openDrain : MODE.out) : MODE.in)
  }

  #writeRegister(offset: number, value: number): void {
    const { python } = this.#machine
    if (offset >= PIN_REGISTERS) {
      const gpio = (offset - PIN_REGISTERS) / 4
      this.#levelOf(gpio).isOpenDrain = (value & OPEN_DRAIN) !== 0
      this.#setMode(gpio)
      return
    }
    const [what, from] = REGISTERS.get(offset) ?? []
    if (what === undefined || from === undefined) return
    for (let bit = 0; bit < 32; bit++) {
      if (!((value >>> bit) & 1)) continue
      const gpio = from + bit
      const state = this.#levelOf(gpio)
      if (what === 'set' || what === 'clear') {
        state.level = what === 'set' ? 1 : 0
        python.write(gpio, state.level)
      } else if (what === 'enable' || what === 'disable') {
        state.isOn = what === 'enable'
        this.#setMode(gpio)
      }
    }
  }

  #readRegister(offset: number): number {
    if (offset >= PIN_REGISTERS) return this.#levelOf((offset - PIN_REGISTERS) / 4).isOpenDrain ? OPEN_DRAIN : 0
    const [what, from] = REGISTERS.get(offset) ?? []
    if (what === undefined || from === undefined) return 0
    let value = 0
    for (const { gpio } of this.#pins.values()) {
      if (gpio < from || gpio >= from + 32) continue
      const { level, isOn } = this.#levelOf(gpio)
      const bit = what === 'in' ? this.#machine.compiled.read(gpio) : what === 'out' ? level : Number(isOn)
      value |= bit << (gpio - from)
    }
    return value
  }

  #timer(source: number, value: number, ms: number, isAgain: boolean): number {
    this.#cancelTimer(source, value)
    const id = TIMERS + this.#timersMade++
    const every = Math.max(0.1, ms)
    const at = this.#machine.clock.now() + every
    this.#timers.set(`${source} ${value}`, { id, source, value, at, every: isAgain ? every : 0 })
    this.#machine.python.timer(id, every, isAgain)
    return OK
  }

  #cancelTimer(source: number, value: number): number {
    const key = `${source} ${value}`
    const timer = this.#timers.get(key)
    if (timer) this.#machine.python.timer(timer.id, 0, false)
    this.#timers.delete(key)
    return OK
  }

  #serialWaiting(): number {
    const { pins } = this.#serial
    return pins ? this.#machine.python.uart_any(pins[1]) : 0
  }

  /**
   * What a module imports, by name.
   * @param of - the module itself, once it is there
   * @returns the functions
   */
  #functions(of: () => Loaded): Record<RuntimeFunction, WebAssembly.ImportValue> {
    const { compiled, python } = this.#machine
    const bytes = (at: number, length: number) => of().values.bytes(at, length)
    const sleep = (ms: number) => {
      compiled.wait(ms, () => {
        // a listener that waits does not have the others run meanwhile
        if (this.#isTelling) return Infinity
        this.#tell()
        return Math.min(...Array.from(this.#timers.values(), ({ at }) => at))
      })
    }
    return {
      spcodal_pin_gpio: (n: number) => this.#pin(n).gpio,
      spcodal_pin_get_digital: (n: number) => {
        compiled.pass(TAKES.pin)
        const pin = this.#pin(n)
        if (pin.use !== 'in' && pin.use !== 'event') python.mode(this.#pinFor(n, 'in').gpio, MODE.in)
        return compiled.read(pin.gpio)
      },
      spcodal_pin_set_digital: (n: number, value: number) => {
        compiled.pass(TAKES.pin)
        const pin = this.#pin(n)
        const isNew = pin.use !== 'out'
        this.#pinFor(n, 'out')
        python.write(pin.gpio, value ? 1 : 0)
        if (isNew) python.mode(pin.gpio, MODE.out)
        return OK
      },
      spcodal_pin_set_pull: (n: number, pull: number) => {
        python.pull(this.#pin(n).gpio, pull)
        return OK
      },
      spcodal_pin_get_analog: (n: number) => {
        compiled.pass(TAKES.analog)
        const { gpio } = this.#pinFor(n, 'none')
        python.mode(gpio, MODE.in)
        return python.analog(gpio) >> 6
      },
      spcodal_pin_set_analog: (n: number, value: number) => this.#train(n, Math.min(1023, Math.max(0, value)) / 1023),
      spcodal_pin_set_analog_period_us: (n: number, period: number) => {
        if (period <= 0) return INVALID
        const pin = this.#pin(n)
        pin.period = period
        return pin.use === 'pwm' ? this.#train(n, pin.duty) : OK
      },
      spcodal_pin_get_analog_period_us: (n: number) => this.#pin(n).period,
      spcodal_pin_set_servo_pulse_us: (n: number, pulse: number) => {
        this.#pin(n).period = 20000
        return this.#train(n, pulse / 20000)
      },
      spcodal_pin_set_servo: (n: number, angle: number, range: number, center: number) => {
        this.#pin(n).period = 20000
        const turned = Math.min(180, Math.max(0, angle)) / 180
        return this.#train(n, (center - range / 2 + range * turned) / 20000)
      },
      spcodal_pin_event_on: (n: number, tells: number, source: number) => {
        if (tells === PIN_EVENT.none) {
          this.#pinFor(n, 'none')
          return OK
        }
        if (tells !== PIN_EVENT.edge && tells !== PIN_EVENT.pulse)
          throw new NativeError('waits for a touch of a pin, which the simulator does not have')
        const pin = this.#pinFor(n, 'event')
        Object.assign(pin, { tells, source, changedAt: null })
        python.mode(pin.gpio, MODE.in)
        python.watch(pin.gpio, true)
        return OK
      },
      spcodal_ws2812: (n: number, at: number, length: number) => {
        const { gpio } = this.#pinFor(n, 'out')
        python.write(gpio, 0)
        python.mode(gpio, MODE.out)
        python.pixels(gpio, 3, toHex(bytes(at, length)))
        compiled.pass(length * TAKES.pixelByte)
      },

      makerblocks_register_read: (offset: number) => {
        compiled.pass(TAKES.register)
        return this.#readRegister(offset)
      },
      makerblocks_register_write: (offset: number, value: number) => {
        compiled.pass(TAKES.register)
        this.#writeRegister(offset, value)
      },

      spcodal_i2c_write: (address: number, at: number, length: number) => {
        compiled.pass(((length + 1) * 9000) / this.#i2c.hz)
        const hex = toHex(bytes(at, length))
        return python.i2c_write(...this.#bus(), (address >> 1) & 0x7f, hex) ? OK : NO_I2C_ANSWER
      },
      spcodal_i2c_read: (address: number, at: number, length: number) => {
        compiled.pass(((length + 1) * 9000) / this.#i2c.hz)
        const hex = python.i2c_read(...this.#bus(), (address >> 1) & 0x7f, length)
        if (hex === null) return NO_I2C_ANSWER
        bytes(at, length).set(fromHex(hex).subarray(0, length))
        return OK
      },
      spcodal_i2c_set_frequency: (hz: number) => {
        if (hz > 0) this.#i2c.hz = hz
        return OK
      },
      spcodal_i2c_redirect: (sda: number, scl: number) => {
        this.#i2c.pins = [this.#pin(scl).gpio, this.#pin(sda).gpio]
        return OK
      },
      spcodal_spi_configure: (mosi: number, miso: number, sck: number, hz: number) => {
        const [out, clock] = [this.#pinFor(mosi, 'out').gpio, this.#pinFor(sck, 'out').gpio]
        this.#spi = { mosi: out, miso: miso < 0 ? -1 : this.#pinFor(miso, 'in').gpio, sck: clock, hz: hz || 1000000 }
        return OK
      },
      spcodal_spi_transfer: (tx: number, sent: number, rx: number, wanted: number) => {
        if (!this.#spi) return NO_SPI
        const [out, back] = [tx ? Math.max(0, sent) : 0, rx ? Math.max(0, wanted) : 0]
        const data = new Uint8Array(Math.max(out, back))
        if (data.length === 0) return OK
        data.set(bytes(tx, out))
        const { sck, mosi, miso, hz } = this.#spi
        const heard = python.spi_transfer(sck, mosi, miso, toHex(data))
        if (heard === null) python.spi_write(sck, mosi, toHex(data))
        bytes(rx, back).set(heard === null ? new Uint8Array(back) : fromHex(heard).subarray(0, back))
        compiled.pass((data.length * 8000) / hz)
        return OK
      },

      spcodal_serial_write: (at: number, length: number) => {
        if (length <= 0) return 0
        const { pins, baud } = this.#serial
        if (pins) {
          python.uart_write(pins[0], baud, toHex(bytes(at, length)))
          compiled.pass((length * 10000) / baud)
        } else this.#print(this.#decoder.decode(bytes(at, length).slice(), { stream: true }))
        return length
      },
      spcodal_serial_readable: () => {
        compiled.pass(TAKES.time)
        return this.#serialWaiting()
      },
      // mode 0 takes what is there, the others wait for the rest
      spcodal_serial_read: (at: number, length: number, mode: number) => {
        compiled.pass(TAKES.time)
        if (mode !== 0) while (this.#serialWaiting() < length) sleep(1)
        const { pins } = this.#serial
        const heard = pins ? fromHex(python.uart_read(pins[1], length)) : new Uint8Array()
        bytes(at, heard.length).set(heard)
        return heard.length === 0 && length > 0 ? NO_DATA : heard.length
      },
      spcodal_serial_redirect: (tx: number, rx: number) => {
        this.#serial.pins = tx < 0 || rx < 0 ? null : [this.#pin(tx).gpio, this.#pin(rx).gpio]
        if (this.#serial.pins) python.uart_open(this.#serial.pins[1], this.#serial.baud)
        return OK
      },
      spcodal_serial_baud: (baud: number) => {
        this.#serial.baud = baud
        if (this.#serial.pins) python.uart_open(this.#serial.pins[1], baud)
        return OK
      },

      spcodal_time_us: () => {
        compiled.pass(TAKES.time)
        return this.#now()
      },
      spcodal_wait_us: (us: number) => {
        compiled.wait((us >>> 0) / 1000)
      },
      spcodal_sleep_ms: (ms: number) => {
        sleep(ms >>> 0)
      },
      spcodal_random: (max: number) => {
        this.#noise = (Math.imul(this.#noise, 1103515245) + 12345) & 0x7fffffff
        return max <= 0 ? 0 : (this.#noise >>> 8) % max
      },
      spcodal_temperature: () => Number(python.ask('temperature') ?? 25),

      spcodal_timer_event: (source: number, value: number, us: bigint, isAgain: number) =>
        this.#timer(source, value, Number(us) / 1000, isAgain !== 0),
      spcodal_timer_cancel: (source: number, value: number) => this.#cancelTimer(source, value),
      spcodal_event_fire: (source: number, value: number) => {
        this.#happened(source, value)
      },
      spcodal_listen: (source: number, value: number, call: number, handler: number, arg: number) => {
        const me = { source, value, of: of(), call, handler, arg }
        const isThere = this.#listeners.some((other) =>
          (Object.keys(me) as (keyof Listener)[]).every((key) => key === 'call' || other[key] === me[key]),
        )
        if (isThere) return INVALID
        this.#listeners.push(me)
        return OK
      },
      spcodal_ignore: (source: number, value: number, handler: number) => {
        this.#listeners = this.#listeners.filter(
          (it) => !(it.of === of() && it.source === source && it.value === value && it.handler === handler),
        )
        return OK
      },

      makerblocks_mp_is_callable: (at: number) => {
        const object = of().values.objectAt(at)
        return object !== undefined && this.#callable.has(object) ? 1 : 0
      },
      makerblocks_mp_to_double: () => {
        throw new NativeError('expected a number', 'TypeError')
      },
      makerblocks_pxt_to_string: (value: number) => {
        const { values } = of()
        const it = values.fromModule(value)
        if (typeof it === 'string' && it.startsWith('s')) return values.toModule(it)
        const text = it === null ? 'undefined' : typeof it === 'object' ? '[Object]' : String(it)
        return values.toModule(`s${text}`)
      },
      // Python cannot run while the C++ does: the function is called when it is done, and what it returns is lost
      makerblocks_pxt_run_action: (action: number, ...rest: number[]) => {
        const { values } = of()
        const object = values.objectAt(action)
        if (object === undefined) return 0
        const args = rest.slice(0, 3)
        while (args.at(-1) === 0) args.pop()
        const given = args.map((arg) => values.fromModule(arg))
        this.#calls.push({ action: object, args: given, event: null, of: of() })
        compiled.tell(HAPPENED)
        return 0
      },
      // one function for each event: a new one takes its place
      makerblocks_pxt_bind: (source: number, value: number, action: number) => {
        this.#bound = this.#bound.filter((it) => it.source !== source || it.value !== value)
        const object = of().values.objectAt(action)
        if (object !== undefined) this.#bound.push({ source, value, of: of(), action: object })
      },
      makerblocks_pxt_event: (source: number, value: number, at: bigint) => {
        const event = { source, value, at }
        for (const { action, ...bound } of this.#bound)
          if (isFor(bound, event)) this.#calls.push({ action, args: [value], event, of: bound.of })
        compiled.tell(HAPPENED)
      },

      spcodal_unsupported: (what: number) => {
        throw new NativeError(`uses ${of().values.text(what)}, which the simulator does not have`)
      },
      spcodal_panic: (code: number) => {
        throw new NativeError(`MakeCode panic ${code}`)
      },
      spcodal_reset: () => {
        python.reset()
        throw new NativeError('restarts the board')
      },
    }
  }
}
