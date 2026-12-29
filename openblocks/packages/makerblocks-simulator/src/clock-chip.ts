import { registerBus } from './chip'
import type { Device, I2cChip, Wires } from './devices'
import { measuredBy } from './quantities'
import type { DeviceSpec, DeviceState } from './types'

const packed = (n: number): number => (Math.floor(n / 10) << 4) | (n % 10)
const unpacked = (byte: number): number => (byte >> 4) * 10 + (byte & 15)

/** Of the fields of the time, the bits that count: seconds, minutes, hours, day, weekday, month, year. */
const BITS = [0x7f, 0x7f, 0x3f, 0x3f, 0x3f, 0x1f, 0xff]

interface Kind {
  address: number
  /** The register of the seconds. */
  seconds: number
  /** Whether the weekday comes before the day, and counts from 1. */
  isWeekdayFirst?: boolean
  /** Registers with something in them from the start. */
  own?: Record<number, number>
  /** The address of the memory chip beside it. */
  memory?: number
}
const KINDS: Partial<Record<string, Kind>> = {
  pcf85063: { address: 0x51, seconds: 4 },
  pcf8563: { address: 0x51, seconds: 2 },
  ds1307: { address: 0x68, seconds: 0, isWeekdayFirst: true, own: { 7: 0x03 }, memory: 0x50 },
  ds3231: { address: 0x68, seconds: 0, isWeekdayFirst: true, own: { 0x0e: 0x1c, 0x0f: 0x08 }, memory: 0x57 },
}

/** An AT24C32: so many bytes, and in one go no further than the end of a page. */
const MEMORY = { size: 4096, page: 32 }

function memoryChip(address: number, isOn: () => boolean): I2cChip {
  const bytes = new Uint8Array(MEMORY.size).fill(0xff)
  let at = 0
  return {
    address,
    isOn,
    write: (message) => {
      if (message.length < 2) return
      const [high, low, ...data] = message
      at = ((high << 8) | low) % MEMORY.size
      const page = at - (at % MEMORY.page)
      for (const byte of data) {
        bytes[at] = byte
        at = page + ((at + 1) % MEMORY.page)
      }
    },
    read: (count) =>
      Uint8Array.from({ length: count }, () => {
        const byte = bytes[at]
        at = (at + 1) % MEMORY.size
        return byte
      }),
  }
}

/**
 * A clock chip with a battery of its own. It starts with the computer's time where the person is, and goes on by the simulated clock.
 * @param spec - its settings and connections (SCL, SDA): its `chip`, `pcf85063`, `pcf8563`, `ds1307` or `ds3231`; the last one
 * `measures` the temperature
 * @param wires - the simulated time, and the pins
 * @returns the device; `time` in its state is what it shows, as `2027-01-31 09:05:30`
 */
export function makeClockChip(spec: DeviceSpec, wires: Wires): Device {
  const kind = KINDS[String(spec.settings.chip)]
  if (!kind) throw new Error(`unknown clock ${String(spec.settings.chip)}`)
  const { seconds, isWeekdayFirst = false } = kind
  const around = spec.settings.measures ? measuredBy(spec) : null
  const today = new Date()
  // counted as if the place were on Greenwich time: every day has 24 hours then
  let zero = today.getTime() - today.getTimezoneOffset() * 60000 - wires.now()
  let state: DeviceState = { time: '' }
  const own: Record<number, number> = { ...kind.own }
  let fresh: number[] | null = null

  const fields = (): number[] => {
    const now = new Date(zero + wires.now())
    const day = [now.getUTCDate(), now.getUTCDay()]
    return [
      now.getUTCSeconds(),
      now.getUTCMinutes(),
      now.getUTCHours(),
      ...(isWeekdayFirst ? [day[1] + 1, day[0]] : day),
      now.getUTCMonth() + 1,
      now.getUTCFullYear() % 100,
    ]
  }
  const isOn = () => wires.isPowered()
  const clock: I2cChip = {
    ...registerBus(spec, kind.address, {
      read: (register) => {
        const i = register - seconds
        if (i >= 0 && i < 7) return packed(fields()[i])
        // quarters of a degree, in ten bits
        if (around && register === 0x11) return Math.floor(around.of('temperature')) & 255
        if (around && register === 0x12) return (Math.floor(around.of('temperature') * 4) & 3) << 6
        return own[register] ?? 0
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
        const [second, minute, hour, ...date] = fresh
        const [month, year] = date.slice(2)
        const day = date[isWeekdayFirst ? 1 : 0]
        zero = Date.UTC(2000 + year, month - 1, day, hour, minute, second) - wires.now()
        fresh = null
      },
    }),
    isOn,
  }
  return {
    get state() {
      const time = new Date(zero + wires.now()).toISOString().slice(0, 19).replace('T', ' ')
      const why = wires.isPowered() ? null : 'power'
      if (time !== state.time || why !== state.why || around?.state.readings !== state.readings)
        state = { time, why, ...around?.state }
      return state
    },
    ...(around
      ? {
          set: (change) => {
            around.set(change)
          },
        }
      : {}),
    i2c: kind.memory === undefined ? clock : [clock, memoryChip(kind.memory, isOn)],
  }
}
