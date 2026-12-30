/** A side of a tile. A robot comes over the front one, from the viewer, and drives to the back. */
export type Side4 = 'front' | 'back' | 'left' | 'right'

/** A square tile with a line to follow. `x` and `z` are millimetres from its middle, `half` is half its side. */
export interface Tile {
  /** The sides where the line goes on, in the middle of each. */
  ends: readonly Side4[]
  /** How far a point is from the middle of the line. */
  away: (x: number, z: number, half: number) => number
  /** What is printed under the line; `OWN` is the colour of the tile. */
  field?: (x: number, z: number, half: number) => string | null
}

export const OWN = 'own'
/** The green of a start, and the black that a finish ends in. */
const START = '#2fa84f'
export const INK = '#16181d'

type Point = readonly [number, number]

// How far a point is from the lines between some corners, given as shares of `half`.
const along =
  (...corners: Point[]) =>
  (x: number, z: number, half: number): number => {
    let least = Infinity
    for (let i = 1; i < corners.length; i++) {
      const [ax, az, bx, bz] = [...corners[i - 1], ...corners[i]].map((n) => n * half)
      const [wide, deep] = [bx - ax, bz - az]
      const share = ((x - ax) * wide + (z - az) * deep) / (wide * wide + deep * deep)
      const at = Math.min(1, Math.max(0, share))
      least = Math.min(least, Math.hypot(x - ax - wide * at, z - az - deep * at))
    }
    return least
  }
const all =
  (...lines: Tile['away'][]) =>
  (x: number, z: number, half: number): number =>
    Math.min(...lines.map((line) => line(x, z, half)))
const mirrored =
  (line: Tile['away']): Tile['away'] =>
  (x, z, half) =>
    line(-x, z, half)

const MIDDLE: Point = [0, 0]
const FRONT: Point = [0, 1]
const BACK: Point = [0, -1]
const LEFT: Point = [-1, 0]
const RIGHT: Point = [1, 0]
const through = along(FRONT, BACK)
const curve: Tile['away'] = (x, z, half) => Math.abs(Math.hypot(x + half, z - half) - half)
// a sharp corner outside too: the farther of the two ways counts there
const corner: Tile['away'] = (x, z, half) =>
  x > 0 && z < 0 ? Math.max(x, -z) : along(FRONT, MIDDLE, LEFT)(x, z, half)
/** How wide a wave swings, as a share of `half`, and the ring of a roundabout. */
const SWING = 0.55
const RING = 0.52
const wave: Tile['away'] = (x, z, half) => {
  // it begins and ends in the middle of a side, straight ahead
  const at = (deep: number) => SWING * half * Math.sin((Math.PI * deep) / half) * (1 - (deep / half) ** 2)
  const slope = at(z + 0.5) - at(z - 0.5)
  return Math.abs(x - at(z)) / Math.hypot(1, slope)
}
/** Half the length of a gap, and of the field of a colour, a start and a finish, as shares of `half`. */
const GAP = 0.25
const FIELD = 0.5
const BLOCK = 0.33
const square = (share: number, color: string) => (x: number, z: number, half: number) =>
  Math.max(Math.abs(x), Math.abs(z)) < share * half ? color : null

/** The tiles, in the order they are offered. Left and right are those of a robot that comes over the front side. */
export const TILES: Readonly<Record<string, Tile>> = {
  'tile-straight': { ends: ['front', 'back'], away: through },
  'tile-curve-left': { ends: ['front', 'left'], away: curve },
  'tile-curve-right': { ends: ['front', 'right'], away: mirrored(curve) },
  'tile-corner-left': { ends: ['front', 'left'], away: corner },
  'tile-corner-right': { ends: ['front', 'right'], away: mirrored(corner) },
  'tile-branch-left': { ends: ['front', 'back', 'left'], away: all(through, along(MIDDLE, LEFT)) },
  'tile-branch-right': { ends: ['front', 'back', 'right'], away: all(through, along(MIDDLE, RIGHT)) },
  'tile-fork': { ends: ['front', 'left', 'right'], away: all(along(FRONT, MIDDLE), along(LEFT, RIGHT)) },
  'tile-crossing': { ends: ['front', 'back', 'left', 'right'], away: all(through, along(LEFT, RIGHT)) },
  'tile-roundabout': {
    ends: ['front', 'back', 'left', 'right'],
    away: all(
      (x, z, half) => Math.abs(Math.hypot(x, z) - RING * half),
      along(FRONT, [0, RING]),
      along(BACK, [0, -RING]),
      along(LEFT, [-RING, 0]),
      along(RIGHT, [RING, 0]),
    ),
  },
  'tile-wave': { ends: ['front', 'back'], away: wave },
  'tile-zigzag': {
    ends: ['front', 'back'],
    away: along(FRONT, [0, 0.75], [-0.5, 0.35], [0.5, -0.35], [0, -0.75], BACK),
  },
  'tile-gap': { ends: ['front', 'back'], away: all(along(FRONT, [0, GAP]), along([0, -GAP], BACK)) },
  'tile-colour': { ends: ['front', 'back'], away: through, field: square(FIELD, OWN) },
  'tile-start': { ends: ['back'], away: along([0, -BLOCK], BACK), field: square(BLOCK, START) },
  'tile-finish': { ends: ['front'], away: along(FRONT, MIDDLE), field: square(BLOCK, INK) },
  'tile-end': { ends: ['front'], away: along(FRONT, MIDDLE) },
  'tile-blank': { ends: [], away: () => Infinity },
}

/** The side of a tile at first, in millimetres, and the least and most. */
export const TILE_SIZE = 300
export const TILE_LIMITS: [number, number] = [100, 600]
/** Another tile's colour field at first. */
export const FIELD_COLOR = '#e0443a'

/**
 * Whether a kind of world object is a tile.
 * @param kind - one of `SHAPES`, or anything else
 * @returns whether it is one
 */
export const isTile = (kind: string | undefined): boolean => kind !== undefined && Object.hasOwn(TILES, kind)
