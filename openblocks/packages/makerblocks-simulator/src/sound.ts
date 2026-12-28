import type { Device, Wires } from './devices'
import { PdmPort } from './pdm-port'
import type { DeviceSpec, DeviceState, Reach } from './types'

/** Samples a second of the pieces the page gets; it converts them to what its sound card wants. */
export const SOUND_RATE = 48000
/** The event that calls the program's sound callback (python/machine.py). */
export const SOUND_EVENT = 1900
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

/** One end of a buzzer or loudspeaker on a pin: a pulse train that swells and fades, or a level. */
class Line {
  readonly gpio: number
  readonly sign: number
  duty = 0
  frequency = 0
  #isOn = false
  #strength = 0
  #phase = 0
  #level = 0
  #shown = 0

  constructor(gpio: number, sign: number) {
    this.gpio = gpio
    this.sign = sign
  }

  drive(drive: { duty: number; frequency: number } | null): void {
    const { duty, frequency } = drive ?? { duty: 0, frequency: 0 }
    this.#isOn = frequency > 0 && frequency < HIGHEST && duty > 0 && duty < 1
    if (this.#isOn) Object.assign(this, { duty, frequency })
    else this.#level = duty
  }

  get tone(): number | null {
    return this.#isOn ? this.frequency : null
  }

  get isStill(): boolean {
    return !this.#isOn && this.#strength === 0 && Math.abs(this.#level - this.#shown) < 1e-4
  }

  next(): number {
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
  readonly #lines: Line[]
  readonly #port: PdmPort
  #samples = new Float32Array(SOUND_RATE / 10)
  #count = 0
  /** The simulated time of sample 0, null while there is silence. */
  #since: number | null = null
  #quiet = 0
  #before = 0
  #value = 0

  constructor(id: string, lines: Line[], port: PdmPort) {
    this.#id = id
    this.#lines = lines
    this.#port = port
  }

  get #isStill(): boolean {
    return this.#lines.every((line) => line.isStill && !(line.gpio === this.#port.gpio && this.#port.isPlaying))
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
      let sum = 0
      for (const line of this.#lines) {
        const time = this.#since + (this.#count * 1000) / SOUND_RATE
        sum += line.sign * (line.gpio === this.#port.gpio ? this.#port.valueAt(time) / 2 : line.next())
      }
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
  #lastPiece = 0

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
   * @param lines - its ends on pins
   * @param onChange - called when the sampled output starts or stops at one of them
   * @returns `before()` to call before a pin changes
   */
  voice(id: string, lines: Line[], onChange: () => void): { before: () => void } {
    const voice = new Voice(id, lines, this.port)
    this.#voices.push(voice)
    this.#watchers.push(onChange)
    return {
      before: () => {
        this.#renderAll()
      },
    }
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
    const wasBusy = port.isPlaying
    if (!port.advance(this.#clock.now())) return
    if (port.isAsking) this.#tell()
    if (wasBusy !== port.isPlaying) this.#changed()
  }

  /**
   * When the sound needs a turn next, at the latest.
   * @returns the simulated time
   */
  due(): number {
    const isSounding = this.#isHeard && this.#voices.some((voice) => voice.isSounding)
    const piece = isSounding ? this.#lastPiece + PIECE * this.#clock.speed() : Infinity
    return Math.min(this.port.due(), Math.max(piece, this.#clock.now() + 1))
  }

  /**
   * Whether the board still makes a sound when its program is over.
   * @returns true while something is left to play; a lasting tone counts while it can be heard
   */
  isPlaying(): boolean {
    return this.port.queued > 0 || (this.#isHeard && this.#voices.some((voice) => voice.isSounding))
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

  /** What `python/makerblocks_pdm.py` calls (the Python module `_sound`). */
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
      const samples = Int16Array.from({ length: hex.length >> 2 }, (_, i) => {
        const at = i * 4
        return parseInt(hex.slice(at + 2, at + 4) + hex.slice(at, at + 2), 16)
      })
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
  }
}

const gpioOf = (reach: Reach | undefined): number | null => (reach && 'gpio' in reach ? reach.gpio : null)

/**
 * A passive buzzer or a loudspeaker: it moves with the voltage between its two ends.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @returns the device; its state has `frequency` (null for a sampled sound), `isSounding`, and when a sound cannot come
 * as it should `why`: `unwired` one end is on nothing, `current` the pin gives more than it can
 */
export function makeSounder(spec: DeviceSpec, wires: Wires): Device {
  const ends = [spec.pins.A ?? null, spec.pins.B ?? null]
  const isWired = ends.every((end) => end !== null)
  const lines = isWired
    ? ends.flatMap((end, i) => {
        const gpio = gpioOf(end)
        return gpio === null ? [] : [new Line(gpio, i === 0 ? 1 : -1)]
      })
    : []
  const own = typeof spec.settings.ohms === 'number' ? spec.settings.ohms : 1000
  const inLine = ends.reduce((sum, end) => sum + (end?.ohms ?? 0), 0)
  const isTooMuch = lines.length > 0 && 3.3 / (own + inLine + lines.length * PIN_OHMS) > MOST_AMPS
  const work = (): DeviceState => {
    const { port } = wires.sound
    const isSampled = port.isPlaying && lines.some(({ gpio }) => gpio === port.gpio)
    const tone = isSampled ? port.tone : (lines.find((line) => line.tone !== null)?.tone ?? null)
    const isSounding = isSampled || tone !== null
    return { frequency: tone, isSounding, why: isWired ? (isSounding && isTooMuch ? 'current' : null) : 'unwired' }
  }
  const device: Device = {
    state: { frequency: null, isSounding: false, why: isWired ? null : 'unwired' },
    driven: (gpio, drive) => {
      voice.before()
      for (const line of lines) if (line.gpio === gpio) line.drive(drive)
      update()
    },
  }
  const update = () => {
    const next = work()
    if (Object.entries(next).some(([key, value]) => device.state[key] !== value))
      Object.assign(device, { state: next })
  }
  const voice = wires.sound.voice(spec.id, lines, update)
  return device
}
