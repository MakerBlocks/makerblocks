import type { Device, Wires } from './devices'
import { brightnessOf, infraredOf, reflected } from './light'
import type { DeviceSpec, DeviceState, Reach } from './types'
import type { Vector } from './vectors'

/** Where a sensor's reading comes from: what is around it in the 3D world, or what the person sets by hand. */
export const SENSOR_SOURCES = ['world', 'hand'] as const

/** Simulated milliseconds between two looks for the page. */
const LOOK_EVERY = 50
/** What a sensor on an analog pin reads without any world, in lux. */
const ROOM = 300

const gpioOf = (reach: Reach | undefined): number | null => (reach && 'gpio' in reach ? reach.gpio : null)
const number = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const between = (n: number, least: number, most: number): number => Math.min(most, Math.max(least, n))

/** What a look into the world gives: the reading, and the line from the sensor to what it met. */
interface Look<T> {
  reading: T
  beam?: [Vector, Vector] | null
}

/** A reading from the world or by hand, and the state that shows it. */
class Reading<T> {
  readonly #wires: Wires
  readonly #look: () => Look<T>
  readonly #allowed: (value: unknown) => T | null
  #state: DeviceState
  #at = -Infinity

  /**
   * @param wires - the clock
   * @param first - what it reads before the first look
   * @param look - what it reads in the world now
   * @param allowed - a reading by hand, null for one it does not take
   * @param extra - more for the state
   */
  constructor(
    wires: Wires,
    first: T,
    look: () => Look<T>,
    allowed: (value: unknown) => T | null,
    extra: DeviceState = {},
  ) {
    this.#wires = wires
    this.#look = look
    this.#allowed = allowed
    this.#state = { source: 'world', reading: first, beam: null, ...extra }
  }

  /**
   * Look now.
   * @returns what the sensor measures, or what the person set
   */
  now(): T {
    if (this.#state.source === 'world') this.#see()
    return this.#state.reading as T
  }

  #see(): void {
    this.#at = this.#wires.now()
    const { reading, beam = null } = this.#look()
    this.show({ reading, beam })
  }

  get state(): DeviceState {
    if (this.#state.source === 'world' && this.#wires.now() - this.#at >= LOOK_EVERY) this.#see()
    return this.#state
  }

  show(change: DeviceState): void {
    if (Object.entries(change).some(([key, value]) => JSON.stringify(this.#state[key]) !== JSON.stringify(value)))
      this.#state = { ...this.#state, ...change }
  }

  set({ source, reading }: DeviceState): void {
    const wanted = this.#allowed(reading)
    if (source === 'hand') this.show({ source, beam: null, ...(wanted === null ? {} : { reading: wanted }) })
    else if (source === 'world') {
      this.show({ source })
      this.#at = -Infinity
    }
  }
}

const distance = (most: number) => (value: unknown) =>
  value === null ? null : number(value) ? between(value, 0, most) : null

/**
 * So long after its end a program still gets to know a pulse, in simulated milliseconds: it may have come to measure it only
 * then, because the computer was busy.
 */
const LATE = 500

/** Of an ultrasonic sensor: from the trigger to the echo's start, a millimetre there and back, and an echo that never came. */
const SONAR = { wait: 0.45, perMm: 2 / 343, least: 20, most: 4000, none: 38, width: 15, slant: 40 }

/**
 * An HC-SR04: a short pulse on TRIG, and ECHO is high as long as the sound was on its way. Soft things and surfaces that
 * throw the sound somewhere else give no echo.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @param isPowered - whether it gets its supply
 * @returns the device; the reading is millimetres, null for nothing in reach
 */
export function makeSonar(spec: DeviceSpec, wires: Wires, isPowered: boolean): Device {
  const [trigger, echo] = [gpioOf(spec.pins.TRIG), gpioOf(spec.pins.ECHO)]
  const reading = new Reading<number | null>(
    wires,
    null,
    () => {
      const senses = wires.senses()
      const eye = senses?.eyeOf(spec.id)
      if (!senses || !eye) return { reading: null }
      const hit = senses.nearest(eye, SONAR.width, ({ material }, slant) => !material.isSoft && slant <= SONAR.slant)
      const isNear = hit !== null && hit.away <= SONAR.most
      return isNear
        ? { reading: Math.round(Math.max(SONAR.least, hit.away)), beam: [eye.at, hit.at] }
        : { reading: null }
    },
    distance(SONAR.most),
    { why: isPowered ? null : 'power' },
  )
  let isHigh = false
  let pulse: { from: number; until: number } | null = null
  let isTaken = false
  /** How many of the pulse's two edges the board knows of. */
  let edges = 2
  return {
    get state() {
      return reading.state
    },
    set: (change) => {
      if (change.reading === null) reading.set({ ...change, reading: SONAR.most })
      else reading.set(change)
    },
    driven: (gpio, drive) => {
      if (gpio !== trigger) return
      const wasHigh = isHigh
      isHigh = (drive?.duty ?? 0) > 0.5
      // it starts when the trigger ends, and does not listen to another one before the echo is over
      const now = wires.now()
      if (!isPowered || isHigh || !wasHigh || (pulse && now < pulse.until)) return
      const away = reading.now()
      const from = now + SONAR.wait
      pulse = { from, until: from + (away === null ? SONAR.none : away * SONAR.perMm) }
      isTaken = false
      edges = 0
    },
    takePulse: (gpio) => {
      if (gpio !== echo || isTaken || !pulse || pulse.until < wires.now() - LATE) return null
      isTaken = true
      return pulse
    },
    puts: (gpio) => {
      if (gpio !== echo || !isPowered) return null
      const now = wires.now()
      return pulse && now >= pulse.from && now < pulse.until ? (wires.volts(spec.pins['V+'] ?? null) ?? 3.3) : 0
    },
    due: () => (pulse && edges < 2 ? [pulse.from, pulse.until][edges] : Infinity),
    takeEdge: () => {
      edges++
      return { gpio: echo ?? -1, level: edges === 1 ? 1 : 0 }
    },
  }
}

/**
 * What a VL53L0X measures: its cone, its farthest on white, and what it says when nothing comes back. Of a surface that its
 * light only grazes next to nothing comes back.
 */
const LASER = { width: 6, most: 2000, none: 8190, slant: 75 }

/**
 * A VL53L0X laser distance sensor, as far as its drivers ask: registers that say "ready", and the distance. It looks through
 * glass, and dark things only show when they are near.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @param isPowered - whether it gets its supply
 * @returns the device; the reading is millimetres, null for nothing in reach
 */
export function makeLaser(spec: DeviceSpec, wires: Wires, isPowered: boolean): Device {
  const reading = new Reading<number | null>(
    wires,
    null,
    () => {
      const senses = wires.senses()
      const eye = senses?.eyeOf(spec.id)
      if (!senses || !eye) return { reading: null }
      const reach = ({ color, away }: { color: string; away: number }) =>
        away <= LASER.most * (0.25 + 0.75 * infraredOf(color))
      const hit = senses.nearest(eye, LASER.width, (_, slant) => slant <= LASER.slant, true)
      return hit && reach(hit) ? { reading: Math.round(hit.away), beam: [eye.at, hit.at] } : { reading: null }
    },
    distance(LASER.most),
    { why: isPowered ? null : 'power' },
  )
  // registers in pages; 0xFF chooses the page
  const pages = new Map<number, Uint8Array>()
  let page = 0
  let at = 0
  const here = (): Uint8Array => {
    const known = pages.get(page)
    if (known) return known
    const memory = new Uint8Array(256)
    pages.set(page, memory)
    return memory
  }
  const read = (register: number): number => {
    const [high, low] = [0x1e, 0x1f]
    if (page === 0) {
      if (register === 0xc0) return 0xee
      if (register === 0xc1) return 0xaa
      if (register === 0xc2) return 0x10
      // a measurement is done as soon as it is asked for
      if (register === 0x13) return 0x07
      if (register === 0x00) return here()[0] & 0xfe
      if (register === high || register === low) {
        const away = reading.now() ?? LASER.none
        return register === high ? away >> 8 : away & 255
      }
    }
    // the sensor's own memory answers at once
    if (register === 0x83) return here()[register] || 1
    return here()[register]
  }
  const [scl, sda] = [gpioOf(spec.pins.SCL), gpioOf(spec.pins.SDA)]
  const isThere = scl !== null && sda !== null && isPowered
  return {
    get state() {
      return reading.state
    },
    set: (change) => {
      reading.set(change)
    },
    ...(isThere
      ? {
          i2c: {
            scl,
            sda,
            address: number(spec.settings.address) ? spec.settings.address : 0x29,
            write: (bytes: Uint8Array) => {
              if (bytes.length === 0) return
              at = bytes[0]
              for (const byte of bytes.subarray(1)) {
                if (at === 0xff) page = byte
                else here()[at] = byte
                at = (at + 1) & 255
              }
            },
            read: (count: number) => Uint8Array.from({ length: count }, (_, i) => read((at + i) & 255)),
          },
        }
      : {}),
  }
}

/** A TCRT5000: how far it sees at all, where it sees best, and the share of light at which D0 switches. */
const LINE = { most: 25, best: [1, 6], switches: 0.35 }

/**
 * A TCRT5000 line sensor: infrared light that comes back from the floor. AO falls as more comes back, DO is low over a light
 * floor.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @param isPowered - whether it gets its supply
 * @returns the device; the reading is the share of the light that comes back
 */
export function makeLineSensor(spec: DeviceSpec, wires: Wires, isPowered: boolean): Device {
  const reading = new Reading<number>(
    wires,
    0,
    () => {
      const senses = wires.senses()
      const eye = senses?.eyeOf(spec.id)
      const hit = eye && senses?.nearest(eye, 0)
      if (!hit || hit.away > LINE.most) return { reading: 0 }
      const [first, last] = LINE.best
      const share = hit.away < first ? hit.away / first : between((LINE.most - hit.away) / (LINE.most - last), 0, 1)
      return { reading: Math.round(infraredOf(hit.color) * share * 100) / 100, beam: [eye.at, hit.at] }
    },
    (value) => (number(value) ? between(value, 0, 1) : null),
    { why: isPowered ? null : 'power' },
  )
  return {
    get state() {
      return reading.state
    },
    set: (change) => {
      reading.set(change)
    },
    puts: (gpio) => {
      const supply = isPowered ? wires.volts(spec.pins['V+'] ?? null) : null
      if (supply === null) return null
      if (gpio === gpioOf(spec.pins.AO)) return supply * (0.95 - 0.9 * reading.now())
      return gpio === gpioOf(spec.pins.DO) ? (reading.now() > LINE.switches ? 0 : supply) : null
    },
  }
}

/** A GL5528: its resistance at 10 lux, how that falls with the light, and the resistor of the module, in ohms. */
const LDR = { at10: 14000, gamma: 0.7, other: 10000, most: 1e6 }

/**
 * A photoresistor module (KY-018): a resistor to the supply, the photoresistor to ground, S between them: the voltage falls
 * when it gets lighter.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @param isPowered - whether it gets its supply
 * @returns the device; the reading is lux
 */
export function makeLightSensor(spec: DeviceSpec, wires: Wires, isPowered: boolean): Device {
  const reading = new Reading<number>(
    wires,
    ROOM,
    () => {
      const senses = wires.senses()
      const eye = senses?.eyeOf(spec.id)
      return { reading: senses && eye ? Math.round(brightnessOf(senses.lightAt(eye.at, eye.way, eye.item))) : ROOM }
    },
    (value) => (number(value) ? between(value, 0, 10000) : null),
    { why: isPowered ? null : 'power' },
  )
  return {
    get state() {
      return reading.state
    },
    set: (change) => {
      reading.set(change)
    },
    puts: (gpio) => {
      if (gpio !== gpioOf(spec.pins.S) || !isPowered) return null
      const [plus, minus] = [wires.volts(spec.pins['V+'] ?? null), wires.volts(spec.pins.GND ?? null)]
      if (plus === null || minus === null) return null
      const ohms = Math.min(LDR.most, LDR.at10 * (Math.max(0.01, reading.now()) / 10) ** -LDR.gamma)
      return minus + ((plus - minus) * ohms) / (ohms + LDR.other)
    },
  }
}

/** What a colour sensor sees: the light on a surface in front of it that is thrown back, in lux. */
interface Colour {
  color: string
  lux: [number, number, number]
}
/** What comes back of its own white LED, in candelas, how far it sees, and counts for a lux, a cycle of 2.4 ms and the gain 1. */
const COLOUR = { led: 0.06, most: 100, counts: 0.039, nearest: 5 }
const GAINS = [1, 4, 16, 60]
/** What red, green and blue light of the same strength count for in the red, green and blue channel (its data sheet). */
const SEES = [
  [0.98, 0.13, 0.05],
  [0.07, 0.63, 0.19],
  [0.15, 0.24, 0.56],
]

/**
 * A TCS34725 colour sensor with its white LED: what the surface in front of it throws back of the light that falls on it.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @param isPowered - whether it gets its supply
 * @returns the device; the reading is the colour that is there, null when nothing is near
 */
export function makeColourSensor(spec: DeviceSpec, wires: Wires, isPowered: boolean): Device {
  // its LED is on unless the LED pin is held low
  const isLit = () => (wires.volts(spec.pins.LED ?? null) ?? 3.3) > 1.6
  const lights = (color: string, light: number[], away: number): Colour['lux'] => {
    const own = isLit() ? COLOUR.led / (Math.max(COLOUR.nearest, away) / 1000) ** 2 : 0
    // the sensor itself keeps the light of the room off what is close to it
    const open = away / (away + 15)
    return reflected(color).map((share, i) => share * (own + light[i] * open)) as Colour['lux']
  }
  let lux: Colour['lux'] = [0, 0, 0]
  const reading = new Reading<string | null>(
    wires,
    null,
    () => {
      const senses = wires.senses()
      const eye = senses?.eyeOf(spec.id)
      const hit = eye && senses?.nearest(eye, 0)
      if (!hit || hit.away > COLOUR.most) {
        lux = [0, 0, 0]
        return { reading: null }
      }
      lux = lights(hit.color, senses?.lightAt(hit.at, hit.normal, hit.item) ?? [ROOM, ROOM, ROOM], hit.away)
      return { reading: hit.color, beam: [eye.at, hit.at] }
    },
    (value) => (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : null),
    { why: isPowered ? null : 'power' },
  )
  const memory = new Uint8Array(32)
  memory[0x01] = 0xff
  let at = 0
  const measure = () => {
    const color = reading.now()
    if (reading.state.source === 'hand') lux = color === null ? [0, 0, 0] : lights(color, [ROOM, ROOM, ROOM], 10)
    const cycles = 256 - memory[0x01]
    const full = Math.min(65535, cycles * 1024)
    const isOn = (memory[0x00] & 3) === 3
    const gain = isOn ? COLOUR.counts * cycles * GAINS[memory[0x0f] & 3] : 0
    const each = SEES.map((channel) => channel.reduce((sum, share, i) => sum + share * lux[i], 0) * gain)
    const counts = [each[0] + each[1] + each[2], ...each].map((n) => Math.min(full, Math.round(n)))
    counts.forEach((n, i) => {
      memory[0x14 + i * 2] = n & 255
      memory[0x15 + i * 2] = n >> 8
    })
    memory[0x12] = 0x44
    memory[0x13] = isOn ? 1 : 0
  }
  const [scl, sda] = [gpioOf(spec.pins.SCL), gpioOf(spec.pins.SDA)]
  const isThere = scl !== null && sda !== null && isPowered
  return {
    get state() {
      return reading.state
    },
    set: (change) => {
      reading.set(change)
    },
    ...(isThere
      ? {
          i2c: {
            scl,
            sda,
            address: number(spec.settings.address) ? spec.settings.address : 0x29,
            write: (bytes: Uint8Array) => {
              // the command bit, then the register; 0x60 in it clears the interrupt
              if (!(bytes[0] & 0x80) || (bytes[0] & 0x60) === 0x60) return
              at = bytes[0] & 0x1f
              bytes.subarray(1).forEach((byte, i) => {
                if (at + i < 0x12) memory[at + i] = byte
              })
            },
            read: (count: number) => {
              measure()
              return Uint8Array.from({ length: count }, (_, i) => memory[(at + i) & 31])
            },
          },
        }
      : {}),
  }
}

/** An HC-SR501: how far and how wide it sees, the slowest it notices (mm/s), and how long OUT stays high. */
const MOTION = { most: 5000, width: 55, least: 30, held: 3000 }

/**
 * A motion sensor: OUT is high for three seconds after something moved in front of it. Here everything that moves is warm.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @param isPowered - whether it gets its supply
 * @returns the device; the reading is whether OUT is high
 */
export function makeMotionSensor(spec: DeviceSpec, wires: Wires, isPowered: boolean): Device {
  let until = -Infinity
  const reading = new Reading<boolean>(
    wires,
    false,
    () => {
      const now = wires.now()
      if (wires.senses()?.sees(spec.id, MOTION.most, MOTION.width, MOTION.least)) until = now + MOTION.held
      return { reading: now < until }
    },
    (value) => (typeof value === 'boolean' ? value : null),
    { why: isPowered ? null : 'power' },
  )
  return {
    get state() {
      return reading.state
    },
    set: (change) => {
      reading.set(change)
    },
    puts: (gpio) => (gpio === gpioOf(spec.pins.OUT) && isPowered ? (reading.now() ? 3.3 : 0) : null),
    due: () => (until > wires.now() ? until : Infinity),
    moved: () => {
      if (reading.state.source === 'world') reading.now()
    },
  }
}

/**
 * Something that joins two wires while a magnet is near: a reed switch, or a Hall sensor's output to ground.
 * @param spec - its settings and connections; `strength` is how strong the magnetism must be, as in `magnetismAt`
 * @param wires - the pins
 * @param isPowered - whether it gets its supply; a reed switch needs none
 * @returns the device; the reading is whether a magnet is near
 */
export function makeMagnetSwitch(spec: DeviceSpec, wires: Wires, isPowered: boolean): Device {
  const least = number(spec.settings.strength) ? spec.settings.strength : 0.1
  const reading = new Reading<boolean>(
    wires,
    false,
    () => ({ reading: (wires.senses()?.magnetismAt(spec.id) ?? 0) >= least }),
    (value) => (typeof value === 'boolean' ? value : null),
    { why: isPowered ? null : 'power' },
  )
  return {
    get state() {
      return reading.state
    },
    set: (change) => {
      reading.set(change)
    },
    puts: (gpio) => {
      if (!isPowered || !reading.now()) return null
      return wires.volts((gpioOf(spec.pins.A) === gpio ? spec.pins.B : spec.pins.A) ?? null)
    },
  }
}
