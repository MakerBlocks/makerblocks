import { MATERIALS } from './materials'
import type { Body, Module, Spot } from './modules'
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

/** Millimetres between two attach points, as on the building pieces. */
const PITCH = 8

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
} // prettier-ignore

/** Round ones have one width, a ball one measure. */
const AS_WIDE = new Set(['sphere', 'cylinder', 'pole'])

/**
 * The measures of a kind that are its own.
 * @param kind - one of `SHAPES`
 * @returns which of width (0), height (1) and depth (2)
 */
export const measuresOf = (kind: string): number[] =>
  kind === 'sphere' ? [0] : AS_WIDE.has(kind) ? [0, 1] : [0, 1, 2]

/**
 * What a world object weighs.
 * @param use - of the item
 * @param material - one of `MATERIALS`, its kind's own when not given
 * @returns grams
 */
export function weightOf(use: string, material?: string): number {
  const { kind, size } = readShapeUse(use) ?? { kind: 'goal', size: [0, 0, 0] }
  const [w, h, d] = size.map((n) => n / 10)
  const share: Record<string, number> = {
    sphere: Math.PI / 6, cylinder: Math.PI / 4, pole: Math.PI / 4, pyramid: 1 / 3, ramp: 1 / 2, goal: 0,
  } // prettier-ignore
  return w * h * d * (share[kind] ?? 1) * MATERIALS[material ?? SHAPES[kind].material].density
}

/**
 * The size of a world object that is allowed for its kind.
 * @param kind - one of `SHAPES`
 * @param size - what was asked for
 * @returns whole millimetres within its limits
 */
export function allowedSize(kind: string, size: Vector): Vector {
  const [least, most] = SHAPES[kind].limits
  const [w, h, d] = size.map((n) => Math.min(most, Math.max(least, Math.round(n)))) as Vector
  if (kind === 'sphere') return [w, w, w]
  if (AS_WIDE.has(kind)) return [w, h, w]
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
  const { bodies, color, isLoose } = SHAPES[kind]
  const module: Module = {
    size,
    shape: bodies(size, color),
    spots: kind === 'base' ? plateSpots(size) : {},
    modules: {},
    settings: {},
    isLoose,
    ...(kind === 'goal' ? { isZone: true } : {}),
  }
  made.set(use, module)
  return module
}
