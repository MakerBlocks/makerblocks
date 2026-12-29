import { registerBus } from './chip'
import type { Device, Wires } from './devices'
import type { DeviceSpec, DeviceState } from './types'

const packed = (n: number): number => (Math.floor(n / 10) << 4) | (n % 10)
const unpacked = (byte: number): number => (byte >> 4) * 10 + (byte & 15)

/** Of the registers from the seconds on, the bits that count: seconds, minutes, hours, day, weekday, month, year. */
const BITS = [0x7f, 0x7f, 0x3f, 0x3f, 0x07, 0x1f, 0xff]

/**
 * A clock chip with a battery of its own, a PCF85063 or a PCF8563. It starts with the computer's time where the person is, and goes on
 * by the simulated clock.
 * @param spec - its settings and connections (SCL, SDA): its `chip`, `pcf85063` or `pcf8563`
 * @param wires - the simulated time
 * @returns the device; `time` in its state is what it shows, as `2027-01-31 09:05:30`
 */
export function makeClockChip(spec: DeviceSpec, wires: Wires): Device {
  const seconds = spec.settings.chip === 'pcf8563' ? 2 : 4
  const today = new Date()
  // counted as if the place were on Greenwich time: every day has 24 hours then
  let zero = today.getTime() - today.getTimezoneOffset() * 60000 - wires.now()
  let state: DeviceState = { time: '' }
  const own: Record<number, number> = {}
  let fresh: number[] | null = null

  const fields = (): number[] => {
    const now = new Date(zero + wires.now())
    return [
      now.getUTCSeconds(),
      now.getUTCMinutes(),
      now.getUTCHours(),
      now.getUTCDate(),
      now.getUTCDay(),
      now.getUTCMonth() + 1,
      now.getUTCFullYear() % 100,
    ]
  }
  return {
    get state() {
      const time = new Date(zero + wires.now()).toISOString().slice(0, 19).replace('T', ' ')
      if (time !== state.time) state = { time }
      return state
    },
    i2c: registerBus(spec, 0x51, {
      read: (register) => {
        const i = register - seconds
        return i >= 0 && i < 7 ? packed(fields()[i]) : (own[register] ?? 0)
      },
      write: (register, value) => {
        const i = register - seconds
        if (i < 0 || i >= 7) own[register] = value
        else {
          fresh ??= fields()
          fresh[i] = unpacked(value & BITS[i])
        }
      },
      written: () => {
        if (!fresh) return
        const [second, minute, hour, day, , month, year] = fresh
        zero = Date.UTC(2000 + year, month - 1, day, hour, minute, second) - wires.now()
        fresh = null
      },
    }),
  }
}
