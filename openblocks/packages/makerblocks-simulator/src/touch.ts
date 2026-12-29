import { gpioOf, registerBus } from './chip'
import type { Device, Wires } from './devices'
import type { DeviceSpec, DeviceState } from './types'

/** Milliseconds between two readings of a touched screen, and how long the interrupt line is low for one. */
const EVERY = 10
const PULSE = 1

/** The gestures of a CST816, by the numbers of its register 0x01. */
const UP = 1
const DOWN = 2
const LEFT = 3
const RIGHT = 4
const TAP = 5
const DOUBLE = 0x0b
const LONG = 0x0c
/** How far a finger goes for a swipe, in pixels; the longest tap; from one to the next; a long press; in milliseconds. */
const GESTURE = { swipe: 40, tap: 500, double: 350, long: 800 }

type Point = [number, number]

const isPoint = (value: unknown): value is Point =>
  Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === 'number' && Number.isFinite(n))

/** What a chip that knows gestures makes of a finger's way. */
class Gestures {
  #start: { t: number; at: Point } | null = null
  #last: Point = [0, 0]
  #tapped = -Infinity
  #made = 0

  /**
   * @param at - where the finger is, in pixels; null when it left
   * @param now - the simulated time
   */
  move(at: Point | null, now: number): void {
    if (at) {
      if (!this.#start) {
        this.#start = { t: now, at }
        this.#made = 0
      }
      this.#last = at
      return
    }
    if (!this.#start) return
    const isTap = now - this.#start.t < GESTURE.tap
    this.#made = this.#swipe() || this.now(now)
    if (this.#made === 0 && isTap) {
      const isDouble = now - this.#tapped < GESTURE.double
      this.#made = isDouble ? DOUBLE : TAP
      this.#tapped = isDouble ? -Infinity : now
    }
    this.#start = null
  }

  #swipe(): number {
    if (!this.#start) return 0
    const [x, y] = this.#last.map((n, i) => n - (this.#start?.at[i] ?? 0))
    if (Math.max(Math.abs(x), Math.abs(y)) < GESTURE.swipe) return 0
    if (Math.abs(x) > Math.abs(y)) return x > 0 ? RIGHT : LEFT
    return y > 0 ? DOWN : UP
  }

  /**
   * @param now - the simulated time
   * @returns the last gesture, or a long press that still goes on; 0 for none
   */
  now(now: number): number {
    if (this.#start && now - this.#start.t >= GESTURE.long && this.#swipe() === 0) return LONG
    return this.#made
  }
}

/** The registers of a GT9271, which have two bytes to their number: its name, its size, its state, and the fingers behind that. */
const GOODIX = { address: 0x5d, name: 0x8140, size: 0x8048, status: 0x814e, points: 0x814f }
/** The bit of its state for a new reading, the most fingers it can tell, and how large one is to it. */
const GOODIX_NEW = 0x80
const MOST_FINGERS = 10
const FINGER = 40

/**
 * The large touch chip of a tablet, a GT9271. It makes a reading every 10 ms while the screen is touched and one more when the finger
 * leaves, and waits with the next until the program says that it has this one.
 * @param spec - its settings (`width`, `height`) and connections (SCL, SDA, V+, GND)
 * @param wires - the pins
 * @returns the device, with the state of the other touch panels
 */
function makeTabletTouch(spec: DeviceSpec, wires: Wires): Device {
  const size = [Number(spec.settings.width), Number(spec.settings.height)]
  let state: DeviceState = { touch: null }
  let next = 0
  let readAt = -Infinity
  /** The reading that is there to be fetched: where the finger is, or that there is none. */
  let reading: { finger: Point | null } | null = null
  let hasLeft = false
  const look = () => {
    if (reading || wires.now() - readAt < EVERY) return
    if (isPoint(state.touch))
      reading = { finger: state.touch.map((n, i) => Math.min(size[i] - 1, Math.floor(n * size[i]))) as Point }
    else if (hasLeft) reading = { finger: null }
    hasLeft = false
  }
  const pair = (value: number, isHigh: boolean) => (isHigh ? value >> 8 : value & 255)
  const byteAt = (register: number): number => {
    if (register >= GOODIX.name && register < GOODIX.name + 4) return '9271'.charCodeAt(register - GOODIX.name)
    const place = register - GOODIX.size
    if (place >= 0 && place < 4) return pair(size[place >> 1], Boolean(place & 1))
    if (place === 4) return MOST_FINGERS
    if (register === GOODIX.status) {
      look()
      return reading ? GOODIX_NEW | (reading.finger ? 1 : 0) : 0
    }
    const field = register - GOODIX.points - 1
    if (!reading?.finger || field < 0 || field >= 6) return 0
    return pair([...reading.finger, FINGER][field >> 1], Boolean(field & 1))
  }
  return {
    get state() {
      return state
    },
    set: ({ touch }) => {
      if (isPoint(touch)) state = { touch: touch.map((n) => Math.min(1, Math.max(0, n))) }
      else if (touch === null && state.touch) {
        state = { touch: null }
        hasLeft = true
      }
    },
    i2c: {
      address: GOODIX.address,
      isOn: () => wires.isPowered(),
      write: (bytes) => {
        if (bytes.length < 2) return
        next = (bytes[0] << 8) | bytes[1]
        if (next !== GOODIX.status || bytes.length < 3 || bytes[2] !== 0) return
        reading = null
        readAt = wires.now()
      },
      read: (count) => Uint8Array.from({ length: count }, () => byteAt(next++)),
    },
  }
}

/**
 * The touch panel over a screen. Its interrupt line goes low for a moment at every reading while the screen is touched, and once
 * more when the finger leaves.
 * @param spec - its settings and connections (SCL, SDA, INT): its `chip`, `cst816` or `ft6336` (a `gt9271` is another kind), the `width` and `height` it counts,
 * and whether it is `mirrored`: counts from the bottom right
 * @param wires - the pins
 * @returns the device; `touch` in its state is where the finger is, from 0 to 1 to the right and down, null without one
 */
export function makeTouch(spec: DeviceSpec, wires: Wires): Device {
  if (spec.settings.chip === 'gt9271') return makeTabletTouch(spec, wires)
  const size = [Number(spec.settings.width), Number(spec.settings.height)]
  const interrupt = gpioOf(spec.pins.INT)
  const gestures = new Gestures()
  let state: DeviceState = { touch: null }
  let pixel: Point = [0, 0]
  let hasBegun = false
  let line: 0 | 1 = 1
  let edge: { at: number; level: 0 | 1 } | null = null

  // the bytes from the number of fingers on, the same on both chips
  const reading = (register: number): number => {
    const isTouched = state.touch !== null
    if (register === 2) return isTouched ? 1 : 0
    const place = pixel[register < 5 ? 0 : 1]
    // what happens to the finger: 0 it came, 1 it left, 2 it is there
    const event = isTouched ? (hasBegun ? 2 : 0) : 1
    if (register === 4) hasBegun = isTouched
    return register & 1 ? (register === 3 ? event << 6 : 0) | (place >> 8) : place & 255
  }
  const own: Record<number, number> = {}
  const isCst = spec.settings.chip !== 'ft6336'
  const identity = isCst ? { at: 0xa7, is: 0xb7 } : { at: 0xa3, is: 0x64 }
  return {
    get state() {
      return state
    },
    set: ({ touch }) => {
      const now = wires.now()
      if (isPoint(touch)) {
        const place = touch.map((n) => Math.min(1, Math.max(0, n))) as Point
        if (!state.touch) hasBegun = false
        state = { touch: place }
        const seen = place.map((n, i) => Math.min(size[i] - 1, Math.floor(n * size[i]))) as Point
        gestures.move(seen, now)
        pixel = spec.settings.mirrored === true ? (seen.map((n, i) => size[i] - n) as Point) : seen
      } else if (touch === null && state.touch) {
        state = { touch: null }
        gestures.move(null, now)
      } else return
      edge ??= { at: now, level: 0 }
    },
    volts: (pin) => (pin === 'INT' ? line * 3.3 : null),
    due: () => edge?.at ?? Infinity,
    takeEdge: () => {
      const { at, level } = edge ?? { at: wires.now(), level: line }
      line = level
      // one that nobody waited for is not made up for
      const from = Math.max(at, wires.now() - EVERY)
      if (level === 0) edge = { at: from + PULSE, level: 1 }
      else edge = state.touch ? { at: from + EVERY - PULSE, level: 0 } : null
      return { gpio: interrupt ?? -1, level }
    },
    i2c: registerBus(spec, isCst ? 0x15 : 0x38, {
      read: (register) => {
        if (register === 1 && isCst) return gestures.now(wires.now())
        if (register >= 2 && register <= 6) return reading(register)
        return register === identity.at ? identity.is : (own[register] ?? 0)
      },
      write: (register, value) => {
        own[register] = value
      },
    }),
  }
}
