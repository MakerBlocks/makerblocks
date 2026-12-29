import type { Device, Wires } from './devices'
import { ChipPins } from './logic'
import type { DeviceSpec, DeviceState } from './types'

/** From this many times a second on it is a pulse train to the circuit, and nobody waits for each of its edges. */
const FAST = 25
/** Its output resistance, and that of the pin that empties the capacitor, in ohms. */
const OUTPUT_OHMS = 20
const EMPTY_OHMS = 10
/** What the output of an NE555 stays below a supply of `from` volts or more, and below a smaller one, where only a CMOS one works. */
const ROOM = { from: 4.5, large: 1.2, small: 0.1 }

/** What pulls the capacitor: to which voltage, and through how many ohms. */
interface Source {
  volts: number
  ohms: number
}

/**
 * A 555 with its timing capacitor from THRES to a supply. The circuit around it says how fast that fills and empties; so it runs by itself
 * (TRIG on THRES), or gives one pulse each time TRIG goes low.
 * @param spec - its connections, by the names of its pins
 * @param wires - the pins
 * @returns the device; its state has `high`, `OUT` or nothing, and its `frequency` while it runs by itself
 */
export function makeTimer(spec: DeviceSpec, wires: Wires): Device {
  const pins = new ChipPins(spec)
  let isHigh = false
  /** The other state, while its sources are being asked for. */
  let probed: boolean | null = null
  /** The capacitor's voltage, at which time, and what pulls it while the output is low and while it is high. */
  let [volts, since] = [0, 0]
  let pulls: Record<'low' | 'high', Source | null> = { low: null, high: null }
  let supply = 0
  let isFree = false
  let next = Infinity
  let state: DeviceState = { high: '', frequency: null, why: 'power' }

  const farads = () => wires.capacitance('THRES') * 1e-12
  const pull = () => pulls[isHigh ? 'high' : 'low']
  // how long until the capacitor has a voltage, in milliseconds
  const timeTo = (target: number, from: number, source: Source | null): number => {
    if (!source) return Infinity
    const left = (target - source.volts) / (from - source.volts)
    if (!(left > 0 && left < 1)) return Infinity
    return -source.ohms * farads() * Math.log(left) * 1000
  }
  const voltsAt = (now: number): number => {
    const source = pull()
    if (farads() === 0) return wires.at('THRES') ?? 0
    if (!source) return volts
    return source.volts + (volts - source.volts) * Math.exp(-(now - since) / 1000 / (source.ohms * farads()))
  }
  const isReset = () => !pins.isHigh(wires.at, 'RESET')
  const trigger = (now: number) => (isFree ? voltsAt(now) : (wires.at('TRIG') ?? supply))
  // the train it settles to when it runs by itself
  const train = () => {
    if (!isFree || supply === 0 || isReset()) return null
    const high = timeTo((supply * 2) / 3, supply / 3, pulls.high)
    const low = timeTo(supply / 3, (supply * 2) / 3, pulls.low)
    const all = high + low
    return Number.isFinite(all) && all > 0 ? { duty: high / all, frequency: 1000 / all } : null
  }
  const plan = (now: number) => {
    const at = voltsAt(now)
    const wait = isHigh
      ? timeTo((supply * 2) / 3, at, pulls.high)
      : isFree
        ? timeTo(supply / 3, at, pulls.low)
        : Infinity
    next = now + wait
  }
  const turn = (now: number, to: boolean) => {
    volts = voltsAt(now)
    since = now
    isHigh = to
  }
  // the levels at its inputs now; a tolerance, because it comes exactly when a level is reached
  const look = (now: number) => {
    if (supply === 0 || isReset()) {
      if (isHigh) turn(now, false)
    } else if (trigger(now) <= supply / 3 + 1e-6) {
      if (!isHigh) turn(now, true)
    } else if (isHigh && voltsAt(now) >= (supply * 2) / 3 - 1e-6) turn(now, false)
  }
  const advance = (now: number) => {
    for (let i = 0; i < 1000 && next <= now; i++) {
      look(next)
      plan(next)
    }
  }
  const sourceWhile = (state: boolean): Source | null => {
    probed = state
    const source = wires.sourceAt('THRES')
    probed = null
    return source
  }
  const fast = () => {
    const found = train()
    return found && found.frequency >= FAST ? found : null
  }
  return {
    get state() {
      const found = train()
      const isOn = supply > 0 && (found && found.frequency >= FAST ? true : isHigh)
      const [high, frequency, why] = [isOn ? 'OUT' : '', found?.frequency ?? null, supply > 0 ? null : 'power']
      if (high !== state.high || frequency !== state.frequency || why !== state.why) state = { high, frequency, why }
      return state
    },
    isLive: true,
    pulse: fast,
    links: (at, isInHigh) => {
      const given = pins.supply(at)
      if (given === 0) return []
      const isUp = probed ?? (fast() ? isInHigh : isHigh)
      const minus = at('GND') ?? 0
      const room = given >= ROOM.from ? ROOM.large : ROOM.small
      return [
        { a: 'OUT', volts: minus + (isUp ? given - room : 0), ohms: OUTPUT_OHMS },
        ...(isUp ? [] : [{ a: 'DISCH', volts: minus, ohms: EMPTY_OHMS }]),
      ]
    },
    due: () => {
      const found = fast()
      if (!found) return next
      const [now, period] = [wires.now(), 1000 / found.frequency]
      const phase = (now / period) % 1
      return now + (phase < found.duty ? found.duty - phase : 1 - phase) * period
    },
    isWaking: () => !fast(),
    noticed: () => {
      const now = wires.now()
      const before = isHigh
      advance(now)
      volts = voltsAt(now)
      since = now
      supply = pins.supply(wires.at)
      isFree = wires.isJoined('TRIG', 'THRES')
      pulls = { low: sourceWhile(false), high: sourceWhile(true) }
      look(now)
      plan(now)
      return isHigh === before ? null : () => undefined
    },
  }
}
