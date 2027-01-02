import { gpioOf, registerBus } from './chip'
import type { Device, Wires } from './devices'
import type { I2sPins } from './i2s-wire'
import type { DeviceSpec, DeviceState } from './types'

/** Where a microphone's sound comes from. `live` is what the page sends from the computer's own microphone. */
export const SOUND_SOURCES = ['tone', 'quiet', 'file', 'live'] as const
export type SoundSource = (typeof SOUND_SOURCES)[number]

/** 1 is the loudest an INMP441 takes, 120 dB. A sound of the page that goes from -1 to 1 becomes about 97 dB. */
const PAGE_SOUND = 0.07
/** The test tone: its pitch, the time it swells and fades in, and its quietest and loudest in dB below 1. */
const TONE = { frequency: 440, every: 3000, quiet: -76, loud: -36 }
/** A clap: as loud as one a hand's breadth away, gone in a few hundredths of a second. */
const CLAP = { loud: 0.5, fall: 15, over: 200 }
/** Milliseconds a live sound waits, so that a late piece leaves no hole; and how much of it is kept. */
const LIVE_DELAY = 40
const LIVE_KEPT = 1000
/** How often the level is worked out, in simulated milliseconds, and over how long. */
const LEVEL_EVERY = 50

/**
 * Chance values that are the same on every run.
 * @param i - which one
 * @returns -1 to 1
 */
const noise = (i: number): number => {
  const x = Math.sin(i * 12.9898) * 43758.5453
  return (x - Math.floor(x)) * 2 - 1
}

interface Piece {
  t: number
  rate: number
  samples: Float32Array
}

const isPiece = (samples: unknown, rate: unknown): boolean =>
  samples instanceof Float32Array && samples.length > 0 && typeof rate === 'number' && rate > 0

/** What there is to hear at a microphone, at any simulated time up to now. */
export class Surroundings {
  source: SoundSource = 'tone'
  /** The name of the sound file. */
  file: string | null = null
  #file: Piece | null = null
  #live: Piece[] = []
  #clapped = -Infinity

  /**
   * @param change - `source` with, for a file, its `file` name, `samples` and `rate`; `clap`; or `live`, the next
   * samples of the computer's microphone, with their `rate`
   * @param now - the simulated time
   */
  set(change: DeviceState, now: number): void {
    const { source, samples, rate, clap, live, file } = change
    if (SOUND_SOURCES.includes(source as SoundSource)) {
      this.source = source as SoundSource
      this.file = typeof file === 'string' ? file : null
      this.#file = isPiece(samples, rate) ? { t: 0, samples: samples as Float32Array, rate: rate as number } : null
      this.#live = []
    }
    if (clap === true) this.#clapped = now
    if (isPiece(live, rate)) this.#add({ t: 0, samples: live as Float32Array, rate: rate as number }, now)
  }

  #add(piece: Piece, now: number): void {
    const last = this.#live.at(-1)
    const end = last ? last.t + (last.samples.length * 1000) / last.rate : -Infinity
    const isJoined = end > now && end < now + LIVE_DELAY * 4
    this.#live = this.#live.filter(({ t }) => t > now - LIVE_KEPT)
    this.#live.push({ ...piece, t: isJoined ? end : now + LIVE_DELAY })
  }

  /**
   * @param t - a simulated time
   * @returns the sound pressure then, from -1 to 1
   */
  at(t: number): number {
    let value = noise(Math.floor(t * 48)) * 2e-5
    const since = t - this.#clapped
    if (since >= 0 && since < CLAP.over) value += CLAP.loud * Math.exp(-since / CLAP.fall) * noise(Math.floor(t * 16))
    if (this.source === 'tone') {
      const swell = (1 - Math.cos((2 * Math.PI * t) / TONE.every)) / 2
      const strength = 10 ** ((TONE.quiet + (TONE.loud - TONE.quiet) * swell) / 20)
      value += strength * Math.sin((2 * Math.PI * TONE.frequency * t) / 1000)
    } else if (this.source === 'file' && this.#file) {
      const { samples, rate } = this.#file
      value += samples[Math.floor((Math.max(0, t) * rate) / 1000) % samples.length] * PAGE_SOUND
    } else if (this.source === 'live') {
      const piece = this.#live.filter((one) => one.t <= t).at(-1)
      if (piece) value += (piece.samples[Math.floor(((t - piece.t) * piece.rate) / 1000)] ?? 0) * PAGE_SOUND
    }
    return Math.min(1, Math.max(-1, value))
  }

  /**
   * How loud it was just before a time, on the scale of the microphone's blocks.
   * @param t - a simulated time
   * @returns 0 for a quiet room to 100
   */
  level(t: number): number {
    let sum = 0
    for (let i = 0; i < 200; i++) sum += Math.abs(this.at(t - i / 10))
    return Math.round(Math.min(100, Math.max(0, ((20 * Math.log10(sum / 200 / 0.637) + 86) * 5) / 3)))
  }
}

/** Why a microphone sends the program nothing. `channel`: its L/R pin is not at ground. */
type DeafReason = 'power' | 'unwired' | 'channel' | 'pins' | 'idle' | null

/** The state both kinds share: what they hear, and how loud it is now. */
class Hearing {
  readonly around = new Surroundings()
  readonly #wires: Wires
  #state: DeviceState
  #at = 0

  constructor(wires: Wires, state: DeviceState) {
    this.#wires = wires
    this.#state = { source: this.around.source, file: null, level: 0, ...state }
  }

  get state(): DeviceState {
    const now = this.#wires.now()
    if (now - this.#at >= LEVEL_EVERY) {
      this.#at = now
      const level = this.around.level(now)
      if (level !== this.#state.level) this.show({ level })
    }
    return this.#state
  }

  show(change: DeviceState): void {
    this.#state = { ...this.#state, ...change }
  }

  set(change: DeviceState): void {
    this.around.set(change, this.#wires.now())
    if ('source' in change) this.show({ source: this.around.source, file: this.around.file })
  }
}

/** The microphones on I2S wires, and the pretend I2S controllers the program reads them with. */
export class Ears {
  readonly #now: () => number
  readonly #microphones: { opened(pins: I2sPins): boolean; slots(): number[]; at(t: number): number }[] = []

  /** @param now - the simulated time */
  constructor(now: () => number) {
    this.#now = now
  }

  /**
   * An I2S microphone: on one channel, or on `both`, as behind a codec. `gain` is how much louder its signal comes than an INMP441's.
   * A codec that is only for microphones, `chip: es7210`, has registers of its own (SCL, SDA), which change nothing here.
   * @param spec - its settings and connections
   * @param wires - the pins
   * @returns the device; its state has `source`, `file`, `level` (0 to 100) and `why` it sends nothing, null when it does
   */
  microphone(spec: DeviceSpec, wires: Wires): Device {
    const own = { sck: gpioOf(spec.pins.SCK), ws: gpioOf(spec.pins.WS), sd: gpioOf(spec.pins.SD) }
    const select = (): number | null => wires.at('LR')
    const isWired = Object.values(own).every((gpio) => gpio !== null)
    // nothing on L/R: which channel it is in is chance
    const slot = () => (select() === null ? null : Number(select()) > 1.65 ? 1 : 0)
    const isBoth = spec.settings.both === true
    const gain = 'gain' in spec.settings ? Number(spec.settings.gain) : 1
    const wrong = (): DeafReason => {
      if (!wires.isPowered()) return 'power'
      if (!isWired) return 'unwired'
      return isBoth || slot() === 0 ? null : 'channel'
    }
    const hearing = new Hearing(wires, { why: wrong() ?? 'idle' })
    this.#microphones.push({
      at: (t) => Math.min(1, Math.max(-1, hearing.around.at(t) * gain)),
      slots: () => {
        if (!wires.isPowered()) return []
        if (isBoth) return [0, 1]
        const one = slot()
        return one === null ? [] : [one]
      },
      opened: (pins) => {
        const isMine = pins.sck === own.sck && pins.ws === own.ws && pins.sd === own.sd
        const why = wrong() ?? (isMine ? null : 'pins')
        if (hearing.state.why !== why) hearing.show({ why })
        return isMine
      },
    })
    const registers = new Uint8Array(256)
    registers.set([0x72, 0x10], 0xfd)
    return {
      get state() {
        return hearing.state
      },
      set: (change) => {
        hearing.set(change)
      },
      i2c:
        spec.settings.chip === 'es7210'
          ? registerBus(spec, 0x40, {
              read: (register) => registers[register],
              write: (register, value) => {
                registers[register] = value
              },
            })
          : undefined,
    }
  }

  /** What `python/machine.py` calls for I2S (the Python module `_mic`). */
  readonly python = {
    now: (): number => this.#now(),
    /**
     * The samples of an I2S input.
     * @param sck - the pin of its clock
     * @param ws - the pin that selects the channel
     * @param sd - the data pin
     * @param from - the simulated time of the first one
     * @param rate - samples a second
     * @param count - how many, of each channel
     * @param bits - 16 or 32
     * @param channels - 1 for the left one, 2 for both
     * @returns their bytes in hexadecimal; silence where no microphone is on these pins
     */
    read: (
      sck: number,
      ws: number,
      sd: number,
      from: number,
      rate: number,
      count: number,
      bits: number,
      channels: number,
    ): string => {
      const mine = this.#microphones.filter((microphone) => microphone.opened({ sck, ws, sd }))
      const words = new Uint32Array(count * channels)
      for (const microphone of mine) {
        const slots = microphone.slots().filter((slot) => slot < channels)
        if (slots.length === 0) continue
        for (let i = 0; i < count; i++) {
          // 24 bits at the top of the slot's 32
          const word = Math.round(microphone.at(from + (i * 1000) / rate) * 0x7fffff) << 8
          for (const slot of slots) words[i * channels + slot] = word
        }
      }
      let hex = ''
      for (const word of words) {
        for (let byte = bits === 16 ? 2 : 0; byte < 4; byte++) {
          hex += ((word >>> (byte * 8)) & 255).toString(16).padStart(2, '0')
        }
      }
      return hex
    },
  }
}

/** The sound sensor's amplifier, in volts for a sound of 1, and what its screw is set to: about 80 dB. */
const GAIN = 30
const THRESHOLD = 0.01
/** How long D0 stays switched after a loud moment, in milliseconds. */
const HELD = 10

/** The MAX9814, from its data sheet: volts; gains in dB by what its GAIN pin is at, the release by its A/R pin. */
const LEVELLED = { rest: 1.23, top: 2.45, most: 1, range: 20, hold: 30, attack: 1.1 }
/** What an electret microphone gives for a sound of 1 (20 pascals), in volts. */
const ELECTRET = 0.126
/** How far back the chip's own control is worked out when nobody has read it for a while, in milliseconds. */
const CAUGHT_UP = 2000

/**
 * The output of a MAX9814 amplifier: a sound that would swing it by more than 2 volts turns it down at once, and it slowly turns up again.
 * @param around - what there is to hear
 * @param wires - its pins
 * @returns the voltage at a simulated time, which only goes on
 */
function levelled(around: Surroundings, wires: Wires): (now: number) => number {
  let less = 0 // dB it has turned itself down by
  let at: number | null = null
  let held = 0
  // a pin with three states: open, at ground or at the supply
  const choice = (pin: string, open: number, low: number, high: number): number => {
    const volts = wires.at(pin)
    return volts === null ? open : volts > (wires.at('V+') ?? 0) / 2 ? high : low
  }
  return (now) => {
    const gain = ELECTRET * 10 ** (choice('GAIN', 60, 50, 40) / 20)
    const release = LEVELLED.attack * choice('AR', 4000, 500, 2000)
    const from = now - CAUGHT_UP
    if (at === null || at < from) {
      if (at !== null) less = Math.max(0, less - ((from - at) * LEVELLED.range) / release)
      at = from
    }
    for (; at + 1 <= now; at++) {
      let peak = 0
      for (let i = 0; i < 4; i++) peak = Math.max(peak, Math.abs(around.at(at + i / 4)))
      const wanted = Math.min(LEVELLED.range, 20 * Math.log10((peak * gain) / LEVELLED.most))
      if (wanted >= less) {
        less = Math.max(0, wanted)
        held = at + LEVELLED.hold
      } else if (at > held) less = Math.max(0, less - LEVELLED.range / release)
    }
    const swing = around.at(now) * gain * 10 ** (-less / 20)
    return Math.min(LEVELLED.top, Math.max(0, LEVELLED.rest + swing))
  }
}

/**
 * A microphone with an analog output AO. A KY-037 or KY-038 sound sensor gives the microphone's signal around half the supply, and has
 * DO, which is low until a sound is louder than the screw's level. With `chip: max9814` it is that amplifier, which levels the sound.
 * @param spec - its settings and connections
 * @param wires - the pins
 * @returns the device; its state has `source`, `file` and `level` as an I2S microphone's
 */
export function makeSoundSensor(spec: DeviceSpec, wires: Wires): Device {
  const hearing = new Hearing(wires, { why: null })
  const amplifier = spec.settings.chip === 'max9814' ? levelled(hearing.around, wires) : null
  return {
    get state() {
      const why = wires.isPowered() ? null : 'power'
      if (hearing.state.why !== why) hearing.show({ why })
      return hearing.state
    },
    set: (change) => {
      hearing.set(change)
    },
    volts: (pin) => {
      const supply = wires.isPowered() ? wires.at('V+') : null
      if (supply === null) return null
      const now = wires.now()
      if (pin === 'AO') {
        return amplifier?.(now) ?? Math.min(supply, Math.max(0, supply / 2 + hearing.around.at(now) * GAIN))
      }
      if (pin !== 'DO') return null
      for (let t = now; t > now - HELD; t -= 0.25) if (Math.abs(hearing.around.at(t)) > THRESHOLD) return supply
      return 0
    },
  }
}

/** Of the micro:bit's microphone: the quietest and the loudest of its scale from 0 to 255, in dB, and what is loud and quiet at first. */
const SCALE = { from: 35, to: 100, high: 85, low: 65 }
/** How often it looks how loud it is, over how long, in simulated milliseconds, and for how long back. */
const LOOKS = { every: 50, over: 10, back: 2000 }

/**
 * The microphone of a micro:bit, which its Python modules ask by name how loud it is.
 * @param _spec - its settings
 * @param wires - the clock
 * @returns the device; its state has `source`, `file` and `level` as an I2S microphone's
 */
export function makeLevelMicrophone(_spec: DeviceSpec, wires: Wires): Device {
  const hearing = new Hearing(wires, { why: null })
  let { high, low } = SCALE
  let looked: number | null = null
  let isLoud: boolean | null = null
  let events: string[] = []
  // 1 is 120 dB
  const decibels = (t: number): number => {
    let peak = 0
    for (let i = 0; i < 160; i++) peak = Math.max(peak, Math.abs(hearing.around.at(t - (i * LOOKS.over) / 160)))
    return 120 + 20 * Math.log10(Math.max(1e-6, peak))
  }
  // it listens from the first question on
  const catchUp = () => {
    const now = wires.now()
    looked = Math.max(looked ?? now - LOOKS.every, now - LOOKS.back)
    for (; looked + LOOKS.every <= now; looked += LOOKS.every) {
      const loud = decibels(looked + LOOKS.every)
      if (loud > high && isLoud !== true) isLoud = true
      else if (loud < low && isLoud !== false) isLoud = false
      else continue
      events.push(isLoud ? '1' : '0')
    }
  }
  return {
    get state() {
      if (looked !== null) catchUp()
      return hearing.state
    },
    set: (change) => {
      if (looked !== null) catchUp()
      hearing.set(change)
    },
    answers: {
      'sound-level': () => {
        const share = (decibels(wires.now()) - SCALE.from) / (SCALE.to - SCALE.from)
        return Math.round(Math.min(1, Math.max(0, share)) * 255)
      },
      'sound-events': () => {
        catchUp()
        const made = events.join(' ')
        events = []
        return made
      },
      'sound-threshold': (kind, value) => {
        const at = SCALE.from + (Math.min(255, Math.max(0, Number(value))) / 255) * (SCALE.to - SCALE.from)
        // the one pushes the other away
        if (kind === 1) [high, low] = [at, Math.min(low, at - 1)]
        else [low, high] = [at, Math.max(high, at + 1)]
        return null
      },
    },
  }
}
