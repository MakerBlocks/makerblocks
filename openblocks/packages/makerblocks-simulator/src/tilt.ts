import { registerBus } from './chip'
import type { Device, Wires } from './devices'
import { Reading } from './sensors'
import type { DeviceSpec, DeviceState } from './types'
import type { Vector } from './vectors'

/** How a shake goes: its length in milliseconds, how often to and fro a second, and how strong in g. */
const SHAKE = { over: 600, often: 7, strong: 2.2 }

/** The chips: their address, the register that says what they are, and where the readings begin. 4 g is the most they measure. */
const CHIPS = {
  qmi8658: { address: 0x6b, id: 0x05, data: 0x35, bits: 16 },
  bma423: { address: 0x19, id: 0x13, data: 0x12, bits: 12 },
}

const radians = (degrees: number): number => (degrees * Math.PI) / 180
const degrees = (radians: number): number => Math.round((radians * 1800) / Math.PI) / 10

// what the person sets by hand: how far it is tilted to the right and to the front (its top edge down), in degrees
const tiltOf = (value: unknown): [number, number] | null =>
  Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === 'number' && Math.abs(n) <= 180)
    ? (value as [number, number])
    : null

/** How the person or the world moves a board, and what a sensor on it feels of it. */
class Motion {
  readonly #wires: Wires
  readonly #reading: Reading<[number, number]>
  #shaken = -Infinity

  /**
   * @param spec - the sensor
   * @param wires - the clock, and how the board lies
   */
  constructor(spec: DeviceSpec, wires: Wires) {
    this.#wires = wires
    this.#reading = new Reading<[number, number]>(
      wires,
      [0, 0],
      () => {
        const up = wires.upOf(spec.id)
        return { reading: [degrees(Math.asin(Math.min(1, Math.max(-1, -up[0])))), degrees(Math.atan2(up[2], up[1]))] }
      },
      tiltOf,
      { isShaking: false },
    )
  }

  #isShaking(at: number): boolean {
    return at >= this.#shaken && at - this.#shaken < SHAKE.over
  }

  /** @returns the tilt to the right and to the front in degrees, and `isShaking`, whether the person shakes it */
  get state(): DeviceState {
    const isShaking = this.#isShaking(this.#wires.now())
    if (this.#reading.state.isShaking !== isShaking) this.#reading.show({ isShaking })
    return this.#reading.state
  }

  /** @param change - a reading by hand, or `shake` */
  set(change: DeviceState): void {
    if (change.shake === true) this.#shaken = this.#wires.now()
    else this.#reading.set(change)
  }

  /**
   * What it feels in g: x is +1 with the right edge down, y with the top edge down, z lying on its back. It does not feel how the board
   * speeds up in the world.
   * @param at - when: how it lies is that of now
   * @returns x, y and z
   */
  felt(at = this.#wires.now()): Vector {
    const [right, front] = this.#reading.now().map(radians)
    const swing = this.#isShaking(at)
      ? SHAKE.strong * Math.sin((2 * Math.PI * SHAKE.often * (at - this.#shaken)) / 1000)
      : 0
    return [Math.sin(right) + swing, Math.cos(right) * Math.sin(front), Math.cos(right) * Math.cos(front)]
  }
}

/**
 * An acceleration sensor on a board: at rest it feels the pull of the earth.
 * @param spec - its settings and connections (SCL, SDA): its `chip`, `qmi8658` or `bma423`, and `axes`, which of the chip's axes (1 to
 * 3, negative when it points the other way) are the board's, as `Motion` counts them
 * @param wires - the clock, and how the board lies
 * @returns the device; its state is that of `Motion`
 */
export function makeTilt(spec: DeviceSpec, wires: Wires): Device {
  const chip = CHIPS[spec.settings.chip as keyof typeof CHIPS]
  const axes = spec.settings.axes as number[]
  const motion = new Motion(spec, wires)
  let bytes = new Uint8Array(6)
  const measure = () => {
    const board = motion.felt()
    bytes = new Uint8Array(6)
    axes.forEach((axis, i) => {
      const g = Math.max(-4, Math.min(3.999, board[i] * Math.sign(axis)))
      const value = Math.round(g * 8192) & (0xffff << (16 - chip.bits))
      bytes.set([value & 255, (value >> 8) & 255], (Math.abs(axis) - 1) * 2)
    })
  }
  const own: Record<number, number> = {}
  return {
    get state() {
      return motion.state
    },
    set: (change) => {
      motion.set(change)
    },
    i2c: registerBus(spec, chip.address, {
      read: (register) => {
        if (register === 0) return chip.id
        // all three axes are of the same moment
        if (register === chip.data) measure()
        const i = register - chip.data
        return i >= 0 && i < 6 ? bytes[i] : (own[register] ?? 0)
      },
      write: (register, value) => {
        own[register] = value
      },
    }),
  }
}

/** The gestures of a micro:bit, by the numbers its `microbit.py` has for them. */
const GESTURE = { none: 0, up: 1, down: 2, left: 3, right: 4, faceUp: 5, faceDown: 6, freefall: 7, shake: 11 }
/** The knocks, in g, with their numbers. */
const KNOCKS = [
  [2, 12],
  [3, 8],
  [6, 9],
  [8, 10],
]
/**
 * How the micro:bit's runtime tells them (codal-core, Accelerometer.cpp; Copyright (c) 2017 Lancaster University, MIT License): milliseconds between two samples, the tolerances
 * in thousandths of g, and in samples how long something lasts to count.
 */
const TELLS = { every: 20, tilt: 200, fall: 400, shake: 400, damping: 5, crossings: 4, fade: 10, again: 30 }

/** Tells gestures from one sample after the other, as the micro:bit's runtime does. */
class MicrobitGestures {
  current = GESTURE.none
  /** What was made since the last look, the knocks too. */
  made: number[] = []
  #last = GESTURE.none
  #next = GESTURE.none
  #lasted = 0
  readonly #side = [false, false, false]
  #crossed = 0
  #timer = 0
  #isShaken = false
  #calm = 0
  readonly #knocked = new Set<number>()

  /** @param sample - x, y and z in thousandths of g, as the micro:bit counts them */
  add(sample: Vector): void {
    const force = Math.hypot(...sample)
    for (const [g, number] of KNOCKS) {
      if (force <= g * 1024 || this.#knocked.has(number)) continue
      this.#knocked.add(number)
      this.made.push(number)
    }
    if (force > KNOCKS[0][0] * 1024) this.#calm = 0
    if (this.#calm < TELLS.damping) this.#calm++
    else this.#knocked.clear()

    const now = this.#postureOf(sample, force)
    if (now === GESTURE.shake) {
      this.#tell(now)
      return
    }
    if (now === this.#next) this.#lasted = Math.min(TELLS.damping, this.#lasted + 1)
    else [this.#next, this.#lasted] = [now, 0]
    if (this.#next !== this.#last && this.#lasted >= TELLS.damping) this.#tell(this.#next)
  }

  #tell(gesture: number): void {
    this.#last = this.current = gesture
    if (gesture !== GESTURE.none) this.made.push(gesture)
  }

  #postureOf(sample: Vector, force: number): number {
    // a shake is a push to one side, then to the other, several times
    const turned = sample.map((n, i) => (this.#side[i] ? n < -TELLS.shake : n > TELLS.shake))
    turned.forEach((isTurned, i) => {
      if (isTurned) this.#side[i] = !this.#side[i]
    })
    if (turned.includes(true) && this.#crossed < TELLS.crossings) {
      this.#crossed++
      if (this.#crossed === 1) this.#timer = 0
      if (this.#crossed === TELLS.crossings) {
        this.#isShaken = true
        this.#timer = 0
        return GESTURE.shake
      }
    }
    if (this.#crossed > 0) {
      this.#timer++
      if (this.#isShaken && this.#timer >= TELLS.again) {
        this.#isShaken = false
        this.#timer = this.#crossed = 0
      } else if (!this.#isShaken && this.#timer >= TELLS.fade) {
        this.#timer = 0
        this.#crossed--
      }
    }
    if (force < TELLS.fall) return GESTURE.freefall
    const edge = 1000 - TELLS.tilt
    const [x, y, z] = sample
    if (x < -edge) return GESTURE.left
    if (x > edge) return GESTURE.right
    if (y < -edge) return GESTURE.down
    if (y > edge) return GESTURE.up
    if (z < -edge) return GESTURE.faceUp
    return z > edge ? GESTURE.faceDown : GESTURE.none
  }
}

/**
 * The acceleration sensor of a micro:bit, which its Python modules ask by name.
 * @param spec - its settings
 * @param wires - the clock, and how the board lies
 * @returns the device; its state is that of `Motion`
 */
export function makeMicrobitMotion(spec: DeviceSpec, wires: Wires): Device {
  const motion = new Motion(spec, wires)
  const gestures = new MicrobitGestures()
  let sampled = 0
  // x to the right, y to the bottom edge, z out of its back; 1024 is 1 g
  const sampleAt = (at?: number): Vector => {
    const [x, y, z] = motion.felt(at)
    return [x, -y, -z].map((n) => Math.round(Math.max(-8, Math.min(7.999, n)) * 1024)) as Vector
  }
  // the samples since the last time, before anything about the board changes
  const catchUp = () => {
    const now = wires.now()
    sampled = Math.max(sampled, now - 2000)
    for (; sampled + TELLS.every <= now; sampled += TELLS.every) gestures.add(sampleAt(sampled + TELLS.every))
  }
  return {
    get state() {
      catchUp()
      return motion.state
    },
    set: (change) => {
      catchUp()
      motion.set(change)
    },
    moved: catchUp,
    answers: {
      acceleration: () => sampleAt().join(' '),
      gestures: () => {
        catchUp()
        const { made, current } = gestures
        gestures.made = []
        return [current, ...made].join(' ')
      },
    },
  }
}
