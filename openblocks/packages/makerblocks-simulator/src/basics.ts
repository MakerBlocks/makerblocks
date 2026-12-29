import type { Device, Wires } from './devices'
import type { Link, VoltsAt } from './electric'
import type { DeviceSpec, DeviceState } from './types'

const between = (n: number, least: number, most: number): number => Math.min(most, Math.max(least, n))
const settingOf = (spec: DeviceSpec, name: string, otherwise: number): number =>
  Number(name in spec.settings ? spec.settings[name] : otherwise)

// the voltage between two pins; 0 where one of them has none
const across = (at: VoltsAt, plus: string, minus: string): number => {
  const [a, b] = [at(plus), at(minus)]
  return a === null || b === null ? 0 : a - b
}

/** What a transistor's base and a diode take, the resistance of a junction, and of a transistor that conducts, in ohms. */
const JUNCTION = { volts: 0.7, ohms: 1, on: 0.5 }

/**
 * A state that only says whether something conducts, or is switched on.
 * @param isOn - whether it is now
 * @param more - what else belongs to it
 * @returns a getter that gives the same object until something changes
 */
function onOff(isOn: () => boolean, more: (isOn: boolean) => DeviceState = () => ({})): () => DeviceState {
  let state: DeviceState | null = null
  return () => {
    const now = isOn()
    if (state?.isOn !== now) state = { isOn: now, ...more(now) }
    return state
  }
}

/**
 * A bipolar transistor as a switch: it conducts from collector to emitter while a current goes into its base (`kind: npn`), or the
 * other way round while one comes out of it (`pnp`). Half open, as an amplifier, it is not simulated.
 * @param spec - its settings and connections (C, B, E)
 * @param wires - the pins
 * @returns the device
 */
export function makeTransistor(spec: DeviceSpec, wires: Wires): Device {
  const isPnp = spec.settings.kind === 'pnp'
  const [plus, minus] = isPnp ? ['E', 'B'] : ['B', 'E']
  const isOpen = (at: VoltsAt) => across(at, plus, minus) > JUNCTION.volts
  const [from, to] = isPnp ? ['E', 'C'] : ['C', 'E']
  const state = onOff(() => wires.phases().some(({ at }) => isOpen(at)))
  return {
    get state() {
      return state()
    },
    isSwitch: true,
    links: (at) => [
      { a: plus, b: minus, ohms: JUNCTION.ohms, drop: JUNCTION.volts },
      ...(isOpen(at) ? [{ a: from, b: to, ohms: JUNCTION.on }] : []),
    ],
  }
}

/** The voltage at the gate from which a logic-level MOSFET conducts, its resistance then, and that of its gate for a voltage at rest. */
const MOSFET = { opens: 2, ohms: 0.05, diode: 0.8 }

/**
 * An N-channel MOSFET as a switch, with the diode that every one has from its source to its drain.
 * @param _spec - its connections (G, D, S)
 * @param wires - the pins
 * @returns the device
 */
export function makeMosfet(_spec: DeviceSpec, wires: Wires): Device {
  const isOpen = (at: VoltsAt) => across(at, 'G', 'S') > MOSFET.opens
  const state = onOff(() => wires.phases().some(({ at }) => isOpen(at)))
  return {
    get state() {
      return state()
    },
    isSwitch: true,
    links: (at) => [
      { a: 'S', b: 'D', ohms: JUNCTION.ohms, drop: MOSFET.diode },
      ...(isOpen(at) ? [{ a: 'D', b: 'S', ohms: MOSFET.ohms }] : []),
    ],
  }
}

/** What diodes take, by their type. */
const DROPS: Partial<Record<string, number>> = { '1N5819': 0.3 }

/**
 * A diode. With a `voltage` it is a Zener diode: from there on it lets a current through the other way as well.
 * @param spec - its settings and connections (A, K)
 * @param wires - the pins
 * @returns the device
 */
export function makeDiode(spec: DeviceSpec, wires: Wires): Device {
  const drop = DROPS[String(spec.settings.type)] ?? JUNCTION.volts
  const links: Link[] = [{ a: 'A', b: 'K', ohms: JUNCTION.ohms, drop }]
  const zener = settingOf(spec, 'voltage', 0)
  if (zener > 0) links.push({ a: 'K', b: 'A', ohms: JUNCTION.ohms, drop: zener })
  const state = onOff(() =>
    wires.phases().some(({ at }) => across(at, 'A', 'K') > drop || (zener > 0 && across(at, 'K', 'A') > zener)),
  )
  return {
    get state() {
      return state()
    },
    links: () => links,
  }
}

/** The LED in an optocoupler, and the current from which the other side conducts, in amperes. */
const COUPLER = { volts: 1.2, ohms: 10, amps: 0.0005 }

/**
 * An optocoupler: light from A to K closes the way from C to E.
 * @param _spec - its connections
 * @param wires - the pins
 * @returns the device
 */
export function makeOptocoupler(_spec: DeviceSpec, wires: Wires): Device {
  const isLit = (at: VoltsAt) => (across(at, 'A', 'K') - COUPLER.volts) / COUPLER.ohms > COUPLER.amps
  const state = onOff(() => wires.phases().some(({ at }) => isLit(at)))
  return {
    get state() {
      return state()
    },
    isSwitch: true,
    links: (at) => [
      { a: 'A', b: 'K', ohms: COUPLER.ohms, drop: COUPLER.volts },
      ...(isLit(at) ? [{ a: 'C', b: 'E', ohms: 100, drop: 0.1 }] : []),
    ],
  }
}

/** The least supply of a 5 V relay, and the level from which its input is high. */
const RELAY = { least: 3.75, high: 2 }

/**
 * A relay on a board with its own transistor: COM is joined to NC, and to NO while IN is high.
 * @param _spec - its connections (V+, GND, IN, COM, NO, NC)
 * @param wires - the pins
 * @returns the device; a pulse train does not make it follow, it counts as its average
 */
export function makeRelay(_spec: DeviceSpec, wires: Wires): Device {
  const isPulled = () => across(wires.at, 'V+', 'GND') >= RELAY.least && across(wires.at, 'IN', 'GND') > RELAY.high
  const state = onOff(isPulled, (isOn) => ({ brightness: isOn ? 1 : 0 }))
  return {
    get state() {
      return state()
    },
    isSwitch: true,
    links: (at) => {
      const isOn = across(at, 'V+', 'GND') >= RELAY.least && across(at, 'IN', 'GND') > RELAY.high
      return [{ a: 'COM', b: isOn ? 'NO' : 'NC', ohms: 0 }]
    },
  }
}

/**
 * A voltage regulator: OUT is at its `volts`, or `drop` below IN when that is too low.
 * @param spec - its settings and connections (IN, GND, OUT)
 * @param wires - the pins
 * @returns the device; its state has the volts it gives, null without a supply
 */
export function makeRegulator(spec: DeviceSpec, wires: Wires): Device {
  const [volts, drop] = [settingOf(spec, 'volts', 5), settingOf(spec, 'drop', 1)]
  const given = (): number | null => {
    const [plus, minus] = [wires.at('IN'), wires.at('GND')]
    if (plus === null || minus === null) return null
    return Math.round((minus + between(plus - minus - drop, 0, volts)) * 100) / 100
  }
  let state: DeviceState = { volts: null, isLow: false }
  return {
    get state() {
      const now = given()
      if (now !== state.volts) state = { volts: now, isLow: now !== null && now < volts }
      return state
    },
    volts: (pin) => (pin === 'OUT' ? given() : null),
  }
}

/**
 * Switches that stay where they are put: `count` of them, each joining `1A` to `1B` when it is on. Or, with `isDouble`, one that joins
 * COM to L1 or, when it is on, to L2.
 * @param spec - its settings and connections
 * @returns the device; `levers` in its state says which are on, by their number
 */
export function makeLevers(spec: DeviceSpec): Device {
  const names = Array.from({ length: settingOf(spec, 'count', 1) }, (_, i) => String(i + 1))
  let levers = Object.fromEntries(names.map((name) => [name, false]))
  let state: DeviceState = { levers }
  return {
    get state() {
      return state
    },
    set: ({ levers: change }) => {
      if (typeof change !== 'object' || change === null) return
      const known = Object.entries(change).filter(([name]) => Object.hasOwn(levers, name))
      levers = { ...levers, ...Object.fromEntries(known.map(([name, isOn]) => [name, isOn === true])) }
      state = { levers }
    },
    links: () => {
      if (spec.settings.isDouble === true) return [{ a: 'COM', b: levers['1'] ? 'L2' : 'L1', ohms: 0 }]
      return names.filter((name) => levers[name]).map((name) => ({ a: `${name}A`, b: `${name}B`, ohms: 0 }))
    },
  }
}

/** What a coil has for a current that does not change, in ohms. */
const COIL_OHMS = 1

/**
 * A coil, or a capacitor (`isOpen`): what they do to a voltage that changes is not simulated. At rest one is a wire, the other nothing.
 * @param spec - its settings and connections
 * @returns the device
 */
export function makeAtRest(spec: DeviceSpec): Device {
  return {
    state: {},
    links: () => (spec.settings.isOpen === true ? [] : [{ a: 'A', b: 'B', ohms: COIL_OHMS }]),
  }
}

/** What each LED of an RGB LED takes, and the current at which it is as bright as it gets here. */
const COLOURS = [
  { pin: 'R', volts: 2 },
  { pin: 'G', volts: 3 },
  { pin: 'B', volts: 3 },
]
const RGB = { ohms: 10, full: 10, most: 30 }

/**
 * Three LEDs in one, with one leg in common: their cathodes (`common: CC`) or their anodes (`CA`).
 * @param spec - its settings and connections (R, G, B, COM)
 * @param wires - the pins
 * @returns the device; its state has the light as that of a WS2812, and the largest current
 */
export function makeRgbLed(spec: DeviceSpec, wires: Wires): Device {
  const ways = COLOURS.map(({ pin, volts }) =>
    spec.settings.common === 'CA' ? ['COM', pin, volts] : [pin, 'COM', volts],
  )
  let state: DeviceState = { colours: [[0, 0, 0]], milliamps: 0, tooMuch: false }
  return {
    get state() {
      const phases = wires.phases()
      const currents = ways.map(([a, b, volts]) =>
        phases.map(({ share, at }) => {
          const over = across(at, a as string, b as string) - (volts as number)
          return { share, milliamps: Math.max(0, (over / RGB.ohms) * 1000) }
        }),
      )
      const colour = currents.map((parts) => {
        const mean = parts.reduce((sum, { share, milliamps }) => sum + share * milliamps, 0)
        return Math.round(255 * Math.min(1, mean / RGB.full))
      })
      const milliamps = Math.max(0, ...currents.flat().map((part) => part.milliamps))
      const [before] = state.colours as number[][]
      if (milliamps !== state.milliamps || colour.some((n, i) => n !== before[i]))
        state = { colours: [colour], milliamps, tooMuch: milliamps > RGB.most }
      return state
    },
    links: () => ways.map(([a, b, volts]) => ({ a, b, ohms: RGB.ohms, drop: volts }) as Link),
  }
}

/** The share of its voltage from which a magnet pulls. */
const PULLS = 0.7

/**
 * Something with two wires that runs on more current than a pin of the board can give: a solenoid, a small motor that shakes.
 * @param spec - its settings and connections (M1, M2): the `volts` and `ohms` it is made for
 * @param wires - the pins
 * @returns the device; its state has `strength`, the share of its voltage it gets, `isOn`, and `why` it does nothing: `unwired`, or `pin`
 * when it hangs on a pin of the board
 */
export function makeLoad(spec: DeviceSpec, wires: Wires): Device {
  const { M1 = null, M2 = null } = spec.pins
  const full = settingOf(spec, 'volts', 5)
  const onPin = [M1, M2].some((reach) => reach !== null && 'gpio' in reach)
  let state: DeviceState | null = null
  return {
    get state() {
      const why = onPin ? 'pin' : wires.isWired('M1') && wires.isWired('M2') ? null : 'unwired'
      const mean = wires.phases().reduce((sum, { share, at }) => sum + share * Math.abs(across(at, 'M1', 'M2')), 0)
      const strength = why ? 0 : Math.round(Math.min(1, mean / full) * 100) / 100
      if (state?.strength !== strength || state.why !== why) state = { strength, isOn: strength >= PULLS, why }
      return state
    },
    links: () => [{ a: 'M1', b: 'M2', ohms: settingOf(spec, 'ohms', 50) }],
  }
}
