import { boundedNumberType } from './argument-types'
import { settingModules } from './board-settings'
import { boardMayHave } from './features'
import { PIN_ADVICE_MARK, pinNote } from './pin-advice'
import { engineLabel } from './pin-plan'
import { resolveUrl } from './resolve-urls'
import type {
  BoardArgument,
  BoardBlock,
  BoardBlocks,
  BoardCategory,
  BoardManifest,
  BoardMenu,
  BoardMenuItem,
  BoardPin,
  FirmwareImage,
} from './types'
import { type FirmwareType, firmwareTypesOf } from './variants'

/** One `getInfo()` entry of a VM device (the shape `scratch-vm` extension metadata has, one per category). */
export interface DeviceCategoryInfo {
  id: string
  name: string
  color1: string
  color2: string
  color3: string
  blocks: (DeviceBlockInfo | '---')[]
  menus: Record<string, DeviceMenuInfo>
}

export interface DeviceArgumentInfo {
  type: string
  menu?: string
  defaultValue?: string | number
}

export interface DeviceBlockInfo {
  opcode: string
  /** A reporter's value when it is neither a number nor a text: the VM `ArgumentType` `array` or `picture`. */
  outputType?: string
  text: string
  blockType: string
  arguments?: Record<string, DeviceArgumentInfo>
  disableMonitor?: boolean
  /** The board lacks a feature the block needs: not in the palette, but known in a program. */
  hideFromPalette?: boolean
}

export interface DeviceMenuInfo {
  acceptReporters?: boolean
  items: { text: string; value: string }[]
}

/** VM `BlockType` values for the block types of `blocks.json`. */
const BLOCK_TYPES: Record<string, string> = {
  command: 'command',
  reporter: 'reporter',
  boolean: 'Boolean',
  hat: 'hat',
}

/** VM `ArgumentType` values for the argument types of `blocks.json` (`menu` is a string input with a menu). */
const ARGUMENT_TYPES: Record<string, string> = {
  number: 'number',
  string: 'string',
  menu: 'string',
  matrix: 'matrix',
  matrix16x16: 'matrix16x16',
  color: 'color',
  angle: 'angle',
  boolean: 'Boolean',
  array: 'array',
  image: 'picture',
}

/**
 * The VM `ArgumentType` of an argument: bounded numbers select their shadow type, `menu` becomes `string`.
 * @param arg - the argument as declared in `blocks.json`
 * @returns the `ArgumentType` value (`number`, `string`, `uint8_number`, ...)
 */
export function vmArgumentType(arg: BoardArgument): string {
  if (arg.type === 'number' && arg.min !== undefined && arg.max !== undefined) {
    const bounded = boundedNumberType(arg.min, arg.max)
    if (bounded) return bounded.argumentType
  }
  return ARGUMENT_TYPES[arg.type]
}

/** A category's board, its declared menus with their resolved items, and the ids of all the board's pins. */
interface MenuContext {
  manifest: BoardManifest
  menus: Record<string, { declared: BoardMenu; items: BoardMenuItem[] }>
  pinIds: Set<string>
}

/**
 * An argument's menu when it lists the board's pins.
 * @param arg - the argument as declared
 * @param context - the category's menus
 * @returns the menu, or undefined
 */
const pinMenuOf = (arg: BoardArgument, context: MenuContext) => {
  const menu = arg.menu !== undefined ? context.menus[arg.menu] : undefined
  return menu?.declared.source?.startsWith('pins') ? menu : undefined
}

/**
 * The pin a block starts on when it cannot have the one it declares: the first of a menu that has no note
 * (a BOOT button, a strapping pin) and that no other dropdown of the block starts on; without one, as near as there is.
 * @param items - what the menu offers, at least one
 * @param pins - the board's pins
 * @param taken - the pins the block's other dropdowns start on
 * @returns the item's value
 */
export function freePin(
  items: readonly BoardMenuItem[],
  pins: BoardManifest['pins'] = [],
  taken: ReadonlySet<string> = new Set(),
): string {
  const plain = new Set(pins.filter((pin) => !pin.note).map((pin) => String(pin.id)))
  const free = items.filter((item) => !taken.has(item.value))
  return (free.find((item) => plain.has(item.value)) ?? free.at(0) ?? items[0]).value
}

/**
 * The palette default of an argument. A pin menu's declared default that is no pin of the board at all (the
 * common pin blocks declare "0", which few boards have) becomes a free pin of the menu (`freePin`), so a block dragged
 * out unchanged names a real pin (docs/design-project-upgrades.md decision 9). An empty default ("no pin"), a pin of
 * the board (even one a capability filter leaves out of the menu: the pin plan flags those) and any value the
 * menu offers stay; so does any default of a menu with only its "none" placeholder.
 * @param arg - the argument as declared
 * @param context - the category's menus and the board's pin ids
 * @param taken - the pins the block's other arguments start on
 * @returns the default, or undefined when none is declared
 */
function argumentDefault(
  arg: BoardArgument,
  context: MenuContext,
  taken: ReadonlySet<string>,
): string | number | undefined {
  const menu = pinMenuOf(arg, context)
  if (!menu || arg.default === undefined) return arg.default
  const value = String(arg.default)
  // kept: "no pin" (empty, an optional pin such as SPI's CS), a pin of the board, any item the menu offers
  if (value === '' || context.pinIds.has(value) || menu.items.some((item) => item.value === value)) return arg.default
  const pins = menu.items.filter((item) => item.value !== '')
  return pins.length ? freePin(pins, context.manifest.pins, taken) : arg.default
}

function toArgumentInfo(arg: BoardArgument, context: MenuContext, taken: ReadonlySet<string>): DeviceArgumentInfo {
  const info: DeviceArgumentInfo = { type: vmArgumentType(arg) }
  if (arg.menu !== undefined) info.menu = arg.menu
  const defaultValue = argumentDefault(arg, context, taken)
  if (defaultValue !== undefined) info.defaultValue = defaultValue
  return info
}

function toBlockInfo(block: BoardBlock, context: MenuContext): DeviceBlockInfo {
  const info: DeviceBlockInfo = {
    opcode: block.opcode,
    text: block.text,
    blockType: BLOCK_TYPES[block.blockType],
  }
  if (block.arguments && Object.keys(block.arguments).length) {
    info.arguments = {}
    const pinArguments = Object.entries(block.arguments).filter(([, arg]) => pinMenuOf(arg, context))
    const taken = new Set(pinArguments.map(([, arg]) => String(arg.default)))
    for (const [name, arg] of Object.entries(block.arguments)) {
      info.arguments[name] = toArgumentInfo(arg, context, taken)
      if (pinMenuOf(arg, context)) taken.add(String(info.arguments[name].defaultValue))
    }
  }
  if (block.gives) info.outputType = ARGUMENT_TYPES[block.gives]
  if (block.disableMonitor) info.disableMonitor = true
  if (block.requires?.some((feature) => !boardMayHave(context.manifest, feature))) info.hideFromPalette = true
  return info
}

/**
 * A pin as a pin menu names it: its name, followed by what the board itself does with it when the manifest says,
 * and ⚠ when the pin has a note for the menu's use (`pinNote`).
 * @param pin - a pin of the manifest
 * @param use - the capability the menu lists pins for (`''` for any)
 * @returns `P0`, `P3 (LED Col 1) ⚠` or `IO2 ⚠`
 */
export const pinMenuText = (pin: BoardPin, use = ''): string => {
  const text = pin.function === undefined ? pin.name : `${pin.name} (${pin.function})`
  return pinNote(pin, use) ? `${text} ${PIN_ADVICE_MARK}` : text
}

/**
 * The items of a menu as the editor shows them: a `source` menu lists the manifest's pins (value = index),
 * filtered by capability when the source says `pins:<capability>`; `python` texts are not part of the palette.
 * @param manifest - the board's manifest
 * @param menu - the menu as declared
 * @returns text/value pairs
 */
export function resolveMenuItems(manifest: BoardManifest, menu: BoardMenu): BoardMenuItem[] {
  const declared = (menu.items ?? []).map((item) => ({ text: item.text, value: item.value }))
  if (menu.source === undefined) return declared
  const colon = menu.source.indexOf(':')
  const kind = colon < 0 ? menu.source : menu.source.slice(0, colon)
  const qualifier = colon < 0 ? null : menu.source.slice(colon + 1)
  const items: BoardMenuItem[] = []
  if (kind === 'pins') {
    ;(manifest.pins ?? []).forEach((pin, index) => {
      if (qualifier !== null && !(pin.capabilities ?? []).includes(qualifier)) return
      items.push({ text: pinMenuText(pin, qualifier ?? ''), value: String(pin.id ?? index) })
    })
  } else if (kind === 'engines' && qualifier !== null) {
    const [protocol, mode] = qualifier.split(':')
    if (mode === 'enabled') {
      // Statically, the instances that exist without an enable block; the editor lists the enabled ones.
      const placeholder = engineItems(protocol, manifestEngines(manifest), manifest)
      return placeholder.concat(declared)
    }
    const engines = manifest.engines ?? {}
    if (protocol === 'audio') {
      for (const [name, engine] of Object.entries(engines)) {
        if (!engine.audio) continue
        for (let n = 1; n <= engine.count; n++) items.push({ text: `${name} #${n}`, value: `${name}:${n}` })
      }
    } else {
      const count = Object.hasOwn(engines, protocol) ? engines[protocol].count : 0
      for (let n = 1; n <= count; n++) items.push({ text: `#${n}`, value: String(n) })
    }
  } else if (kind === 'wiring') {
    // The editor puts the placed parts' addresses first; the static catalogue has the menu's own items.
    return declared.length ? declared : [{ text: 'none', value: '' }]
  } else if (kind === 'project' && qualifier !== null) {
    // The editor lists the project's names at run time; the static catalogue carries the placeholder.
    return [projectPlaceholder(qualifier)].concat(declared)
  }
  const all = items.concat(declared)
  // A dropdown cannot be empty (Blockly throws): a source that yields nothing on this board offers "none", whose
  // empty value lets a `${PIN=0}` fallback apply and the firmware report the pin it does not have.
  return all.length ? all : [{ text: 'none', value: '' }]
}

/** An engine instance that exists: from the manifest (implicit, built in) or from an enable block. */
export interface ExistingEngine {
  protocol: string
  n: number
  /** Set for a sound output that a pack adds; a board's are in its manifest. */
  sound?: object
}

/**
 * The engine instances a board has without any enable block: the built-in ones and the implicit ones.
 * @param manifest - the board manifest
 * @returns the instances, in manifest order
 */
export function manifestEngines(manifest: BoardManifest): ExistingEngine[] {
  const out: ExistingEngine[] = []
  for (const [protocol, engine] of Object.entries(manifest.engines ?? {})) {
    if (engine.builtin) for (let n = 1; n <= engine.count; n++) out.push({ protocol, n })
    else for (const n of engine.implicit ?? []) out.push({ protocol, n })
  }
  return out
}

/**
 * The items of an `engines:<protocol>:enabled` menu from the instances that exist: `#n` (value `n`) for a
 * protocol, `<protocol> #n` (value `<protocol>:n`) for `audio`, sorted; a placeholder with an empty value when
 * none exists (a dropdown cannot be empty), which the pin plan flags on the block.
 * @param protocol - which engines to list: a protocol such as `i2c`, or `audio` for every sound output
 * @param engines - the instances that exist (the manifest's, plus the workspace's enable blocks)
 * @param manifest - the manifest, to tell sound outputs apart for `audio` (optional: without it, every protocol
 * counts as a sound output)
 * @returns text/value pairs for the dropdown
 */
export function engineItems(
  protocol: string,
  engines: readonly ExistingEngine[],
  manifest?: BoardManifest,
): BoardMenuItem[] {
  const isAudio = (e: ExistingEngine): boolean =>
    !manifest || e.sound !== undefined || manifest.engines?.[e.protocol]?.audio === true
  const chosen = engines
    .filter((e) => (protocol === 'audio' ? isAudio(e) : e.protocol === protocol))
    .sort((a, b) => (a.protocol === b.protocol ? a.n - b.n : a.protocol < b.protocol ? -1 : 1))
  const items: BoardMenuItem[] = chosen.map((e) =>
    protocol === 'audio'
      ? { text: `${e.protocol} #${e.n}`, value: `${e.protocol}:${e.n}` }
      : { text: `#${e.n}`, value: String(e.n) },
  )
  if (items.length) return items
  return [
    protocol === 'audio'
      ? { text: 'no sound output enabled', value: '' }
      : { text: `enable ${engineLabel(protocol, 'n')} first`, value: '' },
  ]
}

/**
 * The placeholder of a `project:<kind>` menu when the project has nothing of the kind (a dropdown cannot be
 * empty; the empty value makes the generated call fail with a clear message on the board).
 * @param kind - `sprites`, `costumes`, `backdrops` or `sounds`
 * @returns the item
 */
export function projectPlaceholder(kind: string): BoardMenuItem {
  return { text: `(no ${kind})`, value: '' }
}

/**
 * Drops the separator after a group whose blocks are all hidden, so that the palette has no double gap.
 * @param blocks - the category's blocks and separators
 * @returns the same without those separators
 */
function withoutEmptyGroups(blocks: (DeviceBlockInfo | '---')[]): (DeviceBlockInfo | '---')[] {
  let isEmpty = false
  return blocks.filter((block, i) => {
    if (block !== '---') {
      isEmpty = Boolean(block.hideFromPalette) && (isEmpty || i === 0 || blocks[i - 1] === '---')
      return true
    }
    const drop = isEmpty
    isEmpty = false
    return !drop
  })
}

function toCategoryInfo(manifest: BoardManifest, category: BoardCategory): DeviceCategoryInfo {
  const menus: Record<string, DeviceMenuInfo> = {}
  const resolved: Record<string, { declared: BoardMenu; items: BoardMenuItem[] }> = {}
  for (const [name, menu] of Object.entries(category.menus ?? {})) {
    // Key order matters for deep-equality with the old getInfo(): acceptReporters (when set) before items.
    const menuInfo: DeviceMenuInfo = menu.acceptReporters ? { acceptReporters: true, items: [] } : { items: [] }
    menuInfo.items = resolveMenuItems(manifest, menu)
    menus[name] = menuInfo
    resolved[name] = { declared: menu, items: menuInfo.items }
  }
  const pinIds = new Set((manifest.pins ?? []).map((pin, index) => String(pin.id ?? index)))
  const context: MenuContext = { manifest, menus: resolved, pinIds }
  return {
    id: category.id,
    name: category.name,
    color1: category.color1,
    color2: category.color2,
    color3: category.color3,
    blocks: withoutEmptyGroups(category.blocks.map((b) => (b === '---' ? b : toBlockInfo(b, context)))),
    menus,
  }
}

/**
 * Builds what a VM device's `getInfo()` returns: one extension-metadata entry per category, with the VM's
 * `BlockType` / `ArgumentType` values. Hats are not part of it (the GUI defines them, see
 * `toScratchBlockDefinitions`).
 * @param manifest - the board's manifest (its `pins` fill the menus declared with a `source`)
 * @param blocks - the board's block catalogue, or a pack's
 * @returns fresh category objects, safe for the VM to modify
 */
export function toDeviceInfo(manifest: BoardManifest, blocks: BoardBlocks): DeviceCategoryInfo[] {
  return blocks.categories.map((category) => toCategoryInfo(manifest, category))
}

/**
 * What the VM's serial link must know about a board that is not identified or written to the MakerBlocks way.
 */
export interface LinkDescriptor {
  /** The board id. */
  board: string
  /** The board's name, for the connect dialog's sentences. */
  name: string
  /** `uname`: `os.uname().machine` starting with `bannerPrefix` is the board's whole identity. */
  identity: 'uname' | null
  bannerPrefix: string | null
  /** `flat`: the program is written straight into `main.py`; nothing goes into a folder. */
  filesystem: 'flat' | null
  /** Firmware modules the connect probe looks for: those the board's settings need (`settingModules`). */
  modules?: string[]
  /** The board id the firmware answers with when it is another board's (`connection.probe.board`). */
  firmwareBoard?: string
  /** The board's firmware types (`variantKind: "firmware"`): the board says which it runs, the editor compares with it. */
  types?: FirmwareType[]
}

/**
 * The manifest's `connection.probe.identity` and `connection.filesystem` for the serial link.
 * @param manifest - the board's manifest, as written
 * @returns the descriptor, or `null` for a board that answers `makerblocks_board.info()`, has a filesystem with folders,
 *   no settings that need a firmware module, one firmware type and a firmware of its own
 */
export function toLinkDescriptor(manifest: BoardManifest): LinkDescriptor | null {
  const identity = manifest.connection.probe?.identity ?? null
  const filesystem = manifest.connection.filesystem ?? null
  const modules = settingModules(manifest)
  const types = firmwareTypesOf(manifest)
  const firmwareBoard = manifest.connection.probe?.board
  if (identity === null && filesystem === null && !modules.length && !types.length && !firmwareBoard) return null
  return {
    board: manifest.id,
    name: manifest.name,
    identity,
    bannerPrefix: manifest.connection.probe?.bannerPrefix ?? null,
    filesystem,
    ...(modules.length ? { modules } : {}),
    ...(firmwareBoard ? { firmwareBoard } : {}),
    ...(types.length ? { types } : {}),
  }
}

/** A file of a firmware descriptor, its URL resolved. */
export interface FirmwareFile {
  url: string
  size?: number
  sha256?: string
}

/** One .hex of a `daplink` firmware: the boards it is for, by the id their USB interface chip reports. */
export interface HexImageDescriptor extends FirmwareFile {
  name: string
  usbBoardIds: string[]
}

/**
 * Other firmware the board can run (`manifest.firmware.alternatives`), with its images' URLs resolved: the
 * MakerBlocks micro:bit firmware, which loads C++ extension modules.
 */
export interface FirmwareAlternativeDescriptor {
  id: string
  name: string
  description?: string
  version: string
  release: string
  /** The MakerBlocks ABI of its function table, which the board reports in `os.uname().machine`. */
  abi?: number
  /** The variants it runs on; every variant when absent. */
  requires?: string[]
  images: HexImageDescriptor[]
}

/** Firmware descriptor consumed by the VM's serial link (`uploadFirmware`). */
export interface FirmwareDescriptor {
  version: string
  /** The board id, so the connect policy can name the manifest it compares against. */
  board?: string
  /** The API version the image freezes (`manifest.firmware.apiVersion`), for the connect policy. */
  apiVersion?: string
  /** The image's build date (`manifest.firmware.built`), so the policy knows whether the board's image is older. */
  built?: string
  flashSize?: string
  flashMode?: string
  flashFreq?: string
  chip?: string
  /** The oldest chip revision the images run on, major * 100 + minor (`manifest.firmware.minChipRevision`). */
  minChipRevision?: number
  /** `manifest.connection.recovery`: what the link may try when the board stops answering. */
  recovery?: string[]
  /** The GitHub release holding the images (`manifest.firmware.release`), for a manual download. */
  release?: string
  /** `daplink`: the images are .hex files installed through the board's interface chip, listed in `images`. */
  flasher?: 'daplink'
  images?: HexImageDescriptor[]
  /** `daplink`: the .hex to copy onto the board's drive by hand. */
  universal?: FirmwareFile
  /** `daplink`: other firmware the board can run instead (never installed unless asked for). */
  alternatives?: FirmwareAlternativeDescriptor[]
  [imageName: string]:
    | { addr: number; url: string; size?: number; sha256?: string }
    | HexImageDescriptor[]
    | FirmwareAlternativeDescriptor[]
    | FirmwareFile
    | string
    | number
    | string[]
    | undefined
}

const parseAddr = (addr: number | string): number => (typeof addr === 'number' ? addr : parseInt(addr, 16))

/**
 * Turns the manifest's `firmware` section into the flat descriptor the flasher expects: one `{addr, url}` per
 * image name (`bootloader`, `partitionTable`, `app`, ...) with the URLs resolved against `baseUrl`, plus the
 * flash parameters and the expected version. A `daplink` firmware keeps its `images` list (each .hex with the
 * boards it is for) and its `universal` file instead.
 * @param manifest - the board's manifest
 * @param baseUrl - the manifest's location or folder
 * @returns the descriptor, or `null` when the board has no flashable firmware
 */
export function toFirmwareDescriptor(
  manifest: BoardManifest,
  baseUrl: string | null | undefined,
): FirmwareDescriptor | null {
  const firmware = manifest.firmware
  if (!firmware) return null
  const descriptor: FirmwareDescriptor = { version: firmware.version, board: manifest.id }
  if (firmware.apiVersion !== undefined) descriptor.apiVersion = firmware.apiVersion
  if (firmware.built !== undefined) descriptor.built = firmware.built
  if (firmware.release !== undefined) descriptor.release = firmware.release
  if (manifest.connection.recovery) descriptor.recovery = [...manifest.connection.recovery]
  for (const key of ['chip', 'flashSize', 'flashMode', 'flashFreq'] as const) {
    if (firmware[key] !== undefined) descriptor[key] = firmware[key]
  }
  if (firmware.minChipRevision !== undefined) descriptor.minChipRevision = firmware.minChipRevision
  const file = (entry: { url: string; size?: number; sha256?: string }): FirmwareFile => ({
    url: resolveUrl(entry.url, baseUrl),
    ...(entry.size !== undefined ? { size: entry.size } : {}),
    ...(entry.sha256 !== undefined ? { sha256: entry.sha256 } : {}),
  })
  if (firmware.flasher === 'daplink') {
    descriptor.flasher = 'daplink'
    const hexImages = (images: FirmwareImage[] | undefined): HexImageDescriptor[] =>
      (images ?? []).map((image) => ({
        name: image.name,
        ...file(image),
        usbBoardIds: [...(image.usbBoardIds ?? [])],
      }))
    descriptor.images = hexImages(firmware.images)
    if (firmware.universal) descriptor.universal = file(firmware.universal)
    if (firmware.alternatives?.length) {
      descriptor.alternatives = firmware.alternatives.map((alternative) => ({
        id: alternative.id,
        name: alternative.name,
        ...(alternative.description !== undefined ? { description: alternative.description } : {}),
        version: alternative.version,
        release: alternative.release,
        ...(alternative.abi !== undefined ? { abi: alternative.abi } : {}),
        ...(alternative.requires ? { requires: [...alternative.requires] } : {}),
        images: hexImages(alternative.images),
      }))
    }
    return descriptor
  }
  const images: FirmwareImage[] = firmware.images ? [...firmware.images] : []
  for (const name of ['bootloader', 'partitionTable', 'app'] as const) {
    const image = firmware[name]
    if (image) images.push({ name, ...image })
  }
  for (const image of images) {
    // size and sha256 travel with the image: the flasher refuses a download that does not match
    descriptor[image.name] = { addr: parseAddr(image.addr ?? 0), ...file(image) }
  }
  return descriptor
}

/**
 * The device-library / VM metadata of a board (`LIBRARY_INFO` of a VM device).
 * @param manifest - the board's manifest
 * @returns the metadata
 */
export function toLibraryInfo(manifest: BoardManifest): {
  deviceId: string
  boardId: string
  type: string
  name: string
  pnpidList: string[]
  serialConfig: { baudRate: number; dataBits: number; stopBits: number }
  programMode: string[]
} {
  return {
    deviceId: manifest.deviceId,
    boardId: manifest.id,
    type: manifest.deviceId,
    name: manifest.name,
    pnpidList: manifest.connection.pnpIds ? [...manifest.connection.pnpIds] : [],
    serialConfig: { baudRate: manifest.connection.baudRate, dataBits: 8, stopBits: 1 },
    programMode: [...manifest.programMode],
  }
}
