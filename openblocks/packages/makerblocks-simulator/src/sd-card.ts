import { gpioOf } from './chip'
import type { Device, Wires } from './devices'
import type { DeviceSpec, DeviceState } from './types'

const BLOCK = 512
/** 32 MB. */
const BLOCKS = 65536
/** The file system it comes with: FAT16 with 2 kB to a cluster. */
const FAT = { cluster: 4, table: 64, entries: 512 }

const TOKEN = { one: 0xfe, many: 0xfc, stop: 0xfd }
const TAKEN = 0x05

// the first block of the file system, and the beginning of both its tables
function formatted(): Map<number, Uint8Array> {
  const boot = new Uint8Array(BLOCK)
  const words = new DataView(boot.buffer)
  boot.set([0xeb, 0x3c, 0x90, ...new TextEncoder().encode('MAKERBLK')])
  words.setUint16(11, BLOCK, true)
  boot[13] = FAT.cluster
  words.setUint16(14, 1, true)
  boot[16] = 2
  words.setUint16(17, FAT.entries, true)
  boot[21] = 0xf8
  words.setUint16(22, FAT.table, true)
  words.setUint16(24, 63, true)
  words.setUint16(26, 255, true)
  words.setUint32(32, BLOCKS, true)
  boot.set([0x80, 0, 0x29, 1, 2, 3, 4, ...new TextEncoder().encode('SD CARD    FAT16   ')], 36)
  boot.set([0x55, 0xaa], 510)
  const table = () => {
    const first = new Uint8Array(BLOCK)
    first.set([0xf8, 0xff, 0xff, 0xff])
    return first
  }
  return new Map([
    [0, boot],
    [1, table()],
    [1 + FAT.table, table()],
  ])
}

/**
 * What the board's own card driver asks a card (python/machine.py, `SDCard`).
 * @param memory - what was written on the card, by the number of the block
 * @param wires - gives the interpreter's memory
 * @param isThere - whether it answers
 * @param onWrite - told how many blocks were written
 * @param at - what stands after each question
 * @returns `answers` of a device
 */
const answersOf = (
  memory: Map<number, Uint8Array>,
  wires: Wires,
  isThere: () => boolean,
  onWrite: (count: number) => void,
  at = '',
): NonNullable<Device['answers']> => {
  const isInside = (first: number, count: number) => first >= 0 && first + count <= BLOCKS
  return {
    [`card.blocks${at}`]: () => (isThere() ? BLOCKS : null),
    /**
     * @param first - the first block
     * @param count - how many
     * @param address - where they go in the interpreter's memory
     * @returns whether they were read
     */
    [`card.read${at}`]: (first, count, address) => {
      if (!isThere() || !isInside(Number(first), Number(count))) return false
      const bytes = wires.memory()
      for (let i = 0; i < Number(count); i++)
        bytes.set(memory.get(Number(first) + i) ?? new Uint8Array(BLOCK), Number(address) + i * BLOCK)
      return true
    },
    [`card.write${at}`]: (first, count, address) => {
      if (!isThere() || !isInside(Number(first), Number(count))) return false
      const from = Number(address)
      for (let i = 0; i < Number(count); i++)
        memory.set(Number(first) + i, wires.memory().slice(from + i * BLOCK, from + (i + 1) * BLOCK))
      onWrite(Number(count))
      return true
    },
  }
}

/**
 * A microSD card on an SPI bus, 32 MB, empty and formatted. It keeps its files as long as the program runs.
 * @param spec - its connections (V+, GND, SCK, MOSI, MISO, CS)
 * @param wires - the pins
 * @returns the device; `blocks` in its state counts what was written
 */
export function makeSdCard(spec: DeviceSpec, wires: Wires): Device {
  const memory = formatted()
  let state: DeviceState = { blocks: 0, why: null }
  let [isReady, isNextOwn] = [false, false]
  let command: number[] = []
  let answer: number[] = []
  /** The block that is read or written next. */
  let block = 0
  let doing: 'nothing' | 'reading' | 'one' | 'many' = 'nothing'
  /** What of a block has come in since its token. */
  let taken: number[] | null = null

  const dataOf = (bytes: Iterable<number>) => [0xff, TOKEN.one, ...bytes, 0xff, 0xff]
  const blockData = () => dataOf(memory.get(block++) ?? new Uint8Array(BLOCK))
  const run = ([code, a, b, c, d]: number[]) => {
    const number = code & 63
    const value = ((a << 24) | (b << 16) | (c << 8) | d) >>> 0
    const isOwn = isNextOwn
    isNextOwn = false
    const idle = isReady ? 0 : 1
    const say = (...bytes: number[]) => {
      answer = [0xff, ...bytes]
    }
    doing = 'nothing'
    if (number === 0) {
      isReady = false
      say(1)
    } else if (number === 8) say(idle, 0, 0, 1, d)
    else if (number === 55) {
      isNextOwn = true
      say(idle)
    } else if (number === 41 && isOwn) {
      isReady = true
      say(0)
    } else if (number === 58) say(idle, isReady ? 0xc0 : 0x40, 0xff, 0x80, 0)
    else if (!isReady) say(5)
    else if (number === 9) {
      const size = BLOCKS / 1024 - 1
      const csd = [
        0x40,
        0x0e,
        0,
        0x32,
        0x5b,
        0x59,
        0,
        size >> 16,
        (size >> 8) & 255,
        size & 255,
        0x7f,
        0x80,
        0x0a,
        0x40,
        0,
        1,
      ]
      say(0, ...dataOf(csd))
    } else if (number === 10) say(0, ...dataOf(new Uint8Array(16)))
    else if (number === 13) say(0, 0)
    else if (number === 12 || number === 16) say(0)
    else if ([17, 18, 24, 25].includes(number)) {
      if (value >= BLOCKS) {
        say(0x40)
        return
      }
      block = value
      say(0)
      if (number === 17) answer.push(...blockData())
      else doing = number === 18 ? 'reading' : number === 24 ? 'one' : 'many'
    } else say(4)
  }
  const write = (byte: number) => {
    if (taken) {
      taken.push(byte)
      if (taken.length < BLOCK + 2) return
      memory.set(block++, Uint8Array.from(taken.slice(0, BLOCK)))
      state = { ...state, blocks: Number(state.blocks) + 1 }
      taken = null
      answer = [TAKEN, 0, 0xff]
      if (doing === 'one') doing = 'nothing'
    } else if (byte === (doing === 'one' ? TOKEN.one : TOKEN.many)) taken = []
    else if (byte === TOKEN.stop && doing === 'many') {
      doing = 'nothing'
      answer = [0xff, 0, 0xff]
    }
  }
  const exchange = (byte: number): number => {
    if (doing === 'reading' && answer.length === 0) answer = blockData()
    const said = answer.shift() ?? 0xff
    if (doing === 'one' || doing === 'many') write(byte)
    else if (command.length > 0 || (byte & 0xc0) === 0x40) {
      command.push(byte)
      if (command.length === 6) {
        const whole = command
        command = []
        run(whole)
      }
    }
    return said
  }
  const [sck, mosi, miso, cs] = ['SCK', 'MOSI', 'MISO', 'CS'].map((pin) => gpioOf(spec.pins[pin] ?? null) ?? -1)
  const exchangeAll = (bytes: Uint8Array): Uint8Array => {
    if (!wires.isPowered() || (wires.at('CS') ?? 3.3) > 1.65) {
      ;[command, taken] = [[], null]
      return new Uint8Array(bytes.length).fill(0xff)
    }
    return bytes.map(exchange)
  }
  return {
    get state() {
      const why = wires.isPowered() ? null : 'power'
      if (why !== state.why) state = { ...state, why }
      return state
    },
    answers: answersOf(
      memory,
      wires,
      () => wires.isPowered(),
      (count) => {
        state = { ...state, blocks: Number(state.blocks) + count }
      },
      `@${sck},${mosi},${miso},${cs}`,
    ),
    spi: {
      sck,
      mosi,
      miso,
      write: (bytes) => {
        exchangeAll(bytes)
      },
      exchange: exchangeAll,
    },
  }
}

/**
 * A slot for a microSD card that the board's own card driver reads (python/machine.py, `SDCard`), with the same card in it.
 * @param spec - its connections: with a pin OFF the card has no supply while that is high
 * @param wires - the pins
 * @returns the device; `isIn` in its state is whether a card is in the slot, `blocks` counts what was written
 */
export function makeCardSlot(spec: DeviceSpec, wires: Wires): Device {
  const memory = formatted()
  let state: DeviceState = { isIn: true, blocks: 0 }
  const isThere = () => state.isIn === true && (!spec.pins.OFF || (wires.at('OFF') ?? 0) < 1.65)
  return {
    get state() {
      return state
    },
    set: ({ isIn }) => {
      if (typeof isIn === 'boolean' && isIn !== state.isIn) state = { ...state, isIn }
    },
    answers: answersOf(memory, wires, isThere, (count) => {
      state = { ...state, blocks: Number(state.blocks) + count }
    }),
  }
}
