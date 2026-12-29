import type { Device, Wires } from './devices'
import type { DeviceSpec, DeviceState } from './types'

/** The controller's memory: 64 rows, eight to a page. */
const PAGES = 8
/** Commands that take a parameter in the byte after them; an SSD1306 has 0x20 and 0x8d as well. */
const WITH_PARAMETER = new Set([0x20, 0x81, 0x8d, 0xa8, 0xad, 0xd3, 0xd5, 0xd9, 0xda, 0xdb])

/**
 * An SH1106 screen, or one like it that is written page by page (an SSD1306 in its page mode). It answers a read with its
 * status. The glass shows the middle of its columns and the first of its rows. Its state is that of the SSD1306: a byte for eight pixels one above the other, as a person sees them.
 * @param spec - its settings and connections. `columns`: how many its memory has, 132 when not given; `turned`: its glass is mounted the other way up, so that the picture is upright
 * with the segments and the rows in their own order (A0, C0)
 * @param _wires - the pins
 * @returns the device
 */
export function makeSh1106(spec: DeviceSpec, _wires: Wires): Device {
  const width = typeof spec.settings.width === 'number' ? spec.settings.width : 128
  const height = typeof spec.settings.height === 'number' ? spec.settings.height : 64
  const columns = typeof spec.settings.columns === 'number' ? spec.settings.columns : 132
  const memory = new Uint8Array(columns * PAGES)
  let [page, column, firstRow] = [0, 0, 0]
  let [isMirrored, isUpsideDown] = [false, false]
  let waiting: number | null = null
  const device: Device = {
    state: { on: false, inverted: false, contrast: 128, pixels: new Uint8Array((width * height) / 8) },
  }
  const show = (change: DeviceState) => {
    Object.assign(device, { state: { ...device.state, ...change } })
  }
  const picture = (): Uint8Array => {
    const pixels = new Uint8Array((width * height) / 8)
    const isTurned = spec.settings.turned === true
    const edge = (columns - width) / 2
    for (let y = 0; y < height; y++) {
      const row = ((isUpsideDown === isTurned ? height - 1 - y : y) + firstRow) % (PAGES * 8)
      for (let x = 0; x < width; x++) {
        const from = edge + (isMirrored === isTurned ? width - 1 - x : x)
        if (memory[(row >> 3) * columns + from] & (1 << (row & 7))) pixels[(y >> 3) * width + x] |= 1 << (y & 7)
      }
    }
    return pixels
  }
  const command = (byte: number) => {
    if (waiting !== null) {
      if (waiting === 0x81) show({ contrast: byte })
      waiting = null
    } else if (WITH_PARAMETER.has(byte)) waiting = byte
    else if (byte <= 0x0f) column = (column & 0xf0) | byte
    else if (byte <= 0x1f) column = (column & 0x0f) | ((byte & 0x0f) << 4)
    else if (byte >= 0x40 && byte <= 0x7f) firstRow = byte & 63
    else if (byte === 0xa0 || byte === 0xa1) isMirrored = byte === 0xa1
    else if (byte === 0xa6 || byte === 0xa7) show({ inverted: byte === 0xa7 })
    else if (byte === 0xae || byte === 0xaf) show({ on: byte === 0xaf })
    else if (byte >= 0xb0 && byte <= 0xb7) page = byte & 7
    else if (byte >= 0xc0 && byte <= 0xcf) isUpsideDown = byte >= 0xc8
  }
  const [scl, sda] = [spec.pins.SCL, spec.pins.SDA]
  if (scl && 'gpio' in scl && sda && 'gpio' in sda) {
    device.i2c = {
      scl: scl.gpio,
      sda: sda.gpio,
      address: typeof spec.settings.address === 'number' ? spec.settings.address : 0x3c,
      // bit 6: the screen is off; the lowest three are always 0
      read: (count) => new Uint8Array(count).fill(device.state.on === true ? 0x08 : 0x48),
      write: (bytes) => {
        let i = 0
        while (i < bytes.length) {
          const control = bytes[i++]
          // the top bit: one byte follows, then another control byte
          const until = control & 0x80 ? Math.min(i + 1, bytes.length) : bytes.length
          for (; i < until; i++) {
            if (control & 0x40) {
              if (column < columns) memory[page * columns + column++] = bytes[i]
            } else command(bytes[i])
          }
        }
        show({ pixels: picture() })
      },
    }
  }
  return device
}
