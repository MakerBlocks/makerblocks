import type { DeviceSpec, Reach } from './types'

/**
 * Why a screen on I2C stays dark: `power` no supply, `unwired` SCL or SDA on no pin, `swapped` the program has the two
 * the other way round, `pins` the program looks on other pins, `address` it asks for another address, `idle` nothing
 * has switched it on.
 */
export type DarkReason = 'power' | 'unwired' | 'swapped' | 'pins' | 'address' | 'idle'

const gpioOf = (reach: Reach | undefined): number | null => (reach && 'gpio' in reach ? reach.gpio : null)

/**
 * What the wiring alone says.
 * @param spec - the screen's connections
 * @param isPowered - whether it gets its supply
 * @returns the reason, `idle` when the wiring is right
 */
export function darkByWiring(spec: DeviceSpec, isPowered: boolean): DarkReason {
  if (!isPowered) return 'power'
  return gpioOf(spec.pins.SCL) === null || gpioOf(spec.pins.SDA) === null ? 'unwired' : 'idle'
}

/**
 * What a program's call on an I2C bus says about a screen that it did not reach.
 * @param before - the reason so far
 * @param spec - the screen's connections
 * @param call - the pins of the bus, and the address when one that nobody has was asked for
 * @param call.scl - its clock pin
 * @param call.sda - its data pin
 * @param call.missed - the address nothing answered at, or null
 * @returns the reason now
 */
export function darkByCall(
  before: DarkReason,
  spec: DeviceSpec,
  call: { scl: number; sda: number; missed: number | null },
): DarkReason {
  if (before === 'power' || before === 'unwired') return before
  const [scl, sda] = [gpioOf(spec.pins.SCL), gpioOf(spec.pins.SDA)]
  if (call.scl === scl && call.sda === sda) return call.missed === null ? 'idle' : 'address'
  if (call.scl === sda && call.sda === scl) return 'swapped'
  return before === 'idle' ? 'pins' : before
}
