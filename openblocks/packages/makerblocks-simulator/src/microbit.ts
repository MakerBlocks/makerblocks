import type { Device, Wires } from './devices'
import { Glass, type GlassColours } from './glass'
import { measuredBy } from './quantities'
import { Reading } from './sensors'
import type { DeviceSpec, DeviceState } from './types'
import type { Vector } from './vectors'

// What sits on a micro:bit. Its Python modules (python/microbit) ask for it by name, not by a pin (`answers`).

/** The lamps on its black front; they are pale while they are off. */
const LAMPS: GlassColours = { lit: [255, 46, 30], dark: [120, 112, 108], back: [20, 20, 23] }
/** The colour between them as it is in the picture: there the board is seen. */
const CLEAR = ((LAMPS.back[0] >> 3) << 11) | ((LAMPS.back[1] >> 2) << 5) | (LAMPS.back[2] >> 3)
const FIVE = [-2, -1, 0, 1, 2]

/**
 * The 5 x 5 lamps of the display. That they are lit row by row, and what that does to their pins, is not simulated.
 * @param spec - its settings: `glass`, how large it is, `pitch` and `lamp`, the width and height of one
 * @returns the device; `lit` in its state has how bright each lamp is, 0 to 9, from the top left; null while it is off
 */
export function makeLampGrid(spec: DeviceSpec): Device {
  const { glass: size, lamp } = spec.settings as Record<string, [number, number]>
  const pitch = Number(spec.settings.pitch)
  const glass = new Glass(
    size,
    FIVE.flatMap((row) =>
      FIVE.map((column) => {
        const [x, y] = [size[0] / 2 + column * pitch, size[1] / 2 + row * pitch]
        const [w, h] = lamp.map((n) => n / 2)
        return {
          points: [[-w, -h] as const, [w, -h] as const, [w, h] as const, [-w, h] as const].map(
            ([a, b]): [number, number] => [x + a, y + b],
          ),
        }
      }),
    ),
    LAMPS,
  )
  // each step is twice as much light as the one before; the eye sees less of a difference
  const strengths = (lit: number[]) => lit.map((n) => (n === 0 ? 0 : (2 ** (n - 1) / 256) ** (1 / 2.2)))
  const showing = (lit: number[] | null): DeviceState => ({
    on: true,
    width: glass.width,
    height: glass.height,
    light: 1,
    picture: glass.paint(strengths(lit ?? [])),
    clear: CLEAR,
    lit,
  })
  let shown = ''
  let state = showing(null)
  return {
    get state() {
      return state
    },
    answers: {
      lamps: (digits) => {
        const wanted = String(digits)
        if (wanted === shown) return null
        shown = wanted
        state = showing(wanted === '' ? null : Array.from(wanted, Number))
        return null
      },
    },
  }
}

/**
 * A ring at the edge, or the logo: a finger on it is felt.
 * @returns the device
 */
export function makeTouchRing(): Device {
  let state = { pressed: false }
  return {
    get state() {
      return state
    },
    set: ({ pressed }) => {
      state = { pressed: pressed === true }
    },
    isTouched: () => state.pressed,
    // through the person to ground, who touches GND too
    links: () => (state.pressed ? [{ a: 'IO', b: 'GND', ohms: 1e6 }] : []),
  }
}

/** What stands before a text in a packet of MicroPython. */
const TEXT = [1, 0, 1]
/** How much of what was sent stays to be seen, in characters. */
const SHOWN = 2000

const hexOf = (bytes: number[]): string => bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('')

/**
 * The micro:bit's radio; at the other end is a second one, which is the person here.
 * @param _spec - its settings
 * @param wires - the clock
 * @returns the device; `heard` in its state is what the program sent, a line for each packet, `why` is `off` while it is off; `say`
 * in a change is a text for the program
 */
export function makeRadio(_spec: DeviceSpec, wires: Wires): Device {
  let state: DeviceState = { heard: '', why: 'off' }
  let [length, queue] = [32, 3]
  let packets: string[] = []
  const show = (change: DeviceState) => {
    state = { ...state, ...change }
  }
  return {
    get state() {
      return state
    },
    set: ({ say }) => {
      // as on the real one: nobody listens while it is off, and what comes when its queue is full is lost
      if (typeof say !== 'string' || state.why !== null || packets.length >= queue) return
      const bytes = [...TEXT, ...new TextEncoder().encode(say)].slice(0, length)
      packets.push(`:${hexOf(bytes)} ${String(Math.round(wires.now() * 1000))}`)
    },
    answers: {
      'radio-on': (isOn, most, places) => {
        ;[length, queue] = [Number(most), Number(places)]
        if (!isOn) packets = []
        if (isOn !== (state.why === null)) show({ why: isOn ? null : 'off' })
        return null
      },
      'radio-send': (hex) => {
        const bytes = Array.from({ length: String(hex).length / 2 }, (_, i) =>
          parseInt(String(hex).slice(i * 2, i * 2 + 2), 16),
        )
        const isText = TEXT.every((byte, i) => bytes[i] === byte)
        const line = isText ? new TextDecoder().decode(Uint8Array.from(bytes.slice(TEXT.length))) : hexOf(bytes)
        show({ heard: `${String(state.heard)}${line}\n`.slice(-SHOWN) })
        return null
      },
      'radio-take': () => packets.shift() ?? null,
    },
  }
}

/** The earth's field in nanotesla: to the north and down, as in the middle of Europe. */
const FIELD = { north: 20000, down: 44000 }

const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vector, b: Vector): Vector => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]

/**
 * A compass on a board. North is the back of the world's floor.
 * @param spec - its settings
 * @param wires - how the board lies
 * @returns the device; the reading is where the board's top edge points: 0 north, 90 east
 */
export function makeCompass(spec: DeviceSpec, wires: Wires): Device {
  const reading = new Reading<number>(
    wires,
    0,
    () => {
      const [north, up] = [wires.northOf(spec.id), wires.upOf(spec.id)]
      const top: Vector = [0, 0, -1]
      const [to, aside] = [dot(top, north), dot(top, cross(north, up))]
      // straight up or down it points nowhere
      const angle = Math.hypot(to, aside) < 0.01 ? 0 : Math.round((Math.atan2(aside, to) * 180) / Math.PI)
      return { reading: (angle + 360) % 360 }
    },
    (value) => (typeof value === 'number' && Number.isFinite(value) ? ((Math.round(value) % 360) + 360) % 360 : null),
    {},
  )
  return {
    get state() {
      return reading.state
    },
    set: (change) => {
      reading.set(change)
    },
    answers: {
      heading: () => reading.now(),
      'magnetic-field': () => {
        const angle = (reading.now() * Math.PI) / 180
        // by hand it lies flat
        const [north, up]: Vector[] =
          reading.state.source === 'hand'
            ? [
                [-Math.sin(angle), 0, -Math.cos(angle)],
                [0, 1, 0],
              ]
            : [wires.northOf(spec.id), wires.upOf(spec.id)]
        const [x, y, z] = north.map((n, i) => Math.round(n * FIELD.north - up[i] * FIELD.down))
        return `${String(x)} ${String(z)} ${String(y)}`
      },
    },
  }
}

/**
 * The thermometer in the micro:bit's chip. A real one is a few degrees warmer than the air around it.
 * @param spec - what it `measures`
 * @returns the device
 */
export function makeChipThermometer(spec: DeviceSpec): Device {
  const around = measuredBy(spec)
  return {
    get state() {
      return around.state
    },
    set: (change) => {
      around.set(change)
    },
    answers: { temperature: () => Math.round(around.of('temperature')) },
  }
}
