import { netlistOf, type Netlist } from './electric'
import { insideOf, MODULES, type Join } from './modules'
import type { Circuit, DeviceSpec, Reach, Setting } from './types'

/** What is read of the wiring diagram: the shapes of `@makerblocks/boards`' `Diagram`, `Nets` and `PartDefinition`. */
export interface WiredPart {
  id: string
  part: string
  name: string
  config?: Record<string, Setting>
}
interface WiredPin {
  instance: WiredPart
  part: {
    kind: string
    element?: string
    pins: Record<string, { type: string }>
    params?: Partial<Record<string, { default?: Setting }>>
  }
  /** `firmwareId`: what the board's own modules call it, for a board that does not go by GPIO numbers. */
  pin: { id: string; type: string; volts?: number; gpio?: number; firmwareId?: number | string }
}
export interface Wiring {
  parts: WiredPart[]
  nets: { pins: Map<string, WiredPin>; netOf: Map<string, { pins: string[] }> }
  /** The I2C address of a part, or null. */
  addressOf: (part: WiredPart) => number | null
}

/** Below this a resistor in a line is not there to pull a pin to a supply. */
const PULL_OHMS = 1000

/** Parts that only join or hold others: nothing to simulate, nothing to say, nothing to see. */
export const UNSEEN_PARTS: ReadonlySet<string> = new Set([
  'resistor',
  'junction',
  'breadboard',
  'breadboard-half',
  'breadboard-rails',
])

// a resistor's value, in ohms
const resistanceOf = ({ instance, part }: Pick<WiredPin, 'instance' | 'part'>): number =>
  Number(instance.config?.resistance ?? part.params?.resistance?.default ?? 220)

// the name a part's behaviour gives one of its outputs
const outputOf = ({ instance, pin }: WiredPin): string | undefined =>
  Object.entries(MODULES[instance.part]?.behaviour?.outs ?? {}).find(([, name]) => name === pin.id)?.[0]

// a pin that always has its voltage: of the board or a battery, not what a part makes of another voltage
const isSupply = (wired: WiredPin): boolean =>
  wired.pin.type === 'power-out' && wired.pin.volts !== undefined && outputOf(wired) === undefined

/**
 * Follow a wire, through resistors in its line, to a GPIO, a supply or the output of another part.
 * @param wiring - the diagram
 * @param wiring.nets - what is joined to what
 * @param ref - `<instance>:<pin>` to start at
 * @param isStartSkipped - leave out what the pin's own wire reaches (what pulls it is behind a resistor)
 * @returns what it reaches with the least resistance
 */
function reachOf({ nets }: Wiring, ref: string, isStartSkipped = false): Reach {
  const open = [{ ref, ohms: 0 }]
  const seen = new Set<string>()
  while (open.length > 0) {
    open.sort((a, b) => a.ohms - b.ohms)
    const { ref: at, ohms } = open.shift() as { ref: string; ohms: number }
    if (seen.has(at)) continue
    const pins = nets.netOf.get(at)?.pins ?? [at]
    for (const pin of pins) seen.add(pin)
    const wired = pins.map((pin) => nets.pins.get(pin)).filter((pin) => pin !== undefined)
    if (ohms > 0 || !isStartSkipped) {
      const isSource = (pin: WiredPin) =>
        pin.part.kind === 'board' || Object.values(pin.part.pins).some(({ type }) => type === 'power-out')
      if (wired.some((pin) => pin.pin.type === 'ground' && isSource(pin))) return { volts: 0, ohms }
      const supply = wired.find(isSupply)
      if (supply?.pin.volts !== undefined) return { volts: supply.pin.volts, ohms }
      const board = wired.find((pin) => pin.part.kind === 'board' && pin.pin.gpio !== undefined)
      if (board?.pin.gpio !== undefined && !isStartSkipped) return { gpio: board.pin.gpio, ohms }
      for (const end of wired) {
        const out = outputOf(end)
        if (out !== undefined && !isStartSkipped) return { device: end.instance.id, pin: out, ohms }
      }
    }
    for (const { instance, part, pin } of wired) {
      if (part.element !== 'resistor') continue
      const own = resistanceOf({ instance, part })
      for (const other of Object.keys(part.pins)) {
        if (other !== pin.id) open.push({ ref: `${instance.id}:${other}`, ohms: ohms + Math.max(own, 0.001) })
      }
    }
  }
  return null
}

// what the settings of a part say, or its catalogue entry where they say nothing
const chosenOf = ({ instance, part }: Pick<WiredPin, 'instance' | 'part'>): Record<string, Setting> =>
  Object.fromEntries(
    Object.entries(part.params ?? {}).flatMap(([name, param]) => {
      const value = instance.config?.[name] ?? param?.default
      return value === undefined ? [] : [[name, value] as const]
    }),
  )

/**
 * Add the parts and wires of a diagram to what is joined on the board.
 * @param list - the net list of the board
 * @param wiring - the diagram
 * @param wiring.nets - what is joined to what
 */
function addWiring(list: Netlist, { nets }: Wiring): void {
  const names = new Map<unknown, string>()
  const nameOf = (ref: string): string => {
    const net = nets.netOf.get(ref)
    const known = names.get(net ?? ref)
    if (known !== undefined) return known
    const pins = net?.pins ?? [ref]
    const wired = pins.map((pin) => nets.pins.get(pin)).filter((pin) => pin !== undefined)
    const gpios = wired.flatMap(({ part, pin }) =>
      part.kind === 'board' && pin.gpio !== undefined ? [pin.gpio] : [],
    )
    const isGround = wired.some(
      ({ part, pin }) =>
        pin.type === 'ground' &&
        (part.kind === 'board' || Object.values(part.pins).some(({ type }) => type === 'power-out')),
    )
    const volts = isGround ? 0 : wired.find(isSupply)?.pin.volts
    let name = `net:${pins[0]}`
    if (volts !== undefined) {
      name = `rail:${volts}`
      list.rails[name] = volts
    } else if (gpios.length > 0) name = list.gpios[gpios[0]] ?? `gpio:${gpios[0]}`
    for (const gpio of gpios) list.gpios[gpio] = name
    names.set(net ?? ref, name)
    return name
  }
  const seen = new Set<string>()
  for (const [ref, wired] of nets.pins) {
    // also a pin of the board that has a wire only to another one
    if (wired.part.kind === 'board') nameOf(ref)
    if (wired.part.kind === 'board' || seen.has(wired.instance.id)) continue
    seen.add(wired.instance.id)
    const { id } = wired.instance
    if (wired.part.element === 'resistor') {
      const [a, b] = Object.keys(wired.part.pins).map((pin) => nameOf(`${id}:${pin}`))
      list.resistors.push({ a, b, ohms: resistanceOf(wired) })
      continue
    }
    const behaviour = MODULES[wired.instance.part]?.behaviour
    if (!behaviour) continue
    const pins = { ...behaviour.pins, ...behaviour.outs }
    const all =
      Object.keys(behaviour.pins).length > 0
        ? pins
        : Object.fromEntries(Object.keys(wired.part.pins).map((p) => [p, p]))
    list.pins[id] = Object.fromEntries(Object.entries(all).map(([name, pin]) => [name, nameOf(`${id}:${pin}`)]))
  }
}

// a wiring in which every pin of the board has a number: a micro:bit's are those of its edge
function numbered(wiring: Wiring): Wiring {
  const pins = Array.from(wiring.nets.pins, ([ref, wired]): [string, WiredPin] => {
    const { part, pin } = wired
    if (part.kind !== 'board' || pin.gpio !== undefined || typeof pin.firmwareId !== 'number') return [ref, wired]
    return [ref, { ...wired, pin: { ...pin, gpio: pin.firmwareId } }]
  })
  return { ...wiring, nets: { ...wiring.nets, pins: new Map(pins) } }
}

/**
 * The hardware a program runs on: the board with what sits on it, and the parts wired to it.
 * @param board - the board's id
 * @param diagram - the wiring diagram, or null without one
 * @param settings - the board's settings (`led-pin`)
 * @returns the circuit for the simulator
 */
export function buildCircuit(board: string, diagram: Wiring | null, settings: Record<string, Setting> = {}): Circuit {
  const wiring = diagram && numbered(diagram)
  const devices: DeviceSpec[] = []
  const notSimulated: string[] = []
  const pulls: Record<number, number> = {}
  const used: Record<string, string> = {}
  const joinOf = (join: Join): Reach => {
    if (join === 'gnd') return { volts: 0, ohms: 0 }
    if (join === '3v3') return { volts: 3.3, ohms: 0 }
    if (typeof join === 'number') return { gpio: join, ohms: 0 }
    if ('module' in join) return { device: `board/${join.module}`, pin: join.out, ohms: 0 }
    // a board is in nothing that could join its pins
    if ('pin' in join) return null
    const gpio = Number(settings[join.setting] ?? join.default)
    used[join.setting] = String(gpio)
    return { gpio, ohms: 0 }
  }
  const own = MODULES[board]
  for (const { path, use, name, module, connect } of own ? insideOf(own) : []) {
    const { behaviour } = module
    if (!behaviour) continue
    const names = Object.entries(behaviour.pins)
    const joins =
      names.length > 0
        ? names.flatMap(([name, pin]) => (Object.hasOwn(connect, pin) ? [[name, connect[pin]] as const] : []))
        : Object.entries(connect)
    const pins = Object.fromEntries(joins.map(([name, join]) => [name, joinOf(join)]))
    devices.push({
      id: `board/${path}`,
      module: use,
      name,
      is: behaviour.is,
      settings: behaviour.settings,
      pins,
    })
  }
  for (const [id, none] of Object.entries(own?.settings ?? {})) {
    if (id in settings && settings[id] !== none) used[id] = String(settings[id])
  }
  const nets = netlistOf(devices)
  if (wiring) addWiring(nets, wiring)
  for (const part of wiring?.parts ?? []) {
    if (!wiring || part.part === board) continue
    const behaviour = MODULES[part.part]?.behaviour
    const own = Array.from(wiring.nets.pins.values()).filter((pin) => pin.instance.id === part.id)
    if (!behaviour) {
      // a battery does all it does through its voltage
      const isSupply = own.length > 0 && own.every(({ pin }) => pin.type === 'power-out' || pin.type === 'ground')
      if (!UNSEEN_PARTS.has(part.part) && !isSupply) notSimulated.push(part.name)
      continue
    }
    const names =
      Object.keys(behaviour.pins).length > 0
        ? behaviour.pins
        : Object.fromEntries(own.map(({ pin }) => [pin.id, pin.id]))
    const pins = Object.fromEntries(
      Object.entries(names).map(([name, pin]) => [name, reachOf(wiring, `${part.id}:${pin}`)]),
    )
    const address = wiring.addressOf(part)
    const chosen = own.length > 0 ? chosenOf(own[0]) : {}
    devices.push({
      id: part.id,
      module: part.part,
      name: part.name,
      is: behaviour.is,
      settings: { ...behaviour.settings, ...chosen, ...(address === null ? {} : { address }) },
      pins,
    })
  }
  for (const [ref, { part, pin }] of wiring?.nets.pins ?? []) {
    if (!wiring || part.kind !== 'board' || pin.gpio === undefined) continue
    const pull = reachOf(wiring, ref, true)
    if (pull && 'volts' in pull && pull.ohms >= PULL_OHMS) pulls[pin.gpio] = pull.volts
  }
  return { board, devices, settings: used, pulls, nets, notSimulated }
}
