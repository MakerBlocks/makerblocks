import type { Device, Wires } from './devices'
import type { Link } from './electric'
import type { DeviceSpec, DeviceState } from './types'

const share = (value: unknown, otherwise: number): number =>
  typeof value === 'number' ? Math.min(1, Math.max(0, value)) : otherwise

/** The way through a contact, the resistor that pulls an output up, and an output that a chip drives, in ohms. */
const CONTACT = 50
const PULL_UP = 10000
const DRIVEN = 200

/**
 * A joystick: two potentiometers and a button under the stick.
 * @returns the device (V+, GND, VRX, VRY, SW); `x` and `y` in its state are 0.5 in the middle, 0 to the left and to the back
 */
export function makeStick(): Device {
  let state = { x: 0.5, y: 0.5, pressed: false }
  const divider = (pin: string, at: number): Link[] => [
    { a: 'GND', b: pin, ohms: PULL_UP * at },
    { a: pin, b: 'V+', ohms: PULL_UP * (1 - at) },
  ]
  return {
    get state() {
      return state
    },
    set: ({ x, y, pressed }) => {
      state = {
        x: share(x, state.x),
        y: share(y, state.y),
        pressed: typeof pressed === 'boolean' ? pressed : state.pressed,
      }
    },
    links: () => [
      ...divider('VRX', state.x),
      ...divider('VRY', state.y),
      ...(state.pressed ? [{ a: 'SW', b: 'GND', ohms: CONTACT }] : []),
    ],
  }
}

/** How long each of the four parts of a click takes, in milliseconds. */
const QUARTER = 1.5

/**
 * A rotary encoder on a board with pull-ups. Each click closes both contacts to ground and opens them again; which one comes first
 * is the direction: CLK for clockwise.
 * @param _spec - its connections (V+, GND, CLK, DT, SW)
 * @param wires - the time
 * @returns the device; `steps` in its state counts its clicks, clockwise up
 */
export function makeEncoder(_spec: DeviceSpec, wires: Wires): Device {
  let state = { steps: 0, pressed: false }
  /** Where its contacts are, in quarters of a click, and since when. */
  let [quarter, since] = [0, 0]
  const advance = () => {
    const now = wires.now()
    while (quarter !== state.steps * 4 && since + QUARTER <= now) {
      quarter += Math.sign(state.steps * 4 - quarter)
      since += QUARTER
    }
  }
  const contact = (pin: string, isClosed: boolean): Link =>
    isClosed ? { a: pin, b: 'GND', ohms: CONTACT } : { a: pin, b: 'V+', ohms: PULL_UP }
  return {
    get state() {
      return state
    },
    set: ({ steps, pressed }) => {
      advance()
      if (quarter === state.steps * 4) since = wires.now()
      state = {
        steps: typeof steps === 'number' ? Math.round(steps) : state.steps,
        pressed: typeof pressed === 'boolean' ? pressed : state.pressed,
      }
    },
    isLive: true,
    isExact: true,
    due: () => {
      advance()
      return quarter === state.steps * 4 ? Infinity : since + QUARTER
    },
    links: () => {
      advance()
      const place = ((quarter % 4) + 4) % 4
      return [
        contact('CLK', place === 1 || place === 2),
        contact('DT', place === 2 || place === 3),
        ...(state.pressed ? [{ a: 'SW', b: 'GND', ohms: CONTACT }] : []),
      ]
    },
  }
}

/**
 * Keys in rows and columns: each joins the wire of its row and that of its column while it is held.
 * @param spec - its settings (`rows`: what is on the keys of each row) and connections (R1, R2 … C1, C2 …)
 * @returns the device; `keys` in its state are those that are held
 */
export function makeKeypad(spec: DeviceSpec): Device {
  const rows = spec.settings.rows as string[]
  let keys: Record<string, boolean> = {}
  const device: Device = {
    state: { keys },
    set: (change) => {
      keys = { ...(change.keys as Record<string, boolean>) }
      Object.assign(device, { state: { keys } })
    },
    links: () =>
      rows.flatMap((row, r) =>
        Array.from(row).flatMap((key, c) => (keys[key] ? [{ a: `R${r + 1}`, b: `C${c + 1}`, ohms: CONTACT }] : [])),
      ),
  }
  return device
}

/**
 * A touch pad with a chip that gives a level: high while a finger is on it.
 * @param _spec - its connections (V+, GND, IO)
 * @param wires - the pins
 * @returns the device
 */
export function makeTouchPad(_spec: DeviceSpec, wires: Wires): Device {
  let state: DeviceState = { pressed: false, why: null }
  return {
    get state() {
      const why = wires.isPowered() ? null : 'power'
      if (why !== state.why) state = { ...state, why }
      return state
    },
    set: ({ pressed }) => {
      state = { ...state, pressed: pressed === true }
    },
    links: (at) =>
      (at('V+') ?? 0) - (at('GND') ?? 0) < 1.8 ? [] : [{ a: 'IO', b: state.pressed ? 'V+' : 'GND', ohms: DRIVEN }],
  }
}
