import { netlistOf, type Netlist } from './electric'
import { insideOf, MODULES, type Join, type Module } from './modules'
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

type Behaviour = NonNullable<Module['behaviour']>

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

// what the pins of something inside a module are joined to, by the names its behaviour gives them
function joinsOf(behaviour: Behaviour, connect: Record<string, Join>): [string, Join][] {
  const names = Object.entries(behaviour.pins)
  if (names.length === 0) return Object.entries(connect)
  return names.flatMap(([name, pin]) => (Object.hasOwn(connect, pin) ? [[name, connect[pin]]] : []))
}

// what does not depend on where the module around it is: its supply, and what is beside it there
function joinInside(outer: string, join: Join): Reach {
  if (join === 'gnd') return { volts: 0, ohms: 0 }
  if (join === '3v3') return { volts: 3.3, ohms: 0 }
  if (typeof join === 'object' && 'module' in join)
    return { device: `${outer}/${join.module}`, pin: join.out, ohms: 0 }
  return null
}

// the devices of what is inside a module
const devicesIn = (outer: string, module: Module, reachAt: (join: Join) => Reach): DeviceSpec[] =>
  insideOf(module).flatMap(({ path, use, name, module: { behaviour }, connect }) =>
    behaviour
      ? [
          {
            id: `${outer}/${path}`,
            module: use,
            name,
            is: behaviour.is,
            settings: behaviour.settings,
            pins: Object.fromEntries(joinsOf(behaviour, connect).map(([pin, join]) => [pin, reachAt(join)])),
          },
        ]
      : [],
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
    const module = MODULES[wired.instance.part]
    for (const { path, module: inner, connect } of module ? insideOf(module) : []) {
      if (!inner.behaviour) continue
      const netAt = (join: Join): string | null => {
        const reach = joinInside(id, join)
        if (typeof join === 'object' && 'pin' in join) return nameOf(`${id}:${join.pin}`)
        if (reach && 'volts' in reach) {
          list.rails[`rail:${reach.volts}`] = reach.volts
          return `rail:${reach.volts}`
        }
        if (!reach || !('device' in reach)) return null
        const net = `${reach.device}:${reach.pin}`
        if (!list.outs.some((out) => out.net === net)) list.outs.push({ net, device: reach.device, pin: reach.pin })
        return net
      }
      list.pins[`${id}/${path}`] = Object.fromEntries(
        joinsOf(inner.behaviour, connect).map(([pin, join]) => [pin, netAt(join) ?? `${id}/${path}:${pin}`]),
      )
    }
    const behaviour = module?.behaviour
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
 * The leads of the ribbon cables: a ribbon is one wire in the diagram, and `<pin>.<lead>` of the part at its end is a pin of its own.
 * @param wiring - the diagram, every pin of the board with a number
 * @param ribbons - the sockets of the board
 * @returns the diagram with these pins on the wires that the leads are on
 */
function withLeads(wiring: Wiring, ribbons: NonNullable<Module['ribbons']>): Wiring {
  const { nets } = wiring
  const pins = new Map(nets.pins)
  const netOf = new Map(nets.netOf)
  const padOf = (gpio: number) =>
    Array.from(nets.pins).find(([, { part, pin }]) => part.kind === 'board' && pin.gpio === gpio)?.[0]
  for (const [ref, { part, pin }] of nets.pins) {
    const leads = part.kind === 'board' && Object.hasOwn(ribbons, pin.id) ? ribbons[pin.id] : null
    if (!leads) continue
    for (const end of nets.netOf.get(ref)?.pins ?? []) {
      const wired = nets.pins.get(end)
      if (!wired || wired.part.kind === 'board') continue
      for (const [lead, gpio] of Object.entries(leads)) {
        const pad = padOf(gpio)
        if (pad === undefined) continue
        const own = `${end}.${lead}`
        pins.set(own, { ...wired, pin: { id: `${wired.pin.id}.${lead}`, type: 'passive' } })
        const net = { pins: [...(netOf.get(pad)?.pins ?? [pad]), own] }
        for (const one of net.pins) netOf.set(one, net)
      }
    }
  }
  return { ...wiring, nets: { pins, netOf } }
}

/**
 * The hardware a program runs on: the board with what sits on it, and the parts wired to it.
 * @param board - the board's id
 * @param diagram - the wiring diagram, or null without one
 * @param settings - the board's settings (`led-pin`)
 * @returns the circuit for the simulator
 */
export function buildCircuit(board: string, diagram: Wiring | null, settings: Record<string, Setting> = {}): Circuit {
  const own = MODULES[board]
  const wiring = diagram && withLeads(numbered(diagram), own?.ribbons ?? {})
  const notSimulated: string[] = []
  const hosts: NonNullable<Circuit['hosts']> = []
  const pulls: Record<number, number> = {}
  const used: Record<string, string> = {}
  const joinOf = (join: Join): Reach => {
    if (typeof join === 'number') return { gpio: join, ohms: 0 }
    if (typeof join !== 'object' || !('setting' in join)) return joinInside('board', join)
    const gpio = Number(settings[join.setting] ?? join.default)
    used[join.setting] = String(gpio)
    return { gpio, ohms: 0 }
  }
  const devices = own ? devicesIn('board', own, joinOf) : []
  for (const [id, none] of Object.entries(own?.settings ?? {})) {
    if (id in settings && settings[id] !== none) used[id] = String(settings[id])
  }
  const nets = netlistOf(devices)
  for (const [gpio, ohms] of Object.entries(own?.pulls ?? {})) {
    nets.rails['rail:3.3'] = 3.3
    nets.resistors.push({ a: (nets.gpios[Number(gpio)] ??= `gpio:${gpio}`), b: 'rail:3.3', ohms })
  }
  if (wiring) addWiring(nets, wiring)
  for (const part of wiring?.parts ?? []) {
    if (!wiring || part.part === board) continue
    const module = MODULES[part.part]
    const inside = module
      ? devicesIn(part.id, module, (join) =>
          typeof join === 'object' && 'pin' in join
            ? reachOf(wiring, `${part.id}:${join.pin}`)
            : joinInside(part.id, join),
        )
      : []
    if (inside.length > 0) hosts.push({ id: part.id, module: part.part, name: part.name })
    devices.push(...inside)
    const behaviour = module?.behaviour
    const own = Array.from(wiring.nets.pins.values()).filter((pin) => pin.instance.id === part.id)
    if (!behaviour) {
      // a battery does all it does through its voltage
      const isSupply = own.length > 0 && own.every(({ pin }) => pin.type === 'power-out' || pin.type === 'ground')
      if (inside.length === 0 && !UNSEEN_PARTS.has(part.part) && !isSupply) notSimulated.push(part.name)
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
  return { board, hosts, devices, settings: used, pulls, nets, notSimulated }
}
