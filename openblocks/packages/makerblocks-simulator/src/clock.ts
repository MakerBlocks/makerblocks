/** The simulated time: runs with the real one, faster, slower or not at all. */
export class Clock {
  #at = 0
  #since: number
  #speed: number
  #paused = false
  /** It goes on by `goTo` only. */
  #isDriven = false
  /** The simulated time it does not pass: what else runs by it is not further yet. */
  #limit = Infinity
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
   * Whether waits take no time.
   * @returns true at an endless speed, unless it stands still
   */
  get isEndless(): boolean {
    return !this.#paused && !Number.isFinite(this.#speed)
  }

  /**
   * The simulated time.
   * @returns milliseconds since the program started
   */
  now(): number {
    if (this.#paused || this.#isDriven) return this.#at
    const rate = Number.isFinite(this.#speed) ? this.#speed : 1
    const time = this.#at + (this.#real() - this.#since) * rate
    if (time <= this.#limit) return time
    this.#at = Math.max(this.#at, this.#limit)
    this.#since = this.#real()
    return this.#at
  }

  /**
   * Hold it back.
   * @param limit - the simulated time it stops at; Infinity for none. It never goes back.
   */
  holdAt(limit: number): void {
    this.now() // what it reached under the old one counts
    this.#limit = limit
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
    this.#at = Math.max(this.#at, Math.min(time, this.#limit))
    this.#since = this.#real()
  }

  /**
   * Let it go on by `goTo` only, or by itself again from where it is.
   * @param isDriven - which of the two
   */
  drive(isDriven: boolean): void {
    this.#at = this.now()
    this.#since = this.#real()
    this.#isDriven = isDriven
  }

  /**
   * Put it forward while it is driven.
   * @param time - the simulated time to go to; not further than it is held back at
   */
  goTo(time: number): void {
    const to = Math.min(time, this.#limit)
    if (to <= this.#at) return
    if (Number.isFinite(this.#speed)) this.#since += (to - this.#at) / this.#speed
    this.#at = to
  }

  /**
   * How far it is ahead of the real time while it is driven; what it is late does not count later on.
   * @returns real milliseconds
   */
  ahead(): number {
    const real = this.#real()
    this.#since = Math.max(this.#since, real)
    return Number.isFinite(this.#speed) ? this.#since - real : 0
  }

  /** Start again at 0, at the same speed. */
  restart(): void {
    this.#at = 0
    this.#isDriven = false
    this.#limit = Infinity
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
