import type { Device, Wires } from './devices'
import { digitLamps, Glass, type GlassColours, type Lamp } from './glass'
import type { DeviceSpec, DeviceState } from './types'

const HIGH = 1.65
/** A pin that a chip pulls down, in ohms. */
const LOW = 40
const EIGHT = [0, 1, 2, 3, 4, 5, 6, 7]

/** The face of these displays: their lamps are white while they are off. */
const COLOURS: GlassColours = { lit: [255, 52, 34], dark: [186, 188, 190], back: [22, 22, 25] }

/** What a display shows: for each group of eight lamps a byte, the lamp of bit 0 first, and the share of the time they are on. */
interface Shown {
  bytes: number[]
  share: number
}

// the state of a display; the same object until it shows something else
function faceOf(glass: Glass, wires: Wires, shown: () => Shown): () => DeviceState {
  let key: string | null = null
  let state: DeviceState = {}
  return () => {
    const isOn = wires.isPowered()
    const { bytes, share } = shown()
    const now = isOn ? `${bytes.join()} ${share}` : 'off'
    if (now === key) return state
    key = now
    const lit = isOn && share > 0 ? bytes : bytes.map(() => 0)
    const strength = share ** (1 / 2.2)
    state = {
      on: true,
      width: glass.width,
      height: glass.height,
      light: 1,
      picture: glass.paint(lit.flatMap((byte) => EIGHT.map((bit) => (byte & (1 << bit) ? strength : 0)))),
      lit,
      why: isOn ? null : 'power',
    }
    return state
  }
}

// eight rows of eight round lamps; bit 7 of a row is on the left
function matrixOf(spec: DeviceSpec): Glass {
  const [wide, high] = spec.settings.glass as number[]
  const { pitch, dot } = spec.settings as Record<string, number>
  return new Glass(
    [wide, high],
    EIGHT.flatMap((row) =>
      EIGHT.map((bit): Lamp => ({
        at: [wide / 2 + (3.5 - bit) * pitch, high / 2 + (row - 3.5) * pitch],
        radius: dot / 2,
      })),
    ),
    COLOURS,
  )
}

/** Of a TM1637: the shares of the time its digits are on for each brightness, in sixteenths. */
const SHARES = [1, 2, 4, 10, 11, 12, 13, 14]

/**
 * A clock display with a TM1637: four digits with a colon, on two wires of its own kind.
 * @param spec - its settings (`glass`: how large the display is, `digit`: how high a digit) and connections (V+, GND, CLK, DIO)
 * @param wires - the pins
 * @returns the device; `lit` in its state has the segments of each digit, a in bit 0; bit 7 of the second is the colon
 */
export function makeClockDisplay(spec: DeviceSpec, wires: Wires): Device {
  const [wide, high] = spec.settings.glass as number[]
  const size = Number(spec.settings.digit)
  const places = [-10.5, -3.6, 3.6, 10.5]
  const colon = [-0.2, 0.2].map((share): Lamp => ({
    at: [wide / 2 - share * size * 0.14, high / 2 + share * size],
    radius: 0.6,
  }))
  // the digits have no points; the two of the colon light together
  const lamps = places.flatMap((x) => [
    ...digitLamps([wide / 2 + x, high / 2], size).slice(0, 7),
    { at: [-9, -9] as [number, number], radius: 0 },
  ])
  lamps[15] = colon[0]
  lamps.push(colon[1])
  const glass = new Glass([wide, high], lamps, COLOURS)
  const grids = new Uint8Array(6)
  let [at, isFixed, isOn, level] = [0, false, false, 0]
  /** The lines as they were, and what came in since the start. */
  let [clock, data] = [true, true]
  let [isListening, isAnswering, isCommand, isWriting] = [false, false, false, false]
  let [byte, bits] = [0, 0]
  const take = (value: number) => {
    if (!isCommand) {
      if (isWriting && at < 6) grids[at] = value
      if (!isFixed) at++
      return
    }
    isCommand = false
    isWriting = (value & 0xc0) === 0xc0
    if (isWriting) at = value & 7
    else if (value & 0x80) [isOn, level] = [(value & 8) !== 0, value & 7]
    else isFixed = (value & 4) !== 0
  }
  const state = faceOf(glass, wires, () => ({
    bytes: [...grids.slice(0, 4), grids[1] >> 7],
    share: isOn ? SHARES[level] / 16 : 0,
  }))
  const act = (): boolean => {
    const [wasClock, wasData] = [clock, data]
    ;[clock, data] = [(wires.at('CLK') ?? 5) > HIGH, (wires.at('DIO') ?? 5) > HIGH]
    if (wasClock && clock && wasData !== data) {
      isListening = !data
      isCommand = true
      ;[byte, bits] = [0, 0]
    } else if (!wasClock && clock) {
      if (isListening && bits < 8) byte |= Number(data) << bits++
    } else if (wasClock && !clock) {
      if (isAnswering) {
        isAnswering = false
        ;[byte, bits] = [0, 0]
        return true
      }
      if (isListening && bits === 8) {
        isAnswering = true
        take(byte)
        return true
      }
    }
    return false
  }
  return {
    get state() {
      return state()
    },
    links: () => [
      { a: 'CLK', b: 'V+', ohms: 10000 },
      { a: 'DIO', b: 'V+', ohms: 10000 },
      ...(isAnswering ? [{ a: 'DIO', b: 'GND', ohms: LOW }] : []),
    ],
    noticed: () => {
      if (!wires.isPowered()) {
        ;[isOn, isListening, isAnswering, clock, data] = [false, false, false, true, true]
        return null
      }
      return act() ? () => undefined : null
    },
  }
}

/** The registers of a MAX7219 behind those of its eight rows. */
const MAX = { decode: 9, level: 10, rows: 11, on: 12, test: 15 }

/**
 * A matrix of 8 x 8 lamps with a MAX7219: a shift register of 16 bits that is taken over when CS rises. What falls out of it goes to
 * the next one by DOUT.
 * @param spec - its settings (`glass`, `pitch`, `dot`: its size and that of its lamps) and connections (V+, GND, DIN, CS, CLK, DOUT)
 * @param wires - the pins
 * @returns the device; `lit` in its state has its rows from the top, bit 7 on the left
 */
export function makeMatrix(spec: DeviceSpec, wires: Wires): Device {
  const registers = new Uint8Array(16)
  let [shifted, out] = [0, false]
  let before = { clock: false, select: false }
  const isHigh = (pin: string) => (wires.at(pin) ?? 0) > HIGH
  const state = faceOf(matrixOf(spec), wires, () => {
    if (registers[MAX.test] & 1) return { bytes: EIGHT.map(() => 255), share: 1 }
    return {
      bytes: EIGHT.map((row) => (row <= (registers[MAX.rows] & 7) ? registers[row + 1] : 0)),
      share: registers[MAX.on] & 1 ? ((registers[MAX.level] & 15) * 2 + 1) / 32 : 0,
    }
  })
  return {
    get state() {
      return state()
    },
    isClocked: true,
    links: (at) => ((at('V+') ?? 0) < 3 ? [] : [{ a: 'DOUT', b: out ? 'V+' : 'GND', ohms: LOW }]),
    noticed: () => {
      if (!wires.isPowered()) {
        registers.fill(0)
        return null
      }
      const now = { clock: isHigh('CLK'), select: isHigh('CS') }
      const was = before
      before = now
      if (now.select && !was.select) registers[(shifted >> 8) & 15] = shifted & 255
      if (now.clock && !was.clock) shifted = ((shifted << 1) | Number(isHigh('DIN'))) & 0xffff
      if (now.clock || !was.clock || out === shifted >= 0x8000) return null
      return () => {
        out = shifted >= 0x8000
      }
    },
  }
}

/**
 * A matrix of 8 x 8 lamps with an HT16K33 on I2C. That it blinks is not simulated.
 * @param spec - its settings (`address`, and as those of `makeMatrix`) and connections (V+, GND, SCL, SDA)
 * @param wires - the pins
 * @returns the device; its state as that of `makeMatrix`
 */
export function makeBackpack(spec: DeviceSpec, wires: Wires): Device {
  const memory = new Uint8Array(16)
  let [at, isAwake, isOn, level] = [0, false, false, 15]
  const state = faceOf(matrixOf(spec), wires, () => ({
    // the columns are wired one further: bit 7 is the one on the left, then come 0 to 6
    bytes: EIGHT.map((row) => {
      const byte = memory[row * 2]
      return EIGHT.reduce((turned, bit) => (byte & (1 << bit) ? turned | (1 << ((14 - bit) & 7)) : turned), 0)
    }),
    share: isAwake && isOn ? (level + 1) / 16 : 0,
  }))
  return {
    get state() {
      return state()
    },
    i2c: {
      address: Number(spec.settings.address),
      isOn: () => wires.isPowered(),
      write: ([command, ...values]) => {
        const [kind, value] = [command & 0xf0, command & 15]
        if (kind === 0) {
          at = value
          for (const byte of values) memory[at++ & 15] = byte
        } else if (kind === 0x20) isAwake = (value & 1) === 1
        else if (kind === 0x80) isOn = (value & 1) === 1
        else if (kind === 0xe0) level = value
      },
      read: (count) => Uint8Array.from({ length: count }, () => memory[at++ & 15]),
    },
  }
}
