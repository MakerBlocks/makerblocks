import { gpioOf } from './chip'
import type { Device, Wires } from './devices'
import { paperPanel, paperSize, type PaperPanel } from './epaper-panels'
import type { DeviceSpec, DeviceState } from './types'

const rgb = (r: number, g: number, b: number) => ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)
/** Black, white, green, blue, red, yellow and orange of paper, by the numbers a panel with seven colours gives them. */
const INKS = [
  rgb(34, 36, 42),
  rgb(222, 222, 214),
  rgb(48, 110, 74),
  rgb(52, 80, 132),
  rgb(172, 62, 54),
  rgb(214, 182, 56),
  rgb(196, 98, 58),
  rgb(222, 222, 214),
] // prettier-ignore
const [WHITE, RED] = [1, 4]

/** How long the refreshes take, in milliseconds: from the makers' tables, at room temperature. */
const REFRESH = { bw: 2000, red: 15000, seven: 32000, quick: 1500, partial: 500 }
/** How long a controller works on other commands. */
const SHORT = 5
const POWER_UP = 100

/** What is on the paper, a colour for each pixel of the controller. */
type Paper = Uint8Array

/** A controller: gets each command with its data, a byte at a time. */
interface Controller {
  restart(): void
  begin(command: number): void
  take(byte: number, index: number): void
}

/** What a controller does to the panel. */
interface Work {
  busy(ms: number): void
  /** Turn the paper to a new picture; it is there at the end. */
  refresh(ms: number, next: (old: Paper) => Paper): void
  sleep(): void
}

const bitOf = (memory: Uint8Array, stride: number, x: number, y: number): boolean =>
  (memory[y * stride + (x >> 3)] & (0x80 >> (x & 7))) !== 0

// the SSD1680 and its relatives: two memories with a window, and command 20 for what 22 says
function makeSsd({ columns, rows, colours }: PaperPanel, work: Work): Controller {
  const stride = Math.ceil(columns / 8)
  const memories = [new Uint8Array(stride * rows).fill(255), new Uint8Array(stride * rows)]
  const start = () => ({
    command: 0,
    data: [] as number[],
    entry: 3,
    left: 0,
    right: stride - 1,
    top: 0,
    bottom: rows - 1,
    x: 0,
    y: 0,
    /** Without command 22 it does all there is to do. */
    update: null as number | null,
    /** The program gave it waves of its own. */
    hasWaves: false,
  })
  let now = start()
  const step = () => {
    const [isRight, isDown] = [(now.entry & 1) === 1, (now.entry & 2) === 2]
    if (now.x !== (isRight ? now.right : now.left)) {
      now.x += isRight ? 1 : -1
      return
    }
    now.x = isRight ? now.left : now.right
    if (now.y === (isDown ? now.bottom : now.top)) now.y = isDown ? now.top : now.bottom
    else now.y += isDown ? 1 : -1
  }
  const run = () => {
    const how = now.update ?? 0xf7
    // the bit that shows the picture
    if (!(how & 4)) {
      work.busy(SHORT)
      return
    }
    const [plain, other] = memories.map((memory) => memory.slice())
    // bit 3: only what differs from the picture before changes; bit 5: the panel's own waves, not those of a quick refresh
    const isPart = colours === 'bw' && (how & 8) !== 0
    const isQuick = colours === 'bw' && (how & 0x20) === 0 && !now.hasWaves
    const ms = isPart ? REFRESH.partial : isQuick ? REFRESH.quick : REFRESH[colours]
    work.refresh(ms, (old) =>
      old.map((ink, i) => {
        const [x, y] = [i % columns, Math.floor(i / columns)]
        const isWhite = bitOf(plain, stride, x, y)
        if (isPart) return isWhite === bitOf(other, stride, x, y) ? ink : Number(isWhite)
        return colours === 'red' && bitOf(other, stride, x, y) ? RED : Number(isWhite)
      }),
    )
  }
  const word = (at: number) => (now.data[at] ?? 0) | ((now.data[at + 1] ?? 0) << 8)
  const isWide = () => columns > 256
  const reset = () => {
    now = start()
  }
  return {
    restart: reset,
    begin: (command) => {
      if (command === 0x12) {
        reset()
        work.busy(SHORT)
      } else if (command === 0x20) run()
      now.command = command
      now.data = []
    },
    take: (byte, index) => {
      const { command } = now
      if (command === 0x24 || command === 0x26) {
        const at = now.y * stride + now.x
        if (now.y < rows && now.x < stride) memories[command === 0x24 ? 0 : 1][at] = byte
        step()
        return
      }
      now.data[index] = byte
      if (command === 0x10 && byte !== 0) work.sleep()
      else if (command === 0x32) now.hasWaves = true
      else if (command === 0x11) now.entry = byte
      else if (command === 0x22) now.update = byte
      else if (command === 0x46 || command === 0x47) {
        memories[command === 0x47 ? 0 : 1].fill(byte & 0x80 ? 255 : 0)
        work.busy(SHORT)
      } else if (command === 0x44 && index === (isWide() ? 3 : 1)) {
        ;[now.left, now.right] = isWide() ? [word(0) >> 3, word(2) >> 3] : now.data
      } else if (command === 0x45 && index === 3) [now.top, now.bottom] = [word(0), word(2)]
      else if (command === 0x4e) now.x = isWide() ? word(0) >> 3 : byte
      else if (command === 0x4f) now.y = word(0)
    },
  }
}

// the UC8151 and its relatives: the picture before or black and white by command 10, the new one or the colour by 13
function makeUc({ columns, rows, colours, isInverted }: PaperPanel, work: Work): Controller {
  const stride = colours === 'seven' ? Math.ceil(columns / 2) : Math.ceil(columns / 8)
  const memories = [new Uint8Array(stride * rows), new Uint8Array(stride * rows)]
  let command = 0
  let isAwake = false
  /** What the waves are chosen by: a temperature that does not exist stands for a quick or a partial refresh. */
  let warmth = 0
  const run = () => {
    const [first, second] = memories.map((memory) => memory.slice())
    const isPartial = warmth > 100
    const isQuick = colours === 'bw' && warmth > 0
    work.refresh(isPartial ? REFRESH.partial : isQuick ? REFRESH.quick : REFRESH[colours], (old) =>
      old.map((ink, i) => {
        const [x, y] = [i % columns, Math.floor(i / columns)]
        if (colours === 'seven') return (first[y * stride + (x >> 1)] >> (x & 1 ? 0 : 4)) & 7
        const isSet = bitOf(second, stride, x, y)
        if (colours === 'red') return isSet !== isInverted ? RED : Number(bitOf(first, stride, x, y))
        if (isPartial && isSet === bitOf(first, stride, x, y)) return ink
        return Number(isSet)
      }),
    )
  }
  return {
    restart: () => {
      ;[command, isAwake, warmth] = [0, false, 0]
    },
    begin: (byte) => {
      command = byte
      if (byte === 0x04) {
        isAwake = true
        work.busy(POWER_UP)
      } else if (byte === 0x02) {
        isAwake = false
        work.busy(SHORT)
      } else if (byte === 0x12 && isAwake) run()
    },
    take: (byte, index) => {
      if (command === 0x07 && byte === 0xa5) work.sleep()
      else if (command === 0xe5) warmth = byte
      else if (command === 0x10 || command === 0x13) {
        if (index < stride * rows) memories[command === 0x10 ? 0 : 1][index] = byte
      }
    },
  }
}

// the paper as a person looks at it: its long side is across
function pictureOf({ columns, rows }: PaperPanel, paper: Paper): Pick<DeviceState, 'width' | 'height' | 'picture'> {
  const [width, height] = [Math.max(columns, rows), Math.min(columns, rows)]
  const isTurned = columns < rows
  const picture = Uint16Array.from({ length: width * height }, (_, i) => {
    const [x, y] = [i % width, Math.floor(i / width)]
    return INKS[paper[isTurned ? (rows - 1 - x) * columns + y : i]]
  })
  return { width, height, picture }
}

const blank = ({ columns, rows }: PaperPanel): Paper => new Uint8Array(columns * rows).fill(WHITE)
const lying = (panel: PaperPanel, name: unknown, paper: Paper): DeviceState => ({
  on: true,
  light: 1,
  millimetres: paperSize(name),
  ...pictureOf(panel, paper),
})

/**
 * What an e-paper HAT shows before a program ran.
 * @param settings - its settings
 * @returns its state; null for one without a panel
 */
export function blankPaper(settings: Record<string, unknown>): DeviceState | null {
  const panel = paperPanel(settings.panel)
  return panel ? lying(panel, settings.panel, blank(panel)) : null
}

/**
 * An e-paper HAT with one of its panels. The picture stays without power. It comes at the end of a refresh; that it flickers
 * meanwhile is not simulated.
 * @param spec - its settings (`panel`) and connections (V+, GND, DIN, CLK, CS, DC, RST, BUSY, and PWR where it has one)
 * @param wires - the pins and the time
 * @returns the device; `isBusy` in its state says that it refreshes, `why` that it has no power, no
 * panel, or nothing on PWR, which switches it on
 */
export function makePaper(spec: DeviceSpec, wires: Wires): Device {
  const { settings, pins } = spec
  const panel = paperPanel(settings.panel)
  const rest = panel?.chip === 'uc' ? 3.3 : 0
  let paper = panel ? blank(panel) : new Uint8Array()
  let next: { at: number; paper: Paper } | null = null
  let until = 0
  let [isAsleep, wasReset] = [false, false]
  let index = 0
  const isOn = () => wires.isPowered() && (!('PWR' in pins) || (wires.at('PWR') ?? 0) > 1.65)
  const isBusy = () => wires.now() < until
  const work: Work = {
    busy: (ms) => {
      until = wires.now() + ms
    },
    refresh: (ms, change) => {
      until = wires.now() + ms
      next = { at: until, paper: change(paper) }
    },
    sleep: () => {
      isAsleep = true
    },
  }
  const controller = panel && (panel.chip === 'ssd' ? makeSsd(panel, work) : makeUc(panel, work))
  let state: DeviceState | null = null
  let shown = ''
  const settle = () => {
    if (!next || wires.now() < next.at) return
    paper = next.paper
    next = null
    state = null
  }
  const restart = () => {
    isAsleep = false
    until = 0
    next = null
    controller?.restart()
  }
  const write = (bytes: Uint8Array) => {
    settle()
    if (!controller || !isOn() || wasReset || isAsleep || (wires.at('CS') ?? 0) > 1.65) return
    const isData = (wires.at('DC') ?? 0) > 1.65
    for (const byte of bytes) {
      if (isData) controller.take(byte, index++)
      else {
        index = 0
        controller.begin(byte)
      }
    }
    wires.changed()
  }
  return {
    get state() {
      settle()
      const isOff = 'PWR' in pins && !wires.isWired('PWR')
      const why = !panel ? 'panel' : !wires.isPowered() ? 'power' : isOff ? 'pwr' : null
      const now = `${why} ${next !== null}`
      if (state && now === shown) return state
      shown = now
      state = {
        ...(panel ? (state?.picture ? state : lying(panel, settings.panel, paper)) : { on: false }),
        why,
        isBusy: next !== null,
      }
      return state
    },
    isLive: true,
    links: () => [],
    volts: (pin) => {
      if (pin !== 'BUSY' || !panel) return null
      if (!isOn()) return 0
      return isBusy() ? 3.3 - rest : rest
    },
    due: () => (isBusy() ? until : Infinity),
    noticed: () => {
      const isReset = !isOn() || (wires.at('RST') ?? 3.3) < 1.65
      if (isReset && !wasReset) restart()
      wasReset = isReset
      return null
    },
    spi: { sck: gpioOf(pins.CLK) ?? -1, mosi: gpioOf(pins.DIN) ?? -1, write },
  }
}
