import type { DeviceState } from './types'

/** What is over when the hand leaves it. */
const MOMENTARY = ['pressed', 'touch', 'gesture', 'keys', 'stick']
/** What a program tells apart by its edges, which it wants some way from each other. */
const SWITCHED = ['pressed', 'keys']
/** Simulated milliseconds between two edges, and from the program's first look to the first of them. */
const APART = 120
const AFTER_LOOK = 100
/**
 * Simulated milliseconds of the program: how long a touch is still one of the start, and how long the program has to
 * look. On a slow computer, whose time goes on while it works, it may look late.
 */
const KEPT = 3000
const LONGEST = 10000

interface Touch {
  device: string
  change: DeviceState
  /** Real milliseconds. */
  at: number
}

/**
 * What a person does with the buttons and the screen while a program starts. The simulator takes a second to load, and a
 * press in that time would be over before the program looks: it is kept until then, and given on at the pace it was made.
 */
export class EarlyTouches {
  readonly #waiting = new Map<string, Touch[]>()
  readonly #next = new Map<string, { due: number; made: number | null }>()

  /**
   * Keep a change for later, if it is one to keep.
   * @param device - what the person touched
   * @param change - what they did with it
   * @param now - the simulated time since the program began, null before
   * @param isHeeded - whether the program already takes notice of it
   * @returns false when it is to be passed on at once
   */
  keep(device: string, change: DeviceState, now: number | null, isHeeded: boolean): boolean {
    if (!MOMENTARY.some((key) => key in change)) return false
    const waiting = this.#waiting.get(device)
    if (now !== null && (isHeeded || now >= KEPT) && !waiting) return false
    this.#waiting.set(device, [...(waiting ?? []), { device, change, at: performance.now() }])
    return true
  }

  /** @returns whether nothing waits */
  get isEmpty(): boolean {
    return this.#waiting.size === 0
  }

  /**
   * What is to be passed on now.
   * @param now - the simulated time since the program began
   * @param isHeeded - tells whether the program takes notice of a device
   * @returns the changes, in their order
   */
  due(now: number, isHeeded: (device: string) => boolean): Touch[] {
    const found: Touch[] = []
    for (const [device, waiting] of this.#waiting) {
      if (!this.#next.has(device)) {
        if (!isHeeded(device) && now < LONGEST) continue
        this.#next.set(device, { due: now + AFTER_LOOK, made: null })
      }
      const next = this.#next.get(device)
      while (next && waiting.length > 0) {
        const [touch] = waiting
        const isSwitched = SWITCHED.some((key) => key in touch.change)
        const apart = next.made === null ? 0 : Math.max(touch.at - next.made, isSwitched ? APART : 0)
        if (now < next.due + apart) break
        found.push(touch)
        waiting.shift()
        Object.assign(next, { due: now, made: touch.at })
      }
      if (waiting.length === 0) {
        this.#waiting.delete(device)
        this.#next.delete(device)
      }
    }
    return found
  }
}
