import type { Device, Wires } from './devices'
import type { DeviceSpec, DeviceState } from './types'

/** Of the NEC code: the lengths of its marks and spaces, and how often a held button is repeated, in milliseconds. */
const NEC = { start: [9, 4.5], again: [9, 2.25], mark: 0.5625, zero: 0.5625, one: 1.6875, every: 108 }

/** From a press to the first light, in milliseconds. */
const SOON = 1

/** What a receiver lets through, in Hz. */
const CARRIER = { least: 33000, most: 43000 }

/**
 * Whether light that is switched so often reaches the chip behind an infrared receiver.
 * @param frequency - how often a second, null for steady light
 * @returns true around 38 kHz
 */
export const isCarrier = (frequency: number | null): boolean =>
  frequency !== null && frequency >= CARRIER.least && frequency <= CARRIER.most

const frameOf = (address: number, button: number): number[][] => {
  const bits = [address, ~address, button, ~button].flatMap((byte) =>
    Array.from({ length: 8 }, (_, i) => (byte >> i) & 1),
  )
  return [NEC.start, ...bits.map((bit) => [NEC.mark, bit ? NEC.one : NEC.zero]), [NEC.mark, 0]]
}

/**
 * An infrared receiver (VS1838B): S is low while light at 38 kHz comes in, from a remote control or from an infrared LED of the same
 * circuit.
 * @param spec - its settings (`remote`: the address of the remote control) and connections (V+, GND, S)
 * @param wires - the pins and the time
 * @returns the device; `button` in its state is the code of the button that is held on the remote control
 */
export function makeInfraredReceiver(spec: DeviceSpec, wires: Wires): Device {
  let state: DeviceState = { button: null, why: null }
  /** When the light goes on, off, on …; the first change that is still to come. */
  let edges: number[] = []
  /** When the last frame began. */
  let began = 0
  const add = (from: number, pairs: number[][]) => {
    began = from
    let at = from
    for (const [mark, space] of pairs) {
      edges.push(at, at + mark)
      at += mark + space
    }
  }
  const passed = (now: number): number => {
    if (state.button !== null) while (began + NEC.every <= now) add(began + NEC.every, [NEC.again, [NEC.mark, 0]])
    const next = edges.findIndex((edge) => edge > now)
    return next < 0 ? edges.length : next
  }
  const due = () => {
    const now = wires.now()
    const next = passed(now)
    if (next < edges.length) return edges[next]
    return state.button === null ? Infinity : began + NEC.every
  }
  return {
    get state() {
      const why = wires.isPowered() ? null : 'power'
      if (why !== state.why) state = { ...state, why }
      return state
    },
    set: ({ button }) => {
      const now = wires.now()
      if (typeof button === 'number') {
        // the frame before comes to its end
        edges = edges.slice(0, Math.ceil(passed(now) / 2) * 2)
        state = { ...state, button }
        add(Math.max(now + SOON, (edges.at(-1) ?? 0) + 5), frameOf(Number(spec.settings.remote), button))
      } else {
        passed(now)
        state = { ...state, button: null }
      }
    },
    isLive: true,
    isExact: true,
    due,
    links: (at) => {
      if ((at('V+') ?? 0) - (at('GND') ?? 0) < 2.5) return []
      const isLit = passed(wires.now()) % 2 === 1 || wires.infrared()
      return [isLit ? { a: 'S', b: 'GND', ohms: 100 } : { a: 'S', b: 'V+', ohms: 10000 }]
    },
  }
}
