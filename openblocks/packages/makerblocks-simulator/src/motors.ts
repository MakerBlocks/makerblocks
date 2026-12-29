import type { Device, Wires } from './devices'
import type { DeviceSpec, DeviceState, Reach } from './types'

/** The volts of a high pin. */
const HIGH = 3.3
/** The current of a motor that is held still, about. */
const STALL_AMPS = 0.5

const numberOf = (value: unknown, otherwise: number): number => (typeof value === 'number' ? value : otherwise)
const isSame = (a: DeviceState, b: DeviceState): boolean =>
  Object.keys(b).every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]))

/**
 * A motor driver: for each motor two inputs that choose the direction, and with PWM the speed, and maybe a third one that
 * switches the motor on. A pulse train counts as its average.
 * @param spec - its connections: `VM`, `GND`, `SLP`; for a motor `A1`, `A2`, `AE` and its outputs `AO1`, `AO2`; for the other
 * the same with B. Settings: `drop`, the volts it takes for itself; `coasts`, whether both inputs low let the motor run
 * out (else it brakes); `enabled`, whether an `AE` or `SLP` with no wire is on
 * @param wires - the pins
 * @returns the device; its state has the volts of both motors, null for one that is let go, and `why` it does nothing
 */
export function makeBridge(spec: DeviceSpec, wires: Wires): Device {
  const drop = numberOf(spec.settings.drop, 0)
  const level = (pin: string, otherwise: number): number => {
    const volts = wires.at(pin)
    return volts === null ? otherwise : Math.min(1, Math.max(0, volts / HIGH))
  }
  const supply = (): number | null => {
    const [plus, minus] = [wires.at('VM'), wires.at('GND')]
    return plus === null || minus === null ? null : Math.max(0, plus - minus - drop)
  }
  const unset = spec.settings.enabled === false ? 0 : 1
  const isAwake = () => level('SLP', unset) > 0.5
  const output = (motor: string, end: 1 | 2): number | null => {
    const volts = supply()
    const on = motor + 'E' in spec.pins ? level(`${motor}E`, unset) : 1
    if (volts === null || volts === 0 || on === 0 || !isAwake()) return null
    const [one, two] = [level(`${motor}1`, 0), level(`${motor}2`, 0)]
    if (one === 0 && two === 0 && spec.settings.coasts !== false) return null
    return volts * on * (end === 1 ? one : two)
  }
  const across = (motor: string): number | null => {
    const [one, two] = [output(motor, 1), output(motor, 2)]
    return one === null || two === null ? null : Math.round((one - two) * 100) / 100
  }
  let state: DeviceState = { volts: [null, null], why: null }
  return {
    get state() {
      const why = supply() === null ? 'power' : isAwake() ? null : 'asleep'
      const now = { volts: [across('A'), across('B')], why }
      if (!isSame(state, now)) state = now
      return state
    },
    volts: (pin) => {
      const [motor, , end] = pin
      return pin.length === 3 && pin[1] === 'O' ? output(motor, end === '1' ? 1 : 2) : null
    },
  }
}

/**
 * A DC motor: it turns with the voltage between its two wires.
 * @param spec - its connections, and `volts` at which its `speed` and `torque` are meant
 * @param wires - the pins
 * @returns the device; its state has `volts`, null when a wire is open, `share` of the voltage it is made for, `rpm`
 * without a load, and `why` it does not turn: `unwired`, or `pin` when it hangs on a pin of the board, which cannot feed it
 */
export function makeMotor(spec: DeviceSpec, wires: Wires): Device {
  const { M1 = null, M2 = null } = spec.pins
  const full = numberOf(spec.settings.volts, 6)
  const speed = numberOf(spec.settings.speed, 1200)
  const onPin = [M1, M2].some((reach: Reach) => reach !== null && 'gpio' in reach)
  let state: DeviceState = { volts: null, share: null, rpm: 0, why: null }
  return {
    get state() {
      const [a, b] = [wires.at('M1'), wires.at('M2')]
      // both ends at one voltage is a brake, unless one of them only has it through the motor
      const isLoose = a === b && !(M1 && M2)
      const isOpen = a === null || b === null || onPin || isLoose
      const volts = isOpen ? null : a - b
      const share = volts === null ? null : Math.min(1.5, Math.max(-1.5, volts / full))
      const why = onPin ? 'pin' : wires.isWired('M1') && wires.isWired('M2') ? null : 'unwired'
      const now = { volts, share, rpm: Math.round(((share ?? 0) * speed) / 6), why }
      if (!isSame(state, now)) state = now
      return state
    },
    links: () => [{ a: 'M1', b: 'M2', ohms: full / STALL_AMPS }],
  }
}
