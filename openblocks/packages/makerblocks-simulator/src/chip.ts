import type { Device } from './devices'
import type { DeviceSpec, Reach } from './types'

export const gpioOf = (reach: Reach | undefined): number | null => (reach && 'gpio' in reach ? reach.gpio : null)

/** What a chip does with its registers. */
export interface Registers {
  read(register: number): number
  write?(register: number, value: number): void
  /** The end of a message that wrote registers. */
  written?(): void
}

/**
 * The I2C side of a chip that has numbered registers: the first byte of a message says which one is next, and after each byte it is
 * the one behind that.
 * @param spec - its connections, SCL and SDA; its own `address` setting counts more than the chip's
 * @param address - the chip's usual address
 * @param registers - what is behind the numbers
 * @returns what it does on its bus, undefined when it is on none
 */
export function registerBus(spec: DeviceSpec, address: number, registers: Registers): Device['i2c'] {
  const [scl, sda] = [gpioOf(spec.pins.SCL), gpioOf(spec.pins.SDA)]
  if (scl === null || sda === null) return undefined
  let next = 0
  return {
    scl,
    sda,
    address: typeof spec.settings.address === 'number' ? spec.settings.address : address,
    write: (bytes) => {
      if (bytes.length === 0) return
      next = bytes[0]
      for (const byte of bytes.subarray(1)) {
        registers.write?.(next, byte)
        next = (next + 1) & 255
      }
      if (bytes.length > 1) registers.written?.()
    },
    read: (count) =>
      Uint8Array.from({ length: count }, () => {
        const value = registers.read(next)
        next = (next + 1) & 255
        return value
      }),
  }
}
