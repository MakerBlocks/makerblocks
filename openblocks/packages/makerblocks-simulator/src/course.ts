import { EMPTY_ASSEMBLY, type Assembly, type ModuleOf } from './assembly'
import { putRobot } from './robot'
import { addTile, openEnds, placeAt, tilesOf, tileUse, type TileEnd, type TileStyle } from './route'
import { readShapeUse } from './shapes'
import { FLAT, isTile, TILE_SIZE, TILES, type Side4 } from './tiles'
import { around, NO_TURN, turned, type Vector } from './vectors'

/** The courses, in the order they are offered: three ready-made ones, and those that are new each time. */
export const COURSES = ['ring', 'eight', 'challenge', 'easy', 'medium', 'hard', 'maze'] as const
export type CourseName = (typeof COURSES)[number]

/** One more tile, and where the route goes on from it: straight on when it does not say. */
type Step = string | readonly [kind: string, exit: Side4]

interface Laying {
  assembly: Assembly
  /** The last tile. */
  id: string
  end: TileEnd | undefined
}

/** After the first tile: a bend, a wave, and back. */
const RING: readonly Step[] = [
  'straight', 'curve-left', 'wave', 'curve-left', 'straight', 'straight', 'curve-left', 'wave', 'curve-left',
] // prettier-ignore
/** Over a bridge, back under it, and around to the ramp. */
const EIGHT: readonly Step[] = [
  'ramp', ['bridge', 'back'], 'ramp', 'curve-left', 'curve-left', 'straight', 'curve-left',
  'curve-right', 'straight', 'straight', 'curve-right', 'curve-right',
] // prettier-ignore
const CHALLENGE: readonly Step[] = [
  'straight', 'corner-left', 'gap', 'curve-right', ['branch-left', 'left'], 'zigzag', ['crossing', 'right'], 'wave',
  'colour', ['fork', 'right'], 'straight',
] // prettier-ignore

/** What random courses are made of: the more often it is named, the more often it comes. */
const EASY = [
  'straight',
  'straight',
  'curve-left',
  'curve-right',
  'curve-left',
  'curve-right',
  'wide-left',
  'wide-right',
]
const MEDIUM = [...EASY.slice(1), 'wave', 'wave', 'corner-left', 'corner-right', 'colour', 'zigzag']
const HARD = [
  ...MEDIUM.slice(3), 'gap', 'gap', 'branch-left', 'branch-right', 'branch-left', 'branch-right', 'fork', 'crossing',
  'roundabout', 'corner-left', 'corner-right', 'hill',
] // prettier-ignore
const LEVELS: Partial<Record<CourseName, { kinds: string[]; count: number }>> = {
  easy: { kinds: EASY, count: 7 },
  medium: { kinds: MEDIUM, count: 10 },
  hard: { kinds: HARD, count: 13 },
}
/** A random course is at most so many tiles wide and deep. */
const WIDEST = 7
const MAZE = 5
const TRIES = 300

/** How a course is made. */
export interface CourseOptions {
  /** The side of one tile, in millimetres. */
  cell?: number
  style?: TileStyle
  /** 0 to 1, a new number at each call. */
  random?: () => number
}

const kindOf = (name: string): string => `tile-${name}`

class Layer {
  readonly #cell: number
  readonly #style: TileStyle
  readonly #random: () => number

  constructor({ cell = TILE_SIZE, style = {}, random = Math.random }: CourseOptions) {
    this.#cell = cell
    this.#style = style
    this.#random = random
  }

  #add(assembly: Assembly, name: string, place: Parameters<typeof addTile>[2]): { assembly: Assembly; id: string } {
    return addTile(assembly, tileUse(kindOf(name), this.#cell, this.#style.high ?? FLAT), place, this.#style)
  }

  first(name: string): Laying {
    const { assembly, id } = this.#add(EMPTY_ASSEMBLY, name, { at: [0, 0, 0], turn: NO_TURN })
    // a robot leaves over the back
    return { assembly, id, end: openEnds(assembly, id).find(({ side }) => side === 'back') }
  }

  // One more tile. The other ways of a crossing end soon; a green square says which one is right.
  step({ assembly, end }: Laying, step: Step, isClosed = false): Laying | null {
    const [name, exit] = typeof step === 'string' ? [step, undefined] : step
    const kind = kindOf(name)
    const place = end && placeAt(assembly, end, kind, this.#cell)
    if (!place) return null
    const added = this.#add(assembly, name, place)
    const { id } = added
    let next = added.assembly
    const { canMark, ends } = TILES[kind]
    const open = openEnds(next, id)
    if (isClosed) return { assembly: next, id, end: open.find(({ side }) => side === (exit ?? side)) }
    if (open.length < ends.length - 1) return null
    const ahead = open.find(({ side }) => side === exit) ?? open.at(0)
    if (canMark && (ahead?.side === 'left' || ahead?.side === 'right')) {
      const marker = ahead.side
      next = { ...next, items: next.items.map((item) => (item.id === id ? { ...item, marker } : item)) }
    }
    for (const other of open.filter((one) => one !== ahead)) {
      const side = placeAt(next, other, kindOf('end'), this.#cell)
      if (!side) return null
      next = this.#add(next, 'end', side).assembly
    }
    return { assembly: next, id, end: ahead }
  }

  #pick<Kind>(list: readonly Kind[]): Kind {
    return list[Math.min(list.length - 1, Math.floor(this.#random() * list.length))]
  }

  #isWide(assembly: Assembly): boolean {
    const places = tilesOf(assembly).map(({ pose }) => pose.at)
    return [0, 2].some((i) => {
      const along = places.map((at) => at[i])
      return Math.max(...along) - Math.min(...along) > (WIDEST - 1) * this.#cell + 1
    })
  }

  // From a start to a finish; begun again where the route runs into itself.
  random(kinds: string[], count: number): Assembly {
    const isWalled = (this.#style.high ?? FLAT) > FLAT
    const offered = kinds.filter((name) => name !== 'hill' || !isWalled)
    let longest: Laying | null = null
    for (let i = 0; i < TRIES; i++) {
      let laid = this.first('start')
      for (let n = 0; n < count; n++) {
        let next: Laying | null = null
        for (let tries = 0; tries < 8 && !next; tries++) {
          const name = this.#pick(offered)
          const { ends, canMark } = TILES[kindOf(name)] ?? {}
          const exit =
            canMark || name === 'roundabout' ? this.#pick(ends.filter((side) => side !== 'front')) : undefined
          const steps: Step[] = name === 'hill' ? ['ramp', 'ramp'] : [exit ? [name, exit] : name]
          next = steps.reduce<Laying | null>((at, step) => at && this.step(at, step), laid)
          if (next && this.#isWide(next.assembly)) next = null
        }
        if (!next) break
        laid = next
        const done = this.step(laid, 'finish')
        if (!done) continue
        if (n === count - 1) return done.assembly
        if (done.assembly.items.length > (longest?.assembly.items.length ?? 0)) longest = done
      }
    }
    return longest?.assembly ?? this.first('start').assembly
  }

  // The rooms of a square, each reached in one way. It begins in a corner and ends as far away as it can.
  maze(): Assembly {
    const SIDES: Record<Side4, [number, number]> = { back: [0, 1], front: [0, -1], left: [-1, 0], right: [1, 0] }
    const opposite: Record<Side4, Side4> = { back: 'front', front: 'back', left: 'right', right: 'left' }
    const rooms = new Map([['0 0', { x: 0, z: 0, open: [] as Side4[], far: 0 }]])
    const way = ['0 0']
    while (way.length > 0) {
      const room = rooms.get(way[way.length - 1])
      if (!room) break
      const free = (Object.keys(SIDES) as Side4[]).filter((side) => {
        const [x, z] = [room.x + SIDES[side][0], room.z + SIDES[side][1]]
        // a start has one way out
        const isDone = room.far === 0 && room.open.length > 0
        return !isDone && Math.min(x, z) >= 0 && Math.max(x, z) < MAZE && !rooms.has(`${x} ${z}`)
      })
      if (free.length === 0) {
        way.pop()
        continue
      }
      const side = this.#pick(free)
      const [x, z] = [room.x + SIDES[side][0], room.z + SIDES[side][1]]
      room.open.push(side)
      rooms.set(`${x} ${z}`, { x, z, open: [opposite[side]], far: room.far + 1 })
      way.push(`${x} ${z}`)
    }
    const last = [...rooms.values()].reduce((a, b) => (b.far > a.far ? b : a))
    let assembly = EMPTY_ASSEMBLY
    for (const { x, z, open, far } of rooms.values()) {
      const only = far === 0 ? 'start' : open.length === 1 ? (far === last.far && last.x === x && last.z === z ? 'finish' : 'end') : null
      const { name, turn } = tileWith(open, only)
      assembly = this.#add(assembly, name, { at: [x * this.#cell, 0, -z * this.#cell], turn }).assembly
    }
    return assembly
  } // prettier-ignore
}

// The tile whose line goes to these sides, and how it lies then.
function tileWith(open: Side4[], only: string | null): { name: string; turn: typeof NO_TURN } {
  const wanted = (at: Vector) => open.some((side) => WAY[side].every((n, i) => Math.abs(n - at[i]) < 0.1))
  for (const name of only ? [only] : ['straight', 'corner-left', 'fork', 'crossing']) {
    const { ends } = TILES[kindOf(name)]
    if (ends.length !== open.length) continue
    for (const angle of [0, 90, 180, 270]) {
      const turn = around([0, 1, 0], angle)
      if (ends.every((side) => wanted(turned(turn, WAY[side])))) return { name, turn }
    }
  }
  return { name: 'blank', turn: NO_TURN }
}
const WAY: Readonly<Record<Side4, Vector>> = {
  back: [0, 0, -1],
  front: [0, 0, 1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
}

/**
 * A course of tiles.
 * @param name - one of `COURSES`
 * @param options - its size and look
 * @returns an assembly with nothing but its tiles; the first one is where a robot starts
 */
export function makeCourse(name: CourseName, options: CourseOptions = {}): Assembly {
  const layer = new Layer(options)
  if (name === 'maze') return layer.maze()
  const level = LEVELS[name]
  if (level) return layer.random(level.kinds, level.count)
  const isRound = name !== 'challenge'
  let laid = layer.first(isRound ? 'straight' : 'start')
  const { id: home } = laid
  const steps = { ring: RING, eight: EIGHT, challenge: [...CHALLENGE, 'finish'] }[
    name as 'ring' | 'eight' | 'challenge'
  ]
  for (const step of steps) {
    const next = layer.step(laid, step, isRound)
    if (!next) break
    // back at the bridge the route goes on at its other side
    laid = { ...next, end: next.end ?? openEnds(next.assembly).find(({ item }) => item !== home) }
  }
  return laid.assembly
}

/**
 * Lay a course in the place of the tiles that are there, with the robot at its start.
 * @param assembly - what there is
 * @param name - one of `COURSES`
 * @param options - its size and look
 * @param moduleOf - what each item is
 * @returns the new assembly, and the id of its first tile
 */
export function layCourse(
  assembly: Assembly,
  name: CourseName,
  options: CourseOptions,
  moduleOf: ModuleOf,
): { assembly: Assembly; id: string } {
  const { items: tiles } = makeCourse(name, options)
  const left = assembly.items.filter(({ use }) => !isTile(readShapeUse(use)?.kind))
  return { assembly: putRobot({ ...assembly, items: [...left, ...tiles] }, tiles[0].id, moduleOf), id: tiles[0].id }
}
