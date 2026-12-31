/**
 * What the Code tab reads from a diagram (docs/design-wiring.md decisions 35 and 36). A pin dropdown lists the
 * placed parts by name; the block then stores a part reference (`@servo-1:SIG`) instead of a pin, and the pin
 * plan and the generator look up the board pin the part is wired to at that moment. The I2C, UART and SPI buses
 * the wires imply become engines without an enable block, and a pin given a function is kept out of the menus of
 * blocks that would use it for something else.
 */
import { freePin, resolveMenuItems } from '../device-info'
import { pinOfValue, wiredPinAdvice } from '../pin-advice'
import { computePinPlan, engineLabel, type PinPlan, type PlanBlock, type PlanBlockMeta } from '../pin-plan'
import type { BoardManifest, BoardMenu, BoardMenuItem, PinProvider } from '../types'
import { alongLine, CABLE_ROLE, resolveBindings } from './bindings'
import { partFromSource } from './library'
import { buildNets, type NetPin } from './nets'
import { i2cAddress, paramValue } from './params'
import type { Catalogue, Diagram, PartDefinition, RuleSet } from './types'

/** A signal pin of a placed part, as a pin dropdown offers it. */
export interface CodePartPin {
  /** What a block stores: `@<instance>:<pin>`. */
  ref: string
  instance: string
  pin: string
  /** The part's name on the diagram; with the pin's label when the part has several signal pins. */
  name: string
  role: string
  /** The block pack the part asks for: its pin is offered in that pack's menus, else in the board's. */
  pack: string | null
  /** The menu value of the board pin the wire reaches; null while the part is not wired to one. */
  boardPin: string | null
  /** The capabilities of that board pin. */
  capabilities: string[]
  /** When it is wired to a pin another part adds instead (an I/O expander's): that pin's reference. */
  expanderPin?: string
}

/** A pin a placed part adds to the board (`expands`: an I/O expander's P3), as the board's pin menus offer it. */
export interface CodeExpanderPin {
  /** What a block stores: `@<instance>:<pin>`. */
  ref: string
  instance: string
  pin: string
  /** The part's name with the pin's label: "Expander 1 P3". */
  name: string
  pack: string
  /** The part's number in the blocks (its `expands.unit` parameter). */
  unit: number
  /** The pin's place in `expands.pins`. */
  index: number
}

/** A bus the wires imply, with the menu values of its board pins. */
export interface CodeBus {
  protocol: 'i2c' | 'uart' | 'spi'
  /** Role -> pin menu value (`sda`, `scl`; `tx`, `rx`; `clk`, `mosi`, `miso`). */
  pins: Record<string, string>
  /** The names of the parts on the bus. */
  names: string[]
  /** Their instance ids, in the same order. */
  instances: string[]
}

/** A placed part that asks for a block pack, with what its settings say. */
export interface CodeDevice {
  instance: string
  /** The part's name on the diagram. */
  name: string
  pack: string
  /** Its I2C address as its settings pick it (`i2cAddress`); null for a part without I2C. */
  address: number | null
  /** Its parameters' values (`paramValue`), the defaults filled in. */
  settings: Record<string, number | string | boolean>
}

/** A pin of a placed part wired to a board pin, whatever it is for: a pin menu says `TRIG@555 timer 1`. */
export interface CodePinUser {
  instance: string
  /** The pin's id and its label (`TRIG`, `DIN`, `+`). */
  pin: string
  label: string
  /** The part's name on the diagram. */
  name: string
  /** The part's id in the catalogue, and the pack it asks for. */
  part: string
  pack: string | null
}

export interface CodeWiring {
  pins: CodePartPin[]
  /**
   * Pin menu value -> the pins of the parts wired to that board pin: on its wire, or beyond a resistor in the
   * line. Every part counts (a 555's TRIG as much as a NeoPixel's DIN); breadboards and junctions only join wires.
   */
  users: Record<string, CodePinUser[]>
  buses: CodeBus[]
  /** The placed parts that ask for a pack, in the diagram's order. */
  devices: CodeDevice[]
  /** The pins the placed parts add to the board, part by part. */
  expanderPins: CodeExpanderPin[]
  /** Pin menu value -> the capability the pin is kept for: a function chosen for it, or the wire on it. */
  reserved: Record<string, string>
  /** The block packs the placed parts ask for. */
  packs: string[]
}

const REFERENCE = /^@([A-Za-z0-9_-]+):(.+)$/
/** A pin kept for one of these is not offered to a block that takes any pin. */
const BUS_CAPABILITIES: readonly string[] = ['i2c', 'uart', 'spi']
/** The pins of a part that belong to a bus: an engine reaches them, not a pin dropdown. A chip select is a pin. */
const BUS_ROLE = /^(?:i2c|uart)\.|^spi\.(?:sck|mosi|miso)$/
// A part's pin that is reached through a bus or a cable, not as a pin of its own.
const isShared = (role: string): boolean => BUS_ROLE.test(role) || CABLE_ROLE.test(role)

/**
 * The value a block stores for a part's pin.
 * @param instance - the placed part's id
 * @param pin - the pin's id
 * @returns `@<instance>:<pin>`
 */
export const partReference = (instance: string, pin: string): string => `@${instance}:${pin}`

/**
 * Reads a menu value as a part reference.
 * @param value - a pin menu's value
 * @returns the instance and pin, or null when the value is a plain pin
 */
export function parsePartReference(value: string | null): { instance: string; pin: string } | null {
  const match = value === null ? null : REFERENCE.exec(value)
  return match ? { instance: match[1], pin: match[2] } : null
}

/**
 * The part definitions a saved diagram is read against: the bundled ones and those the project carries.
 * A definition that no longer validates is left out; the checker then reports its instances as unknown.
 * @param diagram - the diagram, for its `definitions`
 * @param bundled - the bundled parts
 * @returns the definitions by part id, the bundled ones first
 */
export function diagramCatalogue(diagram: Diagram, bundled: Catalogue): Catalogue {
  const out: Record<string, PartDefinition | undefined> = { ...bundled }
  for (const [id, source] of Object.entries(diagram.definitions ?? {})) {
    if (Object.hasOwn(bundled, id)) continue
    try {
      out[id] = partFromSource(source, `the project's part "${id}"`)
    } catch {
      // Left out.
    }
  }
  return out
}

/**
 * Reads a diagram for the Code tab.
 * @param diagram - the placed parts and wires, or null without a diagram
 * @param catalogue - the part definitions by id
 * @param rules - the rule set, for the capability each signal needs
 * @returns the part pins to offer, the implied buses, the pins that are spoken for and the packs
 */
export function codeWiring(diagram: Diagram | null, catalogue: Catalogue, rules: RuleSet): CodeWiring {
  const out: CodeWiring = { pins: [], users: {}, buses: [], devices: [], expanderPins: [], reserved: {}, packs: [] }
  if (!diagram) return out
  for (const placed of diagram.parts) {
    const part = catalogue[placed.part]
    if (!part?.pack || part.kind === 'board' || placed.extension) continue
    const settings: CodeDevice['settings'] = {}
    for (const param of Object.values(part.params ?? {})) settings[param.id] = paramValue(param, placed.config)
    out.devices.push({
      instance: placed.id,
      name: placed.name,
      pack: part.pack,
      address: i2cAddress(part, placed.config),
      settings,
    })
    const pack = part.pack
    if (part.expands) {
      const unit = Object.hasOwn(settings, part.expands.unit) ? Number(settings[part.expands.unit]) : 1
      part.expands.pins.forEach((pin, index) => {
        out.expanderPins.push({
          ref: partReference(placed.id, pin),
          instance: placed.id,
          pin,
          // DEVICENAME.<pin name>: "Expander 1.P3"
          name: `${placed.name}.${part.pins[pin].label}`,
          pack,
          unit,
          index,
        })
      })
    }
  }
  const bindings = resolveBindings(diagram, catalogue)
  const board = diagram.parts.find((p) => p.id === bindings.board)
  const boardPart = board && catalogue[board.part]
  const valueOf = (pinId: string): string | null => {
    const id = boardPart?.pins[pinId]?.firmwareId
    return id === undefined ? null : String(id)
  }
  for (const [pinId, capability] of Object.entries(board?.functions ?? {})) {
    const value = valueOf(pinId)
    if (value !== null) out.reserved[value] = capability
  }
  // How many pins of a part a dropdown offers: with more than one, each is named with its label.
  const signals = (instance: string): number =>
    bindings.pins.filter((b) => b.instance === instance && b.role !== null && !isShared(b.role)).length
  for (const binding of bindings.pins) {
    const placed = diagram.parts.find((p) => p.id === binding.instance)
    const part = placed && catalogue[placed.part]
    if (!placed || !part || binding.role === null) continue
    const value = binding.boardPin && valueOf(binding.boardPin.pin)
    const needs = Object.hasOwn(rules.signals, binding.role) ? rules.signals[binding.role].needs : undefined
    // The wire says what the pin is for, unless a function was chosen for it.
    if (value && needs && !Object.hasOwn(out.reserved, value)) out.reserved[value] = needs
    if (isShared(binding.role)) continue
    out.pins.push({
      ref: partReference(binding.instance, binding.pin),
      instance: binding.instance,
      pin: binding.pin,
      name: signals(binding.instance) > 1 ? `${placed.name} ${part.pins[binding.pin].label}` : placed.name,
      role: binding.role,
      pack: placed.extension ?? part.pack ?? null,
      boardPin: value ?? null,
      capabilities: binding.boardPin ? (boardPart?.pins[binding.boardPin.pin]?.caps ?? []) : [],
      ...(binding.expanderPin && {
        expanderPin: partReference(binding.expanderPin.instance, binding.expanderPin.pin),
      }),
    })
  }
  for (const bus of bindings.buses) {
    const pins: Record<string, string> = {}
    for (const [role, pinId] of Object.entries(bus.pins)) {
      const value = valueOf(pinId)
      if (value !== null) pins[role] = value
    }
    if (Object.keys(pins).length !== Object.keys(bus.pins).length) continue
    const names = bus.parts.map((id) => diagram.parts.find((p) => p.id === id)?.name ?? id)
    out.buses.push({ protocol: bus.protocol, pins, names, instances: [...bus.parts] })
  }
  out.packs = bindings.packs
  if (board && boardPart) out.users = pinUsers(diagram, catalogue, board.id, valueOf)
  return out
}

/**
 * Whether a pin belongs to a part that only joins wires: a breadboard's holes and rails (pins joined inside it),
 * a junction.
 * @param m - a pin on a board pin's line
 * @returns true for such a part, which a menu does not name
 */
const joinsWires = (m: NetPin): boolean =>
  m.part.kind === 'passive' && !m.part.element && (m.group >= 0 || Object.keys(m.part.pins).length === 1)

/**
 * The pins of the parts on each board pin's line.
 * @param diagram - the placed parts and wires
 * @param catalogue - the part definitions by id
 * @param boardId - the programmable board's instance id
 * @param valueOf - a board pin id -> its pin menu value, null for a pin no block can name
 * @returns pin menu value -> the part pins on its line, in the diagram's order
 */
function pinUsers(
  diagram: Diagram,
  catalogue: Catalogue,
  boardId: string,
  valueOf: (pinId: string) => string | null,
): Record<string, CodePinUser[]> {
  const nets = buildNets(diagram, catalogue)
  const out: Record<string, CodePinUser[]> = {}
  for (const from of nets.pins.values()) {
    const value = from.instance.id === boardId ? valueOf(from.pin.id) : null
    if (value === null) continue
    const users = (out[value] ??= [])
    for (const m of alongLine(nets, from)) {
      if (m.part.element === 'resistor' || joinsWires(m)) continue
      if (users.some((u) => u.instance === m.instance.id && u.pin === m.pin.id)) continue
      users.push({
        instance: m.instance.id,
        pin: m.pin.id,
        label: m.pin.label,
        name: m.instance.name,
        part: m.part.id,
        pack: m.instance.extension ?? m.part.pack ?? null,
      })
    }
    if (!users.length) delete out[value]
  }
  // In the diagram's order of parts, and each part's pins in its own order, however the wires join them.
  const partOrder = (id: string): number => diagram.parts.findIndex((p) => p.id === id)
  const pinOrder = (u: CodePinUser): number => {
    const placed = diagram.parts.find((p) => p.id === u.instance)
    return Object.keys((placed && catalogue[placed.part]?.pins) ?? {}).indexOf(u.pin)
  }
  for (const users of Object.values(out)) {
    users.sort((a, b) => partOrder(a.instance) - partOrder(b.instance) || pinOrder(a) - pinOrder(b))
  }
  return out
}

/**
 * What is wired to each board pin, by menu value: the names of the parts on its line, whatever they are.
 * @param code - the diagram as the Code tab reads it
 * @param pack - the pack of a block, whose own parts are left out: the block is meant for them
 * @returns menu value -> the names of the parts wired to the pin
 */
export function wiredPartNames(code: CodeWiring, pack?: PlanBlockMeta['pack']): Map<string, string[]> {
  const names = new Map<string, string[]>()
  for (const [value, users] of Object.entries(code.users)) {
    const others = users.filter((u) => !pack || (u.pack !== pack.id && !pack.parts.includes(u.part)))
    names.set(value, [...new Set(others.map((u) => u.name))])
  }
  // A part wired to a pin an I/O expander adds is named under that pin's reference.
  for (const p of code.pins) {
    if (p.boardPin !== null || !p.expanderPin) continue
    const list = names.get(p.expanderPin) ?? []
    if (!list.includes(p.name)) list.push(p.name)
    names.set(p.expanderPin, list)
  }
  return names
}

/**
 * How a pin menu names what is wired to a board pin: each part pin as `<pin>@<part>`.
 * @param users - the part pins on the board pin's line
 * @returns `DIN@NeoPixel 1`, `TRIG@555 timer 1, OUT@LED 1`
 */
export const pinUsersText = (users: readonly CodePinUser[]): string =>
  users.map((u) => `${u.label}@${u.name}`).join(', ')

/**
 * The items of a pin menu with the diagram taken into account: the placed parts by name (in a pack's menu the
 * parts that ask for that pack, in the board's the parts that ask for none), each with the board pin it is wired
 * to, then the board's pins without those that are spoken for by something this menu's blocks do not do, each
 * with the parts wired to it.
 * @param code - the diagram as the Code tab reads it
 * @param manifest - the board's manifest
 * @param menu - the menu as declared (`source: pins` or `pins:<capability>`)
 * @param pack - the pack the menu belongs to, or null for a menu of the board
 * @returns text/value pairs, never empty
 */
/**
 * The pin a new block starts on. A placed part the menu offers comes first, so a servo block dragged out of
 * the palette names the servo on the diagram; else the pin the block declares, unless the diagram has that pin
 * spoken for, in which case another pin that is free for this menu (`freePin`).
 * @param items - the menu's items with the diagram taken into account (`wiringMenuItems`)
 * @param declared - the default the block declares
 * @param pins - the board's pins, for what else they do
 * @param taken - the pins the block's other dropdowns start on
 * @returns the value the block's dropdown starts with
 */
export function wiringMenuDefault(
  items: readonly BoardMenuItem[],
  declared: string | undefined,
  pins: BoardManifest['pins'] = [],
  taken: ReadonlySet<string> = new Set(),
): string | undefined {
  const first = items.at(0)
  if (!first || first.value === '') return declared
  if (parsePartReference(first.value)) return first.value
  if (declared !== undefined && items.some((item) => item.value === declared)) return declared
  return freePin(items, pins, taken)
}

export function wiringMenuItems(
  code: CodeWiring,
  manifest: BoardManifest,
  menu: BoardMenu,
  pack: string | null,
): BoardMenuItem[] {
  const capability = menu.source?.split(':')[1] ?? ''
  const fits = (value: string): boolean => {
    if (!Object.hasOwn(code.reserved, value)) return true
    const kept = code.reserved[value]
    return capability === '' ? !BUS_CAPABILITIES.includes(kept) : kept === capability
  }
  const pinName = (value: string): string => manifest.pins?.find((p) => String(p.id) === value)?.name ?? value
  // A pin says what is wired to it, every part pin on its line: "IO7 : DIN@NeoPixel 1".
  const boardItems = resolveMenuItems(manifest, menu)
    .filter((item) => item.value === '' || fits(item.value))
    .map((item) => {
      const users = Object.hasOwn(code.users, item.value) ? code.users[item.value] : []
      return users.length ? { ...item, text: `${item.text} : ${pinUsersText(users)}` } : item
    })
  const wiredTo = wiredPartNames(code)
  // Only the menus of ordinary blocks name parts; an enable block sets up the board's own pins. A wired part says
  // its pin: "NeoPixel 1 (IO7)".
  const expanderName = new Map(code.expanderPins.map((x) => [x.ref, x.name]))
  const partItems = menu.acceptReporters
    ? code.pins
        .filter((p) => p.pack === pack && (capability === '' || p.capabilities.includes(capability)))
        .map((p) => {
          const at = p.boardPin !== null ? pinName(p.boardPin) : p.expanderPin && expanderName.get(p.expanderPin)
          return { text: at ? `${p.name} (${at})` : p.name, value: p.ref }
        })
    : []
  // The pins a placed part adds (an I/O expander's) come last, in the board's menus of any pin or digital pins:
  // "Expander 1.P3", with what is wired to it.
  const expanderItems =
    menu.acceptReporters && pack === null && (capability === '' || capability === 'digital')
      ? code.expanderPins.map((x) => {
          const names = wiredTo.get(x.ref)
          return { text: names ? `${x.name} (${names.join(', ')})` : x.name, value: x.ref }
        })
      : []
  const all = partItems
    .concat(boardItems.filter((item) => item.value !== '' || partItems.length + expanderItems.length === 0))
    .concat(expanderItems)
  return all.length ? all : [{ text: 'none', value: '' }]
}

/**
 * An I2C address as a menu value: `0x3A`, as the packs write them.
 * @param address - a 7-bit address
 * @returns the text
 */
const addressValue = (address: number): string => `0x${address.toString(16).toUpperCase().padStart(2, '0')}`

/**
 * The items of an address menu (`source: wiring:i2c-address`) with the diagram taken into account: the address
 * of each placed part that asks for the menu's pack, as its settings pick it and with the part's name
 * ("0x39 (Expander 1)"), then the menu's own items without those addresses.
 * @param code - the diagram as the Code tab reads it
 * @param menu - the menu as declared
 * @param pack - the pack the menu belongs to
 * @returns text/value pairs
 */
export function wiringAddressItems(code: CodeWiring, menu: BoardMenu, pack: string | null): BoardMenuItem[] {
  const wired: BoardMenuItem[] = []
  for (const device of code.devices) {
    if (device.pack !== pack || device.address === null) continue
    const value = addressValue(device.address)
    const same = wired.find((item) => item.value === value)
    if (same) same.text = `${same.text.slice(0, -1)}, ${device.name})`
    else wired.push({ text: `${value} (${device.name})`, value })
  }
  const declared = (menu.items ?? []).map((item) => ({ text: item.text, value: item.value }))
  const rest = declared.filter((item) => !wired.some((w) => w.value.toLowerCase() === item.value.toLowerCase()))
  const all = wired.concat(rest)
  return all.length ? all : [{ text: 'none', value: '' }]
}

/** What the generator writes for a block that works a pin an I/O expander adds. */
export interface ExpanderPinCode {
  /** The code that writes a level to the pin, with `${LEVEL}` left for the block's level. */
  write: string
  /** The code that reads the pin. */
  read: string
  imports: string[]
  /** The line that sets the expander up in the program's setup; null while it is not on an I2C bus. */
  setup: string | null
}

/**
 * What the generator needs for every pin the placed parts add, and for every part wired to one: the pack's
 * `pinProvider` templates filled in with the part's number, the pin's index, its address and its bus.
 * @param code - the diagram as the Code tab reads it
 * @param wired - the engines the wiring implies (`computeWiredPinPlan(...).wired`)
 * @param providers - pack id -> its `pinProvider`
 * @returns part reference (`@exp-1:P3`, `@led-1:A`) -> the code
 */
export function expanderPinCode(
  code: CodeWiring,
  wired: readonly WiredEngine[],
  providers: Readonly<Record<string, PinProvider>>,
): Record<string, ExpanderPinCode> {
  const out: Record<string, ExpanderPinCode> = {}
  const fill = (template: string, values: Record<string, string>): string =>
    template.replace(/\$\{([A-Z]+)\}/g, (all: string, name: string) =>
      Object.hasOwn(values, name) ? values[name] : all,
    )
  for (const x of code.expanderPins) {
    const provider = Object.hasOwn(providers, x.pack) ? providers[x.pack] : null
    if (!provider) continue
    const device = code.devices.find((d) => d.instance === x.instance)
    const engine = wired.find((w) => w.protocol === 'i2c' && w.instances.includes(x.instance))
    const at = { UNIT: String(x.unit), INDEX: String(x.index) }
    out[x.ref] = {
      write: fill(provider.write, at),
      read: fill(provider.read, at),
      imports: provider.imports ?? [],
      setup:
        engine && device?.address != null
          ? fill(provider.setup, {
              UNIT: String(x.unit),
              ADDRESS: addressValue(device.address),
              ENGINE: String(engine.n),
            })
          : null,
    }
  }
  for (const p of code.pins) if (p.expanderPin && Object.hasOwn(out, p.expanderPin)) out[p.ref] = out[p.expanderPin]
  return out
}

/** An engine the plan has because of the wiring. */
export interface WiredEngine {
  protocol: string
  n: number
  /** The names of the parts on the bus. */
  names: string[]
  /** Their instance ids. */
  instances: string[]
  /**
   * The enable block that stands for it in the plan and the generator (its opcode and argument texts); null when
   * the workspace or the board already provides the engine on these pins.
   */
  block: PlanBlock | null
}

export interface WiredPinPlan extends PinPlan {
  wired: WiredEngine[]
}

/**
 * The pin plan of a workspace on a wired board: part references become the pins the parts are wired to, and
 * every bus the wires imply is an engine as if its enable block were there.
 * @param blocks - the workspace's blocks (those with metadata)
 * @param meta - `planMeta` of the board and its packs, merged
 * @param manifest - the board manifest
 * @param code - the diagram as the Code tab reads it
 * @returns the plan, with the engines that come from the wiring
 */
export function computeWiredPinPlan(
  blocks: readonly PlanBlock[],
  meta: Readonly<Record<string, PlanBlockMeta>>,
  manifest: BoardManifest,
  code: CodeWiring,
): WiredPinPlan {
  const extra: Record<string, string[]> = {}
  const problem = (id: string, text: string): void => {
    ;(extra[id] ??= []).push(text)
  }
  const warnings: Record<string, string[]> = {}
  const byRef = new Map(code.pins.map((p) => [p.ref, p]))
  const expanderByRef = new Map(code.expanderPins.map((x) => [x.ref, x]))
  // Expander instance -> the blocks that use one of its pins: its bus is checked once the engines are known.
  const expanderUses = new Map<string, string[]>()
  const mapped = blocks.map((block) => {
    const pinArgs = Object.hasOwn(meta, block.type) ? Object.keys(meta[block.type].pins) : []
    const fields = { ...block.fields }
    for (const arg of pinArgs) {
      const reference = parsePartReference(fields[arg])
      if (!reference) {
        // A block that names a board pin a part is wired to, not the part: said, as the block may be for the part.
        // An enable block on the pins of a wired bus is what the bus needs.
        const value = fields[arg]
        const parts = value ? (wiredPartNames(code, meta[block.type].pack).get(value) ?? []) : []
        const advice =
          value && !meta[block.type].provides
            ? wiredPinAdvice(pinOfValue(manifest, value)?.name ?? value, parts)
            : null
        if (advice) (warnings[block.id] ??= []).push(advice.text)
        continue
      }
      const pin = byRef.get(fields[arg] ?? '')
      // A pin an I/O expander adds, chosen itself or through the part wired to it: it claims no board pin.
      const direct = expanderByRef.get(fields[arg] ?? '')
      const expander =
        direct ?? (pin?.boardPin === null && pin.expanderPin ? expanderByRef.get(pin.expanderPin) : undefined)
      if (expander) {
        if (meta[block.type].pinAccess !== arg) {
          problem(
            block.id,
            `${direct ? direct.name : pin?.name} is on an I/O expander: only the blocks that set or read a digital pin can use it`,
          )
        } else {
          expanderUses.set(expander.instance, (expanderUses.get(expander.instance) ?? []).concat(block.id))
        }
        fields[arg] = ''
        continue
      }
      if (!pin) {
        problem(block.id, `the part "${reference.instance}" is not on the wiring diagram: choose from the menu`)
      } else if (pin.boardPin === null) {
        problem(block.id, `${pin.name} is not wired to a pin of the board: connect it on the Wiring tab`)
      }
      // An unresolved reference claims no pin.
      fields[arg] = pin?.boardPin ?? ''
    }
    return { ...block, fields }
  })

  // The enable block of each protocol, and the engines the workspace enables itself.
  const enableOf = (protocol: string): [string, PlanBlockMeta] | undefined =>
    Object.entries(meta).find(([, m]) => m.provides?.protocol === protocol)
  const argOf = (m: PlanBlockMeta, role: string): string | undefined =>
    Object.keys(m.pins).find((arg) => arg.toLowerCase() === role)
  const enabled = (protocol: string): PlanBlock[] =>
    mapped.filter((b) => Object.hasOwn(meta, b.type) && meta[b.type].provides?.protocol === protocol)
  const samePins = (block: PlanBlock, bus: CodeBus): boolean =>
    Object.entries(bus.pins).every(([role, value]) => {
      const arg = argOf(meta[block.type], role)
      return arg !== undefined && block.fields[arg] === value
    })
  const pins = manifest.pins ?? []
  const pinOfGpio = (gpio: number | undefined): string | null => {
    const index = pins.findIndex((p) => p.gpio === gpio)
    return index < 0 ? null : String(pins[index].id ?? index)
  }
  const defaultBus = (manifest.buses?.i2c ?? []).find((b) => !b.internal)

  const wired: WiredEngine[] = []
  const pending: CodeBus[] = []
  const taken = (protocol: string): Set<number> =>
    new Set([
      ...enabled(protocol).map((b) => Number(b.fields[meta[b.type].provides?.number ?? ''])),
      ...wired.filter((w) => w.protocol === protocol).map((w) => w.n),
    ])
  for (const bus of code.buses) {
    const entry = enableOf(bus.protocol)
    if (!entry) continue
    const existing = enabled(bus.protocol).find((b) => samePins(b, bus))
    if (existing) {
      const n = Number(existing.fields[entry[1].provides?.number ?? ''])
      wired.push({ protocol: bus.protocol, n, names: bus.names, instances: bus.instances, block: null })
      continue
    }
    const implicit = (manifest.engines?.[bus.protocol]?.implicit ?? []).at(0)
    const onDefault =
      bus.protocol === 'i2c' &&
      implicit !== undefined &&
      bus.pins.sda === pinOfGpio(defaultBus?.sda) &&
      bus.pins.scl === pinOfGpio(defaultBus?.scl)
    if (onDefault && !taken(bus.protocol).has(implicit)) {
      wired.push({ protocol: bus.protocol, n: implicit, names: bus.names, instances: bus.instances, block: null })
      continue
    }
    pending.push(bus)
  }
  for (const bus of pending) {
    const entry = enableOf(bus.protocol)
    if (!entry) continue
    const [type, m] = entry
    const count = manifest.engines?.[bus.protocol]?.count ?? 0
    const used = taken(bus.protocol)
    let n = 1
    while (n <= count && used.has(n)) n++
    const id = `wiring:${bus.protocol}:${bus.names.join('+')}`
    if (n > count || !m.provides) {
      problem(id, `this board has no free ${engineLabel(bus.protocol, 'n')} for ${bus.names.join(', ')}`)
      continue
    }
    const fields: Record<string, string | null> = { [m.provides.number]: String(n) }
    for (const [role, value] of Object.entries(bus.pins)) {
      const arg = argOf(m, role)
      if (arg !== undefined) fields[arg] = value
    }
    // A pin the bus does not have (SPI without a line back) is the menu's "none".
    for (const arg of Object.keys(m.pins)) fields[arg] ??= 'None'
    wired.push({ protocol: bus.protocol, n, names: bus.names, instances: bus.instances, block: { id, type, fields } })
  }

  for (const [instance, ids] of expanderUses) {
    if (wired.some((w) => w.protocol === 'i2c' && w.instances.includes(instance))) continue
    const name = code.devices.find((d) => d.instance === instance)?.name ?? instance
    for (const id of new Set(ids)) {
      problem(id, `${name} is not on an I2C bus of the board: connect its SDA and SCL on the Wiring tab`)
    }
  }

  const implied = wired.flatMap((w) => (w.block ? [w.block] : []))
  const plan = computePinPlan(mapped.concat(implied), meta, manifest)
  for (const [id, list] of Object.entries(extra)) {
    plan.issues[id] = (Object.hasOwn(plan.issues, id) ? plan.issues[id] : []).concat(list)
  }
  for (const [id, list] of Object.entries(warnings)) {
    plan.warnings[id] = (Object.hasOwn(plan.warnings, id) ? plan.warnings[id] : []).concat(list)
  }
  return { ...plan, wired }
}
