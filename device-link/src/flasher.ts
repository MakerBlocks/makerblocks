/*
 * Firmware flashing with esptool-js 0.6, driven by a manifest of images fetched at flash time.
 *
 * How the target gets into the ROM bootloader and back out follows profile §8: a USB port or a bridge with
 * EN and BOOT wired uses the classic DTR/RTS sequence and a hard reset afterwards; a bridge without those
 * lines asks the running MicroPython for `machine.bootloader()` through the raw REPL and reboots via the
 * flasher stub (`FLASH_END` with reboot) at the end, with manual recovery (BOOT + RESET) as the fallback.
 */
import SparkMD5 from 'spark-md5'
import { type Clock, realClock, sleep } from './clock'
import type { SerialSession } from './session'
import { POST_RESET_QUIET_MS } from './transport'

export interface FlashImage {
  name: string
  addr: number
  url: string
  /** Size in bytes, when the manifest records it. */
  size?: number
  /** SHA-256 of the image (lower-case hex): a download that does not match is refused. */
  sha256?: string
}

/** The flasher's manifest. */
export interface FlashManifest {
  version?: string
  chip?: string
  /** The oldest revision of the chip the images run on, as major * 100 + minor (300 is v3.0). */
  minChipRevision?: number
  flashSize?: string
  flashMode?: string
  flashFreq?: string
  images: FlashImage[]
}

/** An image of the flat descriptor: its name is the key. */
export type FlatFirmwareImage = Omit<FlashImage, 'name'>

/**
 * The flat descriptor the VM devices carry (`@makerblocks/boards` `toFirmwareDescriptor`): each image under its name,
 * any name (`bootloader`, `partitionTable`, `app`, and `otaData` on a board with two slots), beside the parameters.
 */
export interface LegacyFirmwareDescriptor {
  bootloader?: FlatFirmwareImage
  partitionTable?: FlatFirmwareImage
  otaData?: FlatFirmwareImage
  app?: FlatFirmwareImage
  flashSize?: string
  flashMode?: string
  flashFreq?: string
  version?: string
  chip?: string
  minChipRevision?: number
}

export type FirmwareDescriptor = FlashManifest | LegacyFirmwareDescriptor

const isFlatImage = (value: unknown): value is FlatFirmwareImage => {
  const image = value as Partial<FlatFirmwareImage> | null | undefined
  return (
    typeof image === 'object' && image !== null && typeof image.addr === 'number' && typeof image.url === 'string'
  )
}

/**
 * Accept either manifest shape.
 * @param descriptor A manifest with `images`, or the flat descriptor with each image under its name.
 * @returns A manifest with `images`: all of them. A board with two slots starts the firmware its `otaData` names, so
 * without that image it would go on with the old one.
 */
export function normalizeManifest(descriptor: FirmwareDescriptor): FlashManifest {
  if ('images' in descriptor && Array.isArray(descriptor.images)) {
    return { ...descriptor, images: descriptor.images.map((image) => ({ ...image })) }
  }
  const legacy = descriptor as LegacyFirmwareDescriptor
  const images: FlashImage[] = []
  for (const [name, image] of Object.entries(descriptor)) {
    if (isFlatImage(image)) images.push({ ...image, name })
  }
  return {
    version: legacy.version,
    chip: legacy.chip,
    minChipRevision: legacy.minChipRevision,
    flashSize: legacy.flashSize,
    flashMode: legacy.flashMode,
    flashFreq: legacy.flashFreq,
    images,
  }
}

export interface FlashStrategy {
  /** esptool-js `main()` mode. */
  connectMode: 'default_reset' | 'no_reset'
  /** `hard_reset` pulses EN through RTS; `stub_reboot` is FLASH_END with reboot from the flasher stub. */
  after: 'hard_reset' | 'stub_reboot'
  /** Ask MicroPython for `machine.bootloader()` before connecting. */
  bootloaderCmd: boolean
}

/** The subset of `BridgeInfo` (from `@makerblocks/web-serial-ble`) the strategy looks at; a bare INFO record works too. */
export interface BridgeInfoLike {
  mode?: string
  info?: { features?: number; featureFlags?: { hasEn?: boolean; hasBoot?: boolean } } | null
  features?: number
  featureFlags?: { hasEn?: boolean; hasBoot?: boolean }
}

/**
 * Pick how to get the target into the ROM bootloader and back out of it.
 * @param bridgeInfo `port.getBridgeInfo()` from the BLE polyfill, or null for a USB-attached port.
 * @returns Connect mode, reset method and whether to ask for `machine.bootloader()`.
 */
export function chooseFlashStrategy(bridgeInfo: BridgeInfoLike | null | undefined): FlashStrategy {
  if (!bridgeInfo) {
    return { connectMode: 'default_reset', after: 'hard_reset', bootloaderCmd: false }
  }
  const info = bridgeInfo.info ?? bridgeInfo
  const flags = info.featureFlags ?? {}
  const mask = typeof info.features === 'number' ? info.features : 0
  const hasEn = (flags.hasEn ?? false) || (mask & (1 << 0)) !== 0
  const hasBoot = (flags.hasBoot ?? false) || (mask & (1 << 1)) !== 0
  if (bridgeInfo.mode === 'v1' && hasEn && hasBoot) {
    return { connectMode: 'default_reset', after: 'hard_reset', bootloaderCmd: false }
  }
  return { connectMode: 'no_reset', after: 'stub_reboot', bootloaderCmd: true }
}

/** The bytes of the profile §8 `bootloader_cmd` sequence, in order, with the pauses between them. */
export const BOOTLOADER_CMD_SEQUENCE: { data: string; pauseMs: number }[] = [
  { data: '\r\x03\x03', pauseMs: 100 },
  { data: '\r\x01', pauseMs: 50 },
  { data: 'import machine\r\nmachine.bootloader()\r\n\x04', pauseMs: 500 },
]

/**
 * Ask a running MicroPython for `machine.bootloader()` through the raw REPL (profile §8 `bootloader_cmd`).
 * Needs an image built with `MICROPY_BOARD_ENTER_BOOTLOADER`; older images ignore it.
 * @param session An open session on the board.
 * @param options Timing.
 * @param options.clock Clock for the pauses (tests use a virtual one).
 */
export async function enterBootloaderViaRepl(session: SerialSession, options: { clock?: Clock } = {}): Promise<void> {
  const clock = options.clock ?? realClock
  for (const step of BOOTLOADER_CMD_SEQUENCE) {
    await session.write(step.data)
    await sleep(clock, step.pauseMs)
  }
  session.discard()
}

/** What the flasher needs from esptool-js; injectable so tests (and Node) never load the real module. */
export interface EsptoolLike {
  ESPLoader: new (options: {
    transport: unknown
    baudrate: number
    terminal?: { clean(): void; writeLine(data: string): void; write(data: string): void }
    debugLogging?: boolean
  }) => EspLoaderLike
  Transport: new (port: SerialPort, tracing?: boolean) => TransportLike
}

export interface EspLoaderLike {
  main(mode?: string): Promise<string>
  /**
   * The connected chip, once `main()` is done: its family (`ESP32-S3`), whatever package `main()` names
   * (`ESP32-S3-PICO-1`), and its revision, as major * 100 + minor on the ESP32-P4.
   */
  chip?: { CHIP_NAME?: string; getChipRevision?(loader: EspLoaderLike): Promise<number> }
  /** The flash chip's JEDEC ID (RDID): manufacturer in bits 0–7, type in 8–15, size ID in 16–23. */
  readFlashId(): Promise<number>
  readFlash?(addr: number, size: number): Promise<Uint8Array>
  writeFlash(options: {
    fileArray: { data: Uint8Array; address: number }[]
    flashSize: string
    flashMode: string
    flashFreq: string
    eraseAll: boolean
    compress: boolean
    reportProgress?: (fileIndex: number, written: number, total: number) => void
    calculateMD5Hash?: (image: Uint8Array) => string
  }): Promise<void>
  after(mode?: string): Promise<void>
  writeReg?(addr: number, value: number, mask?: number): Promise<void>
  flashBegin(size: number, offset: number): Promise<number>
  flashFinish(reboot?: boolean): Promise<void>
}

export interface TransportLike {
  setRTS(state: boolean): Promise<void>
  disconnect(): Promise<void>
}

export interface FlashOptions {
  /** Progress per image. */
  onProgress?: (image: string, written: number, total: number) => void
  /** Human-readable progress lines. */
  onLog?: (line: string) => void
  /** esptool-js's own terminal output. */
  onTerminal?: (line: string) => void
  /** Bridge INFO; when omitted, `port.getBridgeInfo()` is consulted (null for USB). */
  bridgeInfo?: BridgeInfoLike | null
  /** The session holding the port; released (and asked for `machine.bootloader()` when needed) before flashing. */
  session?: SerialSession
  /** Baud rate for the transfer. Default 921600. */
  baudRate?: number
  /** esptool-js module; default: `import('esptool-js')`. */
  esptool?: EsptoolLike
  /** Image fetcher; default: `fetch()`. */
  fetchImage?: (url: string) => Promise<Uint8Array>
  clock?: Clock
}

export interface FlashResult {
  /** The file area moved (another firmware type of the board): the files that were on the board are gone. */
  filesErased: boolean
  chip: string
  strategy: FlashStrategy
  manifest: FlashManifest
}

/** A downloaded image is not the one the manifest names (its SHA-256 differs): nothing was written. */
export class FirmwareIntegrityError extends Error {
  readonly url: string
  readonly expected: string
  readonly actual: string
  constructor(url: string, expected: string, actual: string) {
    super(`The firmware image ${url} does not match the board's manifest (sha256 ${actual}, expected ${expected})`)
    this.name = 'FirmwareIntegrityError'
    this.url = url
    this.expected = expected
    this.actual = actual
  }
}

/** An image could not be fetched (the network, a 404, a file the user did not choose): nothing was written. */
export class FirmwareDownloadError extends Error {
  readonly url: string
  /** Why the download failed (`HTTP 404`, `Failed to fetch`), for a dialog that names the image itself. */
  readonly reason: string
  constructor(url: string, cause: unknown) {
    const reason = cause instanceof Error ? cause.message : String(cause)
    super(`The firmware image ${url} could not be downloaded: ${reason}`)
    this.name = 'FirmwareDownloadError'
    this.url = url
    this.reason = reason
  }
}

/**
 * SHA-256 of bytes, as lower-case hex (WebCrypto, in browsers and Node alike).
 * @param data The bytes.
 * @returns The digest.
 */
export async function sha256Hex(data: Uint8Array): Promise<string> {
  const copy = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', copy))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Download every image of a manifest and check each against its `sha256` (when the manifest has one).
 * @param manifest The flasher's manifest.
 * @param getImage The fetcher.
 * @returns The bytes, in the manifest's order.
 * @throws {FirmwareDownloadError} when an image cannot be fetched.
 * @throws {FirmwareIntegrityError} when an image does not match.
 */
export async function downloadImages(
  manifest: FlashManifest,
  getImage: (url: string) => Promise<Uint8Array>,
): Promise<Uint8Array[]> {
  const data = await Promise.all(
    manifest.images.map((image) =>
      getImage(image.url).catch((error: unknown) => {
        throw new FirmwareDownloadError(image.url, error)
      }),
    ),
  )
  for (const [index, image] of manifest.images.entries()) {
    if (!image.sha256) continue
    const actual = await sha256Hex(data[index])
    if (actual !== image.sha256.toLowerCase()) throw new FirmwareIntegrityError(image.url, image.sha256, actual)
  }
  return data
}

/**
 * Fetch one image with `fetch()`.
 * @param url Where the image lives.
 * @returns Its bytes.
 */
export async function fetchImage(url: string): Promise<Uint8Array> {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Could not download firmware image ${url} (HTTP ${response.status})`)
  }
  return new Uint8Array(await response.arrayBuffer())
}

/**
 * MD5 of an image, as esptool-js expects it.
 * @param image Image bytes.
 * @returns Hex digest.
 */
export function md5Hex(image: Uint8Array): string {
  return SparkMD5.ArrayBuffer.hash(
    image.buffer.slice(image.byteOffset, image.byteOffset + image.byteLength) as ArrayBuffer,
  )
}

/**
 * Flash the images of a manifest onto the board behind `port`.
 * @param port The port (closed, or held by `options.session`, which is released first).
 * @param descriptor The manifest or legacy descriptor.
 * @param options Callbacks, session, bridge info, esptool injection.
 * @returns The chip name and the strategy used. The port is closed afterwards; reopen the session yourself.
 */
/** The flasher refused to write because the chip on the port is not the one the manifest is built for. */
export class ChipMismatchError extends Error {
  readonly chip: string
  readonly expected: string
  constructor(chip: string, expected: string) {
    super(
      `This is an ${chip}; the selected board needs an ${expected.toUpperCase().replace(/^ESP32(?=[A-Z])/, 'ESP32-')}. ` +
        'Select the right board and try again.',
    )
    this.name = 'ChipMismatchError'
    this.chip = chip
    this.expected = expected
  }
}

/**
 * A chip revision the way Espressif writes it.
 * @param revision major * 100 + minor.
 * @returns `v1.3`.
 */
export function formatChipRevision(revision: number): string {
  return `v${Math.floor(revision / 100)}.${revision % 100}`
}

/** The flasher refused to write because the chip is an older revision than the firmware is built for. */
export class ChipRevisionError extends Error {
  readonly chip: string
  /** The chip's revision, major * 100 + minor. */
  readonly revision: number
  /** The oldest revision the firmware runs on. */
  readonly required: number
  constructor(chip: string, revision: number, required: number) {
    super(
      `This board has an ${chip.split('(')[0].trim()} revision ${formatChipRevision(revision)}; only revision ` +
        `${formatChipRevision(required)} and newer is supported for now. ` +
        'Nothing was written: the board still runs what it ran before.',
    )
    this.name = 'ChipRevisionError'
    this.chip = chip
    this.revision = revision
    this.required = required
  }
}

/** The flasher refused to write because the board's flash chip is smaller than the firmware needs. */
export class FlashSizeError extends Error {
  /** The board's flash, in bytes (from the chip's JEDEC ID). */
  readonly detected: number
  /** What the firmware needs, in bytes (the manifest's flashSize, its partition table, its images). */
  readonly required: number
  constructor(detected: number, required: number) {
    super(
      `This board has ${formatFlashBytes(detected)} of flash; this firmware needs ${formatFlashBytes(required)}. ` +
        'Nothing was written: the board still runs what it ran before.',
    )
    this.name = 'FlashSizeError'
    this.detected = detected
    this.required = required
  }
}

const KB = 1024
const MB = 1024 * 1024

/**
 * The flash size a JEDEC size ID stands for, as esptool's table has them (esptool-js `DETECTED_FLASH_SIZES`).
 * esptool-js `detectFlashSize()` is not used: it answers 4 MB for an ID it does not know.
 */
const FLASH_BYTES_BY_SIZE_ID: Record<number, number> = {
  0x12: 256 * KB,
  0x13: 512 * KB,
  0x14: 1 * MB,
  0x15: 2 * MB,
  0x16: 4 * MB,
  0x17: 8 * MB,
  0x18: 16 * MB,
  0x19: 32 * MB,
  0x1a: 64 * MB,
  0x1b: 128 * MB,
  0x1c: 256 * MB,
  0x20: 64 * MB,
  0x21: 128 * MB,
  0x22: 256 * MB,
}

/**
 * The size of a flash chip from its JEDEC ID.
 * @param flashId What `readFlashId()` answered.
 * @returns Bytes, or null when the size ID is not one esptool knows.
 */
export function flashBytesOfId(flashId: number): number | null {
  return FLASH_BYTES_BY_SIZE_ID[(flashId >> 16) & 0xff] ?? null
}

/**
 * A manifest `flashSize` in bytes.
 * @param flashSize `16MB`, `512KB`, `keep`, `detect` or nothing.
 * @returns Bytes, or null when it names no size.
 */
export function parseFlashSize(flashSize: string | undefined): number | null {
  const match = /^(\d+)\s*(KB|MB)$/i.exec(flashSize ?? '')
  if (!match) return null
  return Number(match[1]) * (match[2].toUpperCase() === 'MB' ? MB : KB)
}

/**
 * A flash size the way people read it.
 * @param bytes A size from `flashBytesOfId` or `parseFlashSize`.
 * @returns `4 MB`, `512 KB`.
 */
export function formatFlashBytes(bytes: number): string {
  return bytes >= MB && bytes % MB === 0 ? `${bytes / MB} MB` : `${Math.ceil(bytes / KB)} KB`
}

/**
 * Where the last partition of an ESP-IDF partition table ends.
 * @param image The bytes of an image.
 * @returns The end in bytes, or null when the image does not start with a partition table entry.
 */
export function partitionTableEnd(image: Uint8Array): number | null {
  const ends = partitions(image).map(({ offset, size }) => offset + size)
  return ends.length ? Math.max(...ends) : null
}

/** An entry of an ESP-IDF partition table. */
export interface Partition {
  /** 0 application, 1 data. */
  type: number
  subtype: number
  offset: number
  size: number
}

/**
 * The entries of an ESP-IDF partition table.
 * @param image The table's bytes.
 * @returns The entries; empty when the bytes do not start with one.
 */
export function partitions(image: Uint8Array): Partition[] {
  const view = new DataView(image.buffer, image.byteOffset, image.byteLength)
  const out: Partition[] = []
  // 32-byte entries, each starting with the magic AA 50; the table ends at the MD5 entry (EB EB) or erased flash
  for (let at = 0; at + 32 <= image.length && image[at] === 0xaa && image[at + 1] === 0x50; at += 32) {
    out.push({
      type: image[at + 2],
      subtype: image[at + 3],
      offset: view.getUint32(at + 4, true),
      size: view.getUint32(at + 8, true),
    })
  }
  return out
}

/** The data subtypes that hold files: FAT (MicroPython's own, whatever is in it), SPIFFS, LittleFS. */
const FILE_SUBTYPES = [0x81, 0x82, 0x83]

/**
 * Where a new partition table puts files that the board's present one does not: another firmware type of the board
 * has another layout. What lies there now is a piece of something else, and MicroPython refuses to start on it.
 * @param before The table on the board.
 * @param after The table that will be written.
 * @returns The new places.
 */
export function movedFileAreas(before: Uint8Array, after: Uint8Array): Partition[] {
  const old = partitions(before)
  return partitions(after).filter(
    ({ type, subtype, offset, size }) =>
      type === 1 &&
      FILE_SUBTYPES.includes(subtype) &&
      !old.some((entry) => entry.type === 1 && entry.offset === offset && entry.size === size),
  )
}

/** Enough of a file system's start to be cleared: LittleFS keeps its first two 4 KB blocks as a pair. */
const FILE_AREA_START = 8192
const PARTITION_TABLE_BYTES = 0xc00

/**
 * The flash a manifest's images need: its flashSize, the end of its partition table, the end of each image.
 * @param manifest The flasher's manifest, with its images and flashSize.
 * @param data The downloaded images, in the manifest's order.
 * @returns The bytes of flash the board must have.
 */
function requiredFlashBytes(manifest: FlashManifest, data: Uint8Array[]): number {
  let required = parseFlashSize(manifest.flashSize) ?? 0
  manifest.images.forEach((image, index) => {
    required = Math.max(required, image.addr + data[index].length, partitionTableEnd(data[index]) ?? 0)
  })
  return required
}

/**
 * Whether the chip esptool reports (`ESP32-S3`, `ESP32-C3`, `ESP32 (QFN…)`) is the manifest's (`esp32s3`, …).
 * @param chip esptool's chip name.
 * @param expected The manifest's `chip`.
 * @returns true when they name the same family, or when the manifest names none.
 */
export function chipMatches(chip: string, expected: string | undefined): boolean {
  if (!expected) return true
  const norm = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '')
  // esptool-js calls a package it does not know "unknown ESP32-C6": the chip is the same.
  const reported = norm(chip.split('(')[0].replace(/^unknown /, ''))
  return reported === norm(expected)
}

/**
 * The ESP32-C6 keeps the flag `machine.bootloader()` sets (LP_AON_SYS_CFG_REG, LP_AON_FORCE_DOWNLOAD_BOOT) through every
 * reset but a power-on: cleared here, or the board would wait for a flasher again instead of starting its firmware.
 * @param loader the connected loader
 * @param chip the chip's family, or what `main()` said the chip is
 */
async function leaveDownloadMode(loader: EspLoaderLike, chip: string): Promise<void> {
  if (!chipMatches(chip, 'esp32c6')) return
  // A failure here must not turn a finished install into an error.
  await loader.writeReg?.(0x600b1034, 0, 1 << 30).catch(() => undefined)
}

export async function flash(
  port: SerialPort,
  descriptor: FirmwareDescriptor,
  options: FlashOptions = {},
): Promise<FlashResult> {
  const manifest = normalizeManifest(descriptor)
  if (manifest.images.length === 0) throw new Error('The firmware manifest has no images')
  const log = options.onLog ?? (() => undefined)
  const bridgeInfo =
    options.bridgeInfo !== undefined
      ? options.bridgeInfo
      : ((port as { getBridgeInfo?: () => BridgeInfoLike | null }).getBridgeInfo?.() ?? null)
  const strategy = chooseFlashStrategy(bridgeInfo)

  // Download and check every image before the board is touched: a missing or wrong file leaves it running.
  log('Downloading firmware images...')
  const data = await downloadImages(manifest, options.fetchImage ?? fetchImage)
  let filesErased = false
  const fileArray = manifest.images.map((image, index) => ({ data: data[index], address: image.addr }))

  if (options.session) {
    if (strategy.bootloaderCmd && options.session.isOpen) {
      log('Asking MicroPython to enter the bootloader...')
      await enterBootloaderViaRepl(options.session, { clock: options.clock })
    }
    await options.session.release()
  }

  const { ESPLoader, Transport } = options.esptool ?? ((await import('esptool-js')) as unknown as EsptoolLike)
  const transport = new Transport(port, false)
  const terminal = {
    clean: () => undefined,
    writeLine: (line: string) => options.onTerminal?.(line),
    write: (text: string) => options.onTerminal?.(text),
  }
  const loader = new ESPLoader({ transport, baudrate: options.baudRate ?? 921600, terminal, debugLogging: false })
  let chip = ''
  const family = (): string => loader.chip?.CHIP_NAME ?? chip
  const hardReset = async (): Promise<void> => {
    await leaveDownloadMode(loader, family())
    // esptool-js only drives RTS low here; assert it first so EN actually pulses.
    await transport.setRTS(true)
    await loader.after('hard_reset')
  }
  try {
    log('Connecting to the device bootloader...')
    try {
      chip = await loader.main(strategy.connectMode)
    } catch (error) {
      if (strategy.connectMode !== 'no_reset') throw error
      // No EN/BOOT lines and the firmware did not take machine.bootloader(): manual recovery.
      log('The board did not enter the bootloader. Hold BOOT, tap RESET, then release BOOT.')
      chip = await loader.main('no_reset')
    }
    log(`Connected to ${chip}`)
    const expectedChip = manifest.chip
    if (expectedChip && !chipMatches(family(), expectedChip)) {
      // Nothing is written: the board is sent back to whatever it runs, then the caller hears why.
      log(`Refusing to flash: the manifest is built for ${expectedChip}.`)
      await hardReset()
      throw new ChipMismatchError(chip, expectedChip)
    }
    // Another revision of the same chip can have another ROM and memory map (the ESP32-P4 before v3.0).
    if (manifest.minChipRevision !== undefined && loader.chip?.getChipRevision) {
      const revision = await loader.chip.getChipRevision(loader)
      if (revision < manifest.minChipRevision) {
        log(
          `Refusing to flash: this chip is revision ${formatChipRevision(revision)}; ` +
            `the firmware needs ${formatChipRevision(manifest.minChipRevision)} or newer.`,
        )
        await hardReset()
        throw new ChipRevisionError(chip, revision, manifest.minChipRevision)
      }
      log(`Chip revision: ${formatChipRevision(revision)}`)
    }
    // The chip's flash must hold the firmware: a 16 MB image on a 4 MB board writes fine and then never boots.
    const flashId = await loader.readFlashId()
    const detected = flashBytesOfId(flashId)
    const required = requiredFlashBytes(manifest, data)
    if (detected === null) {
      log(`Could not tell the size of the flash (ID 0x${flashId.toString(16).padStart(6, '0')}): writing anyway.`)
    } else if (detected < required) {
      log(
        `Refusing to flash: this board has ${formatFlashBytes(detected)} of flash; ` +
          `the firmware needs ${formatFlashBytes(required)}.`,
      )
      await hardReset()
      throw new FlashSizeError(detected, required)
    } else {
      log(`Flash: ${formatFlashBytes(detected)}; the firmware needs ${formatFlashBytes(required)}.`)
    }
    const table = manifest.images.findIndex((_, index) => partitions(data[index]).length > 0)
    if (table >= 0 && loader.readFlash) {
      try {
        const before = await loader.readFlash(manifest.images[table].addr, PARTITION_TABLE_BYTES)
        for (const { offset, size } of movedFileAreas(before, data[table])) {
          filesErased = true
          fileArray.push({ data: new Uint8Array(Math.min(FILE_AREA_START, size)).fill(0xff), address: offset })
        }
        if (filesErased) log('This firmware keeps files in another place: the board starts without files.')
      } catch (error) {
        log(`Could not read the board's partition table: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    await loader.writeFlash({
      fileArray,
      flashSize: manifest.flashSize ?? 'keep',
      flashMode: manifest.flashMode ?? 'keep',
      flashFreq: manifest.flashFreq ?? 'keep',
      eraseAll: false,
      compress: true,
      reportProgress: (fileIndex, written, total) =>
        options.onProgress?.(manifest.images.at(fileIndex)?.name ?? 'files', written, total),
      calculateMD5Hash: md5Hex,
    })
    if (strategy.after === 'hard_reset') {
      await hardReset()
    } else {
      // No EN line: FLASH_END with reboot makes the stub do a software system reset.
      await leaveDownloadMode(loader, family())
      await loader.flashBegin(0, 0)
      await loader.flashFinish(true)
    }
  } finally {
    await transport.disconnect().catch(() => undefined)
  }
  log(
    strategy.after === 'hard_reset'
      ? 'Finished writing the firmware, the device is restarting.'
      : 'Finished writing the firmware. If the device does not restart, tap RESET.',
  )
  // A byte sent while the board boots makes an unpatched image deaf (POST_RESET_QUIET_MS): the caller may
  // only talk to the board once this returns.
  log(`Waiting ${POST_RESET_QUIET_MS / 1000} s for the board to boot...`)
  await sleep(options.clock ?? realClock, POST_RESET_QUIET_MS)
  return { chip, strategy, manifest, filesErased }
}
