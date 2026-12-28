import { parseYaml } from '@makerblocks/boards'
import { BEHAVIOURS } from './devices'
import type { Setting } from './types'

export type Vector = [number, number, number]

/** A simple body of a module's shape, in millimetres: x to the right, y up, z to the front; `at` is its middle. */
export type Body = { at: Vector; color: string } & ({ box: Vector } | { cylinder: [number, number] })

export const SPOT_KINDS = ['surface', 'light', 'button', 'knob', 'spindle', 'eye', 'anchor', 'connector'] as const

/** A named place on a module: a screen's surface, a light, a spindle. */
export interface Spot {
  kind: (typeof SPOT_KINDS)[number]
  at: Vector
  axis?: Vector
  size?: [number, number]
  /** The next one of several (the lights of a strip). */
  step?: Vector
  /** How far a knob turns, in degrees. */
  turn?: [number, number]
}

/** What an inner module's pin is joined to: a GPIO, a supply, or the GPIO a board setting names. */
export type Join = number | 'gnd' | '3v3' | { setting: string; default: number }

export interface InnerModule {
  use: string
  name: string
  at: Vector
  connect: Record<string, Join>
}

/** A module: a part, a board, or something made of them (docs/design-simulation.md). */
export interface Module {
  size: Vector
  shape: Body[]
  spots: Record<string, Spot>
  /** The behaviour, its settings, and which of the part's pins are the behaviour's (the same names when not given). */
  behaviour?: { is: string; pins: Record<string, string>; settings: Record<string, Setting | number[]> }
  modules: Record<string, InnerModule>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isVector = (value: unknown): value is Vector =>
  Array.isArray(value) && value.length === 3 && value.every((n) => typeof n === 'number' && Number.isFinite(n))

/**
 * Read a module file.
 * @param id - whose file it is: the part or board
 * @param text - its YAML
 * @returns what it describes, checked
 * @throws {Error} that says what is wrong with it
 */
export function parseModule(id: string, text: string): Module {
  const fail = (what: string): never => {
    throw new Error(`module ${id}: ${what}`)
  }
  const raw: unknown = parseYaml(text, `module ${id}`)
  if (!isRecord(raw)) return fail('is not a list of keys')
  const known = new Set(['module', 'size', 'shape', 'spots', 'behaviour', 'modules'])
  for (const key of Object.keys(raw)) if (!known.has(key)) fail(`unknown key "${key}"`)
  if (raw.module !== 1) fail('"module: 1" is missing')
  if (!isVector(raw.size)) fail('"size" must be three numbers')
  const shape = (raw.shape ?? []) as Body[]
  for (const body of shape) {
    if (!isVector(body.at) || !('box' in body || 'cylinder' in body))
      fail('a body needs "at" and "box" or "cylinder"')
  }
  const spots = (raw.spots ?? {}) as Record<string, Spot>
  for (const [name, spot] of Object.entries(spots)) {
    if (!SPOT_KINDS.includes(spot.kind) || !isVector(spot.at)) fail(`spot "${name}" needs a known "kind", and "at"`)
  }
  let behaviour: Module['behaviour']
  if (isRecord(raw.behaviour)) {
    const { is, pins, ...settings } = raw.behaviour
    if (typeof is !== 'string' || !Object.hasOwn(BEHAVIOURS, is)) fail(`no behaviour "${String(is)}"`)
    behaviour = {
      is: is as string,
      pins: (pins ?? {}) as Record<string, string>,
      settings: settings as Record<string, Setting>,
    }
  }
  const modules: Record<string, InnerModule> = {}
  for (const [name, inner] of Object.entries((raw.modules ?? {}) as Record<string, Partial<InnerModule>>)) {
    if (typeof inner.use !== 'string' || !isVector(inner.at)) return fail(`module "${name}" needs "use" and "at"`)
    modules[name] = { use: inner.use, at: inner.at, name: inner.name ?? name, connect: inner.connect ?? {} }
  }
  return { size: raw.size as Vector, shape, spots, behaviour, modules }
}

const files = import.meta.glob<string>('../modules/*.yaml', { query: '?raw', import: 'default', eager: true })

/** The modules that come with the simulator, by the id of the part or board they describe. */
export const MODULES: Readonly<Partial<Record<string, Module>>> = Object.fromEntries(
  Object.entries(files).map(([file, text]) => {
    const id = file.replace(/^.*\/(.*)\.yaml$/, '$1')
    return [id, parseModule(id, text)]
  }),
)
