import type { Reach } from './types'

/**
 * What a device is between its pins at the moment: a resistor, a diode when there is a `drop` (from a to b only), or a voltage that it
 * gives itself.
 */
export type Link = { a: string; b: string; ohms: number; drop?: number } | { a: string; volts: number; ohms: number }

/** The voltage at a pin of a device, by the name its behaviour gives it; null where nothing gives it one. */
export type VoltsAt = (pin: string) => number | null

/** What is joined to what. A net is named by any string. */
export interface Netlist {
  /** The nets of the supplies: net -> volts. */
  rails: Record<string, number>
  /** GPIO -> its net. */
  gpios: Record<number, string>
  resistors: { a: string; b: string; ohms: number }[]
  /** Device -> pin of its behaviour -> net. */
  pins: Partial<Record<string, Partial<Record<string, string>>>>
  /** The outputs of devices that say their voltage by themselves (`Device.volts`). */
  outs: { net: string; device: string; pin: string }[]
}

/** A pin of the board as the circuit sees it. */
export interface PinDrive {
  output: boolean
  level: 0 | 1
  /** 0 none, 1 to ground, 2 to 3.3 V. */
  pull: number
  pwm: Pulse | null
}

/** A pulse train: the share of the time it is high, and how often it repeats, in Hz. */
export interface Pulse {
  duty: number
  frequency: number
}

/** A moment of the pulse trains in a group: how much of the time it is, and the voltages then. */
export interface Phase {
  share: number
  at: VoltsAt
}

interface Member {
  id: string
  /** `isHigh`: in this half of its own pulse train. */
  links: (at: VoltsAt, isHigh: boolean) => Link[]
  /** The pulse train that it makes by itself now. */
  pulse?: () => Pulse | null
  /** Its links change by themselves, with the time. */
  isLive?: boolean
  /** Its links depend on the voltages. */
  isSwitch?: boolean
}

/** A pulse train and what makes it: a pin of the board, or a device. */
interface Train extends Pulse {
  of: number | string
}

/** The end of an element: the number of a net in its group, or a supply. */
type End = { net: number } | { rail: number }

/** A link with its ends found. */
interface Element {
  a: End
  b: End
  ohms: number
  /** What it takes off the voltage from a to b. */
  drop: number
  /** An open diode: next to nothing goes through. */
  isOpen: boolean
}

const GROUND: End = { rail: 0 }

/** The resistance of a pin of the board that gives a voltage, of its pull resistors, and of a joint. */
const PIN = 30
const PULL = 45000
const JOINT = 0.01
/** Of an output that says its voltage by itself. */
const OUTPUT = 0.1
/** What an open diode lets through, so that a voltage spreads along a row of them. It counts as nothing otherwise. */
const LEAK = 1e7
/** Rounds until everything that switches has found its state. */
const ROUNDS = 60
/** How hard a net is pulled at to see how it gives way, in ohms. */
const PROBE = 1e5
/** The largest resistor that a bus still works through, in ohms. */
const IN_LINE = 1000
/** Pulse trains in one group that are followed; more count as their average. */
const PULSES = 3

const namesIn = (pins: Partial<Record<string, string>> = {}): string[] =>
  Object.values(pins).filter((net) => net !== undefined)

/** The voltages of a group's nets, by their numbers; NaN for one that has none. */
type Volts = Float64Array

/** Nets that have something between them, apart from the supplies. */
class Group {
  readonly nets = new Map<string, number>()
  readonly gpios: number[] = []
  readonly resistors: Netlist['resistors'] = []
  readonly members: Member[] = []
  readonly outs: Netlist['outs'] = []
  /** Something in it may change by itself, with the time or with another group. */
  isLive = false
  /** While it is being worked out: what is known so far. */
  soFar: Volts | null = null
  solved: { at: number; version: number; phases: { share: number; volts: Volts }[] } | null = null
  /** What it ended with last, for each set of high pulse trains: which diodes conducted, and the voltages. */
  readonly last = new Map<number, { conducting: Set<string>; volts: Volts }>()
  /** The equations, a row per net, and what flows into it. */
  rows = new Float64Array()
}

/**
 * The net list of devices that are only known by what each pin reaches.
 * @param devices - their connections
 * @param pulls - GPIO -> the supply a resistor pulls it to
 * @returns the net list
 */
export function netlistOf(
  devices: { id: string; pins: Record<string, Reach> }[],
  pulls: Record<number, number> = {},
): Netlist {
  const list: Netlist = { rails: {}, gpios: {}, resistors: [], pins: {}, outs: [] }
  const railOf = (volts: number) => {
    list.rails[`rail:${volts}`] = volts
    return `rail:${volts}`
  }
  for (const { id, pins } of devices) {
    list.pins[id] = Object.fromEntries(
      Object.entries(pins).map(([pin, reach]) => {
        const own = `${id}:${pin}`
        if (!reach) return [pin, own]
        let end = own
        if ('gpio' in reach) end = list.gpios[reach.gpio] ??= `gpio:${reach.gpio}`
        else if ('volts' in reach) end = railOf(reach.volts)
        else {
          end = `${reach.device}:${reach.pin}`
          if (!list.outs.some(({ net }) => net === end))
            list.outs.push({ net: end, device: reach.device, pin: reach.pin })
        }
        if (reach.ohms === 0) return [pin, end]
        list.resistors.push({ a: own, b: end, ohms: reach.ohms })
        return [pin, own]
      }),
    )
  }
  for (const [gpio, volts] of Object.entries(pulls)) {
    const net = (list.gpios[Number(gpio)] ??= `gpio:${gpio}`)
    list.resistors.push({ a: net, b: railOf(volts), ohms: 10000 })
  }
  return list
}

/**
 * The voltages of a circuit at rest, worked out when somebody asks: supplies, resistors, diodes, switches and what gives a voltage. It
 * knows no time: a capacitor or a coil is nothing to it. Of a pulse train it looks at both halves.
 */
export class Electric {
  readonly #list: Netlist
  readonly #groups = new Map<string, Group>()
  /** Device -> its pins. */
  readonly #ends = new Map<string, Partial<Record<string, End>>>()
  readonly #pinOf: (gpio: number) => PinDrive | undefined
  readonly #outOf: (device: string, pin: string) => number | null
  readonly #now: () => number
  /** The groups with switches in them. */
  readonly #switching = new Set<Group>()
  /** The nets with a small resistor between them. */
  readonly #inLine: [string, string][]
  /** Counts the changes. */
  #version = 0
  /** What pulls at a net to see how it gives way. */
  #probe: Element | null = null

  /**
   * @param list - what is joined
   * @param members - the devices that are something between their pins
   * @param sources - where the voltages come from
   * @param sources.pinOf - a pin of the board
   * @param sources.outOf - the voltage of an output that says it by itself
   * @param sources.now - the simulated time
   */
  constructor(
    list: Netlist,
    members: Member[],
    sources: {
      pinOf: (gpio: number) => PinDrive | undefined
      outOf: (device: string, pin: string) => number | null
      now: () => number
    },
  ) {
    this.#list = list
    this.#pinOf = sources.pinOf
    this.#outOf = sources.outOf
    this.#now = sources.now
    this.#inLine = list.resistors.filter(({ ohms }) => ohms <= IN_LINE).map(({ a, b }) => [a, b])
    const root = new Map<string, string>()
    const find = (net: string): string => {
      const up = root.get(net) ?? net
      if (up === net) return net
      const top = find(up)
      root.set(net, top)
      return top
    }
    const isRail = (net: string) => Object.hasOwn(list.rails, net)
    const join = (nets: string[]) => {
      const [first, ...rest] = nets.filter((net) => !isRail(net))
      for (const net of rest) root.set(find(net), find(first))
    }
    const groupOf = (net: string): Group => {
      const top = find(net)
      const group = this.#groups.get(top) ?? new Group()
      this.#groups.set(top, group)
      return group
    }
    const netsOf = ({ id }: Member) => namesIn(list.pins[id])
    for (const { a, b } of list.resistors) join([a, b])
    for (const member of members) join(netsOf(member))
    for (const [gpio, net] of Object.entries(list.gpios)) if (!isRail(net)) groupOf(net).gpios.push(Number(gpio))
    for (const resistor of list.resistors) {
      const net = [resistor.a, resistor.b].find((end) => !isRail(end))
      if (net !== undefined) groupOf(net).resistors.push(resistor)
    }
    for (const member of members) {
      const net = netsOf(member).find((end) => !isRail(end))
      if (net === undefined) continue
      const group = groupOf(net)
      group.members.push(member)
      if (member.isLive) group.isLive = true
    }
    for (const out of list.outs) {
      if (isRail(out.net)) continue
      const group = groupOf(out.net)
      group.outs.push(out)
      group.isLive = true
    }
    // every net finds its group by its own name from here on
    const all = new Set([
      ...Object.values(list.gpios),
      ...list.resistors.flatMap(({ a, b }) => [a, b]),
      ...Object.values(list.pins).flatMap(namesIn),
    ])
    const byNet = new Map(Array.from(all, (net) => [net, isRail(net) ? null : groupOf(net)] as const))
    this.#groups.clear()
    for (const [net, group] of byNet) {
      if (!group) continue
      group.nets.set(net, group.nets.size)
      this.#groups.set(net, group)
    }
    for (const group of this.#groups.values()) {
      if (group.members.some(({ isSwitch }) => isSwitch)) this.#switching.add(group)
      if (group.rows.length === 0) group.rows = new Float64Array(group.nets.size * (group.nets.size + 1))
    }
    for (const [id, pins = {}] of Object.entries(list.pins)) {
      const ends = Object.entries(pins).flatMap(([pin, net]) => (net === undefined ? [] : [[pin, this.#endOf(net)]]))
      this.#ends.set(id, Object.fromEntries(ends) as Record<string, End>)
    }
  }

  #endOf(net: string): End {
    return Object.hasOwn(this.#list.rails, net)
      ? { rail: this.#list.rails[net] }
      : { net: this.#groups.get(net)?.nets.get(net) ?? 0 }
  }

  /**
   * Something about a pin of the board changed.
   * @param gpio - its number
   */
  pinChanged(gpio: number): void {
    this.#version++
    const group = this.#groups.get(this.#list.gpios[gpio])
    if (group) group.solved = null
  }

  /**
   * Counts the changes.
   * @returns the number of them
   */
  get version(): number {
    return this.#version
  }

  /** Something about any device changed. */
  changed(): void {
    this.#version++
    for (const group of this.#groups.values()) group.solved = null
  }

  /** Work out what has switches in it: what it remembers comes from every change, not only from those that somebody asks about. */
  keepUp(): void {
    for (const group of this.#switching) this.#solve(group)
  }

  /**
   * The voltage of a pin of the board that gives none itself.
   * @param gpio - its number
   * @returns volts, null where nothing gives it a level
   */
  input(gpio: number): number | null {
    if (gpio in this.#list.gpios) return this.#average(this.#list.gpios[gpio])
    const pull = this.#pinOf(gpio)?.pull ?? 0
    return pull === 0 ? null : pull === 2 ? 3.3 : 0
  }

  /**
   * The voltage a pin of the board has at this moment, where a device gives it a pulse train.
   * @param gpio - its number
   * @returns volts, null where nothing gives it a level
   */
  level(gpio: number): number | null {
    const train = this.trainAt(gpio)
    if (!train) return this.input(gpio)
    return (this.#now() / train.period) % 1 < train.duty ? train.high : train.low
  }

  /**
   * The pulse train on a pin of the board that something else makes.
   * @param gpio - its number
   * @returns how long it is in milliseconds, the share of that it begins with, and the voltages in it and after it; null for none
   */
  trainAt(gpio: number): { period: number; duty: number; high: number | null; low: number | null } | null {
    const net = this.#list.gpios[gpio]
    const group = this.#groups.get(net)
    const [first] = this.#pulses(group)
    if (!group || !(first as Train | undefined)) return null
    const [low, high] = this.#solve(group).map(({ volts }) => voltsAt(this.#endOf(net), volts))
    return { period: 1000 / first.frequency, duty: first.duty, high, low }
  }

  /**
   * The voltage at a device's pin; of a pulse train its average.
   * @param device - its id
   * @param pin - the name of its pin
   * @returns volts, null where nothing gives it one
   */
  at(device: string, pin: string): number | null {
    return this.#average(this.#list.pins[device]?.[pin])
  }

  /**
   * The voltages at a device in each half of the pulse trains around it.
   * @param device - its id
   * @returns the phases; one when there is no pulse train
   */
  phases(device: string): Phase[] {
    const pins = this.#ends.get(device) ?? {}
    const group = this.#groupAt(device)
    const phases = group ? this.#solve(group) : [{ share: 1, volts: new Float64Array() }]
    return phases.map(({ share, volts }) => ({ share, at: (pin) => voltsAt(pins[pin], volts) }))
  }

  /**
   * Whether a wire is on a pin.
   * @param device - its id
   * @param pin - the name of its pin
   * @returns true when something else is on its net
   */
  isWired(device: string, pin: string): boolean {
    const net = this.#list.pins[device]?.[pin]
    if (net === undefined) return false
    if (Object.hasOwn(this.#list.rails, net) || Object.values(this.#list.gpios).includes(net)) return true
    const ends = [
      ...this.#list.resistors.flatMap(({ a, b }) => [a, b]),
      ...Object.values(this.#list.pins).flatMap(namesIn),
      ...this.#list.outs.filter((out) => out.device !== device).map((out) => out.net),
    ]
    return ends.filter((end) => end === net).length > 1
  }

  /**
   * The nets that are one wire to a bus on a pin of the board: small resistors are in the way of none.
   * @param gpio - the pin's number
   * @param passes - the pairs of nets that devices join
   * @returns their names; none when nothing is on the pin
   */
  along(gpio: number, passes: () => [string, string][]): Set<string> {
    return this.#wire(this.#list.gpios[gpio], passes)
  }

  /**
   * The pin of the board that a net is on as part of a bus.
   * @param net - its name
   * @param passes - the pairs of nets that devices join
   * @returns its number, null for none
   */
  gpioAlong(net: string, passes: () => [string, string][]): number | null {
    const wire = this.#wire(net, passes)
    const found = Object.entries(this.#list.gpios).find(([, own]) => wire.has(own))
    return found ? Number(found[0]) : null
  }

  #wire(from: string | undefined, passes: () => [string, string][]): Set<string> {
    const joined = passes()
    const wire = new Set(from === undefined ? [] : [from])
    for (const net of wire) {
      if (Object.hasOwn(this.#list.rails, net)) wire.delete(net)
      else {
        for (const [a, b] of [...this.#inLine, ...joined]) {
          if (a === net) wire.add(b)
          else if (b === net) wire.add(a)
        }
      }
    }
    return wire
  }

  /**
   * Whether two pins of a device are joined, directly or by resistors.
   * @param device - its id
   * @param pin - one of them
   * @param other - the pin it may be joined to
   * @returns not by way of a supply
   */
  isJoined(device: string, pin: string, other: string): boolean {
    const { [pin]: from, [other]: to } = this.#list.pins[device] ?? {}
    if (from === undefined || to === undefined) return false
    const seen = new Set([from])
    for (const net of seen) {
      if (net === to) return true
      if (Object.hasOwn(this.#list.rails, net)) continue
      for (const { a, b } of this.#list.resistors) {
        if (a === net) seen.add(b)
        else if (b === net) seen.add(a)
      }
    }
    return false
  }

  /**
   * What the circuit is to a pin: a voltage behind a resistance (Thévenin).
   * @param device - its id
   * @param pin - the name of its pin
   * @returns null where nothing gives it a voltage
   */
  sourceAt(device: string, pin: string): { volts: number; ohms: number } | null {
    const end = this.#ends.get(device)?.[pin]
    const net = this.#list.pins[device]?.[pin]
    const group = net === undefined ? undefined : this.#groups.get(net)
    if (!end || !group || !('net' in end)) return null
    const ask = (): number | null => {
      const volts = voltsAt(end, this.#settle(group, [], 0))
      group.soFar = null
      return volts
    }
    const volts = ask()
    if (volts === null) return null
    this.#probe = { a: end, b: GROUND, ohms: PROBE, drop: volts + 1, isOpen: false }
    const moved = (ask() ?? volts) - volts
    this.#probe = null
    group.solved = null
    return { volts, ohms: moved >= 1 ? Infinity : (PROBE * moved) / (1 - moved) }
  }

  /**
   * The devices that have to do with a pin of the board.
   * @param gpio - its number
   * @returns their ids
   */
  devicesAround(gpio: number): string[] {
    return this.#groups.get(this.#list.gpios[gpio])?.members.map(({ id }) => id) ?? []
  }

  /**
   * How often the pulse trains around a device repeat.
   * @param device - its id
   * @returns in Hz, of the first one; null without any
   */
  frequency(device: string): number | null {
    const [first] = this.#pulses(this.#groupAt(device))
    return (first as Train | undefined)?.frequency ?? null
  }

  /**
   * The pins of the board that have an influence on a device.
   * @param device - its id
   * @returns GPIO numbers
   */
  gpiosAround(device: string): readonly number[] {
    return this.#groupAt(device)?.gpios ?? []
  }

  #groupAt(device: string): Group | undefined {
    return namesIn(this.#list.pins[device])
      .map((net) => this.#groups.get(net))
      .find((group) => group !== undefined)
  }

  #average(net: string | undefined): number | null {
    if (net === undefined) return null
    if (Object.hasOwn(this.#list.rails, net)) return this.#list.rails[net]
    const group = this.#groups.get(net)
    if (!group) return null
    const end = this.#endOf(net)
    let [all, sum] = [0, 0]
    for (const { share, volts } of this.#solve(group)) {
      const at = voltsAt(end, volts)
      if (at === null) continue
      all += share
      sum += share * at
    }
    return all === 0 ? null : sum / all
  }

  #pulses(group: Group | undefined): Train[] {
    const pins = (group?.gpios ?? []).map((of) => ({ of, pulse: this.#pinOf(of)?.pwm }))
    const own = (group?.members ?? []).map(({ id, pulse }) => ({ of: id, pulse: pulse?.() }))
    return [...pins, ...own]
      .flatMap(({ of, pulse }) => (pulse && pulse.duty > 0 && pulse.duty < 1 ? [{ of, ...pulse }] : []))
      .slice(0, PULSES)
  }

  #solve(group: Group): { share: number; volts: Volts }[] {
    const now = this.#now()
    // one of its own outputs asks
    if (group.soFar) return [{ share: 1, volts: group.soFar }]
    const { solved } = group
    if (solved && (!group.isLive || (solved.at === now && solved.version === this.#version))) return solved.phases
    const pulses = this.#pulses(group)
    const phases = Array.from({ length: 1 << pulses.length }, (_, highs) => {
      const share = pulses.reduce((product, { duty }, i) => product * (highs & (1 << i) ? duty : 1 - duty), 1)
      return { share, volts: this.#settle(group, pulses, highs) }
    })
    group.soFar = null
    group.solved = { at: now, version: this.#version, phases }
    return phases
  }

  // what the pins of the board give, in one phase
  #given(group: Group, pulses: Train[], highs: number): Element[] {
    const given = group.resistors.map(({ a, b, ohms }): Element => ({
      a: this.#endOf(a),
      b: this.#endOf(b),
      ohms: Math.max(JOINT, ohms),
      drop: 0,
      isOpen: false,
    }))
    if (this.#probe) given.push(this.#probe)
    for (const gpio of group.gpios) {
      const pin = this.#pinOf(gpio)
      if (!pin) continue
      const a = this.#endOf(this.#list.gpios[gpio])
      const give = (volts: number, ohms: number) => given.push({ a, b: GROUND, ohms, drop: volts, isOpen: false })
      const i = pulses.findIndex((train) => train.of === gpio)
      if (i >= 0) give(highs & (1 << i) ? 3.3 : 0, PIN)
      else if (pin.pwm) give(pin.pwm.duty * 3.3, PIN)
      else if (pin.output) give(pin.level * 3.3, PIN)
      else if (pin.pull > 0) give(pin.pull === 2 ? 3.3 : 0, PULL)
    }
    return given
  }

  // solves again and again until every diode and every switch that depends on a voltage has found its state
  #settle(group: Group, pulses: Train[], highs: number): Volts {
    const given = this.#given(group, pulses, highs)
    const last = group.last.get(highs) ?? {
      conducting: new Set<string>(),
      volts: new Float64Array(group.nets.size).fill(NaN),
    }
    group.last.set(highs, last)
    const { conducting } = last
    // a circuit that remembers goes on from where it was
    let known = last.volts
    for (let round = 0; round < ROUNDS; round++) {
      const elements = [...given]
      group.soFar = known
      for (const { net, device, pin } of group.outs) {
        const volts = this.#outOf(device, pin)
        if (volts !== null)
          elements.push({ a: this.#endOf(net), b: GROUND, ohms: OUTPUT, drop: volts, isOpen: false })
      }
      const diodes: { key: string; element: Element; drop: number }[] = []
      for (const { id, links } of group.members) {
        const pins = this.#ends.get(id) ?? {}
        const now = known
        const train = pulses.findIndex(({ of }) => of === id)
        const isHigh = train >= 0 && (highs & (1 << train)) !== 0
        links((pin) => voltsAt(pins[pin], now), isHigh).forEach((link, i) => {
          const a = pins[link.a]
          const b = 'volts' in link ? GROUND : pins[link.b]
          if (!a || !b || !Number.isFinite(link.ohms)) return
          const ohms = Math.max(JOINT, link.ohms)
          if ('volts' in link || link.drop === undefined) {
            elements.push({ a, b, ohms, drop: 'volts' in link ? link.volts : 0, isOpen: false })
            return
          }
          const key = `${id}#${i}`
          const element = conducting.has(key)
            ? { a, b, ohms, drop: link.drop, isOpen: false }
            : { a, b, ohms: LEAK, drop: 0, isOpen: true }
          elements.push(element)
          diodes.push({ key, element, drop: link.drop })
        })
      }
      const volts = voltagesOf(group, elements)
      let isSettled = true
      for (const { key, element, drop } of diodes) {
        const across = (voltsAt(element.a, volts) ?? 0) - (voltsAt(element.b, volts) ?? 0)
        const isOn = across > drop + 1e-6
        if (isOn === !element.isOpen || Math.abs(across - drop) <= 1e-6) continue
        isSettled = false
        if (isOn) conducting.add(key)
        else conducting.delete(key)
      }
      forgetLoose(elements, volts)
      // NaN is NaN here
      isSettled &&= volts.every((n, i) => Object.is(n, known[i]) || Math.abs(n - known[i]) < 1e-4)
      known = volts
      if (isSettled) break
    }
    last.volts = known
    return known
  }
}

const voltsAt = (end: End | undefined, volts: Volts): number | null => {
  if (!end) return null
  if ('rail' in end) return end.rail
  const at = volts[end.net] ?? NaN
  return Number.isNaN(at) ? null : at
}

// Kirchhoff: what flows into a net flows out of it
function voltagesOf(group: Group, elements: Element[]): Volts {
  const count = group.nets.size
  const { rows } = group
  const width = count + 1
  rows.fill(0)
  // next to nothing goes to ground everywhere, so that a loose net has a voltage too
  for (let i = 0; i < count; i++) rows[i * width + i] = 1e-12
  for (const { a, b, ohms, drop } of elements) {
    const flow = 1 / ohms
    if ('net' in a) {
      const row = a.net * width
      rows[row + a.net] += flow
      rows[row + count] += flow * (drop + ('rail' in b ? b.rail : 0))
      if ('net' in b) rows[row + b.net] -= flow
    }
    if ('net' in b) {
      const row = b.net * width
      rows[row + b.net] += flow
      rows[row + count] += flow * (('rail' in a ? a.rail : 0) - drop)
      if ('net' in a) rows[row + a.net] -= flow
    }
  }
  // a net has more to itself than to any other: the largest number of each column is where it is needed already
  for (let i = 0; i < count; i++) {
    const from = i * width
    for (let row = from + width; row < count * width; row += width) {
      const share = rows[row + i] / rows[from + i]
      if (share === 0) continue
      for (let column = i; column <= count; column++) rows[row + column] -= share * rows[from + column]
    }
  }
  const volts = new Float64Array(count)
  for (let i = count - 1; i >= 0; i--) {
    let sum = rows[i * width + count]
    for (let j = i + 1; j < count; j++) sum -= rows[i * width + j] * volts[j]
    volts[i] = sum / rows[i * width + i]
  }
  // no more digits than are meant
  return volts.map((n) => Math.round(n * 1e6) / 1e6)
}

// a net has no voltage when nothing but open diodes gives it one
function forgetLoose(elements: Element[], volts: Volts): void {
  const held = new Uint8Array(volts.length)
  let isMore = true
  while (isMore) {
    isMore = false
    for (const { a, b, isOpen } of elements) {
      if (isOpen) continue
      const [one, two] = ['rail' in a || held[a.net] === 1, 'rail' in b || held[b.net] === 1]
      if (one === two) continue
      const loose = one ? b : a
      if ('net' in loose) held[loose.net] = 1
      isMore = true
    }
  }
  held.forEach((isHeld, i) => {
    if (!isHeld) volts[i] = NaN
  })
}
