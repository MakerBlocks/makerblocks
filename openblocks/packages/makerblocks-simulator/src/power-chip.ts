import { gpioOf, registerBus } from './chip'
import type { Device, Wires } from './devices'
import type { DeviceSpec, DeviceState } from './types'

/** The voltages of a lithium battery and how full it is then, in percent. */
const FULL = [[4.2, 100], [4.1, 90], [4, 80], [3.9, 60], [3.8, 40], [3.7, 20], [3.6, 10], [3.5, 5], [3.3, 0]] // prettier-ignore

/**
 * How full a lithium battery is at a voltage.
 * @param volts - without a load
 * @returns 0 to 100
 */
export function fullness(volts: number): number {
  const i = FULL.findIndex(([least]) => volts >= least)
  if (i === 0) return 100
  if (i < 0) return 0
  const [[high, more], [low, less]] = [FULL[i - 1], FULL[i]]
  return Math.round(less + ((volts - low) * (more - less)) / (high - low))
}

interface Chip {
  address: number
  /** What a register reads that the chip fills itself, undefined for the others. */
  shows(register: number, volts: number, isCharging: boolean): number | undefined
  /** The button: the register that keeps what happened to it, the one that lets it pull the interrupt line, and the bits. */
  key: { status: number; enable: number; down: number; up: number }
  /** The outputs: name -> register and bit. */
  outputs: Partial<Record<string, [number, number]>>
}

const CHIPS: Record<string, Chip> = {
  axp202: {
    address: 0x35,
    shows: (register, volts, isCharging) => {
      const steps = Math.round((volts * 1000) / 1.1)
      if (register === 0x01) return 0x20 | (isCharging ? 0x40 : 0)
      if (register === 0x03) return 0x41
      if (register === 0x78) return steps >> 4
      return register === 0x79 ? steps & 15 : undefined
    },
    key: { status: 0x4c, enable: 0x44, down: 0x20, up: 0x40 },
    outputs: { LIGHT: [0x12, 0x04], SPEAKER: [0x12, 0x08] },
  },
  axp2101: {
    address: 0x34,
    shows: (register, volts, isCharging) => {
      const millivolts = Math.round(volts * 1000)
      if (register === 0x00) return 0x08
      if (register === 0x01) return isCharging ? 0x20 : 0
      if (register === 0x03) return 0x4a
      if (register === 0x34) return millivolts >> 8
      if (register === 0x35) return millivolts & 255
      return register === 0xa4 ? fullness(volts) : undefined
    },
    key: { status: 0x49, enable: 0x41, down: 0x02, up: 0x01 },
    outputs: { LIGHT: [0x90, 0x02], SPEAKER: [0x90, 0x80] },
  },
}

/**
 * The power chip of a watch, an AXP202 or an AXP2101, with its battery and the button that is wired to it. It switches the supplies of
 * other parts; that it can switch the watch off is not simulated.
 * @param spec - its settings and connections (SCL, SDA, INT): its `chip`, `axp202` or `axp2101`, and the battery as in `makeBattery`
 * @param _wires - the pins
 * @returns the device; its state has `volts` and `isCharging` of its battery, and `pressed`, whether its button is held
 */
export function makePowerChip(spec: DeviceSpec, _wires: Wires): Device {
  const chip = CHIPS[spec.settings.chip as string]
  const [least, most] = spec.settings.between as number[]
  const interrupt = gpioOf(spec.pins.INT)
  const own: Partial<Record<number, number>> = {}
  let state: DeviceState = { volts: Number(spec.settings.volts), isCharging: false, pressed: false }
  const isAsking = () => ((own[chip.key.status] ?? 0) & (own[chip.key.enable] ?? 0)) !== 0
  return {
    get state() {
      return state
    },
    set: ({ volts, isCharging, pressed }) => {
      if (typeof volts === 'number') state = { ...state, volts: Math.min(most, Math.max(least, volts)) }
      if (typeof isCharging === 'boolean') state = { ...state, isCharging }
      if (typeof pressed !== 'boolean' || pressed === state.pressed) return
      state = { ...state, pressed }
      own[chip.key.status] = (own[chip.key.status] ?? 0) | (pressed ? chip.key.down : chip.key.up)
    },
    puts: (gpio) => (gpio === interrupt ? (isAsking() ? 0 : 3.3) : null),
    volts: (pin) => {
      const [register, bit] = chip.outputs[pin] ?? [0, 0]
      // on until the program says otherwise
      return (own[register] ?? 255) & bit ? 3.3 : 0
    },
    i2c: registerBus(spec, chip.address, {
      read: (register) =>
        chip.shows(register, state.volts as number, state.isCharging === true) ?? own[register] ?? 0,
      write: (register, value) => {
        // what happened to the button is forgotten where a 1 is written
        own[register] = register === chip.key.status ? (own[register] ?? 0) & ~value : value
      },
    }),
  }
}
