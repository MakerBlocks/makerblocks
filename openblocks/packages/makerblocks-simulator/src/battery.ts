import type { Device, Wires } from './devices'
import type { DeviceSpec, DeviceState } from './types'

const numberOf = (value: unknown, otherwise: number): number => (typeof value === 'number' ? value : otherwise)

/**
 * A rechargeable cell behind two resistors, for a board that measures it: the pin OUT gets its voltage divided by `divider`. It
 * does not run down; the person says how full it is.
 * @param spec - its settings and connections
 * @param _wires - the pins
 * @returns the device
 */
export function makeBattery(spec: DeviceSpec, _wires: Wires): Device {
  const [least, most] = (spec.settings.between as number[] | undefined) ?? [3, 4.2]
  const divider = numberOf(spec.settings.divider, 1)
  const device: Device = {
    state: { volts: numberOf(spec.settings.volts, most) },
    set: (change: DeviceState) => {
      const volts = numberOf(change.volts, most)
      Object.assign(device, { state: { volts: Math.min(most, Math.max(least, volts)) } })
    },
    puts: (gpio) => {
      const { OUT } = spec.pins
      return OUT && 'gpio' in OUT && OUT.gpio === gpio ? (device.state.volts as number) / divider : null
    },
  }
  return device
}
