/**
 * Types of the board manifest (`manifest.json`) and block catalogue (`blocks.json`) of a board folder.
 * The JSON schemas under `schema/` document the same shapes; the validators in `validate-manifest.ts` and
 * `validate-blocks.ts` are the executable definition.
 */
import { FEATURES } from './features'
import type { UpgradeFile } from './upgrades'

/** The only manifest version understood by this package. */
export const MANIFEST_VERSION = 1
/** The only pack format version understood by this package. */
/** Pack formats this editor understands: 1 (drivers build their own buses) and 2 (engines, `provides`). */
export const PACK_VERSIONS = [1, 2] as const
export const PACK_VERSION = 2
/** The only pack index version understood by this package. */
export const PACKS_INDEX_VERSION = 1
/**
 * Features a pack may require (`requires.features`) and a manifest may declare: the capability vocabulary of the
 * design (see `features.ts`, `FEATURES`). Kept under its historic name for the callers of part 1.
 */
export const PACK_FEATURES: readonly string[] = FEATURES

/** Transports a board can be programmed over. */
export type BoardTransport = 'serial'

/** How the editor programs the board. `upload` writes `main.py`; `realtime` is reserved for boards that run code live. */
export type BoardProgramMode = 'upload' | 'realtime'

export interface BoardProbe {
  /** Prefix of the `os.uname().machine` banner that identifies the board on the serial port. */
  bannerPrefix?: string
  /**
   * `uname`: the board runs a MicroPython without the MakerBlocks module (the BBC micro:bit's own build), so
   * `os.uname().machine` starting with `bannerPrefix` is all that identifies it, and there is no board API
   * version to compare. Absent: the board answers `makerblocks_board.info()`.
   */
  identity?: 'uname'
  /**
   * The bundled board whose firmware this one runs: the id `makerblocks_board.info()` answers with here. Two boards that
   * differ in their header pins only share an image, which cannot tell them apart.
   */
  board?: string
}

/**
 * How a board that stops answering can be brought back (docs/design-board-recovery.md). `resync` needs
 * nothing and is always tried; the rest are what the hardware offers: `reset-pulse` when the reset line is
 * wired to the port's control signals, `reacquire` when the device re-enumerates on the bus after a reset.
 */
export type RecoveryStrategy = 'reset-pulse' | 'reacquire'

export const RECOVERY_STRATEGIES: readonly RecoveryStrategy[] = ['reset-pulse', 'reacquire']

export interface BoardConnection {
  transport: BoardTransport
  /** Serial baud rate of the MicroPython REPL. */
  baudRate: number
  /** USB PnP ids used to pre-filter the port picker, e.g. `USB\\VID_303A&PID_1001`. */
  pnpIds?: string[]
  probe?: BoardProbe
  /**
   * `flat`: the board's filesystem has no folders and no rename, and its MicroPython no `binascii` (the BBC
   * micro:bit). The program is written straight into `main.py`; pack drivers and assets cannot be uploaded.
   */
  filesystem?: 'flat'
  /** Recovery strategies this hardware supports; the link still checks each one works on the connection at hand. */
  recovery?: RecoveryStrategy[]
  /** What to hold for the update mode when it is not the BOOT button, in words ("the crown"). */
  updateButton?: string
}

export interface FirmwareImage {
  /** `bootloader`, `partitionTable`, `app` or any other name understood by the flasher. */
  name: string
  /** Flash offset, a number or a `0x` hex string. Not given for a `daplink` image: a .hex file carries its addresses. */
  addr?: number | string
  /** Image location, relative to the manifest unless absolute (`firmware/<version>/<file>` for bundled boards). */
  url: string
  /** Size in bytes, when the stage step recorded it. */
  size?: number
  /** SHA-256 of the file (lower-case hex): the editor refuses a download that does not match it. */
  sha256?: string
  /**
   * `daplink` images only: the boards this .hex is for, as the first four characters of the serial number their
   * USB interface chip reports (`9900` and `9901` a micro:bit V1, `9903` to `9906` a V2).
   */
  usbBoardIds?: string[]
}

/**
 * Other firmware a board can run instead of its default (`BoardFirmware.alternatives`): the MakerBlocks micro:bit
 * firmware, which loads C++ extension modules, or another firmware type of an ESP32 board (`BoardVariant.firmware`).
 * Published in a release of its own and offered on request; the default firmware stays what the editor installs.
 */
export interface FirmwareAlternative {
  /** What the editor knows the firmware by (`makerblocks`). */
  id: string
  name: string
  description?: string
  /** The images' folder (`firmware/<version>/`) and the last part of `release`, so it holds no `-`. */
  version: string
  /** The GitHub release holding the images, `fw-<board id>-<version>`. */
  release: string
  /**
   * The MakerBlocks ABI of the firmware's function table: a C++ extension module is linked for one ABI and the
   * firmware refuses a module made for another. The board reports it in `os.uname().machine`, as
   * `... (MakerBlocks ABI <n>)`.
   */
  abi?: number
  /** The variants (`BoardVariant.id`) the firmware runs on; every variant when absent. */
  requires?: string[]
  /** `esptool`: as the default firmware's (`BoardFirmware`); its chip and flash settings are the default's. */
  apiVersion?: string
  built?: string
  /** Shaped as the default firmware's `images`: one .hex per kind of board, or the flash images at their `addr`. */
  images: FirmwareImage[]
}

/** `images` list, or the older per-image shape `{bootloader, partitionTable, app}`. */
export interface BoardFirmware {
  /**
   * How the images are installed. `esptool` (the default): the ESP32 ROM bootloader over the serial port, each
   * image at its `addr`. `daplink`: one .hex file, chosen by `usbBoardIds`, through the board's DAPLink interface
   * chip over WebUSB (the BBC micro:bit).
   */
  flasher?: 'esptool' | 'daplink'
  /**
   * `daplink` only: one .hex that every version of the board accepts, for copying onto the board's drive by hand
   * when the editor cannot install.
   */
  universal?: { url: string; size?: number; sha256?: string }
  /** Version string the running firmware reports in its banner (`... (version X)`); a mismatch prompts an update. */
  version: string
  /** Semver of the board API frozen into this image (`API_VERSION` of `makerblocks.py`); packs state `requires.api` against it. */
  /** The image's MicroPython build date (YYYY-MM-DD), so the connect policy can order images. */
  built?: string
  apiVersion?: string
  chip?: string
  /**
   * The oldest revision of the chip the images run on, as major * 100 + minor (300 is v3.0): the flasher refuses an
   * older one before it writes anything.
   */
  minChipRevision?: number
  flashSize?: string
  flashMode?: string
  flashFreq?: string
  images?: FirmwareImage[]
  /** The GitHub release holding these images, `fw-<board id>-<api>-<version>` (docs/design-repo-migration.md). */
  release?: string
  /** Other firmware the board can run instead of this one (`FirmwareAlternative`). */
  alternatives?: FirmwareAlternative[]
  bootloader?: Omit<FirmwareImage, 'name'>
  partitionTable?: Omit<FirmwareImage, 'name'>
  app?: Omit<FirmwareImage, 'name'>
}

export interface BoardPython {
  /** MicroPython module that provides the board API (documentation only). */
  module: string
  /** Import lines every hat block adds to the generated program. */
  imports?: string[]
  /** Code the `begin` hat emits at the top of its body (board initialisation), verbatim. */
  setup?: string
}

export interface BoardPin {
  /** Silk-screen name shown in dropdowns (`IO6`). */
  name: string
  /** The value a pin dropdown carries and the firmware's logical pin id (`PIN_MAP` key); the index when absent. */
  id?: number
  /** GPIO number, for tooltips and the pin plan. */
  gpio?: number
  /** Free-form capabilities, e.g. `digital`, `pwm`, `adc`, `i2c`, `uart`, `spi`. */
  capabilities?: string[]
  description?: string
  /** A caveat shown with the pin (`console at boot`); pin menus mark the pin with ⚠ and blocks that use it warn. */
  note?: string
  /**
   * How strongly the note warns a block that uses the pin: `warning` (the default; the upload goes ahead) or
   * `error` (the block is marked ✗ and the upload is refused).
   */
  noteLevel?: 'warning' | 'error'
  /**
   * A use the note does not apply to (`i2c` on the pins of a board's own I2C bus): a menu of that capability
   * shows the pin unmarked, and a block that uses the pin for it is not warned.
   */
  noteUnless?: string
  /**
   * What the board itself does with the pin (`LED Col 1`, `BUTTON A`), as its pinout prints it; pin menus show it
   * after the name: `P3 (LED Col 1)`.
   */
  function?: string
  /**
   * The board has something of its own on the pin (a column of its LED display, a button), which a part wired
   * to the pin shares it with: the Wiring tab warns. Not for a pin that is merely a bus's usual place.
   */
  usedByBoard?: boolean
  /**
   * How to free a pin the board uses itself (`Turn the LED display off with display.off() to use this pin.`): an
   * English sentence, translated where it is shown. Mostly written in a variant's `pins`, where the use is.
   */
  remedy?: string
}

/** The facts a version of a board or part may state (`facts`), each in bytes. */
export const VARIANT_FACTS = ['ram', 'flash'] as const

/** Facts a version of a board or part states, with units the editor knows. */
export interface VariantFacts {
  /** RAM in bytes. */
  ram?: number
  /** Flash in bytes. */
  flash?: number
}

/**
 * One version of a board that shares the board's entry, blocks and saved projects (the micro:bit V1 and V2):
 * what differs from the manifest as written. `withVariant` lays it over the manifest.
 */
/** A group of a version's `without` entries under one label (`BoardVariant.lacks`). */
export interface VariantLack {
  label: string
  /** Entries of the version's `without`. */
  without: string[]
}

export interface BoardVariant {
  /** Kebab-case id (`v2`), unique in the manifest. */
  id: string
  /** Shown on the switch (`V2`). */
  name: string
  description?: string
  /** How to tell this version apart by looking at it (`Gold touch logo on the front.`), shown under its picture. */
  looks?: string
  /**
   * Names for what this version is without, in words: each group gathers entries of `without` under one label
   * (`Speaker, microphone and touch logo`), which the comparison of versions shows instead of the API names.
   */
  lacks?: VariantLack[]
  /** Replaces the manifest's `mcu`. */
  mcu?: string
  /** Prefix of the `os.uname().machine` banner that tells this variant from the others. */
  bannerPrefix?: string
  /** Features this variant has on top of the manifest's. */
  features?: string[]
  /** Pins that differ, by `name` (a pin of the manifest): the stated properties replace the manifest's. */
  pins?: BoardPin[]
  /**
   * What of the board's `api.json` this variant lacks: a module (`microphone`) or one function of a module
   * (`microbit.set_volume`). Blocks that call it carry the ✗ badge while the variant is chosen.
   */
  without?: string[]
  /**
   * `variantKind: "firmware"`: the entry of `firmware.alternatives` that is this type; the board's own `firmware` when
   * absent.
   */
  firmware?: string
  /** `wip`: a firmware type that is not released yet. It is recognised on a board, and never the one to start with. */
  status?: 'wip'
  /** Memory sizes, shown side by side where a kit asks which version the person has. */
  facts?: VariantFacts
}

/**
 * One protocol's engines (docs/design-engines-and-packs.md decision 3): how many numbered instances a program may
 * enable (`enable I2C #n`), whether they are sound outputs, whether one exists without an enable block.
 */
export interface BoardEngine {
  /** Instances `#1..#count`. */
  count: number
  /** A sound output the `sound output is` menu lists. */
  audio?: boolean
  /** Plays project sounds (sampled), not only tones: the PDM output, the AMOLED codec. */
  sampled?: boolean
  /** Built into the board (the AMOLED codec, the micro:bit's I2C bus on P19/P20): needs no enable block. */
  builtin?: boolean
  /** Instances that exist without an enable block (the C3's I2C #1 on the header default pins). */
  implicit?: number[]
  /** From this number on the instances are software (bit-banged) engines. */
  soft?: number
}

/** One I2C bus of a board: where the probe (and pack drivers) find it. */
export interface BoardI2cBus {
  /** `machine.I2C` bus number. */
  bus: number
  /** GPIO numbers; omitted = the port's default pins for that bus. */
  sda?: number
  scl?: number
  /** Hz, default 100000. */
  freq?: number
  /** `machine.SoftI2C` on any pins. */
  soft?: boolean
  /** An internal bus (touch, codecs): its devices are board features, not header peripherals. */
  internal?: boolean
  name?: string
  /** Devices soldered on the bus, so the probe can name what it finds. */
  devices?: { addr: number | string; name: string }[]
}

/** The buses a board exposes, for the live peripheral probe (`makerblocks_board.probe`). */
export interface BoardBuses {
  i2c?: BoardI2cBus[]
  /** OneWire has no bus: the probe searches each listed GPIO. */
  onewire?: { pins: number[] }
}

export interface BoardPacks {
  index: string
  mode?: 'complement' | 'replace'
}

/**
 * How finished a board is (`manifest.status`). Absent: a released board. `wip`: work in progress, a draft written
 * before the board was tried (typically without a firmware release); the device library labels it and the board can
 * still be chosen.
 */
export const BOARD_STATUSES = ['wip'] as const
export type BoardStatus = (typeof BOARD_STATUSES)[number]

/** The board's display, for the sprite and backdrop converters (`manifest.display`). */
export interface BoardDisplay {
  width: number
  height: number
  /** The box sprite costumes are scaled into (default half the display). */
  spriteBox?: { width: number; height: number }
  /** The panel shows green and blue exchanged: the converters exchange them back. */
  swapGB?: boolean
  /** A one-colour panel (an OLED): costumes and backdrops are dithered to black and white. */
  monochrome?: boolean
}

export interface BoardManifest {
  manifestVersion: typeof MANIFEST_VERSION
  /** Folder / catalogue id, kebab-case. */
  id: string
  /** Device id used by the VM, the generator and saved projects; the opcode prefix (`<deviceId>_<category>_<opcode>`). */
  deviceId: string
  name: string
  vendor?: string
  description?: string
  mcu?: string
  /** Icon location, relative to the manifest unless absolute. */
  icon: string
  /** Optional larger illustration for the connection modal (transparent background), same rules as `icon`. */
  connectionIcon?: string
  /** `wip` for a work-in-progress board (`BOARD_STATUSES`); absent for a released one. */
  status?: BoardStatus
  tags?: string[]
  helpUrl?: string
  learnMoreUrl?: string
  /**
   * The board's own block packs: the URL of a pack index (relative to the manifest), with `mode`
   * `complement` (default: next to the bundled packs that apply) or `replace` (only these packs).
   */
  packs?: string | BoardPacks
  programMode: BoardProgramMode[]
  connection: BoardConnection
  firmware?: BoardFirmware
  /** `blocks.json` location, relative to the manifest unless absolute. */
  blocks: string
  /** The block set's version saved in projects (`device.blocksVersion`); 1 when absent. */
  blocksVersion?: number
  /** `upgrades.json` location: the steps from older blocks versions (docs/design-project-upgrades.md). */
  upgrades?: string
  python: BoardPython
  pins?: BoardPin[]
  /** Capability features (`FEATURES`) plus the informational descriptors the firmware reports. */
  features?: string[]
  buses?: BoardBuses
  /** Engines by protocol (`i2c`, `uart`, `spi`, `pwm`, `buzzer`, `codec`, ...). */
  engines?: Record<string, BoardEngine>
  /** The board's versions, the first being the one a new session starts with (`variants.ts`). */
  variants?: BoardVariant[]
  /**
   * What tells the variants apart: another board (`board`, the default: the micro:bit V1 and V2), or the firmware that
   * is on the same board (`firmware`), which says its type in `makerblocks_board.info()` and can be changed.
   */
  variantKind?: 'board' | 'firmware'
  /** The display's size and how images are converted for it. */
  display?: BoardDisplay
  /** Settings a project chooses for the board and the editor stores on it at every upload (`board-settings.ts`). */
  settings?: BoardSetting[]
}

/** A name and value behind an option of a board setting, in another system's terms (the advanced view). */
export interface BoardSettingRaw {
  /** The system that uses the name: `CODAL`, `MakeCode` (the MakeCode importer reads extensions by these names). */
  system: string
  /** `MICROBIT_BLE_OPEN`, `microbit-dal.bluetooth.open` (a path into pxt.json's `yotta.config` for MakeCode). */
  name: string
  value: string | number | boolean | null
}

/** One choice of a board setting. */
export interface BoardSettingOption {
  /** kebab-case, saved in projects. */
  value: string
  label: string
  description?: string
  /**
   * MicroPython statements that put the option in force on the board, run after the program is written. "" leaves the
   * board as it is.
   */
  python: string
  raw?: BoardSettingRaw[]
  /** Not a choice of its own but something to do while this option is in force: a button (make a new code). */
  buttonOf?: string
}

/**
 * A setting of the board (`manifest.settings`): chosen per project, saved in it, stored on the board at every
 * upload. Its texts are English, translated by the editor's language packs like the board's other texts.
 */
export interface BoardSetting {
  /** kebab-case, unique among the board's settings, saved in projects. */
  id: string
  /** `choice`: one of `options`. `text`: what the person types, given to `python`. */
  type: 'choice' | 'text'
  label: string
  description?: string
  /**
   * `computer`: a value of the person's own, not of the project (a Wi-Fi password): the browser keeps it for every
   * project and board, no project saves it, and what a project says about it is ignored. `board`: the board itself
   * keeps the value; the editor shows what the connected board has and writes a change to it at once, so neither a
   * project nor an upload changes it.
   */
  scope?: 'computer' | 'board'
  /**
   * What the connected board says about the setting: a field of `makerblocks_net.info()`,
   * or `codeAsked`, which the VM adds. For the `board` scope, whose
   * options `on` and `off` are the field being set or not; a text of the `computer` scope is the field while it has one.
   */
  reads?: string
  /** A text that belongs to another one, as a password to its network: it is known only for the text it was kept with. */
  of?: string
  /** Shown and applied only while another setting of the board has this value. */
  when?: { setting: string; value: string }
  /** A `text` that is not shown as it is typed, nor in the upload's log. */
  secret?: boolean
  /** A `text`'s statements, run like an option's: `${value}` is the text as a Python string. */
  python?: string
  /** The option in force when the project chooses none: what the board does by itself. "" for a `text`. */
  default: string
  /**
   * The options, from the most permissive to the strictest: when extensions ask for different options, the one
   * listed last is used.
   */
  options: BoardSettingOption[]
  /** What the board's firmware needs to apply the setting: a MicroPython module (`makerblocks_ble`). */
  requires?: { module: string }
}

/** Values that are neither a number nor a text: an array (1D or 2D) and an image. */
export type BoardObjectType = 'array' | 'image'

/**
 * Argument (input or field) types a block can declare. An `array` or `image` argument is an empty socket that takes a
 * reporter giving one (`BoardBlock.gives`) or a variable, and nothing else.
 */
export type BoardArgumentType =
  'number' | 'string' | 'menu' | 'matrix' | 'matrix16x16' | 'color' | 'angle' | 'boolean' | BoardObjectType

export interface BoardMenuItem {
  text: string
  value: string
  /**
   * Python text a template reads with `${NAME:item}` when this item is selected (`value` when absent). Lets a
   * menu keep its saved values (`a`, `b`) while the generated code says something else (`get_button(1)`).
   */
  python?: string
}

export interface BoardArgument {
  type: BoardArgumentType
  /** Name of a menu in the category's `menus` (blocks) or inline `options` (hats). */
  menu?: string
  /** Inline menu items, for hats (which have no category). A hat's `string` without them is a text to type in. */
  options?: BoardMenuItem[]
  default?: string | number
  /** Bounded number: lower limit; with `max` selects a bounded number shadow (0..255, 0..1023, ...). */
  min?: number
  max?: number
}

/** Block shapes. `boolean` is the hexagonal reporter. */
export type BoardBlockType = 'command' | 'reporter' | 'boolean' | 'hat'

/** Python precedence of a block's result, by `PyOrder` name of `@makerblocks/python-generator`. */
export type PyOrderName =
  | 'ATOMIC'
  | 'COLLECTION'
  | 'STRING_CONVERSION'
  | 'MEMBER'
  | 'FUNCTION_CALL'
  | 'EXPONENTIATION'
  | 'UNARY_SIGN'
  | 'BITWISE_NOT'
  | 'MULTIPLICATIVE'
  | 'ADDITIVE'
  | 'BITWISE_SHIFT'
  | 'BITWISE_AND'
  | 'BITWISE_XOR'
  | 'BITWISE_OR'
  | 'RELATIONAL'
  | 'LOGICAL_NOT'
  | 'LOGICAL_AND'
  | 'LOGICAL_OR'
  | 'CONDITIONAL'
  | 'LAMBDA'
  | 'NONE'

export const PY_ORDER_NAMES: readonly PyOrderName[] = Object.freeze([
  'ATOMIC',
  'COLLECTION',
  'STRING_CONVERSION',
  'MEMBER',
  'FUNCTION_CALL',
  'EXPONENTIATION',
  'UNARY_SIGN',
  'BITWISE_NOT',
  'MULTIPLICATIVE',
  'ADDITIVE',
  'BITWISE_SHIFT',
  'BITWISE_AND',
  'BITWISE_XOR',
  'BITWISE_OR',
  'RELATIONAL',
  'LOGICAL_NOT',
  'LOGICAL_AND',
  'LOGICAL_OR',
  'CONDITIONAL',
  'LAMBDA',
  'NONE',
])

/** Built-in generator functions for blocks whose legacy output is computed rather than templated. */
export type PythonBuiltin = 'legacyRgb'

export const PYTHON_BUILTINS: readonly PythonBuiltin[] = Object.freeze(['legacyRgb'])

/** How a hat block turns into Python. */
export type HatKind = 'begin' | 'poll' | 'function'

export interface BoardHatPython {
  kind: HatKind
  /** `poll` / `function`: name of the generated function, a template over the hat's fields. */
  name?: string
  /** `poll`: condition checked in `repeat()` that calls the function, a template. */
  condition?: string
  /** Parameter list of the generated function (`function` hats), e.g. `["timer"]`. */
  params?: string[]
  /**
   * Prefix used to number a second hat with the same fields (`on_button_a`, `on_button_a1`, ...); defaults to
   * `name`. The C3 uses a shared prefix for its button and timer hats.
   */
  suffixKey?: string
  /** Import lines added when the hat is used, after the manifest's `python.imports`. */
  imports?: string[]
  /** `begin`: code emitted before the hat's body; defaults to the manifest's `python.setup`. */
  preamble?: string
}

export interface BoardBlockPython {
  /** Template of the generated code; see the README for the `${...}` syntax. */
  code?: string
  /** Precedence of a reporter's result (default `ATOMIC`). */
  order?: PyOrderName
  /** Precedence requested for `${ARG}` value inputs (default `FUNCTION_CALL`). */
  argOrder?: PyOrderName
  /** Import lines added to the program when the block is used. */
  imports?: string[]
  /** Helper definitions printed after the imports, keyed by name so several blocks can share one. */
  definitions?: Record<string, string>
  /** Escape hatch: a generator built-in instead of a template. */
  builtin?: PythonBuiltin
  /**
   * `engines`: the rendered code is not emitted where the block sits but once in the program's setup, before every
   * driver instance (enable blocks); `setup`: the same, after the engines.
   */
  hoist?: 'engines' | 'setup'
  /**
   * Pack blocks bound to an engine or a numbered device: `code` (a template over the block's arguments) constructs
   * the driver object once in setup, named `_<name>` plus the value of `key` (an argument: the device's number in
   * the blocks), else of the engine argument; the block's `code` refers to it as `${INSTANCE}`. A block with no
   * `code` only refers to an object another block of the pack constructs (its setup block).
   */
  instance?: { name: string; code?: string; key?: string }
  /** Hat blocks only. */
  hat?: BoardHatPython
  /**
   * What the block does with one pin, so that it also works on a pin another chip adds (an I/O expander's, see
   * `PinProvider`): the argument holding the pin, `write` or `read`, and the argument with the level: the level
   * written, or for `read` the level the pin is compared with ("digital pin [PIN] reads [LEVEL]").
   */
  pinAccess?: { pin: string; does: 'write' | 'read'; level?: string }
}

/**
 * How a pack works the pins a part of its adds to the board (`expands` in the part): the code that writes a
 * level to one (`${UNIT}`: the part's number, `${INDEX}`: the pin's, `${LEVEL}`: the level's code) and reads one,
 * and the line that sets the part up when the wiring brings it (`${UNIT}`, `${ADDRESS}`, `${ENGINE}`: its I2C bus).
 */
export interface PinProvider {
  write: string
  read: string
  setup: string
  imports?: string[]
}

/** What a block means to the pin plan (docs/design-engines-and-packs.md decision 5). */
export interface BoardBlockEngine {
  /** An enable block: the protocol it creates an instance of; `number` names the argument holding `#n`. */
  provides?: string
  number?: string
  /** A block that needs a sound output (`audio`, or `sampled-audio` for one that plays project sounds) in the workspace. */
  needs?: string
}

export interface BoardBlock {
  opcode: string
  blockType: BoardBlockType
  text: string
  arguments?: Record<string, BoardArgument>
  /** Reporter blocks: the block gives an array or an image, not a number or a text. */
  gives?: BoardObjectType
  /** Reporter blocks: hide the monitor checkbox. */
  disableMonitor?: boolean
  /** Free-form note kept with the block (legacy quirks, for instance). */
  notes?: string
  /** Features it needs beyond its pack's: on a board without one it is not in the palette and blocks an upload. */
  requires?: string[]
  /** Pin-plan role of the block (enable blocks, blocks needing a sound output). */
  engine?: BoardBlockEngine
  python: BoardBlockPython
}

export interface BoardMenu {
  acceptReporters?: boolean
  /** The items; may be omitted when `source` fills them from the board manifest. */
  items?: BoardMenuItem[]
  /**
   * `pins` or `pins:<capability>`: the items are the manifest's `pins` (text = name, value = the pin's `id`, else
   * its index), optionally only those with the capability; `engines:<protocol>`: `#1..#count` of the manifest's
   * engines of that protocol (value = the number); `engines:audio`: every sound output (`buzzer #1`, value
   * `buzzer:1`); `engines:<protocol>:enabled` (and `engines:audio:enabled`): only the instances that exist in the
   * workspace, for the blocks that use an engine (the editor lists them from the enable blocks at run time;
   * `toDeviceInfo` lists the manifest's implicit and built-in instances); `project:sprites`, `project:costumes`,
   * `project:backdrops`, `project:sounds`: the names in the project (the editor fills them at run time; `toDeviceInfo` yields a
   * placeholder). Declared `items` follow the sourced ones. `toDeviceInfo(manifest, blocks)` resolves it;
   * consumers of the raw catalogue see `items` as written (or none).
   */
  source?: string
}

export interface BoardCategory {
  id: string
  name: string
  color1: string
  color2: string
  color3: string
  blocks: (BoardBlock | '---')[]
  menus?: Record<string, BoardMenu>
}

/**
 * A reference to a shared block set: `"<set>:<category>"`, e.g. `"common:display"`. Sets are `boards/<set>/`
 * folders with a `blocks.json` and no manifest (`common` is bundled); `validateBlocks` splices the referenced
 * blocks in, so consumers only ever see resolved catalogues.
 */
export interface BoardCategoryInclude {
  /** `<set>:<category>`: the whole category (id, name, colours, blocks and menus) is copied. */
  include: string
}

export interface BoardBlockInclude {
  /** `<set>:<category>`: the category's blocks are spliced in at this position, its menus merged. */
  include: string
  /** Only these opcodes, in this order (default: every block of the category, separators included). */
  blocks?: string[]
}

/** A category as written in a board's `blocks.json`: its own blocks with includes spliced among them. */
export interface BoardCategorySource extends Omit<BoardCategory, 'blocks'> {
  blocks: (BoardBlock | '---' | BoardBlockInclude)[]
}

/**
 * A pack's setup block and the part it stands for on the wiring diagram (docs/design-wiring.md, "setup blocks"):
 * placing the block places the part, wired; changing either changes the other; removing either removes both. The
 * pack's other blocks name the part through `key`, and are greyed out while no setup block in use names it.
 */
export interface PartLink {
  /** The category the setup block is in. */
  category: string
  /** The setup block's opcode. */
  setup: string
  /** The part placed for it (its id in the catalogue). */
  part: string
  /** Other parts the block sets up as well (an older revision): placed on the diagram, they get the same block. */
  alternatives?: string[]
  /** The argument that chooses between them: its menu's values are the ids of `part` and the `alternatives`. */
  variant?: string
  /**
   * The argument the setup block and the pack's other blocks share to name one part among several (`N` of "set
   * up expander [N]"): a setting (`params`), the I2C bus (`bus`) or a pin (`pins`). Without it the pack has one
   * such part, and all its other blocks use it.
   */
  key?: string
  /** Arguments that are settings of the part: argument -> the part's parameter id, the same value both ways. */
  params?: Record<string, string>
  /** The argument with the part's I2C address: the part's settings (chip, jumpers) follow it, and it them. */
  address?: string
  /**
   * The argument with the bus number: the part's SDA and SCL (its pins with those I2C roles), or its SCK and MOSI (SPI),
   * are wired to that bus's pins.
   */
  bus?: string
  /** Arguments with a pin of the board: argument -> the part's pin wired to it. */
  pins?: Record<string, string>
  /** Arguments of `pins` that may be `None`: the part's pin is wired to the part's supply then, or it has no such pin. */
  supply?: string[]
  /** The part's pins that are wired to ground with it: one that chooses how the part works, as an I2S microphone's L/R. */
  ground?: string[]
}

/** A `blocks.json` as written (may reference shared block sets). */
export interface BoardBlocksSource {
  categories: (BoardCategorySource | BoardCategoryInclude)[]
  hats?: BoardBlock[]
  pinProvider?: PinProvider
  parts?: PartLink[]
}

/** A resolved catalogue: what `validateBlocks` returns and every consumer reads. */
export interface BoardBlocks {
  categories: BoardCategory[]
  /** Hat blocks shown in the Events category; their opcodes are used verbatim (no device prefix). */
  hats?: BoardBlock[]
  /** A pack's code for the pins its parts add to the board. */
  pinProvider?: PinProvider
  /** A pack's setup blocks and the parts they place on the wiring diagram. */
  parts?: PartLink[]
}

/** A shared block set: a validated, include-free catalogue without hats, referenced as `<id>:<category>`. */
export interface BlockSet {
  id: string
  blocks: BoardBlocks
}

/** One bundled board: the folder's files, loaded at build time. */
export interface BundledBoard {
  id: string
  manifest: BoardManifest
  blocks: BoardBlocks
  /** The icon file's text (`icon.svg`). */
  icon: string
  /** The connection illustration's text (`connection.svg`), when the folder has one. */
  connectionIcon: string | null
  /** The frozen board API (`api.json`, written by the firmware build), when the folder has one. */
  api: BoardApi | null
  /** The steps upgrading saved projects to this block set (`upgrades.json`), when the manifest names one. */
  upgrades: UpgradeFile | null
}

/** One function of a board API module (`api.json`, generated from the frozen Python by `gen_api.py`). */
export interface BoardApiFunction {
  params: { name: string; default?: unknown }[]
  /** Number of leading parameters without a default. */
  required: number
  varargs: boolean
  kwargs: boolean
}

export interface BoardApiModule {
  functions: Record<string, BoardApiFunction>
  constants?: string[]
  /** Classes by name; a class may list its methods as `functions` (with `__init__` for the constructor). */
  classes?: Record<string, { functions?: Record<string, BoardApiFunction> } | boolean>
}

/** `api.json`: what `makerblocks_board.api()` returns on the board. */
export interface BoardApi {
  apiVersion: string
  board?: string
  modules: Record<string, BoardApiModule>
}

/** The buses a pack peripheral can sit on. */
export type PackBus = 'i2c' | 'onewire' | 'gpio' | 'spi' | 'uart' | 'i2s'

export interface PackIdRegister {
  reg: number | string
  len: number
  expect: (number | string)[]
}

export interface PackPeripheral {
  id: string
  name: string
  bus: PackBus
  /** Bus addresses (I2C) or pin numbers (GPIO), numbers or `0x..` strings. */
  addresses?: (number | string)[]
  /** Register that identifies the chip on a scanned bus. */
  idRegister?: PackIdRegister
  /** OneWire family code (first ROM byte), e.g. `0x28` for the DS18B20. */
  family?: number | string
}

export interface PackRequires {
  /** API version spec, `>=1.0`, `^1.2` or `1.0`, matched against the board's `firmware.apiVersion`. */
  api?: string
  /** Board features / buses the pack needs, from `PACK_FEATURES`. */
  features?: string[]
}

/** An engine a pack adds to the board (docs/design-engines-and-packs.md decision 9), e.g. a sound output. */
export interface PackEngine {
  /** `audio` for a sound output; other protocols are reserved. */
  protocol: string
  /** kebab-case kind, the first argument of `register_sound_output(kind, n, backend)`. */
  id: string
  name: string
  /** The header pins the engine takes, by role. */
  pins?: { role: string }[]
  /** Plays sampled sound (start / write / stop). */
  sampled?: boolean
  /** Plays tones (tone). */
  tones?: boolean
  /** Sample rates the engine accepts. */
  rates?: number[]
}

export interface PackProvides {
  engines?: PackEngine[]
}

/** `pack.json`: a block pack, a `blocks.json` category set that attaches to one or more boards. */
export interface BlockPack {
  packVersion: (typeof PACK_VERSIONS)[number]
  /** kebab-case id, unique across packs. */
  id: string
  name: string
  description?: string
  version?: string
  /** Icon location, relative to `pack.json` unless absolute. */
  icon?: string
  /** Board ids this pack applies to; `*` for any board. */
  boards: string[]
  requires?: PackRequires
  peripherals?: PackPeripheral[]
  /** A MicroPython driver uploaded to `/lib/` with the program, relative to `pack.json`. */
  driver?: string
  /**
   * Native modules the driver imports, machine code built from C (board-firmware/natmods): uploaded to `/lib/` with it.
   * The editor's own packs only.
   */
  modules?: PackModule[]
  /** Files the driver reads, such as the program of a chip: uploaded to `/lib/`. The editor's own packs only. */
  data?: PackData[]
  /** `blocks.json` location, relative to `pack.json` unless absolute. */
  blocks: string
  /**
   * Part ids its blocks are for besides the parts that name this pack (`part.pack`): a motor driver has two motors, so
   * no setup block belongs to it alone.
   */
  parts?: string[]
  /** Version 2: engines the pack adds (a sound output the Sound blocks can be routed to). */
  provides?: PackProvides
  /**
   * The blocks in other languages: language (`zh-cn`) -> a JSON file, relative to `pack.json` unless absolute,
   * with the texts of the pack's blocks, categories and menus by their English text (`{"texts": {...}}`).
   */
  translations?: Record<string, string>
  /**
   * What differs on some of the pack's boards: board id -> its own driver and the blocks that do not work there.
   * An imported MakeCode extension has a micro:bit driver (`driver`) and one for the SpotPear ESP32 boards.
   */
  targets?: Record<string, PackTarget>
  /**
   * A driver fetched from its own repository at a pinned version when the pack is added
   * (docs/design-driver-import.md); its files are never part of the pack.
   */
  fetch?: PackFetch
}

/** A native module of `pack.modules`: one file for each processor it was built for. */
export interface PackModule {
  /** The name the driver imports it by. */
  module: string
  /** The processor, as a board's `mcu` names it (`ESP32-S3`) -> its `.mpy` file, in the pack's folder. */
  files: Record<string, string>
}

/** A data file of `pack.data`. */
export interface PackData {
  /** The file, in the pack's folder. */
  file: string
  /** It goes along with a program in which this text stands in quotes: the chip that was chosen in the setup block. */
  for: string
}

/** `pack.fetch`: the files of a driver that lives in another repository. */
export interface PackFetch {
  /** The module (or package) the blocks import; a program that imports it gets every file uploaded. */
  module: string
  sources: PackFetchSource[]
  /** Modules of the compatibility layer (`compat/`) uploaded with the files. */
  compat?: string[]
}

/** One repository of `pack.fetch`, at one version. */
export interface PackFetchSource {
  name: string
  /** The repository's address, shown with the pack. */
  repo: string
  /** A tag or a commit: the files' URLs are at this version. */
  version: string
  /** SPDX licence id of the files. */
  licence: string
  files: PackFetchFile[]
}

/** One file of a fetched driver. */
export interface PackFetchFile {
  /** Where to fetch it (the raw file at the source's version). */
  url: string
  /** The sha256 of its bytes: a file that differs is refused. */
  sha256: string
  /** Its path under `/lib` on the board. */
  as: string
}

/** One board's part of `pack.targets`. */
export interface PackTarget {
  /** The driver for this board, used in place of `driver`: the same module name, another file. */
  driver?: string
  /** Blocks (opcodes) that do not work on this board, with why; the editor shows them as unavailable. */
  unavailable?: Record<string, string>
  /** The board's settings the pack needs (`manifest.settings`): setting id -> option value. */
  settings?: Record<string, string>
  /**
   * The board API version the pack needs on this board, in place of `requires.api` (boards number their APIs
   * apart: the micro:bit's is not the ESP32 boards').
   */
  api?: string
}

/** `index.json`: a list of packs at URLs, added all at once. */
export interface PackIndex {
  packsVersion: typeof PACKS_INDEX_VERSION
  name: string
  packs: { id: string; url: string }[]
}

/** A native module of a bundled pack. */
export interface BundledModule {
  module: string
  files: Record<string, string>
}

/** One bundled pack: the folder's files, loaded at build time. */
export interface BundledPack {
  id: string
  pack: BlockPack
  blocks: BoardBlocks
  /** The icon file's text (`icon.svg`), or null. */
  icon: string | null
  /** The driver's text (`driver.py`), or null. */
  driver: string | null
  /** The files of `pack.modules`: the module's name, and for each processor its bytes in base64. */
  modules: BundledModule[]
  /** The files of `pack.data`, their bytes in base64. */
  data: (PackData & { bytes: string })[]
}

/** A validation problem with the JSON path of the offending value. */
export interface ValidationError {
  path: string
  message: string
}

export type ValidationResult<T> =
  { ok: true; value: T; errors: [] } | { ok: false; value: null; errors: ValidationError[] }
