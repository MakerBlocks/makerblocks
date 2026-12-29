/** Samples in one buffer of the firmware's sampled sound output, and how many buffers it queues (makerblocks_pdm.c). */
const FRAMES = 256
const BUFFERS = 8
/** Buffers a tone keeps queued, so that it stops soon after it is told to. */
const TONE_AHEAD = 3
const TONE_AMPLITUDE = 30000 / 32768
/** Buffers kept after they were played, for whoever still has to draw or send them. */
const KEPT = 64

/**
 * A smooth curve through samples, a few of them late so that the next ones are known.
 * @param sample - gives each of them, 0 where there is none
 * @param place - where to look, in samples
 * @returns the value there
 */
export function curve(sample: (i: number) => number, place: number): number {
  const i = Math.floor(place - 3)
  const x = place - 3 - i
  const [a, b, c, d] = [sample(i - 1), sample(i), sample(i + 1), sample(i + 2)]
  return b + 0.5 * x * (c - a + x * (2 * a - 5 * b + 4 * c - d + x * (3 * (b - c) + d - a)))
}

/** The sampled sound output of the board: takes 16-bit samples and plays them at its own pace. */
export class PdmPort {
  gpio: number | null = null
  /** A second pin that has the same sound. */
  also: number | null = null
  /** How loud its samples come out, 0 to 1. */
  gain = 1
  rate = 16000
  /** The pitch of the tone it makes itself, or null. */
  tone: number | null = null
  volume = 100
  /** The program wants to be told each time a buffer has been played. */
  isAsking = false
  #start = 0
  #next = 0
  #queue: Float32Array[] = []
  #filled = 0
  #phase = 0
  readonly #played = new Map<number, Float32Array>()

  /**
   * Start with nothing queued.
   * @param now - the simulated time
   * @param gpio - the pin the sound comes out of
   * @param rate - samples per second
   */
  start(now: number, gpio: number, rate: number): void {
    this.stop()
    Object.assign(this, { gpio, rate })
    this.#start = now
  }

  /** Drop what is queued and let go of the pin. */
  stop(): void {
    Object.assign(this, { gpio: null, also: null, tone: null })
    this.#next = 0
    this.#queue = []
    this.#filled = 0
    this.#phase = 0
    this.#played.clear()
  }

  /**
   * @param gpio - a pin
   * @returns whether the sound comes out there
   */
  isOn(gpio: number | null): boolean {
    return gpio !== null && (gpio === this.gpio || gpio === this.also)
  }

  /**
   * @param samples - 16-bit samples
   * @param room - how many it holds
   * @returns how many there was room for
   */
  write(samples: Int16Array, room = BUFFERS * FRAMES): number {
    const count = Math.min(samples.length, room - this.queued)
    for (let i = 0; i < count; i++) {
      if (this.#filled % FRAMES === 0) this.#queue.push(new Float32Array(FRAMES))
      this.#queue[this.#queue.length - 1][this.#filled++ % FRAMES] = samples[i] / 32768
    }
    return count
  }

  /**
   * Samples waiting to be played.
   * @returns their number
   */
  get queued(): number {
    return this.#queue.length === 0 ? 0 : this.#queue.length * FRAMES - ((FRAMES - (this.#filled % FRAMES)) % FRAMES)
  }

  /**
   * Whether it has something to play.
   * @returns false when only silence comes out
   */
  get isPlaying(): boolean {
    return this.tone !== null || this.#queue.length > 0
  }

  /**
   * When the buffer after this one begins.
   * @returns the simulated time, Infinity while nothing plays and nobody asks
   */
  due(): number {
    if (this.gpio === null || !(this.isAsking || this.isPlaying)) return Infinity
    return this.#start + (this.#next * FRAMES * 1000) / this.rate
  }

  /**
   * Play what is due.
   * @param now - the simulated time
   * @returns whether a buffer went out
   */
  advance(now: number): boolean {
    if (this.gpio === null) return false
    const length = (FRAMES * 1000) / this.rate
    if (this.due() === Infinity) {
      // silence: no buffers to keep, the pace goes on
      this.#next = Math.max(this.#next, Math.ceil((now - this.#start) / length))
      return false
    }
    let isSent = false
    while (this.due() <= now) {
      if (this.tone !== null) while (this.queued < TONE_AHEAD * FRAMES) this.#makeTone(this.tone)
      const buffer = this.#queue.shift()
      if (this.#queue.length === 0) this.#filled = 0
      if (buffer) this.#played.set(this.#next, buffer)
      this.#played.delete(this.#next - KEPT)
      this.#next++
      isSent = true
    }
    return isSent
  }

  #makeTone(frequency: number): void {
    const samples = new Int16Array(FRAMES)
    const loud = (TONE_AMPLITUDE * 32767 * this.volume) / 100
    for (let i = 0; i < FRAMES; i++) {
      samples[i] = Math.sin(this.#phase * 2 * Math.PI) * loud
      this.#phase = (this.#phase + frequency / this.rate) % 1
    }
    this.write(samples)
  }

  /**
   * @param time - a simulated time that has passed
   * @returns the sound then, -1 to 1
   */
  valueAt(time: number): number {
    return this.gain * curve((i) => this.#sample(i), ((time - this.#start) * this.rate) / 1000)
  }

  #sample(i: number): number {
    const buffer = this.#played.get(Math.floor(i / FRAMES))
    return buffer ? buffer[((i % FRAMES) + FRAMES) % FRAMES] : 0
  }
}
