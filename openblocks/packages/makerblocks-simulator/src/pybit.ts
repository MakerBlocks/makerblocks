import { registerBus } from './chip'
import type { Device, Wires } from './devices'
import type { DeviceSpec, DeviceState } from './types'

/** Its version number, as a real one answers. */
const VERSION = 2
/** What it holds for an empty and a full battery of each kind, in volts: the register that is asked -> them. */
const BATTERIES: Record<number, [number, number]> = { 0x01: [3.3, 4.5], 0x02: [3.3, 4.2], 0x14: [4.4, 6] }
const VOLTAGE = 0x13
const [TRIM, SPEED, LAMPS, BRAKE] = [3, 5, 7, 0x11]
const between = (n: number, least: number, most: number): number => Math.min(most, Math.max(least, n))

/**
 * The helper chip of a Pybit car (an STC8H1K08 behind I2C) with what hangs on it: the driver of the two motors, the two headlights,
 * and the measuring of the battery. Its registers: 0 its version; 3 and 4 what the left and the right wheel are slowed down by; 5
 * and 6 their speeds, 1 to 100 one way and 102 to 201 the other; 7 to 12 the colours of the headlights; 0x11 and 0x12 whether a
 * wheel that stops brakes; 0x13 the voltage, 0x01, 0x02 and 0x14 the charge of the battery. Its three servos are not simulated.
 * @param spec - its connections `SDA`, `SCL` and the outputs `L1`, `L2`, `R1`, `R2`, and `volts` and `between` of the battery
 * @param _wires - the pins
 * @returns the device; its state has the `volts` of the battery and the `colours` of the headlights, the left one first
 */
export function makePybitChip(spec: DeviceSpec, _wires: Wires): Device {
  const [least, most] = spec.settings.between as number[]
  const own = new Uint8Array(256)
  let state: DeviceState = {
    volts: Number(spec.settings.volts),
    colours: [
      [0, 0, 0],
      [0, 0, 0],
    ],
  }
  // -1 to 1; null for a wheel that runs out
  const shareOf = (wheel: number): number | null => {
    const value = own[SPEED + wheel]
    const speed = Math.max(0, between(value > 100 ? value - 101 : value, 0, 100) - own[TRIM + wheel])
    if (speed === 0) return own[BRAKE + wheel] ? 0 : null
    return (value > 100 ? speed : -speed) / 100
  }
  return {
    get state() {
      return state
    },
    set: ({ volts }) => {
      if (typeof volts === 'number') state = { ...state, volts: between(volts, least, most) }
    },
    volts: (pin) => {
      const [wheel, end] = pin
      const share = wheel === 'L' || wheel === 'R' ? shareOf(wheel === 'L' ? 0 : 1) : null
      return share === null ? null : Math.max(0, end === '1' ? share : -share) * (state.volts as number)
    },
    i2c: registerBus(spec, 0x2a, {
      read: (register) => {
        const volts = state.volts as number
        if (register === 0) return VERSION
        if (register === VOLTAGE) return Math.round(volts / 0.05)
        if (!Object.hasOwn(BATTERIES, register)) return own[register]
        const [empty, full] = BATTERIES[register]
        return Math.round(between((volts - empty) / (full - empty), 0, 1) * 100)
      },
      write: (register, value) => {
        own[register] = value
      },
      written: () => {
        const colours = [LAMPS, LAMPS + 3].map((first) => Array.from(own.subarray(first, first + 3)))
        if (JSON.stringify(colours) !== JSON.stringify(state.colours)) state = { ...state, colours }
      },
    }),
  }
}
