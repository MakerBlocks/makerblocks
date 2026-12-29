import type { Device, Wires } from './devices'
import type { Link, VoltsAt } from './electric'
import type { DeviceSpec, DeviceState } from './types'

const EIGHT = [0, 1, 2, 3, 4, 5, 6, 7]
/** An output that pulls down, one that holds up weakly, and a resistor on the board, in ohms. */
const LOW = 40
const WEAK = 30000
const PULL_UP = 10000

const supplyOf = (at: VoltsAt): number => (at('V+') ?? 0) - (at('GND') ?? 0)

/**
 * A PCF8574: eight more pins on I2C. A pin written high is only held up weakly, and is an input that way. INT goes low when an input is
 * no longer what the program read last.
 * @param spec - its settings (`address`) and connections (V+, GND, SCL, SDA, INT, P0 to P7)
 * @param wires - the pins
 * @returns the device; `high` in its state names the pins that are high
 */
export function makeExpander(spec: DeviceSpec, wires: Wires): Device {
  let written = 0xff
  let seen = 0xff
  let state: DeviceState = { high: '', why: null }
  const levels = (at: VoltsAt): number =>
    EIGHT.reduce((byte, i) => byte | ((at(`P${i}`) ?? 0) > supplyOf(at) / 2 ? 1 << i : 0), 0)
  return {
    get state() {
      const byte = levels(wires.at)
      const [high, why] = [
        EIGHT.filter((i) => byte & (1 << i))
          .map((i) => `P${i}`)
          .join(' '),
        wires.isPowered() ? null : 'power',
      ]
      if (high !== state.high || why !== state.why) state = { high, why }
      return state
    },
    isSwitch: true,
    links: (at) => {
      if (supplyOf(at) < 2.3) return []
      const isChanged = levels(at) !== seen
      return [
        ...EIGHT.map((i): Link =>
          written & (1 << i) ? { a: `P${i}`, b: 'V+', ohms: WEAK } : { a: `P${i}`, b: 'GND', ohms: LOW },
        ),
        isChanged ? { a: 'INT', b: 'GND', ohms: LOW } : { a: 'INT', b: 'V+', ohms: PULL_UP },
      ]
    },
    i2c: {
      address: Number(spec.settings.address),
      isOn: () => wires.isPowered(),
      write: (bytes) => {
        if (bytes.length === 0) return
        written = bytes[bytes.length - 1]
        wires.changed()
        seen = levels(wires.at)
        wires.changed()
      },
      read: (count) => {
        seen = levels(wires.at)
        wires.changed()
        return new Uint8Array(count).fill(seen)
      },
    },
  }
}

/**
 * A TCA9548A: joins its bus with any of eight others, as the program says by writing one byte.
 * @param spec - its settings (`address`) and connections (V+, GND, SCL, SDA, RST, SC0 to SC7, SD0 to SD7)
 * @param wires - the pins
 * @returns the device; `joined` in its state names the buses that are joined
 */
export function makeBusSwitch(spec: DeviceSpec, wires: Wires): Device {
  let open = 0
  let state: DeviceState = { joined: '', why: null }
  const now = () => {
    // without a supply, and while RST is low, it forgets
    if (!wires.isPowered() || (wires.isWired('RST') && (wires.at('RST') ?? 3.3) < 0.8)) open = 0
    return EIGHT.filter((i) => open & (1 << i))
  }
  return {
    get state() {
      const [joined, why] = [now().join(' '), wires.isPowered() ? null : 'power']
      if (joined !== state.joined || why !== state.why) state = { joined, why }
      return state
    },
    passes: () =>
      now().flatMap((i): [string, string][] => [
        ['SCL', `SC${i}`],
        ['SDA', `SD${i}`],
      ]),
    i2c: {
      address: Number(spec.settings.address),
      isOn: () => wires.isPowered(),
      write: (bytes) => {
        if (bytes.length > 0) open = bytes[bytes.length - 1]
      },
      read: (count) => {
        now()
        return new Uint8Array(count).fill(open)
      },
    },
  }
}

/** The channels of a level shifter. */
const CHANNELS = [1, 2, 3, 4]
/** How far the low side is below its supply when the transistor between the two sides conducts, in volts. */
const GATE = 1.5

/**
 * A level shifter with a transistor and two resistors for each channel: whichever side is pulled down takes the other with it, and both
 * are held up at their own supply.
 * @param _spec - its connections (LV, HV, GND, LV1 to LV4, HV1 to HV4)
 * @param wires - the pins
 * @returns the device
 */
export function makeLevelShifter(_spec: DeviceSpec, wires: Wires): Device {
  let state: DeviceState = { why: null }
  const isFed = (at: VoltsAt) => (at('LV') ?? 0) > 1.2 && (at('HV') ?? 0) > 1.2
  return {
    get state() {
      const why = isFed(wires.at) ? null : 'power'
      if (why !== state.why) state = { why }
      return state
    },
    isSwitch: true,
    links: (at) =>
      CHANNELS.flatMap((i): Link[] => {
        const [low, high] = [`LV${i}`, `HV${i}`]
        const isOn = isFed(at) && (at(low) ?? Infinity) < (at('LV') ?? 0) - GATE
        return [
          { a: 'LV', b: low, ohms: PULL_UP },
          { a: 'HV', b: high, ohms: PULL_UP },
          isOn ? { a: low, b: high, ohms: 5 } : { a: low, b: high, ohms: 5, drop: 0.6 },
        ]
      }),
    passes: () => (isFed(wires.at) ? CHANNELS.map((i): [string, string] => [`LV${i}`, `HV${i}`]) : []),
  }
}
