import type { Device, Wires } from './devices'
import type { VoltsAt } from './electric'
import type { DeviceSpec, DeviceState } from './types'

/** Which way the rotor points for each set of coils that are on, in eighths of a round of the coils. */
const PLACES: Partial<Record<number, number>> = {
  0b0001: 0, 0b0011: 1, 0b0010: 2, 0b0110: 3, 0b0100: 4, 0b1100: 5, 0b1000: 6, 0b1001: 7,
} // prettier-ignore
const COILS = ['IN1', 'IN2', 'IN3', 'IN4']
/** Eighths in one turn of the shaft behind the gears. */
const ROUND = 4096
/** The least time between two of them that the rotor follows, in milliseconds. */
const FASTEST = 0.75
/** How long it says that it could not follow, in milliseconds. */
const TOLD = 1000
/** The lamps of the driver board. */
const [LIT, DARK] = [
  [255, 60, 40],
  [0, 0, 0],
]
/** The input of the driver: what it takes, and from where on it is high. */
const INPUT = { ohms: 6800, high: 1.4 }

/**
 * A 28BYJ-48 stepper motor with its driver board: its rotor follows the coils that are on, half a step or a whole one at a time. When
 * they change too fast it stays where it is.
 * @param _spec - its connections (V+, GND, IN1 to IN4)
 * @param wires - the pins and the time
 * @returns the device; its state has the angle of the shaft as that of a servo, but it turns on and on
 */
export function makeStepper(_spec: DeviceSpec, wires: Wires): Device {
  let place: number | null = null
  let eighths = 0
  let changedAt = -Infinity
  let missedAt = -Infinity
  let state: DeviceState = {
    to: 90,
    from: 90,
    since: 0,
    speed: 360,
    held: false,
    colours: COILS.map(() => DARK),
    why: null,
  }
  const isFed = (at: VoltsAt) => (at('V+') ?? 0) - (at('GND') ?? 0) >= 4
  const pattern = () => COILS.reduce((bits, pin, i) => bits | ((wires.at(pin) ?? 0) > INPUT.high ? 1 << i : 0), 0)
  let before = -1
  return {
    get state() {
      const why = isFed(wires.at) ? (wires.now() - missedAt < TOLD ? 'fast' : null) : 'power'
      if (why !== state.why) state = { ...state, why }
      return state
    },
    links: () => COILS.map((a) => ({ a, b: 'GND', ohms: INPUT.ohms })),
    noticed: () => {
      const bits = isFed(wires.at) ? pattern() : 0
      if (bits === before) return null
      before = bits
      const next = PLACES[bits] ?? null
      const now = wires.now()
      let isFollowing = true
      if (next !== null && place !== null) {
        const way = ((next - place + 12) % 8) - 4
        // straight across it could go either way
        const steps = way === -4 ? 0 : way
        // the next step comes too early: the rotor does not follow
        if (steps !== 0 && now - changedAt < FASTEST * Math.abs(steps)) {
          isFollowing = false
          missedAt = now
        } else eighths += steps
        if (steps !== 0) changedAt = now
      }
      if (next !== null && isFollowing) place = next
      const angle = 90 + (eighths * 360) / ROUND
      const colours = COILS.map((_, i) => (bits & (1 << i) ? LIT : DARK))
      state = { ...state, from: angle, to: angle, since: now, held: bits !== 0, colours }
      return null
    },
  }
}
