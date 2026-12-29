import { registerBus } from './chip'
import type { Device, Wires } from './devices'
import type { DeviceSpec, DeviceState } from './types'

/** The controller on the back of Waveshare's DSI panels: its registers for the supply of the glass, and for the backlight. */
const CONTROLLER = { address: 0x45, power: 0x95, light: 0x96 }
/** What it takes for the glass to have its supplies and to be out of its reset. */
const POWERED = 0x17

/**
 * A colour screen on a ribbon of fast lines (DSI): the picture comes in whole rectangles (python/makerblocks_dsi.py), and a small
 * controller on the I2C bus of the ribbon switches its supply and its backlight.
 *
 * Its state is that of a colour screen: `on`, `width`, `height`, `light` and `picture`.
 * @param spec - its settings (`width`, `height`) and connections (SCL, SDA, V+, GND)
 * @param wires - the pins
 * @returns the device
 */
export function makeDsiScreen(spec: DeviceSpec, wires: Wires): Device {
  const [width, height] = [Number(spec.settings.width), Number(spec.settings.height)]
  const memory = new Uint16Array(width * height)
  const registers = new Uint8Array(256)
  let isShown = false
  let state: DeviceState | null = null
  const hasSupply = () => registers[CONTROLLER.power] === POWERED && wires.isPowered()
  return {
    get state() {
      const light = registers[CONTROLLER.light] / 255
      const on = isShown && light > 0 && hasSupply()
      if (state?.on !== on) state = null
      state ??= { on, width, height, light, picture: on ? memory.slice() : null }
      return state
    },
    i2c: {
      ...registerBus(spec, CONTROLLER.address, {
        read: (register) => registers[register],
        write: (register, value) => {
          registers[register] = value
          if (register === CONTROLLER.light) state = null
        },
      }),
      isOn: () => wires.isPowered(),
    },
    answers: {
      'dsi.start': () => {
        isShown = hasSupply()
        return isShown || undefined
      },
      /**
       * @param left - the first column of a rectangle
       * @param top - its first row
       * @param right - its last column
       * @param bottom - its last row
       * @param address - where its colours are in the interpreter's memory, 16 bits each, the low byte first
       * @param isLast - the picture is whole with it
       * @returns whether it was drawn
       */
      'dsi.draw': (left, top, right, bottom, address, isLast) => {
        const [x, y, until, end] = [left, top, right, bottom].map(Number)
        if (x < 0 || y < 0 || until >= width || end >= height || !hasSupply()) return undefined
        const wide = until - x + 1
        const bytes = wires.memory()
        const colours = new Uint16Array(
          bytes.slice(Number(address), Number(address) + wide * (end - y + 1) * 2).buffer,
        )
        for (let row = y; row <= end; row++)
          memory.set(colours.subarray((row - y) * wide, (row - y + 1) * wide), row * width + x)
        if (isLast) state = null
        return true
      },
    },
  }
}
