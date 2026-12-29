import type { Device, Wires } from './devices'
import { Reading } from './sensors'
import type { DeviceSpec, DeviceState } from './types'

/** What the person can say there is around a sensor: from where to where, and what there usually is. */
export const QUANTITIES = {
  /** °C */
  temperature: { least: -40, most: 125, usual: 22 },
  /** Relative, in percent. */
  humidity: { least: 0, most: 100, usual: 45 },
  /** hPa */
  pressure: { least: 300, most: 1100, usual: 1013 },
  /** Of the soil, in percent: 0 dry, 100 in water. */
  moisture: { least: 0, most: 100, usual: 30 },
  /** Of the sensor's plate that is wet, in percent. */
  rain: { least: 0, most: 100, usual: 0 },
  /** How deep the sensor is in water, in millimetres. */
  water: { least: 0, most: 40, usual: 0 },
  /** How much there is of what the sensor smells, in percent of the most it can tell. */
  gas: { least: 0, most: 100, usual: 2 },
  /** Of a flame, in percent. */
  flame: { least: 0, most: 100, usual: 0 },
  /** Degrees. */
  bend: { least: 0, most: 90, usual: 0 },
  /** A press, as the weight in grams that does the same. */
  force: { least: 0, most: 5000, usual: 0 },
} as const

export type Quantity = keyof typeof QUANTITIES

/** What a sensor measures, as the person sets it. */
export class Quantities {
  /** Which ones it measures. */
  readonly names: readonly Quantity[]
  #state: DeviceState

  /**
   * @param names - which ones it measures
   */
  constructor(names: readonly Quantity[]) {
    this.names = names
    this.#state = { readings: Object.fromEntries(names.map((name) => [name, QUANTITIES[name].usual])) }
  }

  get state(): DeviceState {
    return this.#state
  }

  /**
   * One of them now.
   * @param name - which
   * @returns in its unit
   */
  of(name: Quantity): number {
    return (this.#state.readings as Partial<Record<string, number>>)[name] ?? QUANTITIES[name].usual
  }

  /**
   * The person sets one or more.
   * @param change - `readings`: name -> number
   */
  set(change: DeviceState): void {
    if (typeof change.readings !== 'object' || change.readings === null) return
    const before = this.#state.readings as Record<string, number>
    const known = Object.entries(change.readings).flatMap(([name, value]) => {
      if (!(name in before) || typeof value !== 'number' || !Number.isFinite(value)) return []
      const { least, most } = QUANTITIES[name as Quantity]
      return [[name, Math.min(most, Math.max(least, value))]]
    })
    this.#state = { ...this.#state, readings: { ...before, ...Object.fromEntries(known) } }
  }

  /**
   * Something else about the sensor.
   * @param change - what is different
   */
  show(change: DeviceState): void {
    if (Object.entries(change).some(([key, value]) => this.#state[key] !== value))
      this.#state = { ...this.#state, ...change }
  }
}

/**
 * What there is around a sensor.
 * @param spec - its settings: `measures` has the names
 * @returns as the person sets it
 */
export const measuredBy = (spec: DeviceSpec): Quantities => new Quantities(spec.settings.measures as Quantity[])

/** The ohms of a resistor that changes with something: from how much of it there is, and the part's own value. */
const RESISTORS: Partial<Record<Quantity, (value: number, own: number) => number>> = {
  // an NTC, with the B value of most small ones
  temperature: (celsius, own) => own * Math.exp(3950 * (1 / (celsius + 273.15) - 1 / 298.15)),
  // a 2.2 inch one: 25 kΩ when flat, four times that at a right angle
  bend: (degrees) => 25000 * (1 + degrees / 30),
  // an FSR 402: nothing below 10 g, 10 kΩ at 100 g, 1 kΩ at a kilogram
  force: (grams) => (grams < 10 ? Infinity : 1e6 / grams),
}

/**
 * A resistor that changes with what is around it.
 * @param spec - its settings and connections (A, B): what it `measures`, and `resistance`, its own value
 * @returns the device
 */
export function makeSensingResistor(spec: DeviceSpec): Device {
  const around = measuredBy(spec)
  const [quantity] = around.names
  const ohms = RESISTORS[quantity] ?? (() => own)
  const own = typeof spec.settings.resistance === 'number' ? spec.settings.resistance : 10000
  const now = () => ohms(around.of(quantity), own)
  return {
    get state() {
      around.show({ ohms: Number.isFinite(now()) ? Math.round(now()) : null })
      return around.state
    },
    set: (change) => {
      around.set(change)
    },
    links: () => [{ a: 'A', b: 'B', ohms: now() }],
  }
}

/** The least share of upright at which the ball of a tilt switch still lies on its contacts. */
const UPRIGHT = 0.5

/**
 * A ball in a can that joins two wires while it stands upright.
 * @param spec - its connections (A, B)
 * @param wires - how it stands
 * @returns the device; the reading is whether it is tipped
 */
export function makeTiltSwitch(spec: DeviceSpec, wires: Wires): Device {
  const reading = new Reading<boolean>(
    wires,
    false,
    () => ({ reading: wires.upOf(spec.id)[1] < UPRIGHT }),
    (value) => (typeof value === 'boolean' ? value : null),
  )
  return {
    get state() {
      return reading.state
    },
    set: (change) => {
      reading.set(change)
    },
    isLive: true,
    links: () => (reading.now() ? [] : [{ a: 'A', b: 'B', ohms: 0 }]),
  }
}
