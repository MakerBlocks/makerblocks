import { makeApa102 } from './apa102'
import { makeBattery } from './battery'
import { gpioOf } from './chip'
import { makeClockChip } from './clock-chip'
import { makeColourScreen } from './colour-screen'
import { makeSoundSensor, type Ears } from './microphone'
import { makeBridge, makeMotor } from './motors'
import { makePowerChip } from './power-chip'
import { type DarkReason, darkByCall, darkByWiring } from './screen-hint'
import type { Senses } from './senses'
import {
  makeColourSensor,
  makeLaser,
  makeLightSensor,
  makeLineSensor,
  makeMagnetSwitch,
  makeMotionSensor,
  makeSonar,
} from './sensors'
import { makeSh1106 } from './sh1106'
import { makeAmplifier, makeSounder, type Sounds } from './sound'
import { makeTilt } from './tilt'
import { makeTouch } from './touch'
import type { DeviceSpec, DeviceState, Reach } from './types'
import type { Vector } from './vectors'
import { makeVibration } from './vibration'

/** What the hardware can tell a device about the pins. */
export interface Wires {
  now(): number
  /**
   * The voltage on what a pin reaches; null where nothing drives it.
   * @param reach - the end of a wire
   */
  volts(reach: Reach): number | null
  /** What the board plays. */
  readonly sound: Sounds
  /** Its microphones. */
  readonly ears: Ears
  /** What there is to see around the board; null without a world. */
  senses(): Senses | null
  /**
   * Which way is up for the board or part a device sits on.
   * @param device - its id
   * @returns up, as the board counts: x to its right, y out of its face, z to its front
   */
  upOf(device: string): Vector
}

/** The half of a behaviour that runs beside the program. */
export interface Device {
  /** What the view shows. A new object whenever something changed. */
  readonly state: DeviceState
  /** A change by the person: a button held, a knob turned. */
  set?(change: DeviceState): void
  /** A pin the device is wired to is driven differently. `duty` is the share of the time it is high. */
  driven?(gpio: number, drive: { duty: number; frequency: number } | null): void
  /** The voltage the device puts on a GPIO, null where it leaves it alone. */
  puts?(gpio: number): number | null
  /** The voltage of one of its outputs, by the name its behaviour gives it; null while it lets go of it. */
  volts?(pin: string): number | null
  /** When the level it puts on a pin changes next by itself, in simulated milliseconds; Infinity when it does not. */
  due?(): number
  /** The change of a pin that was due, once: also one that is over already when the board comes to look. */
  takeEdge?(): { gpio: number; level: 0 | 1 }
  /** Things in the world moved: for a sensor that notices movement also while nobody asks it. */
  moved?(): void
  /** The pulse it gives on a GPIO, once: from when to when it is high. That may lie before now, or after. */
  takePulse?(gpio: number): { from: number; until: number } | null
  /** Whether it is still on its way to where the program sent it. */
  isMoving?(): boolean
  /** Bytes for a chain of colour lights. */
  pixels?(gpio: number, perLight: number, bytes: Uint8Array): void
  i2c?: {
    scl: number
    sda: number
    address: number
    write(bytes: Uint8Array): void
    read(count: number): Uint8Array
  }
  /** What it gets on an SPI bus it is on; whether it is selected, it sees for itself. */
  spi?: { sck: number; mosi: number; write(bytes: Uint8Array): void }
  /**
   * The program used an I2C bus, this device's or another.
   * @param scl - the bus's clock pin
   * @param sda - its data pin
   * @param missed - the address it asked for when nothing answered, else null
   */
  busUsed?(scl: number, sda: number, missed: number | null): void
}

const numberOf = (value: unknown, otherwise: number): number => (typeof value === 'number' ? value : otherwise)

/**
 * Whether a device gets its supply. One without supply pins (on the board) always does.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @returns true when there are at least 2.7 V between V+ and GND
 */
function isPowered(spec: DeviceSpec, wires: Wires): boolean {
  if (!('V+' in spec.pins)) return true
  const [plus, minus] = [wires.volts(spec.pins['V+']), wires.volts(spec.pins.GND ?? null)]
  return plus !== null && minus !== null && plus - minus >= 2.7
}

/**
 * Joins its two ends while it is pressed, by the person or by something in the world.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @returns the device
 */
function makeSwitch(spec: DeviceSpec, wires: Wires): Device {
  let isHeld = false
  let state = { pressed: false }
  const isPressed = () => isHeld || wires.senses()?.touches(spec.id) === true
  const device: Device = {
    get state() {
      const pressed = isPressed()
      if (pressed !== state.pressed) state = { pressed }
      return state
    },
    set: (change) => {
      isHeld = change.pressed === true
    },
    puts: (gpio) => {
      if (!isPressed()) return null
      const other = gpioOf(spec.pins.A) === gpio ? spec.pins.B : spec.pins.A
      return wires.volts(other ?? null)
    },
  }
  return device
}

/**
 * A voltage between its two ends: `position` 0 is A, 1 is B.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @returns the device
 */
function makeDivider(spec: DeviceSpec, wires: Wires): Device {
  const device: Device = {
    state: { position: 0.5 },
    set: (change) => {
      Object.assign(device, { state: { position: Math.min(1, Math.max(0, numberOf(change.position, 0.5))) } })
    },
    puts: (gpio) => {
      if (gpioOf(spec.pins.W) !== gpio) return null
      const [a, b] = [wires.volts(spec.pins.A), wires.volts(spec.pins.B)]
      const position = device.state.position as number
      if (a === null || b === null) return a ?? b
      return a + (b - a) * position
    },
  }
  return device
}

/** The resistance of a GPIO that drives a load, about. */
const PIN_OHMS = 30

/**
 * A plain LED: its current through what is in its line, and how bright that makes it.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @returns the device
 */
function makeLed(spec: DeviceSpec, wires: Wires): Device {
  const { A = null, K = null } = spec.pins
  const drop = numberOf(spec.settings.volts, 2)
  const full = numberOf(spec.settings.full, 20)
  const most = numberOf(spec.settings.most, 30)
  const duties = new Map<number, number>()
  const level = (reach: Reach): number | null => {
    const gpio = gpioOf(reach)
    // while it is high; how much of the time that is comes in with the brightness
    if (gpio !== null && duties.has(gpio)) return (duties.get(gpio) ?? 0) > 0 ? 3.3 : 0
    return wires.volts(reach)
  }
  const work = (): DeviceState => {
    const [a, k] = [level(A), level(K)]
    if (a === null || k === null || !A || !K) return { milliamps: 0, brightness: 0, tooMuch: false }
    const ohms = A.ohms + K.ohms + numberOf(spec.settings.ohms, 0)
    const pins = [A, K].filter((reach) => 'gpio' in reach).length
    const milliamps = Math.max(0, ((a - k - drop) / Math.max(1, ohms + pins * PIN_OHMS)) * 1000)
    // a pin at its cathode lights it while it is low
    const high = duties.get(gpioOf(A) ?? -1) ?? 1
    const low = 1 - (duties.get(gpioOf(K) ?? -1) ?? 0)
    const share = gpioOf(K) !== null && low > 0 && low < 1 ? low : high
    return { milliamps, brightness: Math.min(1, (milliamps * share) / full), tooMuch: milliamps > most }
  }
  const device: Device = {
    state: { milliamps: 0, brightness: 0, tooMuch: false },
    driven: (gpio, drive) => {
      if (drive) duties.set(gpio, drive.duty)
      else duties.delete(gpio)
      Object.assign(device, { state: work() })
    },
  }
  Object.assign(device, { state: work() })
  return device
}

/**
 * A chain of WS2812 colour lights.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @returns the device
 */
function makePixels(spec: DeviceSpec, wires: Wires): Device {
  const count = numberOf(spec.settings.count, 1)
  const device: Device = {
    state: { colours: Array.from({ length: count }, () => [0, 0, 0]) },
    pixels: (gpio, perLight, bytes) => {
      if (gpioOf(spec.pins.DIN) !== gpio || !isPowered(spec, wires)) return
      const colours = (device.state.colours as number[][]).map((old, i) => {
        const at = i * perLight
        // the light takes green, red, blue
        return at + 2 < bytes.length ? [bytes[at + 1], bytes[at], bytes[at + 2]] : old
      })
      Object.assign(device, { state: { colours } })
    },
  }
  return device
}

/**
 * A hobby servo: the length of its pulse is the angle it turns to, as fast as its `speed`.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @returns the device
 */
function makeServo(spec: DeviceSpec, wires: Wires): Device {
  const [shortest, longest] = (spec.settings.pulse as number[] | undefined) ?? [500, 2500]
  const range = numberOf(spec.settings.range, 180)
  const speed = numberOf(spec.settings.speed, 600)
  const device: Device = {
    state: { from: 90, to: 90, since: 0, speed, held: false },
    isMoving: () => servoAngle(device.state, wires.now()) !== device.state.to,
    driven: (gpio, drive) => {
      if (gpioOf(spec.pins.SIG) !== gpio) return
      const now = wires.now()
      const at = servoAngle(device.state, now)
      const pulse = drive && drive.frequency > 0 ? (drive.duty * 1e6) / drive.frequency : 0
      // no pulse, or none a servo knows: it stays where it is and can be turned by hand
      const held = isPowered(spec, wires) && pulse >= shortest * 0.8 && pulse <= longest * 1.1
      const wanted = ((pulse - shortest) / (longest - shortest)) * range
      const to = held ? Math.round(Math.min(range, Math.max(0, wanted)) * 10) / 10 : at
      Object.assign(device, { state: { from: at, to, since: now, speed, held } })
    },
  }
  return device
}

/**
 * Where a servo's spindle is at a time.
 * @param state - what the servo last did
 * @param now - the simulated time
 * @returns the angle in degrees
 */
export function servoAngle(state: DeviceState, now: number): number {
  const [from, to] = [numberOf(state.from, 90), numberOf(state.to, 90)]
  const turned = (numberOf(state.speed, 600) * Math.max(0, now - numberOf(state.since, 0))) / 1000
  return Math.abs(to - from) <= turned ? to : from + Math.sign(to - from) * turned
}

/**
 * An SSD1306 screen: its memory as the driver fills it, a byte for eight pixels one above the other.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @returns the device
 */
function makeScreen(spec: DeviceSpec, wires: Wires): Device {
  const width = numberOf(spec.settings.width, 128)
  const pages = numberOf(spec.settings.height, 64) / 8
  const [scl, sda] = [gpioOf(spec.pins.SCL), gpioOf(spec.pins.SDA)]
  const memory = new Uint8Array(width * pages)
  const window = { firstColumn: 0, lastColumn: width - 1, firstPage: 0, lastPage: pages - 1, column: 0, page: 0 }
  let mode = 2 // page addressing, as after power-on
  let command: number[] = []
  const show = (change: DeviceState) => {
    Object.assign(device, { state: { ...device.state, ...change } })
  }
  // how many bytes follow each command
  const FOLLOWS: Record<number, number> = {
    0x20: 1, 0x21: 2, 0x22: 2, 0x81: 1, 0x8d: 1, 0xa8: 1, 0xd3: 1, 0xd5: 1, 0xd9: 1, 0xda: 1, 0xdb: 1,
  } // prettier-ignore
  const run = ([code, a = 0, b = 0]: number[]) => {
    if (code === 0x20) mode = a & 3
    else if (code === 0x21) Object.assign(window, { firstColumn: a & 127, lastColumn: b & 127, column: a & 127 })
    else if (code === 0x22) Object.assign(window, { firstPage: a & 7, lastPage: b & 7, page: a & 7 })
    else if (code === 0x81) show({ contrast: a })
    else if (code === 0xa6 || code === 0xa7) show({ inverted: code === 0xa7 })
    else if (code === 0xae || code === 0xaf) show({ on: code === 0xaf, why: code === 0xaf ? null : 'idle' })
    else if (code >= 0xb0 && code <= 0xb7) window.page = code & 7
    else if (code <= 0x0f) window.column = (window.column & 0xf0) | code
    else if (code <= 0x1f) window.column = (window.column & 0x0f) | ((code & 0x0f) << 4)
  }
  const data = (byte: number) => {
    if (window.page < pages && window.column < width) memory[window.page * width + window.column] = byte
    if (mode === 2) {
      window.column = Math.min(width - 1, window.column + 1)
    } else if (++window.column > window.lastColumn) {
      window.column = window.firstColumn
      if (++window.page > window.lastPage) window.page = window.firstPage
    }
  }
  const powered = isPowered(spec, wires)
  const device: Device = {
    state: {
      on: false,
      why: darkByWiring(spec, powered),
      inverted: false,
      contrast: 127,
      pixels: memory.slice(),
    },
    busUsed: (busScl, busSda, missed) => {
      if (device.state.on) return
      const why = darkByCall(device.state.why as DarkReason, spec, { scl: busScl, sda: busSda, missed })
      if (why !== device.state.why) show({ why })
    },
  }
  if (scl !== null && sda !== null && powered) {
    device.i2c = {
      scl,
      sda,
      address: numberOf(spec.settings.address, 0x3c),
      read: (count) => new Uint8Array(count),
      write: (bytes) => {
        let i = 0
        while (i < bytes.length) {
          const control = bytes[i++]
          // the top bit: one byte follows, then another control byte
          const until = control & 0x80 ? Math.min(i + 1, bytes.length) : bytes.length
          for (; i < until; i++) {
            if (control & 0x40) {
              data(bytes[i])
              continue
            }
            command.push(bytes[i])
            if (command.length > (FOLLOWS[command[0]] ?? 0)) {
              run(command)
              command = []
            }
          }
        }
        show({ pixels: memory.slice() })
      },
    }
  }
  return device
}

/** The built-in behaviours a module can choose from. */
export const BEHAVIOURS: Readonly<Record<string, (spec: DeviceSpec, wires: Wires) => Device>> = {
  accelerometer: makeTilt,
  apa102: makeApa102,
  battery: makeBattery,
  'clock-chip': makeClockChip,
  'colour-screen': makeColourScreen,
  sh1106: makeSh1106,
  switch: makeSwitch,
  divider: makeDivider,
  led: makeLed,
  pixels: makePixels,
  'power-chip': makePowerChip,
  servo: makeServo,
  ssd1306: makeScreen,
  amplifier: makeAmplifier,
  sounder: makeSounder,
  touch: makeTouch,
  vibration: makeVibration,
  microphone: (spec, wires) => wires.ears.microphone(spec, wires, isPowered(spec, wires)),
  sonar: (spec, wires) => makeSonar(spec, wires, isPowered(spec, wires)),
  laser: (spec, wires) => makeLaser(spec, wires, isPowered(spec, wires)),
  'line-sensor': (spec, wires) => makeLineSensor(spec, wires, isPowered(spec, wires)),
  'light-sensor': (spec, wires) => makeLightSensor(spec, wires, isPowered(spec, wires)),
  'colour-sensor': (spec, wires) => makeColourSensor(spec, wires, isPowered(spec, wires)),
  'motion-sensor': (spec, wires) => makeMotionSensor(spec, wires, isPowered(spec, wires)),
  'magnet-switch': (spec, wires) => makeMagnetSwitch(spec, wires, isPowered(spec, wires)),
  bridge: makeBridge,
  motor: makeMotor,
  'sound-sensor': (spec, wires) => makeSoundSensor(spec, wires, isPowered(spec, wires)),
}
