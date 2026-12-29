import type { Device, Wires } from './devices'
import type { Link, VoltsAt } from './electric'
import type { DeviceSpec, DeviceState } from './types'

/** The names the pins of a supply have on chips. */
const PLUS = ['VCC', 'VDD', 'VP']
const MINUS = ['GND', 'VSS', 'VM']
/** The least supply a chip works with, and the resistance of its outputs, in ohms. */
const LEAST = 1.8
const OUTPUT_OHMS = 50
/** The share of its supply from which an input is high, and the voltage for chips that understand 3.3 V at a supply of 5 V. */
const HALF = 0.5
const TTL = 1.6

/** The supply of a chip, and its pins as high and low. */
export class ChipPins {
  readonly #plus: string
  readonly #minus: string
  readonly #isTtl: boolean

  /**
   * @param spec - its connections
   * @param isTtl - its inputs are high from 1.6 V on, whatever its supply is
   */
  constructor(spec: DeviceSpec, isTtl = false) {
    this.#plus = PLUS.find((name) => name in spec.pins) ?? 'V+'
    this.#minus = MINUS.find((name) => name in spec.pins) ?? 'GND'
    this.#isTtl = isTtl
  }

  /**
   * What it is fed with.
   * @param at - the voltages
   * @returns volts between its supply pins; 0 when that is too little or one hangs loose
   */
  supply(at: VoltsAt): number {
    const [plus, minus] = [at(this.#plus), at(this.#minus)]
    return plus === null || minus === null || plus - minus < LEAST ? 0 : plus - minus
  }

  /**
   * Whether an input is high. A loose one counts as low here; in life it is anything.
   * @param at - the voltages
   * @param pin - its name
   * @returns true for high
   */
  isHigh(at: VoltsAt, pin: string): boolean {
    const volts = at(pin)
    const minus = at(this.#minus) ?? 0
    return volts !== null && volts - minus > (this.#isTtl ? TTL : HALF * this.supply(at))
  }

  /**
   * Its outputs as something between its pins.
   * @param at - the voltages
   * @param levels - output -> whether it is high, null for one that lets go
   * @returns nothing without a supply
   */
  links(at: VoltsAt, levels: Levels): Link[] {
    const supply = this.supply(at)
    if (supply === 0) return []
    const minus = at(this.#minus) ?? 0
    return Object.entries(levels).flatMap(([a, isHigh]) =>
      isHigh === null ? [] : [{ a, volts: minus + (isHigh ? supply : 0), ohms: OUTPUT_OHMS }],
    )
  }
}

/** Output -> whether it is high; null for one that lets go. */
type Levels = Record<string, boolean | null>
/** What the outputs of a chip without a memory are, from its inputs. */
type Rule = (isHigh: (pin: string) => boolean) => Levels

const gates =
  (count: number, of: (isHigh: (input: string) => boolean) => boolean | null): Rule =>
  (isHigh) =>
    Object.fromEntries(
      Array.from({ length: count }, (_, i) => [`${i + 1}Y`, of((input) => isHigh(`${i + 1}${input}`))]),
    )

/** The chips without a memory, by the name printed on them. */
const RULES: Partial<Record<string, Rule>> = {
  '74HC00': gates(4, (is) => !(is('A') && is('B'))),
  '74HC02': gates(4, (is) => !(is('A') || is('B'))),
  '74HC08': gates(4, (is) => is('A') && is('B')),
  '74HC32': gates(4, (is) => is('A') || is('B')),
  '74HC86': gates(4, (is) => is('A') !== is('B')),
  '74HC04': gates(6, (is) => !is('A')),
  '74HC14': gates(6, (is) => !is('A')),
  '74AHCT125': gates(4, (is) => (is('OE') ? null : is('A'))),
  '74HC138': (is) => {
    const isOn = is('G1') && !is('G2A') && !is('G2B')
    const chosen = (is('C') ? 4 : 0) + (is('B') ? 2 : 0) + (is('A') ? 1 : 0)
    return Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`Y${i}`, !(isOn && i === chosen)]))
  },
}

/**
 * The state of a chip: which of its outputs are high.
 * @param supply - whether it has one
 * @param levels - its outputs
 * @returns a getter that gives the same object until something changes
 */
function shownOutputs(supply: () => boolean, levels: () => Levels): () => DeviceState {
  let state: DeviceState = { high: '', why: 'power' }
  return () => {
    const isOn = supply()
    const high = isOn
      ? Object.entries(levels())
          .filter(([, is]) => is)
          .map(([pin]) => pin)
          .join(' ')
      : ''
    const why = isOn ? null : 'power'
    if (high !== state.high || why !== state.why) state = { high, why }
    return state
  }
}

/**
 * A chip whose outputs follow its inputs at once: gates, buffers, a decoder.
 * @param spec - its settings (`type`, the name printed on it) and connections, by the names of its pins
 * @param wires - the pins
 * @returns the device; `high` in its state names the outputs that are high
 */
export function makeLogic(spec: DeviceSpec, wires: Wires): Device {
  const type = String(spec.settings.type)
  const rule = RULES[type] ?? (() => ({}))
  const pins = new ChipPins(spec, type === '74AHCT125')
  const levels = (at: VoltsAt) => rule((pin) => pins.isHigh(at, pin))
  const state = shownOutputs(
    () => pins.supply(wires.at) > 0,
    () => levels(wires.at),
  )
  return {
    get state() {
      return state()
    },
    isSwitch: true,
    links: (at) => pins.links(at, levels(at)),
  }
}

/** What an analog switch has when it is closed, in ohms. */
const SWITCH_OHMS = 100

/**
 * An analog multiplexer: joins one of its channels to its common pin.
 * @param spec - its settings and connections: `common`, the letter of its `channels`, `count` of them, and the pin that is `enable`d low
 * @param wires - the pins
 * @returns the device; `joined` in its state is the channel, null for none
 */
export function makeMux(spec: DeviceSpec, wires: Wires): Device {
  const { common, channels, enable } = spec.settings as Record<string, string>
  const pins = new ChipPins(spec)
  const selects = Array.from({ length: Math.log2(Number(spec.settings.count)) }, (_, i) => `S${i}`)
  const chosen = (at: VoltsAt): string | null => {
    if (pins.supply(at) === 0 || pins.isHigh(at, enable)) return null
    return `${channels}${selects.reduce((sum, pin, i) => sum + (pins.isHigh(at, pin) ? 1 << i : 0), 0)}`
  }
  let state: DeviceState = { joined: null, common, why: 'power' }
  return {
    get state() {
      const joined = chosen(wires.at)
      const why = pins.supply(wires.at) > 0 ? null : 'power'
      if (joined !== state.joined || why !== state.why) state = { joined, common, why }
      return state
    },
    links: (at) => {
      const channel = chosen(at)
      return channel === null ? [] : [{ a: common, b: channel, ohms: SWITCH_OHMS }]
    },
  }
}

/** A chip with a memory: what it does at an edge, and its outputs. */
interface Memory {
  /** The inputs it waits for: it notices when one of them rises. */
  clocks: Record<string, (isHigh: (pin: string) => boolean) => boolean>
  /** What it does when some of its clocks rose; the inputs are as they were then. */
  tick(rose: ReadonlySet<string>, isHigh: (pin: string) => boolean): void
  /** What it does whatever its clocks do. */
  hold?(isHigh: (pin: string) => boolean): boolean
  outputs: Rule
}

const eight = 'ABCDEFGH'.split('')

const MEMORIES: Partial<Record<string, () => Memory>> = {
  '74HC595': () => {
    let [shifted, latched] = [0, 0]
    return {
      clocks: { shift: (is) => is('SRCLK'), latch: (is) => is('RCLK') },
      tick: (rose, is) => {
        // both at once: what it had goes to the outputs, one clock behind
        if (rose.has('latch')) latched = shifted
        if (rose.has('shift')) shifted = ((shifted << 1) | (is('SER') ? 1 : 0)) & 255
      },
      hold: (is) => {
        if (is('SRCLR') || shifted === 0) return false
        shifted = 0
        return true
      },
      outputs: (is) => ({
        ...Object.fromEntries(eight.map((name, i) => [`Q${name}`, is('OE') ? null : (latched >> i) % 2 === 1])),
        QHS: shifted > 127,
      }),
    }
  },
  '74HC165': () => {
    let bits = 0
    return {
      clocks: { shift: (is) => is('CLK') || is('CLKINH') },
      tick: (_rose, is) => {
        if (is('SHLD')) bits = ((bits << 1) | (is('SER') ? 1 : 0)) & 255
      },
      hold: (is) => {
        if (is('SHLD')) return false
        const loaded = eight.reduce((sum, name, i) => sum + (is(name) ? 1 << i : 0), 0)
        if (loaded === bits) return false
        bits = loaded
        return true
      },
      outputs: () => ({ QH: bits > 127, QHN: bits <= 127 }),
    }
  },
  CD4017: () => {
    let count = 0
    return {
      clocks: { count: (is) => is('CLK') && !is('CLKINH') },
      tick: (_rose, is) => {
        if (!is('RST')) count = (count + 1) % 10
      },
      hold: (is) => {
        if (!is('RST') || count === 0) return false
        count = 0
        return true
      },
      outputs: () => ({
        ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`Q${i}`, i === count])),
        CO: count < 5,
      }),
    }
  },
}

/**
 * A chip with a memory that acts when a clock rises: a shift register, a counter.
 * @param spec - its settings (`type`, the name printed on it) and connections, by the names of its pins
 * @param wires - the pins
 * @returns the device; `high` in its state names the outputs that are high
 */
export function makeClocked(spec: DeviceSpec, wires: Wires): Device {
  const make = MEMORIES[String(spec.settings.type)]
  if (!make) throw new Error(`unknown chip ${String(spec.settings.type)}`)
  let memory = make()
  const pins = new ChipPins(spec)
  const isHigh = (pin: string) => pins.isHigh(wires.at, pin)
  const isOn = () => pins.supply(wires.at) > 0
  let before: Record<string, boolean> | null = null
  const state = shownOutputs(isOn, () => memory.outputs(isHigh))
  return {
    get state() {
      return state()
    },
    isClocked: true,
    links: (at) =>
      pins.links(
        at,
        memory.outputs((pin) => pins.isHigh(at, pin)),
      ),
    noticed: () => {
      if (!isOn()) {
        // without a supply it forgets
        if (before) memory = make()
        before = null
        return null
      }
      const now = Object.fromEntries(Object.entries(memory.clocks).map(([name, of]) => [name, of(isHigh)]))
      const rose = new Set(Object.keys(now).filter((name) => before && now[name] && !before[name]))
      before = now
      if (rose.size === 0) return memory.hold?.(isHigh) ? () => undefined : null
      // the inputs as they are now: the chip in front changes its output only after the clock
      const inputs = new Map(Object.keys(spec.pins).map((pin) => [pin, isHigh(pin)]))
      return () => {
        memory.tick(rose, (pin) => inputs.get(pin) === true)
      }
    },
  }
}

/** What an LM358 leaves below its supply, and its two halves: plus, minus, output. */
const ROOM = 1.5
const HALVES = [
  ['IN1P', 'IN1N', 'OUT1'],
  ['IN2P', 'IN2N', 'OUT2'],
]

/**
 * A pair of operational amplifiers as comparators: an output is high while its plus input is above its minus input. With a way back
 * from the output to the minus input it would be an amplifier, and that is not simulated: the output lets go.
 * @param spec - its connections
 * @param wires - the pins
 * @returns the device; `why` in its state is `feedback` for that
 */
export function makeComparator(spec: DeviceSpec, wires: Wires): Device {
  const pins = new ChipPins(spec)
  const isAmplifier = (minus: string, out: string) => wires.isJoined(out, minus)
  const levels = (at: VoltsAt): Levels =>
    Object.fromEntries(
      HALVES.map(([plus, minus, out]) => {
        const [a, b] = [at(plus), at(minus)]
        return [out, a === null || b === null || isAmplifier(minus, out) ? null : a > b]
      }),
    )
  const outputs = shownOutputs(
    () => pins.supply(wires.at) > 0,
    () => levels(wires.at),
  )
  let state: DeviceState = {}
  let shown: DeviceState | null = null
  return {
    get state() {
      const now = outputs()
      if (now !== shown) {
        shown = now
        const isFedBack = HALVES.some(([, minus, out]) => isAmplifier(minus, out))
        state = now.why === null && isFedBack ? { ...now, why: 'feedback' } : now
      }
      return state
    },
    links: (at) =>
      pins
        .links(at, levels(at))
        .map((link) => ('volts' in link && link.volts > ROOM ? { ...link, volts: link.volts - ROOM } : link)),
  }
}
