import { gpioOf, registerBus } from './chip'
import type { Device, Wires } from './devices'
import { type I2sPins, I2sWire } from './i2s-wire'
import { PdmPort } from './pdm-port'
import { soundEffect } from './sound-effect'
import type { DeviceSpec, DeviceState } from './types'

/** Samples a second of the pieces the page gets; it converts them to what its sound card wants. */
export const SOUND_RATE = 48000
/** The event that calls the program's sound callback (python/machine.py). */
export const SOUND_EVENT = 1900
/** Samples a second of the micro:bit's sound effects. */
const EFFECT_RATE = 44100
/** Above this a pulse train is not heard: its average is, as with a filter behind the pin. */
const HIGHEST = 18000
/** How long a tone takes to swell and to fade: without it every note would click. */
const FADE = 0.003 * SOUND_RATE
/** What a pin's full swing is in the pieces, which go from -1 to 1. */
const LOUDNESS = 0.6
/** Milliseconds of sound in a piece, at most about, and of silence after which there are no more pieces. */
const PIECE = 20
const TAIL = 60
/** The current of a pin that a chip takes harm from, and the resistance of the pin, about. */
const MOST_AMPS = 0.04
const PIN_OHMS = 30

/** A piece of what a device sounds like. */
export interface SoundPiece {
  device: string
  /** The simulated time of its first sample. */
  t: number
  /** `SOUND_RATE` a second, from -1 to 1. */
  samples: Float32Array<ArrayBuffer>
}

/**
 * Smooths a step of 1 at phase 0, so that a square wave has no false tones above its own.
 * @param phase - 0 to 1
 * @param step - what the phase gains per sample
 * @returns what to add
 */
function smoothStep(phase: number, step: number): number {
  if (phase < step) return (2 * phase) / step - (phase / step) ** 2 - 1
  if (phase > 1 - step) return ((phase - 1) / step) ** 2 + (2 * (phase - 1)) / step + 1
  return 0
}

/** What moves a membrane. */
interface Source {
  /** Nothing changes now or soon. */
  readonly isStill: boolean
  /** The next sample, the one at a simulated time that has passed. */
  next(time: number): number
}

/** One end of a buzzer or loudspeaker on a pin: the sampled output, a pulse train that swells and fades, or a level. */
class Line implements Source {
  readonly #gpioOf: () => number | null
  readonly sign: number
  readonly #port: PdmPort
  duty = 0
  frequency = 0
  #isOn = false
  #strength = 0
  #phase = 0
  #level = 0
  #shown = 0

  constructor(gpioOf: () => number | null, sign: number, port: PdmPort) {
    this.#gpioOf = gpioOf
    this.sign = sign
    this.#port = port
  }

  drive(drive: { duty: number; frequency: number } | null): void {
    const { duty, frequency } = drive ?? { duty: 0, frequency: 0 }
    this.#isOn = frequency > 0 && frequency < HIGHEST && duty > 0 && duty < 1
    if (this.#isOn) Object.assign(this, { duty, frequency })
    else this.#level = duty
  }

  /**
   * The pin it hangs on.
   * @returns its number, null for none
   */
  get gpio(): number | null {
    return this.#gpioOf()
  }

  /**
   * Whether the pin's sampled sound comes along here.
   * @returns not while it plays nothing
   */
  get isSampled(): boolean {
    return this.#port.isPlaying && this.#port.isOn(this.gpio)
  }

  get tone(): number | null {
    return this.#isOn ? this.frequency : null
  }

  get isStill(): boolean {
    if (this.isSampled) return false
    return !this.#isOn && this.#strength === 0 && Math.abs(this.#level - this.#shown) < 1e-4
  }

  next(time: number): number {
    return this.sign * (this.isSampled ? this.#port.valueAt(time) / 2 : this.#nextLevel())
  }

  #nextLevel(): number {
    this.#shown += (this.#level - this.#shown) * 0.2
    this.#strength = Math.min(1, Math.max(0, this.#strength + (this.#isOn ? 1 : -1) / FADE))
    if (this.#strength === 0) return this.#shown
    const step = this.frequency / SOUND_RATE
    this.#phase = (this.#phase + step) % 1
    const fallen = (this.#phase + 1 - this.duty) % 1
    const wave = (this.#phase < this.duty ? 1 : 0) - this.duty
    const smooth = (smoothStep(this.#phase, step) - smoothStep(fallen, step)) / 2
    return this.#shown + (wave + smooth) * this.#strength
  }
}

/** What one buzzer or loudspeaker sounds like. */
class Voice {
  readonly #id: string
  readonly #sources: Source[]
  #samples = new Float32Array(SOUND_RATE / 10)
  #count = 0
  /** The simulated time of sample 0, null while there is silence. */
  #since: number | null = null
  #quiet = 0
  #before = 0
  #value = 0

  constructor(id: string, sources: Source[]) {
    this.#id = id
    this.#sources = sources
  }

  get #isStill(): boolean {
    return this.#sources.every((source) => source.isStill)
  }

  get isSounding(): boolean {
    return this.#since !== null || !this.#isStill
  }

  /**
   * Work out the samples of the time that has passed since the last call, before anything about the pins changes.
   * @param now - the simulated time
   */
  render(now: number): void {
    if (this.#since === null) {
      if (this.#isStill) return
      this.#since = now
      this.#quiet = 0
      this.#count = 0
    }
    const until = Math.round(((now - this.#since) * SOUND_RATE) / 1000)
    if (until > this.#samples.length) {
      const larger = new Float32Array(until * 2)
      larger.set(this.#samples.subarray(0, this.#count))
      this.#samples = larger
    }
    for (; this.#count < until; this.#count++) {
      const time = this.#since + (this.#count * 1000) / SOUND_RATE
      let sum = 0
      for (const source of this.#sources) sum += source.next(time)
      // a membrane moves with changes, not with a steady voltage: a high-pass of about 40 Hz
      this.#value = 0.9948 * (this.#value + sum - this.#before)
      this.#before = sum
      this.#quiet = Math.abs(this.#value) < 1e-3 ? this.#quiet + 1 : 0
      this.#samples[this.#count] = this.#value * LOUDNESS
    }
  }

  /** Forget the time that passed without a sound for the page. */
  skip(): void {
    this.#since = null
    this.#count = 0
  }

  /**
   * What is ready for the page.
   * @param least - milliseconds a piece should have
   * @returns the piece, or null
   */
  take(least: number): SoundPiece | null {
    if (this.#since === null) return null
    const isOver = this.#isStill && this.#quiet > (TAIL * SOUND_RATE) / 1000
    if (this.#count === 0 || (!isOver && this.#count < (least * SOUND_RATE) / 1000)) return null
    const piece = { device: this.#id, t: this.#since, samples: this.#samples.slice(0, this.#count) }
    this.#since = isOver ? null : this.#since + (this.#count * 1000) / SOUND_RATE
    this.#count = 0
    return piece
  }
}

/** The sound of a run: what the pins do to the buzzers and loudspeakers, and the pretend `makerblocks_pdm`. */
export class Sounds {
  readonly port = new PdmPort()
  readonly #clock: { now(): number; speed(): number }
  readonly #tell: () => void
  readonly #voices: Voice[] = []
  readonly #watchers: (() => void)[] = []
  /** The wires that end at an amplifier, by their pins. */
  readonly #wires = new Map<string, I2sWire>()
  /** Whether something came over them at the last look. */
  #wasSent = false
  #lastPiece = 0
  #chance = 1

  /**
   * @param clock - the simulated time
   * @param clock.now - in milliseconds
   * @param clock.speed - simulated milliseconds per real one
   * @param tell - called when the program's sound callback is due
   */
  constructor(clock: { now(): number; speed(): number }, tell: () => void) {
    this.#clock = clock
    this.#tell = tell
  }

  /**
   * A sound needs its own time: faster than that there is none.
   * @returns whether the page gets pieces
   */
  get #isHeard(): boolean {
    return this.#clock.speed() <= 1
  }

  /**
   * A device that turns what its pins do into sound.
   * @param id - the device
   * @param sources - what moves it
   * @param onChange - called when the sampled output starts or stops at one of them
   * @returns `before()` to call before a pin changes
   */
  voice(id: string, sources: Source[], onChange: () => void): { before: () => void } {
    const voice = new Voice(id, sources)
    this.#voices.push(voice)
    this.#watchers.push(onChange)
    return {
      before: () => {
        this.#renderAll()
      },
    }
  }

  /**
   * The I2S connection an amplifier is on.
   * @param pins - its pins
   * @returns what comes over it
   */
  wire(pins: I2sPins): I2sWire {
    const wire = new I2sWire(() => this.#clock.now())
    this.#wires.set([pins.sck, pins.ws, pins.sd].join(), wire)
    return wire
  }

  // the same numbers on every run
  readonly #random = (): number => {
    this.#chance = (Math.imul(this.#chance, 1103515245) + 12345) & 0x7fffffff
    return (this.#chance >>> 8) / 0x800000
  }

  #renderAll(): void {
    this.tick()
    for (const voice of this.#voices) {
      if (this.#isHeard) voice.render(this.#clock.now())
      else voice.skip()
    }
  }

  #changed(): void {
    for (const watcher of this.#watchers) watcher()
  }

  /** Play what the sampled output has due. */
  tick(): void {
    const { port } = this
    const isSent = this.#isSent
    if (isSent !== this.#wasSent) {
      this.#wasSent = isSent
      this.#changed()
    }
    const wasBusy = port.isPlaying
    if (!port.advance(this.#clock.now())) return
    if (port.isAsking) this.#tell()
    if (wasBusy !== port.isPlaying) this.#changed()
  }

  get #isSent(): boolean {
    return Array.from(this.#wires.values()).some((wire) => wire.isPlaying)
  }

  /**
   * When the sound needs a turn next, at the latest.
   * @returns the simulated time
   */
  due(): number {
    const isSounding = this.#isHeard && this.#voices.some((voice) => voice.isSounding)
    const piece = isSounding ? this.#lastPiece + PIECE * this.#clock.speed() : Infinity
    const overs = Array.from(this.#wires.values(), (wire) => (wire.isPlaying ? wire.over : Infinity))
    return Math.min(this.port.due(), ...overs, Math.max(piece, this.#clock.now() + 1))
  }

  /**
   * Whether the board still makes a sound when its program is over.
   * @returns true while something is left to play; a lasting tone counts unless waits are skipped
   */
  isPlaying(): boolean {
    const isEndless = !Number.isFinite(this.#clock.speed())
    return this.port.queued > 0 || this.#isSent || (!isEndless && this.#voices.some((voice) => voice.isSounding))
  }

  /**
   * The sound since the last call, for the page.
   * @returns a piece per device that sounds, none when little time has passed
   */
  take(): SoundPiece[] {
    if (this.#voices.length === 0) return []
    this.#renderAll()
    if (!this.#isHeard) return []
    const pieces = this.#voices
      .map((voice) => voice.take((PIECE / 2) * this.#clock.speed()))
      .filter((piece) => piece !== null)
    if (pieces.length > 0) this.#lastPiece = this.#clock.now()
    return pieces
  }

  /** What `python/makerblocks_pdm.py` and the I2S of `python/machine.py` call (the Python module `_sound`). */
  readonly python = {
    pdm_start: (gpio: number, rate: number) => {
      this.#renderAll()
      this.port.start(this.#clock.now(), gpio, rate)
      this.#changed()
    },
    pdm_stop: () => {
      this.#renderAll()
      this.port.stop()
      this.#changed()
    },
    pdm_write: (hex: string): number => {
      this.tick()
      const samples = Int16Array.from({ length: hex.length >> 2 }, (_, i) => littleEndian(hex, i * 4, 4))
      const wasBusy = this.port.isPlaying
      const count = this.port.write(samples)
      if (!wasBusy && count > 0) this.#changed()
      return count * 2
    },
    pdm_queued: (): number => {
      this.tick()
      return this.port.queued * 2
    },
    pdm_ask: (isAsking: boolean) => {
      this.tick()
      this.port.isAsking = isAsking
    },
    pdm_tone: (frequency: number) => {
      this.tick()
      this.port.tone = frequency > 0 ? frequency : null
      this.#changed()
    },
    pdm_volume: (percent: number) => {
      this.port.volume = percent
    },
    /**
     * Where the sampled output comes out, while it plays.
     * @param gpio - a pin, or -1
     * @param also - another one, or -1
     */
    play_on: (gpio: number, also: number) => {
      this.#renderAll()
      // without a pin it plays on, and nobody hears it
      Object.assign(this.port, { gpio, also })
      this.#changed()
    },
    play_volume: (share: number) => {
      this.#renderAll()
      this.port.gain = share
    },
    /**
     * Play sound effects of the micro:bit.
     * @param gpio - the pin they come out of, or -1
     * @param also - another one, or -1
     * @param text - what they are like (src/sound-effect.ts)
     */
    play_effects: (gpio: number, also: number, text: string) => {
      this.#renderAll()
      this.port.start(this.#clock.now(), gpio, EFFECT_RATE)
      this.port.also = also
      this.port.write(soundEffect(text, EFFECT_RATE, this.#random), Infinity)
      this.#changed()
    },
    i2s_open: (sck: number, ws: number, sd: number, rate: number, ahead: number) => {
      this.#renderAll()
      this.#wires.get([sck, ws, sd].join())?.open(rate, ahead)
    },
    i2s_close: (sck: number, ws: number, sd: number) => {
      this.#renderAll()
      this.#wires.get([sck, ws, sd].join())?.close()
      this.tick()
    },
    /**
     * Samples for an amplifier.
     * @param sck - the pin of the clock
     * @param ws - the pin that selects the channel
     * @param sd - the data pin
     * @param first - which sample since the connection was opened the first one is
     * @param bits - 16 or 32
     * @param channels - 1 or 2
     * @param hex - their bytes in hexadecimal
     */
    i2s_write: (sck: number, ws: number, sd: number, first: number, bits: number, channels: number, hex: string) => {
      this.#renderAll()
      const digits = bits / 4
      const samples = Array.from({ length: hex.length / digits / channels }, (_, i) => {
        // of two channels an amplifier plays the middle
        let sum = 0
        for (let c = 0; c < channels; c++) sum += littleEndian(hex, (i * channels + c) * digits, digits)
        return sum / channels / 2 ** (bits - 1)
      })
      this.#wires.get([sck, ws, sd].join())?.write(first, samples)
      this.tick()
    },
  }
}

/**
 * A number from its bytes, the lowest first.
 * @param hex - bytes in hexadecimal
 * @param at - its first digit
 * @param digits - 4 or 8
 * @returns the number, with its sign
 */
function littleEndian(hex: string, at: number, digits: number): number {
  const bits = digits * 4
  let value = 0
  for (let i = 0; i < digits; i += 2) value |= parseInt(hex.slice(at + i, at + i + 2), 16) << (i * 4)
  return (value << (32 - bits)) >> (32 - bits)
}

/**
 * A passive buzzer or a loudspeaker: it moves with the voltage between its two ends.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @returns the device; its state has `frequency` (null for a sampled sound), `isSounding`, and when a sound cannot come
 * as it should `why`: `unwired` one end is on nothing, `current` the pin gives more than it can
 */
export function makeSounder(spec: DeviceSpec, wires: Wires): Device {
  const { port } = wires.sound
  const ends = [spec.pins.A ?? null, spec.pins.B ?? null]
  const own = typeof spec.settings.ohms === 'number' ? spec.settings.ohms : 1000
  // an end that is not at a pin or a supply is behind something: what comes through is seen at the ends
  const isBehind = ends.some((end) => end === null || 'device' in end)
  const lines = isBehind
    ? [new Line(() => wires.around().find((gpio) => port.isOn(gpio)) ?? null, 1, port)]
    : ends.flatMap((end, i) => {
        const gpio = gpioOf(end)
        return gpio === null ? [] : [new Line(() => gpio, i === 0 ? 1 : -1, port)]
      })
  const inLine = ends.reduce((sum, end) => sum + (end?.ohms ?? 0), 0)
  const isTooMuch = !isBehind && lines.length > 0 && 3.3 / (own + inLine + lines.length * PIN_OHMS) > MOST_AMPS
  const work = (): DeviceState => {
    const isWired = wires.isWired('A') && wires.isWired('B')
    const isSampled = lines.some((line) => line.isSampled)
    const tone = isSampled ? port.tone : (lines.find((line) => line.tone !== null)?.tone ?? null)
    const isSounding = isSampled || tone !== null
    return { frequency: tone, isSounding, why: isWired ? (isSounding && isTooMuch ? 'current' : null) : 'unwired' }
  }
  let state: DeviceState = { frequency: null, isSounding: false, why: null }
  const update = () => {
    const next = work()
    if (Object.entries(next).some(([key, value]) => state[key] !== value)) state = next
  }
  const voice = wires.sound.voice(spec.id, lines, update)
  return {
    get state() {
      update()
      return state
    },
    driven: (gpio, drive) => {
      if (isBehind) return
      voice.before()
      for (const line of lines) if (line.gpio === gpio) line.drive(drive)
      update()
    },
    links: () => [{ a: 'A', b: 'B', ohms: own }],
    noticed: isBehind
      ? () => {
          const drive = swingOf(wires)
          voice.before()
          lines[0].drive(drive)
          return null
        }
      : undefined,
  }
}

/** The least change of the voltage at its ends that a membrane is heard with. */
const LEAST_SWING = 0.3

// what is between the ends A and B, as if a pin gave it
function swingOf(wires: Wires): { duty: number; frequency: number } {
  const parts = wires.phases().map(({ share, at }) => ({ share, volts: (at('A') ?? 0) - (at('B') ?? 0) }))
  const volts = parts.map((part) => part.volts)
  const [least, most] = [Math.min(...volts), Math.max(...volts)]
  if (most - least < LEAST_SWING) return { duty: most / 3.3, frequency: 0 }
  const high = parts.filter((part) => part.volts > (least + most) / 2)
  return { duty: high.reduce((sum, { share }) => sum + share, 0), frequency: wires.frequency() ?? 0 }
}

/** The registers of an ES8311 that decide how loud it is: mute, and the volume in half decibels from -95.5 on. */
const CODEC = { address: 0x18, mute: 0x31, volume: 0x32, muted: 0x60, least: -95.5, identity: [0x83, 0x11] }
/** What its driver leaves free for the amplifier behind it, in decibels. */
const CODEC_ROOM = 6

/**
 * An I2S amplifier with its loudspeaker. With `chip: es8311` there is a codec before it that is told the volume over I2C (SCL, SDA).
 * With a pin EN it is silent while that is low, and one with supply pins needs them.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @returns the device; its state is a sounder's, with `frequency` always null
 */
export function makeAmplifier(spec: DeviceSpec, wires: Wires): Device {
  const [sck, ws, sd] = [gpioOf(spec.pins.SCK), gpioOf(spec.pins.WS), gpioOf(spec.pins.SD)]
  if (sck === null || ws === null || sd === null)
    return { state: { frequency: null, isSounding: false, why: 'unwired' } }
  const wire = wires.sound.wire({ sck, ws, sd })
  const registers = new Uint8Array(256)
  registers.set(CODEC.identity, 0xfd)
  let gain = spec.settings.chip === 'es8311' ? 0 : 1
  const isOn = () => wires.isPowered() && (!spec.pins.EN || (wires.at('EN') ?? 3.3) > 1.65)
  let state: DeviceState = { frequency: null, isSounding: false, why: null }
  const voice = wires.sound.voice(
    spec.id,
    [
      {
        get isStill() {
          return !wire.isPlaying
        },
        next: (time: number) => (gain > 0 && isOn() ? wire.valueAt(time) * gain : 0),
      },
    ],
    () => undefined,
  )
  return {
    get state() {
      const isSounding = wire.isPlaying && gain > 0 && isOn()
      if (isSounding !== state.isSounding) state = { ...state, isSounding }
      return state
    },
    i2c:
      spec.settings.chip === 'es8311'
        ? registerBus(spec, CODEC.address, {
            read: (register) => registers[register],
            write: (register, value) => {
              registers[register] = value
            },
            written: () => {
              voice.before()
              const [volume, mute] = [registers[CODEC.volume], registers[CODEC.mute]]
              const isSilent = volume === 0 || (mute & CODEC.muted) !== 0
              gain = isSilent ? 0 : Math.min(4, 10 ** ((CODEC.least + volume / 2 + CODEC_ROOM) / 20))
            },
          })
        : undefined,
  }
}
