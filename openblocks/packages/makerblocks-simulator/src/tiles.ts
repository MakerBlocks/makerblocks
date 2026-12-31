import type { Body } from './modules'

/** A side of a tile. A robot comes over the front one, from the viewer, and drives to the back. */
export type Side4 = 'front' | 'back' | 'left' | 'right'

type Away = (x: number, z: number, half: number) => number

/** A square tile with a line to follow. `x` and `z` are millimetres from its middle, `half` is half its side. */
export interface Tile {
  /** The sides where the line goes on: in the middle of each, or where `shifts` says. */
  ends: readonly Side4[]
  /** It is as large as so many tiles beside each other; 1 when not given. */
  cells?: 2
  /** How far from the middle of a side the line leaves, in tiles: to the right, or to the front. */
  shifts?: Partial<Record<Side4, number>>
  /** The sides where it leaves at the height `riseOf` says. */
  high?: readonly Side4[]
  /** How far a point is from the middle of the line. */
  away: Away
  /** That of the line on the floor below, where the tile is a bridge. */
  below?: Away
  /** That of a road, where a road needs another one. */
  road?: Away
  /** Half the side of a coloured square under the line, as a share of `half`; and its colour at first. */
  field?: { share: number; color: string }
  /** A green square may stand before its crossing: turn here. */
  canMark?: true
  /** What stands on it when it has walls: `wide` is the side of one tile. */
  walls?: (wide: number, high: number) => Body[]
}

/** The green of a start and of a turn marker, and the black that a finish ends in. */
export const START = '#2fa84f'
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
  (...lines: Away[]): Away =>
  (x, z, half) =>
    Math.min(...lines.map((line) => line(x, z, half)))
const mirrored =
  (line: Away): Away =>
  (x, z, half) =>
    line(-x, z, half)

const MIDDLE: Point = [0, 0]
const FRONT: Point = [0, 1]
const BACK: Point = [0, -1]
const LEFT: Point = [-1, 0]
const RIGHT: Point = [1, 0]
const through = along(FRONT, BACK)
const curve: Away = (x, z, half) => Math.abs(Math.hypot(x + half, z - half) - half)
// a sharp corner outside too: the farther of the two ways counts there
const corner: Away = (x, z, half) => (x > 0 && z < 0 ? Math.max(x, -z) : along(FRONT, MIDDLE, LEFT)(x, z, half))
/** How wide a wave swings, as a share of `half`, and the ring of a roundabout. */
const SWING = 0.55
const RING = 0.52
const waving =
  (swing: number): Away =>
  (x, z, half) => {
    // it begins and ends in the middle of a side, straight ahead
    const at = (deep: number) => swing * half * Math.sin((Math.PI * deep) / half) * (1 - (deep / half) ** 2)
    const slope = at(z + 0.5) - at(z - 0.5)
    return Math.abs(x - at(z)) / Math.hypot(1, slope)
  }
const zigzag = (wide: number): Away => along(FRONT, [0, 0.75], [-wide, 0.35], [wide, -0.35], [0, -0.75], BACK)
/** A road swings less: it is wide. */
const ROAD_SWING = 0.3
// The bend of a curve over two tiles, around the corner that two ends are beside.
const wide: Away = (x, z, half) => Math.abs(Math.hypot(x + half, z - half) - half * 1.5)
/** Half the length of a gap, and of the field of a colour, a start and a finish, as shares of `half`. */
export const GAP = 0.25
const FIELD = 0.5
export const BLOCK = 0.33
/** Half the width of a road, as a share of `half`, and its island in a roundabout. */
export const ROAD = 0.64
const ISLAND = 0.3
const arms = (ring: number): Away =>
  all(along(FRONT, [0, ring]), along(BACK, [0, -ring]), along(LEFT, [-ring, 0]), along(RIGHT, [ring, 0]))

/** The thickness of a wall, in millimetres, and its colour at first. */
const THICK = 10
export const WALL = '#f4f0e6'
const slab = (box: [number, number, number], x: number, z: number, yaw = 0): Body => ({
  box,
  at: [x, box[1] / 2, z],
  ...(yaw ? { yaw } : {}),
  color: WALL,
})
/**
 * The walls that leave the ends open: a whole one on each other side, and a post in a corner between two ends.
 * @param ends - the sides without a wall
 * @returns what `Tile.walls` is
 */
const closed =
  (ends: readonly Side4[]) =>
  (wide: number, high: number): Body[] => {
    const edge = (wide - THICK) / 2
    const isOpen = (side: Side4) => ends.includes(side)
    const corners = [
      ['front', 'left', -1, 1],
      ['front', 'right', 1, 1],
      ['back', 'left', -1, -1],
      ['back', 'right', 1, -1],
    ] as const
    return [
      ...(isOpen('front') ? [] : [slab([wide, high, THICK], 0, edge)]),
      ...(isOpen('back') ? [] : [slab([wide, high, THICK], 0, -edge)]),
      ...(isOpen('left') ? [] : [slab([THICK, high, wide], -edge, 0)]),
      ...(isOpen('right') ? [] : [slab([THICK, high, wide], edge, 0)]),
      ...corners
        .filter(([a, b]) => isOpen(a) && isOpen(b))
        .map(([, , x, z]) => slab([THICK, high, THICK], x * edge, z * edge)),
    ]
  }
const sides = closed(['front', 'back'])
const PARTS = 8
// A quarter of a round wall about the front left corner of a tile of `half`, its middle `far` from there.
const bend = (far: number, high: number, half: number): Body[] =>
  Array.from({ length: PARTS }, (_, i) => {
    const angle = ((i + 0.5) / PARTS) * 90
    const [x, z] = [Math.cos((angle * Math.PI) / 180) * far, Math.sin((angle * Math.PI) / 180) * far]
    // a little longer than its share, so that no light comes through
    const long = 2 * (far + THICK / 2) * Math.tan(Math.PI / 4 / PARTS)
    return slab([THICK, high, long], x - half, half - z, angle)
  })
const flipped =
  (walls: (wide: number, high: number) => Body[]) =>
  (wide: number, high: number): Body[] =>
    walls(wide, high).map((body) => ({
      ...body,
      at: [-body.at[0], body.at[1], body.at[2]],
      ...(body.yaw ? { yaw: -body.yaw } : {}),
    }))
const bent = (size: number, high: number): Body[] => [
  ...bend(size - THICK / 2, high, size / 2),
  slab([THICK, high, THICK], (THICK - size) / 2, (size - THICK) / 2),
]
// Walls that stand out from the sides, by turns: at `far` before and behind the middle, `long` as a share of the side.
const baffles =
  (first: 1 | -1, far: number, long: number) =>
  (size: number, high: number): Body[] => [
    ...sides(size, high),
    slab([long * size, high, THICK], (first * (1 - long) * size) / 2, far * size),
    slab([long * size, high, THICK], (-first * (1 - long) * size) / 2, -far * size),
  ]

/** The tiles, in the order they are offered. Left and right are those of a robot that comes over the front side. */
export const TILES: Readonly<Record<string, Tile>> = {
  'tile-straight': { ends: ['front', 'back'], away: through, walls: sides },
  'tile-curve-left': { ends: ['front', 'left'], away: curve, walls: bent },
  'tile-curve-right': { ends: ['front', 'right'], away: mirrored(curve), walls: flipped(bent) },
  'tile-wide-left': {
    ends: ['front', 'left'],
    cells: 2,
    shifts: { front: 0.5, left: -0.5 },
    away: wide,
    walls: (size, high) => [...bend(size * 2 - THICK / 2, high, size), ...bend(size + THICK / 2, high, size)],
  },
  'tile-wide-right': {
    ends: ['front', 'right'],
    cells: 2,
    shifts: { front: -0.5, right: -0.5 },
    away: mirrored(wide),
    walls: flipped((size, high) => [
      ...bend(size * 2 - THICK / 2, high, size),
      ...bend(size + THICK / 2, high, size),
    ]),
  },
  'tile-corner-left': { ends: ['front', 'left'], away: corner, walls: closed(['front', 'left']) },
  'tile-corner-right': { ends: ['front', 'right'], away: mirrored(corner), walls: closed(['front', 'right']) },
  'tile-branch-left': {
    ends: ['front', 'back', 'left'],
    away: all(through, along(MIDDLE, LEFT)),
    canMark: true,
    walls: closed(['front', 'back', 'left']),
  },
  'tile-branch-right': {
    ends: ['front', 'back', 'right'],
    away: all(through, along(MIDDLE, RIGHT)),
    canMark: true,
    walls: closed(['front', 'back', 'right']),
  },
  'tile-fork': {
    ends: ['front', 'left', 'right'],
    away: all(along(FRONT, MIDDLE), along(LEFT, RIGHT)),
    canMark: true,
    walls: closed(['front', 'left', 'right']),
  },
  'tile-crossing': {
    ends: ['front', 'back', 'left', 'right'],
    away: all(through, along(LEFT, RIGHT)),
    canMark: true,
    walls: closed(['front', 'back', 'left', 'right']),
  },
  'tile-roundabout': {
    ends: ['front', 'back', 'left', 'right'],
    away: all((x, z, half) => Math.abs(Math.hypot(x, z) - RING * half), arms(RING)),
    road: (x, z, half) => {
      const far = Math.hypot(x, z)
      return far < ISLAND * half ? Infinity : Math.min(far - ISLAND * half, arms(ISLAND + ROAD)(x, z, half))
    },
    walls: (size, high) => [
      ...closed(['front', 'back', 'left', 'right'])(size, high),
      { cylinder: [ISLAND * size, high], at: [0, high / 2, 0], color: WALL },
    ],
  },
  'tile-wave': {
    ends: ['front', 'back'],
    away: waving(SWING),
    road: waving(ROAD_SWING),
    walls: baffles(-1, 0.25, 0.25),
  },
  'tile-zigzag': {
    ends: ['front', 'back'],
    away: zigzag(0.5),
    road: zigzag(ROAD_SWING),
    walls: baffles(1, 0.25, 0.4),
  },
  'tile-gap': {
    ends: ['front', 'back'],
    away: all(along(FRONT, [0, GAP]), along([0, -GAP], BACK)),
    road: through,
    walls: (size, high) => {
      const long = ((1 - GAP) * size) / 2
      const [x, z] = [(size - THICK) / 2, (size - long) / 2]
      return [-x, x].flatMap((at) => [-z, z].map((far) => slab([THICK, high, long], at, far)))
    },
  },
  'tile-ramp': { ends: ['front', 'back'], away: through, high: ['back'] },
  'tile-bridge': {
    ends: ['front', 'back', 'left', 'right'],
    away: through,
    below: along(LEFT, RIGHT),
    high: ['front', 'back'],
  },
  'tile-colour': {
    ends: ['front', 'back'],
    away: through,
    field: { share: FIELD, color: '#e0443a' },
    walls: sides,
  },
  'tile-start': {
    ends: ['back'],
    away: along([0, -BLOCK], BACK),
    field: { share: BLOCK, color: START },
    walls: closed(['back']),
  },
  'tile-finish': {
    ends: ['front'],
    away: along(FRONT, MIDDLE),
    field: { share: BLOCK, color: INK },
    walls: closed(['front']),
  },
  'tile-end': { ends: ['front'], away: along(FRONT, MIDDLE), walls: closed(['front']) },
  'tile-blank': { ends: [], away: () => Infinity, walls: () => [] },
}

/** The side of a tile at first, in millimetres, and the least and most. */
export const TILE_SIZE = 300
export const TILE_LIMITS: [number, number] = [100, 600]
/** The least and most height of the walls, and what they have at first. */
export const WALL_LIMITS: [number, number] = [20, 300]
export const WALL_HEIGHT = 80
/** What a tile without walls has for their height. */
export const FLAT = 1

/** How a tile looks: a line to follow, a road, or neither. */
export type TileLook = 'line' | 'road' | 'bare'
/** Where a robot is to turn at a crossing: a green square on that side of the line before it; both mean "go back". */
export type TileMarker = 'left' | 'right' | 'both'
/** The colours that can be chosen; that of the line is also that of a road. */
export interface TileColors {
  line?: string
  ground?: string
  wall?: string
}
export const TILE_LOOKS: readonly TileLook[] = ['line', 'road', 'bare']
export const TILE_MARKERS: readonly TileMarker[] = ['left', 'right', 'both']
/** The colours of each look at first. */
export const LOOK_COLORS: Readonly<Record<TileLook, { line: string; ground: string }>> = {
  line: { line: INK, ground: '#ffffff' },
  road: { line: '#3f444c', ground: '#6fae5c' },
  bare: { line: INK, ground: '#ffffff' },
}

/**
 * How high a ramp rises and a bridge is: 14 degrees. A small car with its weight over the wheels falls over at 18.
 * @param wide - the side of one tile, in millimetres
 * @returns millimetres
 */
export const riseOf = (wide: number): number => Math.round(wide / 4)

/**
 * How many tiles beside each other a tile is as wide as.
 * @param kind - one of `TILES`
 * @returns 1 or 2
 */
export const cellsOf = (kind: string): number => TILES[kind].cells ?? 1

/**
 * Whether a kind of world object is a tile.
 * @param kind - one of `SHAPES`, or anything else
 * @returns whether it is one
 */
export const isTile = (kind: string | undefined): boolean => kind !== undefined && Object.hasOwn(TILES, kind)
