import { posesOf, type Assembly, type ModuleOf } from './assembly'
import { pointOn, robotOf } from './robot'
import { tilesOf, type Laid } from './route'
import { BLOCK, cellsOf, riseOf, TILES } from './tiles'
import { add, dot, NO_TURN, scale, seenFrom, type Pose, type Vector } from './vectors'

/** How a robot does on a route of tiles; times in milliseconds. */
export interface RaceState {
  /** Since it began to move, up to the finish; 0 before. */
  time: number
  isFinished: boolean
  /** The times of the laps of a round course. */
  laps: number[]
  /** How often it left the line, null on a course without one. */
  left: number | null
}

/** Farther than this from where it stood, in millimetres, a robot has started. */
const STARTED = 5
/** A lap goes over at least so many other tiles. */
const ROUND = 3
/** Nearer than this share of what makes it off the line, a robot is back on it. */
const BACK = 0.7
/** A wheel or a sensor may be so much lower than the tile it is on, in millimetres. */
const SUNK = 15

interface Course extends Laid {
  hasLine: boolean
}
/** A place on a tile, from its middle; `isBelow` on the floor under a bridge. */
interface On {
  tile: Course
  x: number
  z: number
  isBelow: boolean
}

/** Watches a robot on its tiles: how long it takes, and whether it stays on the line. */
export class Race {
  readonly #tiles: Course[]
  readonly #root: string
  readonly #reach: number
  readonly #pointAt: (now: Pose) => Vector
  readonly #first: Vector
  readonly #ahead: Vector
  readonly #home: Course | undefined
  readonly #hasFinish: boolean
  #since: number | null = null
  #end: number | null = null
  #lapSince = 0
  #seen = new Set<string>()
  readonly #laps: number[] = []
  #left: number | null
  #isOff = false

  /**
   * @param assembly - what there is at the start
   * @param moduleOf - what each item is
   * @returns the watch, null without a robot or tiles
   */
  static of(assembly: Assembly, moduleOf: ModuleOf): Race | null {
    const tiles = tilesOf(assembly)
    const robot = tiles.length > 0 ? robotOf(assembly, moduleOf) : null
    const pose = robot && posesOf(assembly, moduleOf).get(robot.root)
    if (!robot || !pose) return null
    const bare = new Set(assembly.items.filter(({ look }) => look === 'bare').map(({ id }) => id))
    const course = tiles.map((tile) => ({ ...tile, hasLine: !bare.has(tile.id) && TILES[tile.kind].ends.length > 0 }))
    return new Race(course, robot, pointOn(robot, pose))
  }

  private constructor(
    tiles: Course[],
    { root, reach, point, ahead }: { root: string; reach: number; point: Vector; ahead: Vector },
    pointAt: (now: Pose) => Vector,
  ) {
    this.#tiles = tiles
    this.#root = root
    this.#reach = reach
    this.#pointAt = pointAt
    this.#first = point
    this.#ahead = ahead
    this.#home = this.#tileAt(point)?.tile
    this.#hasFinish = tiles.some(({ kind }) => kind === 'tile-finish')
    this.#left = tiles.some(({ hasLine }) => hasLine) ? 0 : null
  }

  // The highest tile under a point.
  #tileAt(point: Vector): On | null {
    let best: On | null = null
    let highest = -Infinity
    for (const tile of this.#tiles) {
      const [x, y, z] = seenFrom(tile.pose, { at: point, turn: NO_TURN }).at
      if (Math.max(Math.abs(x), Math.abs(z)) > tile.side / 2) continue
      const { below, high = [] } = TILES[tile.kind]
      const rise = high.length > 0 ? riseOf(tile.side / cellsOf(tile.kind)) : 0
      // a ramp is as high as its line there, and under a bridge there is a floor
      const top = below ? rise : rise * (0.5 - z / tile.side)
      const height = [top, 0].find((one) => one <= y + SUNK)
      if (height === undefined || tile.pose.at[1] + height <= highest) continue
      highest = tile.pose.at[1] + height
      best = { tile, x, z, isBelow: below !== undefined && height === 0 }
    }
    return best
  }

  #isAway(on: On | null): boolean {
    if (!on) return true
    const { tile, x, z, isBelow } = on
    if (!tile.hasLine) return false
    const { away, below = away } = TILES[tile.kind]
    return (isBelow ? below : away)(x, z, tile.side / 2) > this.#reach * (this.#isOff ? BACK : 1)
  }

  /**
   * Look where the robot is.
   * @param time - the simulated time in milliseconds
   * @param poseOf - where an item is
   */
  look(time: number, poseOf: (item: string) => Pose | null): void {
    const pose = this.#end === null ? poseOf(this.#root) : null
    if (!pose) return
    const at = this.#pointAt(pose)
    const line = add(at, scale(this.#first, -1))
    if (this.#since === null) {
      if (Math.hypot(line[0], line[2]) < STARTED) return
      this.#since = time
      this.#lapSince = time
    }
    const on = this.#tileAt(at)
    if (this.#left !== null) {
      const isOff = this.#isAway(on)
      if (isOff && !this.#isOff) this.#left++
      this.#isOff = isOff
    }
    if (!on) return
    const { tile } = on
    if (tile.kind === 'tile-finish' && Math.max(Math.abs(on.x), Math.abs(on.z)) < (tile.side / 2) * BLOCK) {
      this.#end = time
      return
    }
    if (this.#hasFinish || !this.#home) return
    if (tile !== this.#home) this.#seen.add(tile.id)
    else if (this.#seen.size >= ROUND && dot(line, this.#ahead) >= 0) {
      this.#laps.push(time - this.#lapSince)
      this.#lapSince = time
      this.#seen = new Set()
    }
  }

  /**
   * How it does.
   * @param time - the simulated time in milliseconds
   * @returns the times and how often it left the line
   */
  state(time: number): RaceState {
    return {
      time: this.#since === null ? 0 : (this.#end ?? time) - this.#since,
      isFinished: this.#end !== null,
      laps: [...this.#laps],
      left: this.#left,
    }
  }
}
