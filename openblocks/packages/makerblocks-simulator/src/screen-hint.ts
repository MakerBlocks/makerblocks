import type { Wires } from './devices'

/**
 * Why a screen on I2C stays dark: `power` no supply, `unwired` SCL or SDA on no pin, `swapped` the program has the two
 * the other way round, `pins` the program looks on other pins, `address` it asks for another address, `idle` nothing
 * has switched it on.
 */
export type DarkReason = 'power' | 'unwired' | 'swapped' | 'pins' | 'address' | 'idle'

/**
 * What the wiring alone says.
 * @param wires - what is on the screen's pins
 * @returns the reason, `idle` when the wiring is right
 */
export function darkByWiring(wires: Wires): DarkReason {
  if (!wires.isPowered()) return 'power'
  return wires.isWired('SCL') && wires.isWired('SDA') ? 'idle' : 'unwired'
}

/**
 * What a program's call on an I2C bus says about a screen that it did not reach.
 * @param before - the reason so far
 * @param wires - what is on the screen's pins
 * @param call - the pins of the bus, and the address when one that nobody has was asked for
 * @param call.scl - its clock pin
 * @param call.sda - its data pin
 * @param call.missed - the address nothing answered at, or null
 * @returns the reason now
 */
export function darkByCall(
  before: DarkReason,
  wires: Wires,
  call: { scl: number; sda: number; missed: number | null },
): DarkReason {
  if (before === 'power' || before === 'unwired') return before
  const [scl, sda] = [wires.gpioOn('SCL'), wires.gpioOn('SDA')]
  // behind a chip that does not let the bus through now
  if (scl === null || sda === null) return before
  if (call.scl === scl && call.sda === sda) return call.missed === null ? 'idle' : 'address'
  if (call.scl === sda && call.sda === scl) return 'swapped'
  return before === 'idle' ? 'pins' : before
}
