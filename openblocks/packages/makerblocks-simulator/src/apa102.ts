import { gpioOf } from './chip'
import type { Device, Wires } from './devices'
import type { DeviceSpec } from './types'

/**
 * A chain of APA102 colour lights. Each takes 32 bits, one at every rise of the clock: three ones, its brightness from 0 to 31, blue,
 * green and red; 32 zeros start again at the first.
 * @param spec - its settings and connections (DI, CI): how many there are, `count`
 * @param wires - the pins
 * @returns the device; its state has their `colours` like that of a WS2812, dimmed by the brightness
 */
export function makeApa102(spec: DeviceSpec, wires: Wires): Device {
  const [data, clock] = [gpioOf(spec.pins.DI), gpioOf(spec.pins.CI)]
  const count = Number(spec.settings.count) || 1
  let state = { colours: Array.from({ length: count }, () => [0, 0, 0]) }
  let isHigh = false
  let word = 0xffffffff
  /** Bits of the word that came, and the light it is for; -1 before the zeros that start. */
  let [bits, light] = [0, -1]
  return {
    get state() {
      return state
    },
    driven: (gpio, drive) => {
      if (gpio !== clock) return
      const wasHigh = isHigh
      isHigh = drive !== null && drive.duty > 0.5
      if (!isHigh || wasHigh || data === null) return
      word = ((word << 1) | ((wires.volts({ gpio: data, ohms: 0 }) ?? 0) > 1.65 ? 1 : 0)) >>> 0
      bits += 1
      if (word === 0) [bits, light] = [0, 0]
      if (bits < 32 || light < 0) return
      bits = 0
      if (word >>> 29 === 7 && light < count) {
        const share = ((word >>> 24) & 31) / 31
        const colour = [word & 255, (word >>> 8) & 255, (word >>> 16) & 255].map((n) => Math.round(n * share))
        state = { colours: state.colours.map((old, i) => (i === light ? colour : old)) }
      }
      light += 1
    },
  }
}
