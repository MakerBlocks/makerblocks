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
  pin: { id: string; type: string; volts?: number; gpio?: number }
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
  'capacitor',
])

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
      const supply = wired.find((pin) => pin.pin.type === 'power-out' && pin.pin.volts !== undefined)
      if (supply?.pin.volts !== undefined) return { volts: supply.pin.volts, ohms }
      const board = wired.find((pin) => pin.part.kind === 'board' && pin.pin.gpio !== undefined)
      if (board?.pin.gpio !== undefined && !isStartSkipped) return { gpio: board.pin.gpio, ohms }
      for (const { instance, pin } of wired) {
        const outs = Object.entries(MODULES[instance.part]?.behaviour?.outs ?? {})
        const out = outs.find(([, name]) => name === pin.id)
        if (out && !isStartSkipped) return { device: instance.id, pin: out[0], ohms }
      }
    }
    for (const { instance, part, pin } of wired) {
      if (part.element !== 'resistor') continue
      const own = Number(instance.config?.resistance ?? part.params?.resistance?.default ?? 220)
      for (const other of Object.keys(part.pins)) {
        if (other !== pin.id) open.push({ ref: `${instance.id}:${other}`, ohms: ohms + Math.max(own, 0.001) })
      }
    }
  }
  return null
}

/**
 * The hardware a program runs on: the board with what sits on it, and the parts wired to it.
 * @param board - the board's id
 * @param wiring - the wiring diagram, or null without one
 * @param settings - the board's settings (`led-pin`)
 * @returns the circuit for the simulator
 */
export function buildCircuit(board: string, wiring: Wiring | null, settings: Record<string, Setting> = {}): Circuit {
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
    devices.push({
      id: part.id,
      module: part.part,
      name: part.name,
      is: behaviour.is,
      settings: { ...behaviour.settings, ...(address === null ? {} : { address }) },
      pins,
    })
  }
  for (const [ref, { part, pin }] of wiring?.nets.pins ?? []) {
    if (!wiring || part.kind !== 'board' || pin.gpio === undefined) continue
    const pull = reachOf(wiring, ref, true)
    if (pull && 'volts' in pull && pull.ohms >= PULL_OHMS) pulls[pin.gpio] = pull.volts
  }
  return { board, devices, settings: used, pulls, notSimulated }
}
