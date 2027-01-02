import { makeApa102 } from './apa102'
import {
  makeAtRest,
  makeDiode,
  makeLevers,
  makeLoad,
  makeMosfet,
  makeOptocoupler,
  makeRegulator,
  makeRelay,
  makeRgbLed,
  makeTransistor,
} from './basics'
import { makeBattery } from './battery'
import { makeBluetoothAdapter } from './bluetooth'
import { makeBusSwitch, makeExpander, makeLevelShifter } from './bus-parts'
import { makeCamera } from './camera'
import { gpioOf } from './chip'
import { makeClimate } from './climate'
import { makeClockChip } from './clock-chip'
import { makeColourScreen } from './colour-screen'
import { makeDigits } from './digits'
import { makeDistanceGrid } from './distance-grid'
import { makeDsiScreen } from './dsi-screen'
import type { Link, Phase, Pulse, VoltsAt } from './electric'
import { makePaper } from './epaper'
import { makeCurrentSensor, makeGauge } from './gauges'
import { isCarrier, makeInfraredReceiver } from './infrared'
import { makeEncoder, makeKeypad, makeStick, makeTouchPad } from './inputs'
import { makeBackpack, makeClockDisplay, makeMatrix } from './lamp-displays'
import { makeClocked, makeComparator, makeLogic, makeMux } from './logic'
import { makeChipThermometer, makeCompass, makeLampGrid, makeRadio, makeTouchRing } from './microbit'
import { makeLevelMicrophone, makeSoundSensor, type Ears } from './microphone'
import { makeBridge, makeMotor } from './motors'
import { makeDht, makeThermometer, type OneWire } from './one-wire'
import { makePlainBlock } from './plain-block'
import { makePowerChip } from './power-chip'
import { makePybitChip } from './pybit'
import { makeSensingResistor, makeTiltSwitch } from './quantities'
import { type DarkReason, darkByCall, darkByWiring } from './screen-hint'
import { makeCardSlot, makeSdCard } from './sd-card'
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
import { makeSerialRadio, type Serial } from './serial'
import { makeSh1106 } from './sh1106'
import { makeAmplifier, makeSounder, type Sounds } from './sound'
import { makeStepper } from './stepper'
import { makeMicrobitMotion, makeTilt } from './tilt'
import { makeTimer } from './timer'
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
  /** The voltage at one of the device's own pins, a pulse train as its average; null where nothing gives it one. */
  at: VoltsAt
  /** The voltages at its pins in each half of the pulse trains around it. */
  phases(): Phase[]
  /** How often these repeat, in Hz; null without any. */
  frequency(): number | null
  /** The pins of the board whose level has to do with it. */
  around(): readonly number[]
  /** Whether a wire is on one of its pins. */
  isWired(pin: string): boolean
  /** The pin of the board that one of its pins is on as part of a bus, also behind a level shifter; null for none. */
  gpioOn(pin: string): number | null
  /** Whether there are at least 2.7 V between V+ and GND; always, for one without supply pins (on the board). */
  isPowered(): boolean
  /** Whether two of its pins are on one net, or joined by resistors only. */
  isJoined(pin: string, other: string): boolean
  /** What the circuit gives one of its pins: the voltage without a load, and the resistance it comes through; null for nothing. */
  sourceAt(pin: string): { volts: number; ohms: number } | null
  /** The capacitors from one of its pins to a supply, in picofarads. */
  capacitance(pin: string): number
  /** Something about its links is different: voltages asked for after this are new ones. */
  changed(): void
  /** Whether infrared light that carries a signal comes from any LED of the circuit. */
  infrared(): boolean
  /** The interpreter's memory, for what a program hands over by its address; it is another one when it grew. */
  memory(): Uint8Array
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
  /**
   * Which way is north, the back of the floor, for the board or part a device sits on.
   * @param device - its id
   * @returns north, counted as `upOf`
   */
  northOf(device: string): Vector
}

/** What answers at an address of an I2C bus. */
export interface I2cChip {
  address: number
  /** It answers at every address nothing else on the bus has, and is not found by a scan. */
  isAnywhere?: boolean
  /** Whether it answers; always when not given. */
  isOn?(): boolean
  write(bytes: Uint8Array): void
  /** Null when it has nothing to say and does not answer. */
  read(count: number): Uint8Array | null
}

/** The half of a behaviour that runs beside the program. */
export interface Device {
  /** What the view shows. A new object whenever something changed. */
  readonly state: DeviceState
  /** A change by the person: a button held, a knob turned. */
  set?(change: DeviceState): void
  /** A pin the device is wired to is driven differently. `duty` is the share of the time it is high. */
  driven?(gpio: number, drive: { duty: number; frequency: number } | null): void
  /** What it is between its pins now, for one that lets a current through; `at` is what is known of their voltages. */
  links?(at: VoltsAt, isHigh: boolean): Link[]
  /** The pulse train it makes by itself now: `links` is asked for each half of it. */
  pulse?(): Pulse | null
  /**
   * Something about any pin changed: for a chip that waits for an edge, or a display that is lit piece by piece.
   * @returns what it does about it, once every device has seen the change
   */
  noticed?(): (() => void) | null
  /** Its links depend on the voltages at its pins: with others it may remember something, so that no change is to be left out. */
  isSwitch?: boolean
  /** It acts at the edges of a clock: what goes over a bus reaches it bit by bit. */
  isClocked?: boolean
  /** Its links change by themselves, with the time or what is around it. */
  isLive?: boolean
  /** The length of what it gives counts: the clock waits at each change (`due`) until the program knows of it. */
  isExact?: boolean
  /** It shines with infrared light that a receiver takes for a signal. */
  infrared?(): boolean
  /** What it does on a serial line. */
  serial?: Serial
  /** The voltage it gives one of its pins, by the name its behaviour gives it; null where it leaves it alone. */
  volts?(pin: string): number | null
  /** When the level it puts on a pin changes next by itself, in simulated milliseconds; Infinity when it does not. */
  due?(): number
  /** Others see that change also when the program watches no pin: the program's sleep is interrupted for it. */
  isWaking?(): boolean
  /** The change of a pin that was due, once: also one that is over already when the board comes to look. */
  takeEdge?(): { gpio: number; level: 0 | 1 }
  /** Things in the world moved: for a sensor that notices movement also while nobody asks it. */
  moved?(): void
  /** The pulse it gives on a GPIO, once: from when to when it is high. That may lie before now, or after. */
  takePulse?(gpio: number): { from: number; until: number } | null
  /** The program waits for something that the page has to make: the clock stands still until it is there. */
  isAwaiting?(): boolean
  /** What it tells the board's own modules without a pin between them (`_sim.ask`): question -> answer; undefined: not its business. */
  answers?: Readonly<
    Record<string, (...values: (number | string | boolean)[]) => number | string | boolean | null | undefined>
  >
  /** Whether a finger is on it, for a pin that feels one. */
  isTouched?(): boolean
  /** Whether it is still on its way to where the program sent it, or to what is seen of it. */
  isMoving?(): boolean
  /** Bytes for a chain of colour lights. */
  pixels?(gpio: number, perLight: number, bytes: Uint8Array): void
  /** The chips it has on the I2C bus at its pins SCL and SDA. */
  i2c?: I2cChip | I2cChip[]
  /** What it does on the one-wire bus at its pin DQ. */
  oneWire?: OneWire
  /** The answer of a DHT at its pin DATA; null when it gives none. */
  dht?(): Uint8Array | null
  /** Its pins that are the same wire to a bus now: the two sides of a level shifter, an open channel. */
  passes?(): [string, string][]
  /** What it gets on an SPI bus it is on; whether it is selected, it sees for itself. */
  spi?: {
    sck: number
    mosi: number
    write(bytes: Uint8Array): void
    /** For one that also answers, on the pin `miso`. */
    miso?: number
    exchange?(bytes: Uint8Array): Uint8Array
  }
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
    links: () => (isPressed() ? [{ a: 'A', b: 'B', ohms: 0 }] : []),
  }
  return device
}

/** The resistance of a potentiometer that does not say. */
const POT_OHMS = 10000

/**
 * A potentiometer: `position` 0 is at A, 1 at B.
 * @param spec - its settings (`resistance`) and connections
 * @returns the device
 */
function makeDivider(spec: DeviceSpec): Device {
  const ohms = numberOf(spec.settings.resistance, POT_OHMS)
  const device: Device = {
    state: { position: 0.5 },
    set: (change) => {
      Object.assign(device, { state: { position: Math.min(1, Math.max(0, numberOf(change.position, 0.5))) } })
    },
    links: () => {
      const position = device.state.position as number
      return [
        { a: 'A', b: 'W', ohms: ohms * position },
        { a: 'W', b: 'B', ohms: ohms * (1 - position) },
      ]
    },
  }
  return device
}

/** What an LED has of its own besides its voltage, in ohms. */
const LED_OHMS = 1

/**
 * A plain LED: its current through what is in its line, and how bright that makes it. A pulse train lights it for its share.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @returns the device
 */
function makeLed(spec: DeviceSpec, wires: Wires): Device {
  const drop = numberOf(spec.settings.volts, 2)
  const full = numberOf(spec.settings.full, 20)
  const most = numberOf(spec.settings.most, 30)
  const ohms = numberOf(spec.settings.ohms, 0) + LED_OHMS
  let state: DeviceState = { milliamps: 0, brightness: 0, tooMuch: false }
  return {
    get state() {
      const phases = wires.phases().map(({ share, at }) => {
        const [a, k] = [at('A'), at('K')]
        return { share, milliamps: a === null || k === null ? 0 : Math.max(0, ((a - k - drop) / ohms) * 1000) }
      })
      const milliamps = Math.max(...phases.map((phase) => phase.milliamps))
      const mean = phases.reduce((sum, phase) => sum + phase.share * phase.milliamps, 0)
      if (milliamps !== state.milliamps || Math.min(1, mean / full) !== state.brightness)
        state = { milliamps, brightness: Math.min(1, mean / full), tooMuch: milliamps > most }
      return state
    },
    links: () => [{ a: 'A', b: 'K', ohms, drop }],
    ...(spec.settings.infrared === true
      ? {
          infrared: () =>
            isCarrier(wires.frequency()) &&
            wires.phases().some(({ at }) => (at('A') ?? 0) - (at('K') ?? 0) > drop + ohms / 1000),
        }
      : {}),
  }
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
      if (gpioOf(spec.pins.DIN) !== gpio || !wires.isPowered()) return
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
      const held = wires.isPowered() && pulse >= shortest * 0.8 && pulse <= longest * 1.1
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

/** Why a screen is dark, when its wires alone say it. */
const BY_WIRING = new Set<unknown>(['power', 'unwired'])

/**
 * An SSD1306 screen: its memory as the driver fills it, a byte for eight pixels one above the other.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @returns the device
 */
function makeScreen(spec: DeviceSpec, wires: Wires): Device {
  const width = numberOf(spec.settings.width, 128)
  const pages = numberOf(spec.settings.height, 64) / 8
  const memory = new Uint8Array(width * pages)
  const window = { firstColumn: 0, lastColumn: width - 1, firstPage: 0, lastPage: pages - 1, column: 0, page: 0 }
  let mode = 2 // page addressing, as after power-on
  let command: number[] = []
  const show = (change: DeviceState) => {
    state = { ...device.state, ...change }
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
  let state: DeviceState = {
    on: false,
    why: darkByWiring(wires),
    inverted: false,
    contrast: 127,
    pixels: memory.slice(),
  }
  const device: Device = {
    get state() {
      const why = darkByWiring(wires)
      // without its supply it forgets that it was on
      if (why === 'power' ? state.why !== why : !state.on && (why !== 'idle' || BY_WIRING.has(state.why)))
        state = { ...state, on: false, why }
      return state
    },
    busUsed: (busScl, busSda, missed) => {
      if (device.state.on) return
      const why = darkByCall(device.state.why as DarkReason, wires, { scl: busScl, sda: busSda, missed })
      if (why !== device.state.why) show({ why })
    },
    i2c: {
      isOn: () => wires.isPowered(),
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
    },
  }
  return device
}

/** The built-in behaviours a module can choose from. */
export const BEHAVIOURS: Readonly<Record<string, (spec: DeviceSpec, wires: Wires) => Device>> = {
  accelerometer: makeTilt,
  'microbit-motion': makeMicrobitMotion,
  'level-microphone': makeLevelMicrophone,
  'lamp-grid': (spec) => makeLampGrid(spec),
  'touch-ring': () => makeTouchRing(),
  radio: makeRadio,
  compass: makeCompass,
  'chip-thermometer': makeChipThermometer,
  'at-rest': makeAtRest,
  transistor: makeTransistor,
  mosfet: makeMosfet,
  diode: makeDiode,
  optocoupler: makeOptocoupler,
  relay: makeRelay,
  regulator: makeRegulator,
  levers: makeLevers,
  load: makeLoad,
  digits: makeDigits,
  climate: makeClimate,
  gauge: makeGauge,
  'current-sensor': makeCurrentSensor,
  thermometer: makeThermometer,
  dht: makeDht,
  stick: makeStick,
  encoder: makeEncoder,
  keypad: makeKeypad,
  'touch-pad': makeTouchPad,
  expander: makeExpander,
  'plain-block': makePlainBlock,
  'bus-switch': makeBusSwitch,
  'level-shifter': makeLevelShifter,
  'infrared-receiver': makeInfraredReceiver,
  stepper: makeStepper,
  'serial-radio': makeSerialRadio,
  'bluetooth-adapter': makeBluetoothAdapter,
  'sd-card': makeSdCard,
  'card-slot': makeCardSlot,
  'dsi-screen': makeDsiScreen,
  camera: makeCamera,
  'clock-display': makeClockDisplay,
  matrix: makeMatrix,
  backpack: makeBackpack,
  paper: makePaper,
  logic: makeLogic,
  clocked: makeClocked,
  mux: makeMux,
  comparator: makeComparator,
  timer: makeTimer,
  'sensing-resistor': makeSensingResistor,
  'tilt-switch': makeTiltSwitch,
  'rgb-led': makeRgbLed,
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
  'pybit-chip': makePybitChip,
  servo: makeServo,
  ssd1306: makeScreen,
  amplifier: makeAmplifier,
  sounder: makeSounder,
  touch: makeTouch,
  vibration: makeVibration,
  microphone: (spec, wires) => wires.ears.microphone(spec, wires),
  sonar: (spec, wires) => makeSonar(spec, wires),
  laser: (spec, wires) => makeLaser(spec, wires),
  'distance-grid': makeDistanceGrid,
  'line-sensor': (spec, wires) => makeLineSensor(spec, wires),
  'light-sensor': (spec, wires) => makeLightSensor(spec, wires),
  'colour-sensor': (spec, wires) => makeColourSensor(spec, wires),
  'motion-sensor': (spec, wires) => makeMotionSensor(spec, wires),
  'magnet-switch': (spec, wires) => makeMagnetSwitch(spec, wires),
  bridge: makeBridge,
  motor: makeMotor,
  'sound-sensor': (spec, wires) => makeSoundSensor(spec, wires),
}
