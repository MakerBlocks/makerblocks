import type { Device, Wires } from './devices'
import { measuredBy } from './quantities'
import type { DeviceSpec } from './types'

/** A chip on a one-wire bus, bit by bit. */
export interface OneWire {
  /** The master pulls the wire down for long: every chip listens from the start again. */
  reset(): void
  write(bit: 0 | 1): void
  read(): 0 | 1
}

const bitsOf = (bytes: Iterable<number>): (0 | 1)[] =>
  Array.from(bytes).flatMap((byte) => Array.from({ length: 8 }, (_, i) => ((byte >> i) & 1) as 0 | 1))
const byteOf = (bits: readonly (0 | 1)[]): number => bits.reduce<number>((sum, bit, i) => sum | (bit << i), 0)

/**
 * The check byte of the one-wire chips.
 * @param bytes - what is checked
 * @returns the byte
 */
export function wireCrc(bytes: Iterable<number>): number {
  let crc = 0
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >> 1) ^ 0x8c : crc >> 1
  }
  return crc
}

// a number of its own for each chip, the same in every run
const romOf = (id: string): number[] => {
  let hash = 0x811c9dc5
  for (const letter of id) hash = Math.imul(hash ^ letter.charCodeAt(0), 0x01000193) >>> 0
  const rom = [0x28, hash & 255, (hash >> 8) & 255, (hash >> 16) & 255, hash >>> 24, 0, 0]
  return [...rom, wireCrc(rom)]
}

/** What a DS18B20 says before its first measurement: 85 °C. */
const FIRST = 0x0550

/**
 * A DS18B20 thermometer: several share a wire, each with its own number. A measurement takes its time, up to 750 ms, and what is read
 * before is the last one.
 * @param spec - its id, which gives its number, and connections (V+, GND, DQ)
 * @param wires - the pins and the time
 * @returns the device; the temperature is set by hand
 */
export function makeThermometer(spec: DeviceSpec, wires: Wires): Device {
  const around = measuredBy(spec)
  const rom = bitsOf(romOf(spec.id))
  let [raw, next, ready] = [FIRST, FIRST, 0]
  const settings = [75, 70, 0x7f]
  let mode: 'idle' | 'rom' | 'match' | 'search' | 'function' | 'settings' = 'idle'
  let heard: (0 | 1)[] = []
  let said: (0 | 1)[] = []
  let place = 0
  let step = 0
  /** It was told to measure last: what is read then is whether it is ready. */
  let isMeasuring = false
  const start = (what: typeof mode) => {
    mode = what
    heard = []
    place = 0
    step = 0
  }
  const memory = (): number[] => {
    if (wires.now() >= ready) raw = next
    const bytes = [raw & 255, (raw >> 8) & 255, ...settings, 0xff, 0x0c, 0x10]
    return [...bytes, wireCrc(bytes)]
  }
  const measure = () => {
    if (wires.now() >= ready) raw = next
    // 9 to 12 bits
    const less = 3 - ((settings[2] >> 5) & 3)
    next = (Math.round(around.of('temperature') * 16) >> less) << less
    ready = wires.now() + 750 / 2 ** less
  }
  const first = (code: number) => {
    start('idle')
    if (code === 0xcc) mode = 'function'
    else if (code === 0x55) mode = 'match'
    else if (code === 0xf0) mode = 'search'
    else if (code === 0x33) {
      said = [...rom]
      mode = 'function'
    }
  }
  const then = (code: number) => {
    start('idle')
    isMeasuring = code === 0x44
    if (isMeasuring) measure()
    else if (code === 0xbe) said = bitsOf(memory())
    else if (code === 0x4e) mode = 'settings'
  }
  const own = (bit: 0 | 1) => {
    if (bit !== rom[place]) mode = 'idle'
    else if (++place === rom.length) start('function')
  }
  return {
    get state() {
      around.show({ why: wires.isPowered() ? null : 'power' })
      return around.state
    },
    set: (change) => {
      around.set(change)
    },
    oneWire: {
      reset: () => {
        said = []
        isMeasuring = false
        start('rom')
      },
      write: (bit) => {
        if (mode === 'match') own(bit)
        else if (mode === 'search') {
          step = 0
          own(bit)
        } else if (mode !== 'idle') {
          heard.push(bit)
          if (mode === 'settings') {
            if (heard.length % 8 === 0) settings[heard.length / 8 - 1] = byteOf(heard.slice(-8))
            if (heard.length === 24) mode = 'idle'
          } else if (heard.length === 8) (mode === 'rom' ? first : then)(byteOf(heard))
        }
      },
      read: () => {
        // its bit, then the opposite: the master finds out who is there
        if (mode === 'search') return step++ % 2 === 0 ? rom[place] : ((1 - rom[place]) as 0 | 1)
        return said.shift() ?? (isMeasuring && wires.now() < ready ? 0 : 1)
      },
    },
  }
}

/** What each kind of DHT can tell, and how long it rests between two measurements, in milliseconds. */
const DHTS = {
  DHT11: { rests: 1000, temperature: [0, 50], humidity: [20, 90] },
  DHT22: { rests: 2000, temperature: [-40, 80], humidity: [0, 100] },
}

/**
 * A DHT11 or DHT22. Asked again too soon, it repeats its last answer.
 * @param spec - its settings (`model`) and connections (V+, GND, DATA)
 * @param wires - the pins and the time
 * @returns the device; temperature and humidity are set by hand
 */
export function makeDht(spec: DeviceSpec, wires: Wires): Device {
  const around = measuredBy(spec)
  const isOld = spec.settings.model === 'DHT11'
  const kind = DHTS[isOld ? 'DHT11' : 'DHT22']
  let last = new Uint8Array()
  let at = -Infinity
  const within = (name: 'temperature' | 'humidity') =>
    Math.min(kind[name][1], Math.max(kind[name][0], around.of(name)))
  return {
    get state() {
      around.show({ why: wires.isPowered() ? null : 'power' })
      return around.state
    },
    set: (change) => {
      around.set(change)
    },
    dht: () => {
      if (!wires.isPowered()) return null
      if (wires.now() - at < kind.rests) return last
      at = wires.now()
      const [warm, wet] = [within('temperature'), within('humidity')]
      const tenths = Math.round(Math.abs(warm) * 10)
      const wets = Math.round(wet * 10)
      const bytes = isOld
        ? [Math.floor(wet), 0, Math.floor(warm), Math.floor((warm % 1) * 10)]
        : [wets >> 8, wets & 255, (tenths >> 8) | (warm < 0 ? 0x80 : 0), tenths & 255]
      last = new Uint8Array([...bytes, bytes.reduce((sum, byte) => sum + byte, 0) & 255])
      return last
    },
  }
}
