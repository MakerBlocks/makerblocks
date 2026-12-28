/** The simulated time: runs with the real one, faster, slower or not at all. */
export class Clock {
  #at = 0
  #since: number
  #speed: number
  #paused = false
  readonly #real: () => number

  /**
   * @param speed - simulated milliseconds per real one; Infinity skips every wait
   * @param real - the real time in milliseconds
   */
  constructor(speed = 1, real: () => number = () => performance.now()) {
    this.#real = real
    this.#speed = speed
    this.#since = real()
  }

  get paused(): boolean {
    return this.#paused
  }

  get speed(): number {
    return this.#speed
  }

  /**
   * The simulated time.
   * @returns milliseconds since the program started
   */
  now(): number {
    if (this.#paused) return this.#at
    const rate = Number.isFinite(this.#speed) ? this.#speed : 1
    return this.#at + (this.#real() - this.#since) * rate
  }

  /**
   * How long the real clock takes to a simulated time.
   * @param time - the simulated time
   * @returns real milliseconds, at least 0; Infinity while paused
   */
  realUntil(time: number): number {
    if (this.#paused) return Infinity
    return Number.isFinite(this.#speed) ? Math.max(0, (time - this.now()) / this.#speed) : 0
  }

  /**
   * Waits are skipped at an endless speed: the clock goes to their end.
   * @param time - the simulated time to go to
   */
  skipTo(time: number): void {
    if (this.#paused || Number.isFinite(this.#speed) || time <= this.now()) return
    this.#at = time
    this.#since = this.#real()
  }

  /** Start again at 0, at the same speed. */
  restart(): void {
    this.#at = 0
    this.#since = this.#real()
  }

  /**
   * @param change - a new speed, or whether the clock stands still
   * @param change.speed - simulated milliseconds per real one
   * @param change.paused - whether it stands still
   */
  set(change: { speed?: number; paused?: boolean }): void {
    this.#at = this.now()
    this.#since = this.#real()
    if (change.speed !== undefined) this.#speed = change.speed
    if (change.paused !== undefined) this.#paused = change.paused
  }
}
