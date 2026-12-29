import type { Device, Wires } from './devices'
import type { DeviceSpec, DeviceState } from './types'

/** The commands of MIPI's display command set that a driver needs to show something. */
const RESET = 0x01
const SLEEP = 0x10
const WAKE = 0x11
const PLAIN = 0x20
const INVERT = 0x21
const HIDE = 0x28
const SHOW = 0x29
const COLUMNS = 0x2a
const ROWS = 0x2b
const WRITE = 0x2c
const ORDER = 0x36
const WRITE_ON = 0x3c

/** The bits of the memory's order (MADCTL): rows from below, columns from the right, both exchanged, and blue first. */
const FROM_BELOW = 0x80
const FROM_RIGHT = 0x40
const EXCHANGED = 0x20
const BLUE_FIRST = 0x08

const pairOf = (value: unknown, otherwise: [number, number]): [number, number] =>
  Array.isArray(value) && value.length === 2 ? (value as [number, number]) : otherwise

/**
 * A colour screen on an SPI bus with a controller of the ST7735, ST7789 and GC9A01 family: their drivers differ in how they set
 * voltages and frame rates, which is left out here, and are alike in how they fill its memory. Colours have 16 bits, the high byte
 * first.
 *
 * Its state has `on`, `width`, `height`, `light` (0 to 1: how bright its backlight is) and `picture`, the RGB565 colours as a person
 * sees them, from the top left, row by row.
 * @param spec - its settings and connections (SCK, MOSI, CS, DC, RST, and BL for a backlight that the board switches). The glass
 * shows a part of the controller's `memory` (its columns and rows). `upright` is the order (MADCTL) in which that part, counted from
 * column and row `first`, is the picture a person sees; `bgr`: its colours lie blue, green, red; `inverted`: it needs the command for
 * inverted colours to show the right ones; `litBy: low`: its backlight is on while BL is low
 * @param wires - the pins
 * @returns the device
 */
export function makeColourScreen(spec: DeviceSpec, wires: Wires): Device {
  const { settings, pins } = spec
  const [width, height] = [Number(settings.width), Number(settings.height)]
  const [columns, rows] = pairOf(settings.memory, [width, height])
  const first = pairOf(settings.first, [0, 0])
  const upright = Number(settings.upright) || 0
  const memory = new Uint16Array(columns * rows)
  let [isAwake, isShown, isInverted, order] = [false, false, false, 0]
  let command = 0
  let parameters: number[] = []
  let window = { left: 0, right: columns - 1, top: 0, bottom: rows - 1 }
  let at = { column: 0, row: 0 }
  let high: number | null = null
  let backlight: number | null = null
  let state: DeviceState | null = null

  // where in the memory a column and a row are in an order, or -1
  const placeOf = (by: number, column: number, row: number): number => {
    let [x, y] = by & EXCHANGED ? [row, column] : [column, row]
    if (by & FROM_RIGHT) x = columns - 1 - x
    if (by & FROM_BELOW) y = rows - 1 - y
    return x >= 0 && x < columns && y >= 0 && y < rows ? y * columns + x : -1
  }
  const picture = (): Uint16Array => {
    const colours = new Uint16Array(width * height)
    const isSwapped = Boolean(order & BLUE_FIRST) !== (settings.bgr === true)
    const flip = isInverted === (settings.inverted === true) ? 0 : 0xffff
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const place = placeOf(upright, first[0] + x, first[1] + y)
        const colour = (place < 0 ? 0 : memory[place]) ^ flip
        colours[y * width + x] = isSwapped ? (colour >> 11) | (colour & 0x07e0) | ((colour & 31) << 11) : colour
      }
    }
    return colours
  }
  const restart = () => {
    ;[isAwake, isShown, isInverted, order] = [false, false, false, 0]
    window = { left: 0, right: columns - 1, top: 0, bottom: rows - 1 }
    state = null
  }
  const run = (byte: number) => {
    command = byte
    parameters = []
    high = null
    if (byte === WRITE) at = { column: window.left, row: window.top }
    else if (byte === RESET) restart()
    else if (byte === SLEEP || byte === WAKE) isAwake = byte === WAKE
    else if (byte === PLAIN || byte === INVERT) isInverted = byte === INVERT
    else if (byte === HIDE || byte === SHOW) isShown = byte === SHOW
    else return
    state = null
  }
  const fill = (byte: number) => {
    if (high === null) {
      high = byte
      return
    }
    const place = placeOf(order, at.column, at.row)
    if (place >= 0) memory[place] = (high << 8) | byte
    high = null
    if (++at.column <= window.right) return
    at.column = window.left
    if (++at.row > window.bottom) at.row = window.top
  }
  const take = (byte: number) => {
    parameters.push(byte)
    if (command === ORDER && parameters.length === 1) {
      order = byte
      state = null
    }
    if ((command !== COLUMNS && command !== ROWS) || parameters.length !== 4) return
    const [from, to] = [(parameters[0] << 8) | parameters[1], (parameters[2] << 8) | parameters[3]]
    if (command === COLUMNS) window = { ...window, left: from, right: to }
    else window = { ...window, top: from, bottom: to }
  }

  const isHigh = (pin: string): boolean => (wires.volts(pins[pin] ?? null) ?? 0) > 1.65
  const device: Device = {
    get state() {
      if (state) return state
      const share = pins.BL ? (backlight ?? (wires.volts(pins.BL) ?? 0) / 3.3) : 1
      const light = pins.BL && settings.litBy === 'low' ? 1 - share : share
      const on = isAwake && isShown && light > 0
      state = { on, width, height, light, picture: on ? picture() : null }
      return state
    },
    driven: (gpio, drive) => {
      const is = (pin: string) => {
        const reach = pins[pin]
        return Boolean(reach && 'gpio' in reach && reach.gpio === gpio)
      }
      if (is('RST') && drive?.duty === 0) restart()
      if (is('BL')) {
        backlight = drive ? drive.duty : null
        state = null
      }
    },
  }
  const [sck, mosi] = [pins.SCK, pins.MOSI]
  if (sck && 'gpio' in sck && mosi && 'gpio' in mosi) {
    device.spi = {
      sck: sck.gpio,
      mosi: mosi.gpio,
      write: (bytes) => {
        // selected while it is low; one that is wired to nothing is not
        if ((wires.volts(pins.CS ?? null) ?? 3.3) > 1.65) return
        if (!isHigh('DC')) bytes.forEach(run)
        else if (command === WRITE || command === WRITE_ON) {
          bytes.forEach(fill)
          state = null
        } else bytes.forEach(take)
      },
    }
  }
  return device
}
