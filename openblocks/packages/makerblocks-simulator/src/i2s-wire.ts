import { curve } from './pdm-port'

/** The pins of an I2S connection. */
export interface I2sPins {
  sck: number
  ws: number
  sd: number
}

/** Seconds of sound kept, beside what the program can write ahead. */
const KEPT = 1

/** The samples a program sends to an amplifier on three I2S wires, at the pace the pretend controller sends them. */
export class I2sWire {
  readonly #now: () => number
  #start = 0
  #rate = 0
  #samples = new Float32Array(1)
  /** The first and the first missing sample. */
  #from = 0
  #end = 0

  /** @param now - the simulated time */
  constructor(now: () => number) {
    this.#now = now
  }

  /**
   * Start with nothing to play.
   * @param rate - samples a second
   * @param ahead - how many samples the program can write ahead of their time
   */
  open(rate: number, ahead: number): void {
    this.#start = this.#now()
    this.#rate = rate
    this.#samples = new Float32Array(Math.ceil(rate * KEPT) + ahead)
    this.#from = this.#end = 0
  }

  /** Silent at once: what is left is dropped. */
  close(): void {
    this.#end = Math.min(this.#end, Math.floor(((this.#now() - this.#start) * this.#rate) / 1000))
  }

  /**
   * @param first - which sample of the connection the first of these is
   * @param samples - from -1 to 1
   */
  write(first: number, samples: number[]): void {
    const size = this.#samples.length
    // between two sounds there is silence
    if (first - this.#end >= size) this.#from = this.#end = first
    while (this.#end < first) this.#samples[this.#end++ % size] = 0
    for (const sample of samples) this.#samples[this.#end++ % size] = sample
    this.#from = Math.max(this.#from, this.#end - size)
  }

  /**
   * When the last sample is over.
   * @returns the simulated time
   */
  get over(): number {
    return this.#rate > 0 ? this.#start + (this.#end * 1000) / this.#rate : 0
  }

  get isPlaying(): boolean {
    return this.over > this.#now()
  }

  /**
   * @param time - a simulated time that has passed
   * @returns the sound then, -1 to 1
   */
  valueAt(time: number): number {
    if (this.#rate === 0) return 0
    return curve((i) => this.#at(i), ((time - this.#start) * this.#rate) / 1000)
  }

  #at(i: number): number {
    return i >= this.#from && i < this.#end ? this.#samples[i % this.#samples.length] : 0
  }
}
