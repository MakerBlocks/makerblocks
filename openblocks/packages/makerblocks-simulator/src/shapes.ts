import { volumeOf } from './bodies'
import { MATERIALS } from './materials'
import type { Body, Module, Spot } from './modules'
import { cellsOf, FLAT, isTile, riseOf, TILE_LIMITS, TILE_SIZE, TILES, WALL_LIMITS } from './tiles'
import type { Vector } from './vectors'

/** A kind of world object: what it is made of at first, how large, and what shape. */
interface ShapeKind {
  size: Vector
  material: string
  color: string
  /** Stands still: a wall, a ramp. */
  isFixed: boolean
  /** Lies loose, never snaps to anything. */
  isLoose: boolean
  /** The least and most of each measure, in millimetres. */
  limits: [number, number]
  bodies: (size: Vector, color: string) => Body[]
}

const box = ([w, h, d]: Vector, color: string): Body[] => [{ box: [w, h, d], at: [0, h / 2, 0], color }]
const cylinder = ([w, h]: Vector, color: string): Body[] => [{ cylinder: [w, h], at: [0, h / 2, 0], color }]

/** The middle of a spotlight's head, and the way it shines: 30 degrees down. */
const SPOT_AT: Vector = [0, 104, 0]
const SPOT_WAY: Vector = [0, -0.5, 0.866]
const beside = (far: number): Vector => SPOT_AT.map((n, i) => n + SPOT_WAY[i] * far) as Vector

/** Where the lamps give their light. */
const LAMPS: Readonly<Record<string, Record<string, Spot>>> = {
  bulb: { light: { kind: 'light', at: [0, 33, 0] } },
  spotlight: { light: { kind: 'light', at: beside(18), axis: SPOT_WAY } },
}

/** Millimetres between two attach points, as on the building pieces. */
const PITCH = 8

// Thin, and lying on the floor.
const sheet = ([w, , d]: Vector, color: string): Body[] => [{ box: [w, 0.4, d], at: [0, 0.2, 0], color }]

/** What a tile is made of under its picture. */
const BOARD = '#c3ccd8'
/** The thickness of the deck of a bridge, and of a tile that lies on nothing. */
const DECK = 5
const LEG = 8

// A deck that ends at a height, on four legs.
const deck = (side: number, top: number): Body[] => [
  { box: [side, DECK, side], at: [0, top - DECK / 2, 0], color: BOARD, isPrinted: true },
  ...[-1, 1].flatMap((x) =>
    [-1, 1].map((z): Body => ({
      box: [LEG, top - DECK, LEG],
      at: [(x * (side - LEG)) / 2, (top - DECK) / 2, (z * (side - LEG)) / 2],
      color: BOARD,
    })),
  ),
]
// What stands on the floor: walls, a ramp, a bridge.
function tileBodies(kind: string, [side, high]: Vector): Body[] {
  const rise = riseOf(side)
  if (kind === 'tile-ramp') return [{ ramp: [side, rise, side], at: [0, rise / 2, 0], color: BOARD, isPrinted: true }]
  if (kind === 'tile-bridge') return deck(side, rise)
  return high > FLAT ? (TILES[kind].walls?.(side / cellsOf(kind), high) ?? []) : []
}

/**
 * What carries a tile that does not lie on the floor.
 * @param use - of the item
 * @param above - how high it lies, in millimetres
 * @returns a deck on legs, in the tile's own place; nothing for one on the floor and for anything else
 */
export function deckUnder(use: string, above: number): Body[] {
  const shape = readShapeUse(use)
  if (!shape || !isTile(shape.kind) || above < DECK) return []
  return deck(shape.size[0], above).map((body) => ({ ...body, at: [body.at[0], body.at[1] - above, body.at[2]] }))
}

/** What can be put into the world, in the order it is offered. */
export const SHAPES: Readonly<Record<string, ShapeKind>> = {
  block: { size: [30, 30, 30], material: 'wood', color: '#e8a33d', isFixed: false, isLoose: true, limits: [5, 400], bodies: box },
  sphere: {
    size: [30, 30, 30],
    material: 'plastic',
    color: '#e0443a',
    isFixed: false,
    isLoose: true,
    limits: [5, 200],
    bodies: ([w], color) => [{ sphere: w, at: [0, w / 2, 0], color }],
  },
  cylinder: { size: [30, 40, 30], material: 'plastic', color: '#2a6fdb', isFixed: false, isLoose: true, limits: [5, 300], bodies: cylinder },
  pyramid: {
    size: [40, 40, 40],
    material: 'wood',
    color: '#8a63d2',
    isFixed: false,
    isLoose: true,
    limits: [5, 400],
    bodies: (size, color) => [{ pyramid: size, at: [0, size[1] / 2, 0], color }],
  },
  bar: { size: [120, 12, 12], material: 'wood', color: '#c98b4e', isFixed: false, isLoose: true, limits: [4, 1000], bodies: box },
  pole: { size: [10, 120, 10], material: 'wood', color: '#c98b4e', isFixed: false, isLoose: true, limits: [4, 600], bodies: cylinder },
  wall: { size: [200, 80, 10], material: 'wood', color: '#f4f0e6', isFixed: true, isLoose: false, limits: [4, 2000], bodies: box },
  ramp: {
    size: [80, 40, 160],
    material: 'wood',
    color: '#9aa9bd',
    isFixed: true,
    isLoose: false,
    limits: [5, 1000],
    bodies: (size, color) => [{ ramp: size, at: [0, size[1] / 2, 0], color }],
  },
  base: { size: [160, 6, 160], material: 'plastic', color: '#7fb069', isFixed: true, isLoose: false, limits: [6, 640], bodies: box },
  goal: {
    size: [80, 40, 80],
    material: 'plastic',
    color: '#0fa573',
    isFixed: true,
    isLoose: true,
    limits: [10, 1000],
    bodies: () => [],
  },
  bulb: {
    size: [30, 48, 30],
    material: 'glass',
    color: '#ffffff',
    isFixed: false,
    isLoose: false,
    limits: [30, 48],
    bodies: (_, color) => [
      { sphere: 30, at: [0, 33, 0], color },
      { cylinder: [16, 14], at: [0, 13, 0], color: '#aeb7c2' },
      { cylinder: [28, 6], at: [0, 3, 0], color: '#5b6b80' },
    ],
  },
  spotlight: {
    size: [44, 120, 50],
    material: 'plastic',
    color: '#ffffff',
    isFixed: false,
    isLoose: false,
    limits: [44, 120],
    bodies: (_, color) => [
      { cylinder: [22, 2], at: beside(16), axis: SPOT_WAY, color },
      { cylinder: [28, 30], at: SPOT_AT, axis: SPOT_WAY, color: '#3a4150' },
      { cylinder: [6, 96], at: [0, 52, -8], color: '#5b6b80' },
      { cylinder: [44, 6], at: [0, 3, 0], color: '#5b6b80' },
    ],
  },
  mat: {
    size: [600, 1, 400],
    material: 'rubber',
    color: '#ffffff',
    isFixed: true,
    isLoose: true,
    limits: [50, 2000],
    bodies: sheet,
  },
  picture: { size: [160, 120, 6], material: 'wood', color: '#6b4a32', isFixed: true, isLoose: false, limits: [30, 2000], bodies: box },
  ...Object.fromEntries(
    Object.entries(TILES).map(([kind, { field }]): [string, ShapeKind] => [
      kind,
      {
        size: [TILE_SIZE * cellsOf(kind), FLAT, TILE_SIZE * cellsOf(kind)],
        material: 'wood',
        color: field?.color ?? '#ffffff',
        isFixed: true,
        isLoose: true,
        limits: TILE_LIMITS.map((n) => n * cellsOf(kind)) as [number, number],
        bodies: (size) => tileBodies(kind, size),
      },
    ]),
  ),
} // prettier-ignore

/** Those that come in one size only. */
const AS_MADE = new Set(['bulb', 'spotlight'])

/** Round ones have one width, a ball one measure. */
const AS_WIDE = new Set(['sphere', 'cylinder', 'pole'])

// What only lies on the floor: nothing pushes it.
const isFlat = (kind: string, bodies: Body[]): boolean =>
  kind === 'goal' || kind === 'mat' || (isTile(kind) && bodies.length === 0)

/**
 * The measures of a kind that are its own.
 * @param kind - one of `SHAPES`
 * @returns which of width (0), height (1) and depth (2)
 */
export const measuresOf = (kind: string): number[] =>
  AS_MADE.has(kind)
    ? []
    : kind === 'sphere' || isTile(kind)
      ? [0]
      : AS_WIDE.has(kind)
        ? [0, 1]
        : kind === 'mat'
          ? [0, 2]
          : kind === 'picture'
            ? [0, 1]
            : [0, 1, 2]

/**
 * What a world object weighs.
 * @param module - what it is
 * @param material - one of `MATERIALS`, its own when not given
 * @returns grams
 */
export const weightOf = (module: Module, material = module.material): number =>
  material === undefined || module.isZone
    ? 0
    : (module.shape.reduce((sum, body) => sum + volumeOf(body), 0) / 1000) * MATERIALS[material].density

/**
 * The size of a world object that is allowed for its kind.
 * @param kind - one of `SHAPES`
 * @param size - what was asked for
 * @returns whole millimetres within its limits
 */
export function allowedSize(kind: string, size: Vector): Vector {
  if (AS_MADE.has(kind)) return SHAPES[kind].size
  const [least, most] = SHAPES[kind].limits
  if (isTile(kind)) {
    const side = Math.min(most, Math.max(least, Math.round(size[0])))
    const [low, high] = WALL_LIMITS
    const hasWalls = size[1] > FLAT && TILES[kind].walls !== undefined
    return [side, hasWalls ? Math.min(high, Math.max(low, Math.round(size[1]))) : FLAT, side]
  }
  const [w, h, d] = size.map((n) => Math.min(most, Math.max(least, Math.round(n)))) as Vector
  if (kind === 'sphere') return [w, w, w]
  if (AS_WIDE.has(kind)) return [w, h, w]
  if (kind === 'mat') return [w, 1, d]
  if (kind === 'picture') return [w, h, SHAPES.picture.size[2]]
  // whole numbers of attach points
  if (kind === 'base')
    return [Math.max(1, Math.round(w / PITCH)) * PITCH, h, Math.max(1, Math.round(d / PITCH)) * PITCH]
  return [w, h, d]
}

/**
 * What an item is that has a kind and a size of its own.
 * @param kind - one of `SHAPES`
 * @param size - its millimetres
 * @returns the `use` of the item: `block.30x30x30`
 */
export const shapeUse = (kind: string, size: Vector = SHAPES[kind].size): string =>
  `${kind}.${allowedSize(kind, size).join('x')}`

/**
 * Read the `use` of a world object.
 * @param use - of an item
 * @returns its kind and size, or null when it is something else
 */
export function readShapeUse(use: string): { kind: string; size: Vector } | null {
  const [kind, measures = ''] = use.split('.')
  if (!Object.hasOwn(SHAPES, kind) || !/^\d{1,4}x\d{1,4}x\d{1,4}$/.test(measures)) return null
  return { kind, size: allowedSize(kind, measures.split('x').map(Number) as Vector) }
}

// Attach points in rows over the top of a plate.
function plateSpots([w, h, d]: Vector): Record<string, Spot> {
  const [across, deep] = [w / PITCH, d / PITCH]
  const spots: Record<string, Spot> = {}
  for (let row = 0; row < deep; row++) {
    const z = (row - (deep - 1) / 2) * PITCH
    spots[`top${row + 1}`] = { kind: 'anchor', at: [((1 - across) / 2) * PITCH, h, z], axis: [0, 1, 0], step: [PITCH, 0, 0], count: across }
  }
  return spots
} // prettier-ignore

const made = new Map<string, Module>()

/**
 * The module of a world object: a body with the size its `use` names.
 * @param use - of the item, from `shapeUse`
 * @returns the module, the same one each time; undefined for anything else
 */
export function shapeModule(use: string): Module | undefined {
  const known = made.get(use)
  if (known) return known
  const shape = readShapeUse(use)
  if (!shape) return undefined
  const { kind, size } = shape
  const { bodies, color, isFixed, isLoose, material } = SHAPES[kind]
  const shapes = bodies(size, color)
  const isRaised = isTile(kind) && (TILES[kind].high ?? []).length > 0
  const module: Module = {
    size: isRaised ? [size[0], riseOf(size[0]), size[2]] : size,
    shape: shapes,
    spots: kind === 'base' ? plateSpots(size) : (LAMPS[kind] ?? {}),
    modules: {},
    settings: {},
    material,
    isFixed,
    isLoose,
    ...(isFlat(kind, shapes) ? { isZone: true } : {}),
  }
  made.set(use, module)
  return module
}
