import type { Device, I2cChip, Wires } from './devices'
import { measuredBy, type Quantities } from './quantities'
import type { DeviceSpec } from './types'

/**
 * The check byte of Sensirion's and Aosong's sensors.
 * @param bytes - what is checked
 * @returns the byte
 */
export function crc8(bytes: Iterable<number>): number {
  let crc = 0xff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x80 ? ((crc << 1) ^ 0x31) & 0xff : crc << 1
  }
  return crc
}

/** The calibration of one BME280: the numbers of the data sheet's example, and usual ones for the humidity. */
const T = [27504, 26435, -1000]
const P = [36477, -10685, 3024, 2855, 140, -7, 15500, -14600, 6000]
const H = [75, 362, 0, 313, 50, 30]

// Bosch's formulas from the data sheet: from the converter's numbers to degrees, pascals and percent
const fine = (raw: number): number => (raw / 16384 - T[0] / 1024) * T[1] + (raw / 131072 - T[0] / 8192) ** 2 * T[2]
const pascals = (raw: number, heat: number): number => {
  const half = heat / 2 - 64000
  const second = ((half * half * P[5]) / 32768 + half * P[4] * 2) / 4 + P[3] * 65536
  const first = (1 + ((P[2] * half * half) / 524288 + P[1] * half) / 524288 / 32768) * P[0]
  const p = ((1048576 - raw - second / 4096) * 6250) / first
  return p + ((P[8] * p * p) / 2147483648 + (p * P[7]) / 32768 + P[6]) / 16
}
const percent = (raw: number, heat: number): number => {
  const h = heat - 76800
  const wet =
    (raw - (H[3] * 64 + (H[4] / 16384) * h)) *
    ((H[1] / 65536) * (1 + (H[5] / 67108864) * h * (1 + (H[2] / 67108864) * h)))
  return wet * (1 - (H[0] * wet) / 524288)
}

/**
 * The converter's number for a reading.
 * @param bits - how many it has
 * @param isBelow - whether the reading of a number is still below the wanted one
 * @returns the first number that is not
 */
function rawFor(bits: number, isBelow: (raw: number) => boolean): number {
  let [least, most] = [0, 2 ** bits - 1]
  while (least < most) {
    const middle = Math.floor((least + most) / 2)
    if (isBelow(middle)) least = middle + 1
    else most = middle
  }
  return least
}

/** What the converter says before it has measured, or about what is switched off. */
const NONE = 0x80000

/** A chip on the bus that measures what is around it. */
type Climate = (around: Quantities, wires: Wires) => Omit<I2cChip, 'address' | 'isOn'>

const bosch =
  (id: number): Climate =>
  (around) => {
    const memory = new Uint8Array(256)
    const words = new DataView(memory.buffer)
    ;[...T, ...P].forEach((n, i) => {
      words.setUint16(0x88 + i * 2, n & 0xffff, true)
    })
    const isWet = id === 0x60
    if (isWet) {
      memory[0xa1] = H[0]
      words.setUint16(0xe1, H[1], true)
      memory.set([H[2], H[3] >> 4, (H[3] & 15) | ((H[4] & 15) << 4), H[4] >> 4, H[5]], 0xe3)
    }
    const rest = () => {
      memory.fill(0, 0xf2, 0xf8)
      memory.set([NONE >> 12, 0, 0, NONE >> 12, 0, 0, 0x80, 0], 0xf7)
    }
    memory[0xd0] = id
    rest()
    const measure = () => {
      const control = memory[0xf4]
      const t = rawFor(20, (raw) => fine(raw) / 5120 < around.of('temperature'))
      const heat = fine(t)
      const p = rawFor(20, (raw) => pascals(raw, heat) > around.of('pressure') * 100)
      const put = (at: number, raw: number, isOn: boolean) => {
        const n = isOn ? raw : NONE
        memory.set([n >> 12, (n >> 4) & 255, (n & 15) << 4], at)
      }
      put(0xf7, p, (control & 0x1c) !== 0)
      put(0xfa, t, (control & 0xe0) !== 0)
      if (!isWet) return
      const h = memory[0xf2] & 7 ? rawFor(16, (raw) => percent(raw, heat) < around.of('humidity')) : 0x8000
      memory.set([h >> 8, h & 255], 0xfd)
    }
    let next = 0
    return {
      write: (bytes) => {
        if (bytes.length === 0) return
        next = bytes[0]
        // a register and its value, again and again
        for (let i = 0; i + 1 < bytes.length; i += 2) {
          const [register, value] = [bytes[i], bytes[i + 1]]
          if (register === 0xe0 && value === 0xb6) rest()
          if (register < 0xf2 || register > 0xf5) continue
          memory[register] = value
          const mode = value & 3
          // once, then it rests again
          if (register === 0xf4 && (mode === 1 || mode === 2)) {
            measure()
            memory[0xf4] = value & 0xfc
          }
        }
      },
      read: (count) => {
        if ((memory[0xf4] & 3) === 3) measure()
        return Uint8Array.from({ length: count }, (_, i) => memory[(next + i) & 255])
      },
    }
  }

/** How long an AHT20 measures, in milliseconds. */
const AHT_TAKES = 80

const aht20: Climate = (around, wires) => {
  let answer = new Uint8Array([0x18, 0, 0, 0, 0, 0, 0xff])
  let done = 0
  return {
    write: (bytes) => {
      if (bytes[0] !== 0xac) return
      done = wires.now() + AHT_TAKES
      const wet = Math.min(2 ** 20 - 1, Math.round((around.of('humidity') / 100) * 2 ** 20))
      const warm = Math.min(2 ** 20 - 1, Math.round(((around.of('temperature') + 50) / 200) * 2 ** 20))
      const bytesOf = [
        0x18,
        wet >> 12,
        (wet >> 4) & 255,
        ((wet & 15) << 4) | (warm >> 16),
        (warm >> 8) & 255,
        warm & 255,
      ]
      answer = new Uint8Array([...bytesOf, crc8(bytesOf)])
    },
    read: (count) => {
      const isBusy = wires.now() < done
      return Uint8Array.from({ length: count }, (_, i) => (i === 0 && isBusy ? 0x98 : (answer[i] ?? 0xff)))
    },
  }
}

/** How long an SHT3x measures at most, in milliseconds. */
const SHT_TAKES = 15

const sht3x: Climate = (around, wires) => {
  let answer: number[] = []
  let done = 0
  let isWaiting = false
  let isAgain = false
  let isHeating = false
  const pairs = (...numbers: number[]) =>
    numbers.flatMap((n) => {
      const two = [n >> 8, n & 255]
      return [...two, crc8(two)]
    })
  const measured = () =>
    pairs(
      Math.min(65535, Math.max(0, Math.round(((around.of('temperature') + 45) / 175) * 65535))),
      Math.round((around.of('humidity') / 100) * 65535),
    )
  return {
    write: (bytes) => {
      if (bytes.length < 2) return
      const command = (bytes[0] << 8) | bytes[1]
      if (bytes[0] === 0x24 || bytes[0] === 0x2c) {
        answer = measured()
        done = wires.now() + SHT_TAKES
        isWaiting = bytes[0] === 0x24
      } else if ((bytes[0] >= 0x20 && bytes[0] <= 0x27) || command === 0x2b32) isAgain = true
      else if (command === 0xe000) answer = isAgain ? measured() : []
      else if (command === 0x3093 || command === 0x30a2) {
        isAgain = false
        if (command === 0x30a2) isHeating = false
      } else if (command === 0x306d) isHeating = true
      else if (command === 0x3066) isHeating = false
      else if (command === 0xf32d) answer = pairs(isHeating ? 0x2000 : 0)
      else if (command === 0x3780 || command === 0x3682) answer = pairs(0x0a5e, 0x1c37)
    },
    read: (count) => {
      // it does not answer while it measures, or when it was asked nothing
      if (answer.length === 0 || (isWaiting && wires.now() < done)) return null
      isWaiting = false
      const said = Uint8Array.from({ length: count }, (_, i) => answer[i] ?? 0xff)
      answer = []
      return said
    },
  }
}

/** The chips, and the address of each that nobody can change. */
const CHIPS: Partial<Record<string, { make: Climate; address?: number }>> = {
  bme280: { make: bosch(0x60) },
  bmp280: { make: bosch(0x58) },
  aht20: { make: aht20, address: 0x38 },
  sht3x: { make: sht3x },
}

/**
 * Sensors on I2C for what is in the air: temperature, humidity, pressure.
 * @param spec - its settings and connections (V+, GND, SCL, SDA): its `chips`, what it `measures`, and `address`
 * @param wires - the pins and the time
 * @returns the device; what it measures is set by hand
 */
export function makeClimate(spec: DeviceSpec, wires: Wires): Device {
  const around = measuredBy(spec)
  const i2c = (spec.settings.chips as string[]).map((name): I2cChip => {
    const chip = CHIPS[name]
    if (!chip) throw new Error(`unknown chip ${name}`)
    return {
      ...chip.make(around, wires),
      address: chip.address ?? Number(spec.settings.address),
      isOn: () => wires.isPowered(),
    }
  })
  return {
    get state() {
      around.show({ why: wires.isPowered() ? null : 'power' })
      return around.state
    },
    set: (change) => {
      around.set(change)
    },
    i2c,
  }
}
