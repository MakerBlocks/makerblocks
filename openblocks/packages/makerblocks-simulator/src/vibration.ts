import { gpioOf, registerBus } from './chip'
import type { Device, Wires } from './devices'
import type { DeviceSpec, DeviceState } from './types'

/** The registers of a DRV2605: how it works, and how strong while the program itself says so. */
const MODE = 0x01
const STRENGTH = 0x02
/** The mode in which the strength is the one in its register. */
const BY_REGISTER = 0x05

/**
 * A vibration motor, switched by a pin (IN), or behind a DRV2605 that is told its strength (SCL, SDA).
 * @param spec - its connections
 * @param wires - the pins
 * @returns the device; `strength` in its state is from 0 to 1
 */
export function makeVibration(spec: DeviceSpec, wires: Wires): Device {
  let state: DeviceState = { strength: 0 }
  const show = (strength: number) => {
    if (strength !== state.strength) state = { strength }
  }
  const own: Partial<Record<number, number>> = { [MODE]: 0x40 }
  return {
    get state() {
      return state
    },
    driven: (gpio) => {
      if (gpio === gpioOf(spec.pins.IN)) show(Math.min(1, (wires.volts(spec.pins.IN) ?? 0) / 3.3))
    },
    i2c: registerBus(spec, 0x5a, {
      read: (register) => own[register] ?? 0,
      write: (register, value) => {
        own[register] = value
        show(own[MODE] === BY_REGISTER ? Math.min(1, (own[STRENGTH] ?? 0) / 127) : 0)
      },
    }),
  }
}
