import { inThrees, resized } from './bodies'
import { OBJECTS, type Body, type Module } from './modules'
import type { Lump } from './outline'
import { add, scale, type Vector } from './vectors'

/** A 3D model of the person's own, as a project keeps it (docs/design-simulation.md). */
export interface Model {
  /** What the person calls it: the name of its file. */
  name: string
  /** The file as a data URL; only the page has it, a run does without. */
  file?: string
  /** Millimetres, in the size it came in. */
  size: Vector
  /** From the file's own units to those millimetres, and where its middle on the floor then is. */
  scale: number
  shift: Vector
  /** What it is for the physics and the sensors. */
  lumps: Lump[]
  /** The parts that its animation moves, and where: see `Mover`. */
  movers?: { lumps: Lump[]; path: number[] }[]
  /** Without a colour of its own. */
  isPlain?: boolean
}

/** The kinds of files a model can come in. */
export const MODEL_FILES: Readonly<Record<string, string>> = {
  'model/gltf-binary': '.glb',
  'model/gltf+json': '.gltf',
  'model/stl': '.stl',
}

/** Places a second in the path of what an animation moves. */
export const PATH_RATE = 20
/** The least and the most of the longest side, in millimetres. */
export const THING_LIMITS: readonly [number, number] = [5, 2000]

const MODEL = 'model-'

/**
 * What an item is that is an object with one measure.
 * @param kind - one of `OBJECTS`, or `model-<key>` of the assembly's `models`
 * @param longest - its longest side in millimetres; the size it is made in when not given
 * @param models - the person's own
 * @returns the `use` of the item: `cup.80`
 */
export function thingUse(kind: string, longest?: number, models: Record<string, Model> = {}): string {
  const size = (kind.startsWith(MODEL) ? models[kind.slice(MODEL.length)] : OBJECTS[kind])?.size ?? [0, 0, 0]
  const [least, most] = THING_LIMITS
  return `${kind}.${Math.min(most, Math.max(least, Math.round(longest ?? Math.max(...size))))}`
}

/**
 * Read the `use` of an object with one measure.
 * @param use - of an item
 * @returns its kind, its longest side, and the key of the model when it is an own one; null for anything else
 */
export function readThingUse(use: string): { kind: string; longest: number; model?: string } | null {
  const [, kind, measure] = /^([\w-]+)\.(\d{1,4})$/.exec(use) ?? []
  const longest = Number(measure)
  if (!kind || longest < THING_LIMITS[0] || longest > THING_LIMITS[1]) return null
  if (kind.startsWith(MODEL)) return { kind, longest, model: kind.slice(MODEL.length) }
  return Object.hasOwn(OBJECTS, kind) ? { kind, longest } : null
}

const bodyOf = ({ points, color }: Lump): Body => {
  const corners = inThrees(points)
  const at = scale(corners.reduce(add, [0, 0, 0]), 1 / corners.length)
  return { hull: corners.flatMap((corner) => add(corner, scale(at, -1))), at, color }
}

// An own model as a module: what the physics, the sensors and the world take it for.
const moduleOfModel = ({ size, lumps, movers, isPlain }: Model): Module => ({
  size,
  shape: lumps.map(bodyOf),
  spots: {},
  modules: {},
  settings: {},
  material: 'plastic',
  isFixed: Boolean(movers),
  isLoose: true,
  isPainted: !isPlain,
  ...(movers ? { movers: movers.map((mover) => ({ shape: mover.lumps.map(bodyOf), path: mover.path })) } : {}),
})

const made = new WeakMap<object, Map<number, Module>>()

/**
 * The module of an object with one measure.
 * @param use - of the item, from `thingUse`
 * @param models - the person's own
 * @returns the module, the same one each time; undefined for anything else
 */
export function thingModule(use: string, models: Record<string, Model> = {}): Module | undefined {
  const { kind, longest, model } = readThingUse(use) ?? {}
  const source = model === undefined ? OBJECTS[kind ?? ''] : Object.hasOwn(models, model) ? models[model] : undefined
  if (!source || longest === undefined) return undefined
  const sizes = made.get(source) ?? new Map<number, Module>()
  made.set(source, sizes)
  const known = sizes.get(longest)
  if (known) return known
  const module = resized('lumps' in source ? moduleOfModel(source) : source, longest / Math.max(...source.size))
  sizes.set(longest, module)
  return module
}
