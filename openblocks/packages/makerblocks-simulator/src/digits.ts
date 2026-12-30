import type { Device, Wires } from './devices'
import type { Link } from './electric'
import { digitLamps, Glass } from './glass'
import type { DeviceSpec, DeviceState } from './types'

const SEGMENTS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP']
/** What a segment takes, its own resistance, and the current at which it is as bright as it gets here, in milliamperes. */
const SEGMENT = { volts: 1.9, ohms: 10, full: 5 }
/** What happened in this time is seen as one, in milliseconds: several turns of digits that light one after the other. */
const EYE = 60
/** After this time a change is seen for certain: what is left of the time it falls in, and one that is whole. */
const SEEN = 3 * EYE

/**
 * Digits of seven LED segments and a point, whose segment pins are joined: a program lights one digit after the other, and the eye
 * sees all of them. Its state is that of a colour screen, with `lit`: for each digit the segments one sees, as the bits of a byte.
 * @param spec - its settings and connections (A to G, DP; COM1, or D1 to D4 with more than one digit): their `count`, whether their
 * pins in common are cathodes (`common: CC`) or anodes (`CA`), the `glass` they are in and the height of a `digit`, in millimetres
 * @param wires - the pins
 * @returns the device
 */
export function makeDigits(spec: DeviceSpec, wires: Wires): Device {
  const { settings } = spec
  const count = Number(settings.count)
  const [wide, high] = settings.glass as number[]
  const isAnode = settings.common === 'CA'
  const commons = Array.from({ length: count }, (_, i) => (count === 1 ? 'COM1' : `D${i + 1}`))
  const glass = new Glass(
    [wide, high],
    commons.flatMap((_, i) => digitLamps([(wide / count) * (i + 0.5) - 0.3, high / 2], Number(settings.digit))),
  )
  const ways = commons.flatMap((common) => SEGMENTS.map((pin) => (isAnode ? [common, pin] : [pin, common])))
  const links = ways.map(([a, b]): Link => ({ a, b, ohms: SEGMENT.ohms, drop: SEGMENT.volts }))

  const measure = (): number[] => {
    const phases = wires.phases()
    return ways.map(([a, b]) =>
      phases.reduce((sum, { share, at }) => {
        const [plus, minus] = [at(a), at(b)]
        if (plus === null || minus === null) return sum
        return sum + share * Math.max(0, ((plus - minus - SEGMENT.volts) / SEGMENT.ohms) * 1000)
      }, 0),
    )
  }
  let current = ways.map(() => 0)
  let sums = ways.map(() => 0)
  /** When the segments changed last, and since when their light is added up. */
  let [changed, since] = [0, 0]
  /** Until when the light of a change is not yet all that the eye sees. */
  let seenAt = 0
  let strengths = ways.map(() => 0)
  const shown = (): DeviceState => ({
    on: true,
    width: glass.width,
    height: glass.height,
    light: 1,
    picture: glass.paint(strengths),
    lit: commons.map((_, i) =>
      SEGMENTS.reduce((byte, _pin, bit) => byte | (strengths[i * 8 + bit] > 0.2 ? 1 << bit : 0), 0),
    ),
  })
  let state = shown()
  const add = () => {
    const now = wires.now()
    sums = sums.map((sum, i) => sum + current[i] * (now - changed))
    changed = now
  }
  return {
    get state() {
      add()
      const passed = changed - since
      if (passed < EYE && passed > 0) return state
      const next = sums.map((sum, i) => {
        const milliamps = passed > 0 ? sum / passed : current[i]
        return Math.round(Math.min(1, milliamps / SEGMENT.full) ** (1 / 2.2) * 32) / 32
      })
      since = changed
      sums = ways.map(() => 0)
      if (next.some((n, i) => n !== strengths[i])) {
        strengths = next
        state = shown()
      }
      return state
    },
    links: () => links,
    noticed: () => {
      add()
      const next = measure()
      if (next.some((n, i) => n !== current[i])) seenAt = changed + SEEN
      current = next
      return null
    },
    // a program may be over before what it lit is seen
    isMoving: () => wires.now() < seenAt,
  }
}
