import { gpioOf } from './chip'
import type { Device, Wires } from './devices'
import type { DeviceSpec, DeviceState } from './types'

const numberOf = (value: unknown, otherwise: number): number => (typeof value === 'number' ? value : otherwise)

/**
 * A rechargeable cell behind two resistors, for a board that measures it: the pin OUT gets its voltage divided by `divider`. It
 * does not run down; the person says how full it is, and whether it charges: then the pin STAT is low.
 * @param spec - its settings and connections
 * @param _wires - the pins
 * @returns the device
 */
export function makeBattery(spec: DeviceSpec, _wires: Wires): Device {
  const [least, most] = (spec.settings.between as number[] | undefined) ?? [3, 4.2]
  const divider = numberOf(spec.settings.divider, 1)
  const device: Device = {
    state: { volts: numberOf(spec.settings.volts, most), ...(spec.pins.STAT ? { isCharging: false } : {}) },
    set: (change: DeviceState) => {
      const volts = Math.min(most, Math.max(least, numberOf(change.volts, device.state.volts as number)))
      const isCharging = change.isCharging ?? device.state.isCharging
      Object.assign(device, { state: { volts, ...(spec.pins.STAT ? { isCharging } : {}) } })
    },
    puts: (gpio) => {
      if (gpio === gpioOf(spec.pins.STAT)) return device.state.isCharging === true ? 0 : null
      return gpio === gpioOf(spec.pins.OUT) ? (device.state.volts as number) / divider : null
    },
  }
  return device
}
