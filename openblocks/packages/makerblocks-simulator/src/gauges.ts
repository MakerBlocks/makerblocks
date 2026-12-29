import type { Device, Wires } from './devices'
import type { Link, VoltsAt } from './electric'
import { measuredBy } from './quantities'
import type { DeviceSpec, DeviceState } from './types'

/** What there is of a quantity (0 to 100, or its own unit) and the supply make the voltage of the analog output. */
type Curve = (amount: number, supply: number) => number

const falling =
  (from: number, to: number): Curve =>
  (percent, supply) =>
    supply * (from + ((to - from) * percent) / 100)

/** The analog outputs, by the `type` of the board. */
const CURVES: Partial<Record<string, Curve>> = {
  // the fork is a resistor to ground below one of 10 kΩ
  'soil-moisture': falling(1, 0.3),
  raindrop: falling(1, 0.2),
  flame: falling(1, 0.05),
  // the sensor is the upper half of a divider; there is a little in clean air too
  'mq-gas': falling(0.08, 0.92),
  // an oscillator behind a regulator of its own: its voltage does not follow the supply
  'capacitive-soil': (percent) => 2.9 - 0.016 * percent,
  // the first millimetres count most
  'water-level': (millimetres, supply) => 0.65 * supply * (1 - Math.exp(-millimetres / 12)),
  // 10 mV for each degree; nothing goes below ground
  lm35: (celsius, supply) => Math.min(supply - 1.5, Math.max(0, celsius / 100)),
}

/** The least supply of a part that says nothing else, in volts. */
const LEAST = 2.7
/** What is before the analog output, the resistor that pulls the digital one up, and the comparator that pulls it down, in ohms. */
const INSIDE = 1000
const PULL_UP = 10000
const SWITCHED = 50

/**
 * Whether a part has the supply it needs.
 * @param at - the voltages at its pins (V+, GND)
 * @param needs - the least it works with, in volts
 * @returns the supply, and why it does not work: `power` without one, `volts` when it is too low
 */
function supplied(at: VoltsAt, needs: number): { supply: number; why: 'power' | 'volts' | null } {
  const [plus, minus] = [at('V+'), at('GND')]
  const supply = plus === null || minus === null ? 0 : plus - minus
  return { supply, why: supply < LEAST ? 'power' : supply < needs - 0.05 ? 'volts' : null }
}

/**
 * A sensor with an analog output (AO), and often a comparator with a trimmer and a light behind it (DO).
 * @param spec - its settings and connections (V+, GND, AO, DO): its `type`, what it `measures`, the supply it `needs`, and `acts`, the
 * level DO has once the analog output is beyond the trimmer's: `low` or `high`; `isRising` when more gives more volts
 * @param wires - the pins
 * @returns the device; `position` in its state is the trimmer's, `brightness` the light of DO
 */
export function makeGauge(spec: DeviceSpec, wires: Wires): Device {
  const { type, needs = LEAST, acts, isRising = false } = spec.settings
  const curve = CURVES[String(type)]
  if (!curve) throw new Error(`unknown sensor ${String(type)}`)
  const around = measuredBy(spec)
  const isComparing = typeof acts === 'string'
  if (isComparing) around.show({ position: 0.5 })
  const read = (at: VoltsAt) => {
    const { supply, why } = supplied(at, Number(needs))
    const volts = why === null ? curve(around.of(around.names[0]), supply) : 0
    const share = supply > 0 ? volts / supply : 0
    const position = Number(around.state.position)
    const isBeyond = isComparing && why === null && (isRising ? share > position : share < position)
    return { why, volts, isBeyond }
  }
  return {
    get state() {
      const { why, volts, isBeyond } = read(wires.at)
      around.show({
        why,
        volts: Math.round(volts * 100) / 100,
        ...(isComparing ? { brightness: isBeyond ? 1 : 0 } : {}),
      })
      return around.state
    },
    set: (change) => {
      around.set(change)
      const { position } = change
      if (isComparing && typeof position === 'number') around.show({ position: Math.min(1, Math.max(0, position)) })
    },
    links: (at) => {
      const { why, volts, isBeyond } = read(at)
      if (why === 'power') return []
      const links: Link[] = [{ a: 'AO', volts, ohms: INSIDE }]
      if (isComparing)
        links.push(
          isBeyond === (acts === 'low') ? { a: 'DO', b: 'GND', ohms: SWITCHED } : { a: 'DO', b: 'V+', ohms: PULL_UP },
        )
      return links
    },
  }
}

/** An ACS712's volts for each ampere, by its range; the way through it, in ohms. */
const SENSITIVITY: Partial<Record<string, number>> = { '5A': 0.185, '20A': 0.1, '30A': 0.066 }
const THROUGH = 0.01

/**
 * An ACS712: the current from IP+ to IP- as a voltage, half the supply for none.
 * @param spec - its settings (`range`: 5A, 20A or 30A, and the supply it `needs`) and connections (V+, GND, OUT, IPP, IPN)
 * @param wires - the pins
 * @returns the device; `amps` in its state is the current
 */
export function makeCurrentSensor(spec: DeviceSpec, wires: Wires): Device {
  const each = SENSITIVITY[String(spec.settings.range)] ?? 0
  let state: DeviceState = { amps: 0, why: null }
  const amps = () => {
    const [plus, minus] = [wires.at('IPP'), wires.at('IPN')]
    return plus === null || minus === null ? 0 : Math.round(((plus - minus) / THROUGH) * 1000) / 1000
  }
  const supply = () => supplied(wires.at, Number(spec.settings.needs))
  return {
    get state() {
      const [now, { why }] = [amps(), supply()]
      if (now !== state.amps || why !== state.why) state = { amps: now, why }
      return state
    },
    links: () => [{ a: 'IPP', b: 'IPN', ohms: THROUGH }],
    volts: (pin) => {
      if (pin !== 'OUT') return null
      const { supply: volts, why } = supply()
      if (why === 'power') return null
      return Math.min(volts, Math.max(0, volts / 2 + (why === null ? each * amps() : 0)))
    },
  }
}
