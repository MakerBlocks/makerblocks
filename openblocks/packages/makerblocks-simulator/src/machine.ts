import { gpioOf } from './chip'
import { Clock } from './clock'
import { BEHAVIOURS, type Device, type I2cChip, type Wires } from './devices'
import { Electric, netlistOf, type Netlist, type VoltsAt } from './electric'
import { fromHex, toHex } from './hex'
import { Ears } from './microphone'
import { itemOf } from './modules'
import type { OneWire } from './one-wire'
import type { Physics } from './physics'
import type { Senses } from './senses'
import { heardAt } from './serial'
import { SOUND_EVENT, Sounds } from './sound'
import type { Circuit, DeviceState, Reach } from './types'
import { turned, undo, type Pose, type Vector } from './vectors'

/** How long a program runs before it lets the page work, in real milliseconds. */
const SLICE = 8
/** How far the program may be ahead of what moves in the world, in real milliseconds. */
const LEAD = 40
/** Real milliseconds between two looks at the world while something moves. */
const LOOK = 12
/** Simulated milliseconds the world gets to come to rest when the program is over. */
const LAST = 10000
/** Real milliseconds over which it is measured whether the computer keeps up. */
const MEASURED = 1000

/** The most edges of a pulse train the program is told of at once; more it could not count on a real board either. */
const MOST_EDGES = 400
/** How many chips in a row pass a change on at once. */
const CHAIN = 64
/** The least voltage a part with supply pins works at. */
const LEAST = 2.7

interface PinState {
  /** It gives its level. */
  output: boolean
  /** It gives a low level only, and leaves the pin alone for a high one. */
  isOpenDrain: boolean
  level: 0 | 1
  /** 2 up, 1 down, 0 none, as machine.Pin's constants */
  pull: number
  pwm: { duty: number; frequency: number } | null
  watched: boolean
  /** It is watched for the board's own modules: that does not keep a program going. */
  isQuiet: boolean
  /** The level the program was last told of, for its interrupts. */
  seen: 0 | 1 | null
  /** When the program was last told of its changes. */
  lookedAt: number
}

/** How long compiled code only counts the time before it looks up, in simulated milliseconds. */
const QUIET = 0.5
/** How long it takes the level of a pin for the same, in simulated milliseconds. */
const STEADY = 0.05
/** The shortest time of the page's timers, in milliseconds. */
const TIMER = 1
/** How long the clock waits at most for an interrupt's function, in real milliseconds. */
const HEARING = 20

/** The simulated hardware: the pins, what is wired to them, and the clock MicroPython runs by. */
export class Machine {
  readonly clock: Clock
  /** GPIOs the program read while nothing gave them a level. */
  onFloating: ((gpio: number) => void) | null = null
  /** Called before the program waits and each time it lets the page work: the time to show what changed. */
  onRest: (() => void) | null = null
  /**
   * Called when something happened that the program is told of (`_event` in machine.py): what, and its simulated time.
   */
  onEvent: ((code: number, at: number) => void) | null = null
  resetAsked = false
  /** The program runs; before that the simulator loads. */
  hasBegun = false
  /** The interpreter's memory, for what a program hands over by its address; it moves when it grows. */
  readonly heap = { bytes: () => new Uint8Array() as Uint8Array }
  /** What the buzzers and loudspeakers play. */
  readonly sound = new Sounds({ now: () => this.clock.now(), speed: () => this.clock.speed }, () => {
    if (!this.#events.includes(SOUND_EVENT)) this.#tell(SOUND_EVENT)
  })
  /** The microphones, and what they hear. */
  readonly ears = new Ears(() => this.clock.now())
  readonly #devices = new Map<string, Device>()
  readonly #wiredTo = new Map<number, Device[]>()
  readonly #pins = new Map<number, PinState>()
  /** The devices whose changes the clock waits for, and the next of these. */
  readonly #exact: Device[] = []
  #exactDue = Infinity
  /** Until when, in real time, the clock stands still for the program to answer such a change; null when it does not. */
  #hearing: number | null = null
  /** The end of the program's wait, where it must not be late for the next such change. */
  #until = Infinity
  /** A device the program waited for last, while the page makes what it asked for. */
  #awaited: Device | null = null
  /** How far the world lets the clock go. */
  #reach = Infinity
  /** Compiled code: until when nothing is to be done but to count the time. */
  #quietUntil = 0
  /** Compiled code: the level that it last read on a pin, and until when that holds if nothing changes. */
  readonly #known = new Map<number, { level: number; version: number; until: number }>()
  /** What came in on serial lines and was not read yet, by the board's pin. */
  readonly #received = new Map<number, { baud: number; bytes: number[] }>()
  /** The devices that act when something changes. */
  readonly #noticing: Device[] = []
  /** What is joined to what; not there while the devices are made. */
  readonly #electric: Electric
  readonly #nets: Netlist['pins']
  readonly #events: number[] = []
  readonly #timers = new Map<number, { at: number; every: number }>()
  /** Timers that only serve the screen: they do not keep a program going that is at its end. */
  readonly #background = new Set<number>()
  readonly #floating = new Set<number>()
  /** The pins the program has asked about: it watches them, read them, or works a bus on them. */
  readonly #heeded = new Set<number>()
  #lastRest = performance.now()
  /** When compiled code last had its changes shown. */
  #shownAt = 0
  #noise = 1
  #wake: (() => void) | null = null
  #physics: Physics | null = null
  #senses: Senses | null = null
  #still: ReadonlyMap<string, Pose> = new Map()
  /** Outputs whose voltage is being worked out. */
  readonly #asked = new Set<string>()
  #overAt: number | null = null
  #pace = { real: performance.now(), reached: 0, rate: 1 }
  #speed: number

  /**
   * @param circuit - the hardware to pretend
   * @param speed - simulated milliseconds per real one
   */
  constructor(circuit: Circuit, speed = 1) {
    this.clock = new Clock(speed)
    this.#speed = speed
    const { ears, sound } = this
    let electric: Electric | null = null
    const poseOf = (device: string): Pose | undefined => {
      const item = itemOf(device)
      return this.#physics?.poseOf(item) ?? this.#still.get(item)
    }
    const common = {
      now: () => this.clock.now(),
      volts: (reach: Reach) => this.#volts(reach),
      senses: () => this.#senses,
      upOf: (device: string) => {
        const pose = poseOf(device)
        return pose ? turned(undo(pose.turn), [0, 1, 0]) : ([0, 1, 0] as Vector)
      },
      northOf: (device: string) => {
        const pose = poseOf(device)
        return pose ? turned(undo(pose.turn), [0, 0, -1]) : ([0, 0, -1] as Vector)
      },
      changed: () => {
        this.#electric.changed()
      },
      infrared: () => Array.from(this.#devices.values()).some((device) => device.infrared?.() === true),
      memory: () => this.heap.bytes(),
      sound,
      ears,
    }
    const list = circuit.nets ?? netlistOf(circuit.devices, circuit.pulls)
    this.#nets = list.pins
    const capacitors = circuit.devices
      .filter(({ is, settings }) => is === 'at-rest' && settings.isOpen === true)
      .map(({ id, settings }) => ({
        nets: Object.values(list.pins[id] ?? {}),
        picofarads: Number(settings.capacitance),
      }))
    for (const spec of circuit.devices) {
      const { id, pins } = spec
      const wires: Wires = {
        ...common,
        at: (pin) => (electric ? electric.at(id, pin) : this.#volts(pins[pin] ?? null)),
        phases: () => electric?.phases(id) ?? [],
        frequency: () => electric?.frequency(id) ?? null,
        isJoined: (pin, other) => electric?.isJoined(id, pin, other) ?? false,
        sourceAt: (pin) => electric?.sourceAt(id, pin) ?? null,
        capacitance: (pin) =>
          capacitors.reduce(
            (sum, { nets, picofarads }) => sum + (nets.includes(list.pins[id]?.[pin]) ? picofarads : 0),
            0,
          ),
        around: () => electric?.gpiosAround(id) ?? [],
        gpioOn: (pin) =>
          electric ? electric.gpioAlong(list.pins[id]?.[pin] ?? '', this.#passes) : gpioOf(pins[pin]),
        isWired: (pin) => (electric ? electric.isWired(id, pin) : Boolean(pins[pin])),
        isPowered: () => {
          if (!('V+' in pins)) return true
          const [plus, minus] = [wires.at('V+'), wires.at('GND')]
          return plus !== null && minus !== null && plus - minus >= LEAST
        },
      }
      const device = BEHAVIOURS[spec.is](spec, wires)
      this.#devices.set(spec.id, device)
      for (const reach of Object.values(spec.pins)) {
        if (!reach || !('gpio' in reach)) continue
        const others = this.#wiredTo.get(reach.gpio) ?? []
        if (!others.includes(device)) this.#wiredTo.set(reach.gpio, [...others, device])
      }
    }
    const outs = []
    const members = []
    for (const [id, device] of this.#devices) {
      for (const [pin, net] of Object.entries(list.pins[id] ?? {}))
        if (device.volts && net !== undefined) outs.push({ net, device: id, pin })
      if (device.links) {
        members.push({
          id,
          links: (at: VoltsAt, isHigh: boolean) => device.links?.(at, isHigh) ?? [],
          pulse: () => device.pulse?.() ?? null,
          isLive: device.isLive,
          isSwitch: device.isSwitch,
        })
      }
      if (device.noticed) this.#noticing.push(device)
      if (device.isExact) this.#exact.push(device)
    }
    electric = new Electric({ ...list, outs: [...list.outs, ...outs] }, members, {
      pinOf: (gpio) => this.#pins.get(gpio),
      outOf: (device, pin) => this.#devices.get(device)?.volts?.(pin) ?? null,
      now: () => this.clock.now(),
    })
    this.#electric = electric
    // a circuit runs from the start, whether the program does anything with its pins or not
    this.#settle()
  }

  /**
   * What every device shows.
   * @returns device id -> state
   */
  states(): Record<string, DeviceState> {
    return Object.fromEntries(Array.from(this.#devices, ([id, device]) => [id, device.state]))
  }

  /**
   * The person changed something: held a button, turned a knob.
   * @param id - the device
   * @param change - its new state
   */
  set(id: string, change: DeviceState): void {
    this.#devices.get(id)?.set?.(change)
    if (this.#awaited) this.#hold()
    this.#electric.changed()
    this.#look()
  }

  /**
   * Whether the program has begun to take notice of a device. Until then it misses what a person does with it.
   * @param id - the device
   * @returns true as soon as it asked about one of its pins, and for a device that is on none
   */
  isHeeded(id: string): boolean {
    const device = this.#devices.get(id)
    const gpios = Array.from(this.#wiredTo).flatMap(([gpio, others]) =>
      others.some((o) => o === device) ? [gpio] : [],
    )
    return gpios.length === 0 || gpios.some((gpio) => this.#heeded.has(gpio))
  }

  /**
   * @param change - a new speed, or pause
   * @param change.speed - simulated milliseconds per real one
   * @param change.paused - whether the clock stands still
   */
  setClock(change: { speed?: number; paused?: boolean }): void {
    this.clock.set(change)
    if (change.speed !== undefined) this.#speed = change.speed
    this.#pace = { real: performance.now(), reached: this.clock.now(), rate: 1 }
    this.#wake?.()
  }

  /**
   * Things in the world move by weight and force, on this machine's clock.
   * @param physics - the world
   * @param senses - what its sensors find out about it
   */
  setPhysics(physics: Physics, senses: Senses): void {
    this.#physics = physics
    this.#senses = senses
  }

  /**
   * Where things are when nothing moves them.
   * @param poses - item -> its place
   */
  setStill(poses: ReadonlyMap<string, Pose>): void {
    this.#still = poses
  }

  /**
   * What a device shows.
   * @param id - the device
   * @returns its state; undefined when there is none
   */
  stateOf(id: string): DeviceState | undefined {
    return this.#devices.get(id)?.state
  }

  /**
   * How well the computer keeps up.
   * @returns the share of the wanted speed the simulated time runs at, 1 when nothing holds it back
   */
  get rate(): number {
    return this.#pace.rate
  }

  /** Move the world on to the program's time, or as far as it gets in a slice. */
  #move(): void {
    const physics = this.#physics
    if (!physics) return
    const now = this.clock.now()
    const before = physics.time
    physics.advance(now, SLICE, (device) => this.stateOf(device))
    // what moved may be in front of a sensor on a pin the program watches
    if (physics.time !== before) {
      for (const device of this.#devices.values()) device.moved?.()
      this.#electric.changed()
      this.#look()
    }
    this.#reach = physics.isAtRest ? Infinity : physics.time + LEAD * (Number.isFinite(this.#speed) ? this.#speed : 1)
    this.#hold()
    const { real, reached } = this.#pace
    const passed = performance.now() - real
    if (passed < MEASURED) return
    const wanted = passed * (Number.isFinite(this.#speed) ? this.#speed : 1)
    const rate = this.clock.paused ? 1 : Math.min(1, (this.clock.now() - reached) / wanted)
    this.#pace = { real: performance.now(), reached: this.clock.now(), rate: rate > 0.95 ? 1 : rate }
  }

  #pin(gpio: number): PinState {
    let pin = this.#pins.get(gpio)
    if (!pin) {
      pin = {
        output: false,
        isOpenDrain: false,
        level: 0,
        pull: 0,
        pwm: null,
        watched: false,
        isQuiet: false,
        seen: null,
        lookedAt: 0,
      }
      this.#pins.set(gpio, pin)
    }
    return pin
  }

  #volts(reach: Reach): number | null {
    if (!reach) return null
    if ('volts' in reach) return reach.volts
    if ('device' in reach) {
      const output = `${reach.device}:${reach.pin}`
      // wired in a circle
      if (this.#asked.has(output)) return null
      this.#asked.add(output)
      const volts = this.#devices.get(reach.device)?.volts?.(reach.pin) ?? null
      this.#asked.delete(output)
      return volts
    }
    const pin = this.#pins.get(reach.gpio)
    if (pin?.pwm) return pin.pwm.duty * 3.3
    return pin?.output ? pin.level * 3.3 : null
  }

  /**
   * The voltage a pin measures.
   * @param gpio - the pin
   * @returns volts, or null where nothing gives it a level
   */
  #input(gpio: number): number | null {
    const pin = this.#pin(gpio)
    if (pin.pwm) return pin.pwm.duty * 3.3
    if (pin.output) return pin.level * 3.3
    return this.#electric.input(gpio)
  }

  #tell(code: number, at = this.clock.now()): void {
    this.#events.push(code)
    this.onEvent?.(code, at)
  }

  // When a device next changes a pin by itself, if the program watches any or others see it.
  #deviceDue(): number {
    const isWatching = Array.from(this.#pins.values()).some(({ watched }) => watched)
    return Math.min(
      ...Array.from(this.#pins, ([gpio, pin]) => (pin.watched ? this.#nextEdge(gpio, pin) : Infinity)),
      ...Array.from(this.#devices.values(), (device) =>
        isWatching || device.isWaking?.() ? (device.due?.() ?? Infinity) : Infinity,
      ),
    )
  }

  // The pulse train that something else puts on a pin, where it can be told from a steady level.
  #trainOn(gpio: number, pin: PinState) {
    const train = pin.output || pin.pwm ? null : this.#electric.trainAt(gpio)
    if (train?.high == null || train.low === null) return null
    const [high, low] = [train.high > 1.65 ? 1 : 0, train.low > 1.65 ? 1 : 0]
    return high === low ? null : { ...train, high, low }
  }

  #nextEdge(gpio: number, pin: PinState): number {
    const train = this.#trainOn(gpio, pin)
    if (!train) return Infinity
    const turns = this.clock.now() / train.period
    const phase = turns % 1
    return (Math.floor(turns) + (phase < train.duty ? train.duty : 1)) * train.period
  }

  // Tell the program of every edge of a pulse train since the last look, also when the computer was late.
  #tellEdges(gpio: number, pin: PinState, now: number): boolean {
    const train = this.#trainOn(gpio, pin)
    if (!train) return false
    const { period, duty, high, low } = train
    const from = Math.max(pin.lookedAt, now - (MOST_EDGES / 2) * period)
    for (let turn = Math.floor(from / period); turn * period <= now; turn++) {
      for (const [at, level] of [
        [turn, high],
        [turn + duty, low],
      ]) {
        if (at * period <= from || at * period > now) continue
        if (level !== pin.seen) this.#tell(gpio + (level ? 1000 : 0), at * period)
        pin.seen = level as 0 | 1
      }
    }
    return true
  }

  // What the board sends to a chip with a clock, bit by bit; what it hears meanwhile.
  #shift(sck: number, mosi: number, miso: number, bytes: Uint8Array): Uint8Array {
    const put = (gpio: number, level: 0 | 1) => {
      if (gpio < 0) return
      const pin = this.#pin(gpio)
      if (pin.output && pin.level === level) return
      Object.assign(pin, { output: true, isOpenDrain: false, level })
      this.#drive(gpio)
    }
    return bytes.map((byte) => {
      let heard = 0
      for (let bit = 7; bit >= 0; bit--) {
        put(mosi, ((byte >> bit) & 1) as 0 | 1)
        if (miso >= 0) heard |= ((this.#electric.level(miso) ?? 0) > 1.65 ? 1 : 0) << bit
        put(sck, 1)
        put(sck, 0)
      }
      return heard
    })
  }

  #exchange(sck: number, mosi: number, miso: number, hex: string): string | null {
    const on = (this.#wiredTo.get(mosi) ?? []).find(
      ({ spi }) => spi?.exchange && spi.sck === sck && spi.mosi === mosi,
    )
    const said = on?.spi?.exchange?.(fromHex(hex))
    // its answer goes to another pin, or nowhere
    return said && on?.spi?.miso === miso ? toHex(said) : null
  }

  #hasClock(sck: number): boolean {
    return this.#electric.devicesAround(sck).some((id) => this.#devices.get(id)?.isClocked)
  }

  // Bytes for whatever is on an SPI bus.
  #send(sck: number, mosi: number, bytes: () => Uint8Array): void {
    const on = (this.#wiredTo.get(mosi) ?? []).filter(({ spi }) => spi?.sck === sck && spi.mosi === mosi)
    const isShifted = this.#hasClock(sck)
    if (on.length === 0 && !isShifted) return
    const sent = bytes()
    for (const { spi } of on) spi?.write(sent)
    if (isShifted) this.#shift(sck, mosi, -1, sent)
  }

  /** Let the devices act on what changed, and those that wait for them after them. */
  #settle(): void {
    this.#electric.keepUp()
    if (this.#noticing.length === 0) return
    for (let round = 0; round < CHAIN; round++) {
      const actions = this.#noticing.map((device) => device.noticed?.()).filter((act) => typeof act === 'function')
      if (actions.length === 0) return
      for (const act of actions) act()
      this.#electric.changed()
    }
  }

  /** Tell the program of watched pins that changed. */
  #look(): void {
    const now = this.clock.now()
    this.#settle()
    for (const device of this.#devices.values()) {
      for (let at = 0; device.takeEdge && (at = device.due?.() ?? Infinity) <= now;) {
        const { gpio, level } = device.takeEdge()
        const pin = this.#pins.get(gpio)
        if (!pin?.watched || pin.seen === level) continue
        this.#tell(gpio + (level ? 1000 : 0), at)
        pin.seen = level
      }
    }
    for (const [gpio, pin] of this.#pins) {
      if (!pin.watched) continue
      const isTrain = this.#tellEdges(gpio, pin, now)
      pin.lookedAt = now
      if (isTrain) continue
      const volts = pin.pwm || pin.output ? this.#input(gpio) : this.#electric.level(gpio)
      if (volts === null) continue
      const level = volts > 1.65 ? 1 : 0
      if (pin.seen !== null && level !== pin.seen) this.#tell(gpio + (level ? 1000 : 0), now)
      pin.seen = level
    }
    if (this.#exact.length > 0) {
      this.#exactDue = Math.min(...this.#exact.map((device) => device.due?.() ?? Infinity))
      if (this.#events.length > 0) this.#hearing ??= performance.now() + HEARING
      this.#hold()
    }
    if (this.#events.length > 0) this.#wake?.()
  }

  /** Say how far the clock may go. */
  #hold(): void {
    this.#quietUntil = 0
    const isStanding = this.#hearing !== null || this.#awaited?.isAwaiting?.() === true
    this.clock.holdAt(isStanding ? this.clock.now() : Math.min(this.#reach, this.#exactDue, this.#until))
  }

  /** The program has answered what it was told. */
  #isHeard(): void {
    if (this.#hearing === null) return
    this.#hearing = null
    this.#hold()
  }

  /** Go on from a change that the clock waited for. */
  #keepOn(): void {
    if (this.#hearing !== null && performance.now() > this.#hearing) this.#isHeard()
    if (this.clock.now() >= this.#exactDue) this.#look()
  }

  #drive(gpio: number): void {
    const pin = this.#pin(gpio)
    this.#electric.pinChanged(gpio)
    const steady = pin.output ? { duty: pin.level, frequency: 0 } : null
    for (const device of this.#wiredTo.get(gpio) ?? []) device.driven?.(gpio, pin.pwm ?? steady)
    this.#look()
  }

  // Compiled code goes on to a simulated time. It cannot be stopped to let the page work: the world is moved on, and what
  // changed shown, in between.
  #goOn(time: number): void {
    if (time < this.#quietUntil) {
      this.clock.goTo(time)
      return
    }
    this.#isHeard()
    this.clock.goTo(time)
    this.#keepOn()
    if (this.clock.now() >= this.#reach) this.#move()
    if (performance.now() - this.#shownAt >= LEAD) {
      this.#shownAt = performance.now()
      this.onRest?.()
    }
    while (this.clock.ahead() > SLICE) {
      // a worker has no other way to wait here
    }
    this.#quietUntil = Math.min(this.#reach, this.#exactDue, this.clock.now() + QUIET)
  }

  /**
   * The time of compiled code (native.ts), which the program waits for. The clock goes on by what the code's calls take
   * and by nothing else, so that it misses nothing when the computer is busy or its own clock coarse.
   */
  readonly compiled = {
    begin: () => {
      this.#shownAt = performance.now()
      this.#known.clear()
      this.#quietUntil = 0
      this.clock.drive(true)
    },
    end: () => {
      while (this.clock.ahead() > 0) {
        // the program goes on in time
      }
      this.clock.drive(false)
    },
    /**
     * A call takes its time.
     * @param ms - simulated milliseconds
     */
    pass: (ms: number) => {
      this.#goOn(this.clock.now() + ms)
    },
    /**
     * It waits.
     * @param ms - simulated milliseconds
     * @param meanwhile - called again and again; returns the simulated time it is to be called next, at the latest
     */
    wait: (ms: number, meanwhile?: () => number) => {
      const until = this.clock.now() + ms
      const step = SLICE * (Number.isFinite(this.clock.speed) ? this.clock.speed : 1)
      for (let next = meanwhile?.() ?? Infinity; this.clock.now() < until; next = meanwhile?.() ?? Infinity) {
        this.#goOn(Math.min(until, next, this.clock.now() + step))
      }
    },
    /**
     * The level of a pin. It asks for the same pin again and again while it waits: what it read holds until something
     * changes, and what changes little by little is seen a moment later.
     * @param gpio - its number
     * @returns 0 or 1
     */
    read: (gpio: number): number => {
      const now = this.clock.now()
      const known = this.#known.get(gpio)
      if (known && now < known.until && known.version === this.#electric.version) return known.level
      const level = this.python.read(gpio)
      const isSteady = !this.#floating.has(gpio) && !this.#electric.trainAt(gpio)
      const due = Math.min(...Array.from(this.#devices.values(), (device) => device.due?.() ?? Infinity))
      const until = isSteady ? Math.min(due, now + STEADY) : now
      this.#known.set(gpio, { level, version: this.#electric.version, until })
      return level
    },
    /**
     * Something of its own to tell the program.
     * @param code - as `_event` in machine.py takes it
     */
    tell: (code: number) => {
      if (this.#events.includes(code)) return
      this.#tell(code)
      this.#wake?.()
    },
  }

  /** What `machine.py` calls (the Python module `_sim`). */
  readonly python = {
    mode: (gpio: number, mode: number) => {
      const pin = this.#pin(gpio)
      pin.isOpenDrain = mode === 7
      pin.output = mode === 3 || (pin.isOpenDrain && pin.level === 0)
      this.#drive(gpio)
    },
    pull: (gpio: number, pull: number) => {
      this.#pin(gpio).pull = pull
      this.#electric.pinChanged(gpio)
      this.#look()
    },
    write: (gpio: number, level: number) => {
      const pin = this.#pin(gpio)
      if (pin.level === level && pin.output) return
      pin.level = level ? 1 : 0
      if (pin.isOpenDrain) pin.output = !level
      this.#drive(gpio)
    },
    read: (gpio: number): number => {
      this.#heeded.add(gpio)
      this.#keepOn()
      const pin = this.#pin(gpio)
      const volts = pin.pwm || pin.output ? this.#input(gpio) : this.#electric.level(gpio)
      if (volts !== null) return volts > 1.65 ? 1 : 0
      if (!this.#floating.has(gpio)) {
        this.#floating.add(gpio)
        this.onFloating?.(gpio)
      }
      return this.#random() & 1
    },
    analog: (gpio: number): number => {
      this.#heeded.add(gpio)
      const volts = this.#input(gpio)
      if (volts === null) {
        if (!this.#floating.has(gpio)) {
          this.#floating.add(gpio)
          this.onFloating?.(gpio)
        }
        return this.#random() & 0xffff
      }
      return Math.round((Math.min(3.3, Math.max(0, volts)) / 3.3) * 65535)
    },
    /**
     * The pulse that a device gives on a pin by itself, for a program that measures it.
     * @param gpio - the pin
     * @returns the simulated times of its start and its end with a space between, null when there is none
     */
    pulse: (gpio: number): string | null => {
      const pulse = (this.#wiredTo.get(gpio) ?? []).map((device) => device.takePulse?.(gpio) ?? null).find(Boolean)
      return pulse ? `${pulse.from} ${pulse.until}` : null
    },
    now: (): number => {
      this.#keepOn()
      return this.clock.now()
    },
    touch: (): number => 30000,
    /**
     * Whether a finger is on a pin of the micro:bit.
     * @param gpio - the pin
     * @param isByFinger - it feels the finger itself; else only that the pin is joined to ground, as through a person
     * @returns true when it does
     */
    touched: (gpio: number, isByFinger: boolean): boolean => {
      this.#heeded.add(gpio)
      return isByFinger
        ? (this.#wiredTo.get(gpio) ?? []).some((device) => device.isTouched?.())
        : (this.#electric.input(gpio) ?? 3.3) < 1.65
    },
    /**
     * Something the board's own modules get from a part that is on no pin.
     * @param what - the question, by the name the part gives it
     * @param values - what belongs to it
     * @returns the answer; null when no part has one
     */
    ask: (what: string, ...values: (number | string | boolean)[]): number | string | boolean | null => {
      this.#keepOn()
      for (const device of this.#devices.values()) {
        const answer = device.answers?.[what]?.(...values)
        if (answer === undefined) continue
        if (device.isAwaiting) {
          this.#awaited = device
          this.#hold()
        }
        return answer
      }
      return null
    },
    watch: (gpio: number, on: boolean, isQuiet = false) => {
      if (on) this.#heeded.add(gpio)
      const pin = this.#pin(gpio)
      Object.assign(pin, { watched: on, isQuiet })
      pin.lookedAt = this.clock.now()
      const volts = this.#input(gpio)
      pin.seen = volts === null ? null : volts > 1.65 ? 1 : 0
    },
    pwm: (gpio: number, frequency: number, duty: number) => {
      this.#pin(gpio).pwm = frequency > 0 ? { duty: duty / 65535, frequency } : null
      this.#drive(gpio)
    },
    pixels: (gpio: number, perLight: number, hex: string) => {
      const bytes = fromHex(hex)
      for (const device of this.#wiredTo.get(gpio) ?? []) device.pixels?.(gpio, perLight, bytes)
    },
    spi_write: (sck: number, mosi: number, hex: string) => {
      this.#send(sck, mosi, () => fromHex(hex))
    },
    /**
     * Writes and reads at the same time.
     * @param sck - the clock pin
     * @param mosi - the data pin of the board
     * @param miso - that of the chip
     * @param hex - what is written
     * @returns what is read; null when nothing answers
     */
    spi_transfer: (sck: number, mosi: number, miso: number, hex: string): string | null =>
      this.#hasClock(sck) ? toHex(this.#shift(sck, mosi, miso, fromHex(hex))) : this.#exchange(sck, mosi, miso, hex),
    /**
     * As `spi_write`, for the large pieces of a picture.
     * @param sck - the clock pin
     * @param mosi - the data pin
     * @param address - where the bytes are in the interpreter's memory
     * @param count - how many
     * @param isSwapped - whether the two bytes of each 16 bits change places on the way
     */
    spi_send: (sck: number, mosi: number, address: number, count: number, isSwapped: boolean) => {
      this.#send(sck, mosi, () => {
        const bytes = this.heap.bytes().slice(address, address + count)
        if (isSwapped) for (let i = 1; i < count; i += 2) [bytes[i - 1], bytes[i]] = [bytes[i], bytes[i - 1]]
        return bytes
      })
    },
    i2c_scan: (scl: number, sda: number): string => {
      for (const device of this.#devices.values()) device.busUsed?.(scl, sda, null)
      const chips = this.#chipsOn(scl, sda).filter(({ isAnywhere }) => !isAnywhere)
      const found = new Set(chips.map(({ address }) => address))
      return Array.from(found)
        .sort((a, b) => a - b)
        .join(' ')
    },
    i2c_write: (scl: number, sda: number, address: number, hex: string): boolean => {
      const i2c = this.#onBus(scl, sda, address)
      i2c?.write(fromHex(hex))
      return Boolean(i2c)
    },
    i2c_read: (scl: number, sda: number, address: number, count: number): string | null => {
      const i2c = this.#onBus(scl, sda, address)
      const bytes = i2c?.read(count)
      return bytes ? toHex(bytes) : null
    },
    // in one go: a timer of the program that reads the same chip must not come in between, as it cannot on a board
    i2c_read_mem: (scl: number, sda: number, address: number, register: string, count: number): string | null => {
      const i2c = this.#onBus(scl, sda, address)
      i2c?.write(fromHex(register))
      const bytes = i2c?.read(count)
      return bytes ? toHex(bytes) : null
    },
    uart_open: (rx: number, baud: number) => {
      this.#received.set(rx, { baud, bytes: [] })
    },
    uart_write: (tx: number, baud: number, hex: string) => {
      const wire = this.#electric.along(tx, this.#passes)
      const bytes = fromHex(hex)
      for (const [id, { serial }] of this.#devices)
        if (serial && wire.has(this.#netOf(id, 'RXD'))) serial.write(bytes, baud)
      // the board's own other end
      for (const [gpio, line] of this.#received)
        if (gpio !== tx && Array.from(this.#electric.along(gpio, this.#passes)).some((net) => wire.has(net)))
          line.bytes.push(...heardAt(line.baud, baud, bytes))
    },
    uart_any: (rx: number): number => this.#listen(rx).length,
    uart_read: (rx: number, count: number): string => toHex(Uint8Array.from(this.#listen(rx).splice(0, count))),
    wire_reset: (gpio: number): boolean => {
      const chips = this.#oneWireOn(gpio)
      for (const chip of chips) chip.reset()
      return chips.length > 0
    },
    wire_write: (gpio: number, value: number, bits: number) => {
      for (const chip of this.#oneWireOn(gpio)) for (let i = 0; i < bits; i++) chip.write(((value >> i) & 1) as 0 | 1)
    },
    // the wire is low when any of them pulls it down
    wire_read: (gpio: number, bits: number): number => {
      const chips = this.#oneWireOn(gpio)
      let value = 0
      for (let i = 0; i < bits; i++) value |= chips.reduce<number>((level, chip) => chip.read() & level, 1) << i
      return value
    },
    /**
     * Ask the DHT on a pin.
     * @param gpio - its data pin
     * @returns its five bytes; null when nothing answers
     */
    dht: (gpio: number): string | null => {
      const wire = this.#electric.along(gpio, this.#passes)
      const bytes = Array.from(this.#devices, ([id, device]) =>
        wire.has(this.#netOf(id, 'DATA')) ? device.dht?.() : null,
      ).find((answer) => answer)
      return bytes ? toHex(bytes) : null
    },
    timer: (id: number, ms: number, isPeriodic: boolean) => {
      if (ms > 0) this.#timers.set(id, { at: this.clock.now() + ms, every: isPeriodic ? ms : 0 })
      else this.#timers.delete(id)
    },
    background: (id: number) => {
      this.#background.add(id)
    },
    reset: () => {
      this.resetAsked = true
    },
    // whether something still turns; a restart ends the pulses that make it turn
    moving: (): boolean => {
      if (this.resetAsked) return false
      this.#overAt ??= this.clock.now()
      if (Array.from(this.#devices.values()).some((device) => device.isMoving?.() === true)) return true
      return this.#physics !== null && !this.#physics.isAtRest && this.clock.now() - this.#overAt < LAST
    },
    // whether something goes on without the program: a timer, a sound, a circuit that runs by itself, or a pin it watches
    listening: (): boolean =>
      !this.resetAsked &&
      (Array.from(this.#timers.keys()).some((id) => !this.#background.has(id)) ||
        this.sound.isPlaying() ||
        Array.from(this.#devices.values()).some((device) => device.isWaking?.() && device.due?.() !== Infinity) ||
        Array.from(this.#pins.values()).some((pin) => pin.watched && !pin.isQuiet)),
  }

  #onBus(scl: number, sda: number, address: number): I2cChip | undefined {
    this.#heeded.add(scl)
    const chips = this.#chipsOn(scl, sda)
    const found = chips.find((chip) => chip.address === address) ?? chips.find(({ isAnywhere }) => isAnywhere)
    for (const device of this.#devices.values()) device.busUsed?.(scl, sda, found ? null : address)
    return found
  }

  /**
   * What answers on an I2C bus, along its wires.
   * @param scl - its clock pin
   * @param sda - its data pin
   * @returns the chips
   */
  #chipsOn(scl: number, sda: number): I2cChip[] {
    const [clock, data] = [this.#electric.along(scl, this.#passes), this.#electric.along(sda, this.#passes)]
    // the two on one wire: nothing understands that
    if (Array.from(clock).some((net) => data.has(net))) return []
    return Array.from(this.#devices).flatMap(([id, { i2c = [] }]) =>
      clock.has(this.#netOf(id, 'SCL')) && data.has(this.#netOf(id, 'SDA'))
        ? [i2c].flat().filter((chip) => chip.isOn?.() !== false)
        : [],
    )
  }

  #listen(rx: number): number[] {
    const line = this.#received.get(rx)
    if (!line) return []
    const wire = this.#electric.along(rx, this.#passes)
    for (const [id, { serial }] of this.#devices)
      if (serial && wire.has(this.#netOf(id, 'TXD')))
        line.bytes.push(...heardAt(line.baud, serial.baud, serial.read()))
    return line.bytes
  }

  #oneWireOn(gpio: number): OneWire[] {
    const wire = this.#electric.along(gpio, this.#passes)
    return Array.from(this.#devices).flatMap(([id, { oneWire, state }]) =>
      oneWire && state.why === null && wire.has(this.#netOf(id, 'DQ')) ? [oneWire] : [],
    )
  }

  #netOf(id: string, pin: string): string {
    return this.#nets[id]?.[pin] ?? ''
  }

  // the pairs of nets that are one wire to a bus at the moment
  readonly #passes = (): [string, string][] =>
    Array.from(this.#devices).flatMap(([id, device]) =>
      (device.passes?.() ?? [])
        .map(([a, b]): [string, string] => [this.#netOf(id, a), this.#netOf(id, b)])
        .filter(([a, b]) => a !== '' && b !== ''),
    )

  /**
   * The same numbers on every run, so that a program behaves the same twice.
   * @returns the next one
   */
  #random(): number {
    this.#noise = (Math.imul(this.#noise, 1103515245) + 12345) & 0x7fffffff
    return this.#noise >>> 8
  }

  /** What the interpreter calls (scripts/micropython/simulator.patch). */
  readonly interpreter = {
    ms: () => {
      this.#keepOn()
      return this.clock.now()
    },
    due: () =>
      this.clock.paused || this.#awaited?.isAwaiting?.() === true || performance.now() - this.#lastRest > SLICE,
    event: (): number => {
      this.#keepOn()
      const now = this.clock.now()
      this.sound.tick()
      for (const [id, timer] of this.#timers) {
        if (timer.at > now) continue
        if (timer.every > 0) timer.at = Math.max(timer.at + timer.every, now - timer.every)
        else this.#timers.delete(id)
        this.#tell(2000 + id)
      }
      if (this.#events.length === 0) this.#isHeard()
      return this.#events.shift() ?? -1
    },
    /**
     * Ends at the time given, or earlier when something happened.
     * @param until - the simulated time
     * @returns whether the time was reached
     */
    wait: async (until: number): Promise<boolean> => {
      try {
        return await this.#wait(until)
      } finally {
        this.#until = Infinity
        this.#hold()
      }
    },
    yield: async (): Promise<void> => {
      await this.#rest()
      while (this.clock.paused) {
        await new Promise<void>((resolve) => {
          this.#wake = resolve
        })
        this.#wake = null
      }
      this.#lastRest = performance.now()
    },
  }

  async #wait(until: number): Promise<boolean> {
    for (;;) {
      const next = Math.min(until, ...Array.from(this.#timers.values(), (timer) => timer.at))
      this.sound.tick()
      if (this.#events.length === 0) this.#isHeard()
      this.#keepOn()
      this.#until = Number.isFinite(this.#exactDue) ? next : Infinity
      this.#hold()
      const turn = Math.min(next, this.sound.due(), this.#deviceDue(), this.#exactDue)
      // at least one turn for the page, now and then
      if (performance.now() - this.#lastRest > SLICE) await this.#rest()
      if (this.#events.length > 0) return false
      // what the program just changed is seen by the world before the time jumps
      if (this.clock.isEndless) this.#move()
      this.clock.skipTo(turn)
      this.#move()
      if (this.clock.now() < turn && this.clock.isEndless) continue
      let left = this.clock.realUntil(turn)
      if (left <= 0 && turn < next) {
        this.#look()
        continue
      }
      if (left <= 0) return next >= until
      if (left < TIMER) {
        // shorter than a timer can be
        while (this.clock.realUntil(turn) > 0);
        continue
      }
      if (this.#physics && !this.#physics.isAtRest) left = Math.min(left, LOOK)
      this.onRest?.()
      await new Promise<void>((resolve) => {
        const timeout = Number.isFinite(left) ? setTimeout(done, left) : undefined
        const wake = done
        function done() {
          clearTimeout(timeout)
          resolve()
        }
        this.#wake = wake
      })
      this.#wake = null
      this.#lastRest = performance.now()
    }
  }

  /** Let messages in: a turn of the event loop, without the 4 ms a timer takes. */
  async #rest(): Promise<void> {
    this.#move()
    this.onRest?.()
    await new Promise<void>((resolve) => {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = () => {
        port1.close()
        resolve()
      }
      port2.postMessage(null)
    })
    this.#lastRest = performance.now()
  }
}
