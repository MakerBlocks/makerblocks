import { parseYaml } from '@makerblocks/boards'
import { BEHAVIOURS } from './devices'
import { readLook, type LookPart } from './looks'
import { MATERIALS } from './materials'
import type { Setting } from './types'
import {
  after,
  NO_TURN,
  standing,
  around,
  facing,
  seenFrom,
  unit,
  within,
  type Pose,
  type Turn,
  type Vector,
} from './vectors'

/**
 * A simple body of a module's shape, in millimetres: x to the right, y up, z to the front; `at` is its middle, `axis`
 * the direction it stands in where that is not up.
 */
export type Body = {
  at: Vector
  color: string
  axis?: Vector
  /** Without an axis: how far it is turned around y, in degrees. */
  yaw?: number
  /** Its own friction, whatever it touches: a tyre, the ball of a castor. */
  grip?: number
  /** Its upper side shows the picture of its item: a ramp or a bridge with a line. */
  isPrinted?: true
} & (
  | { box: Vector }
  /** its width and height; it stands along y */
  | { cylinder: [number, number] }
  /** its width below, its width above and its height */
  | { cone: Vector }
  | { sphere: number }
  /** a pipe: its width outside, its width inside and its height */
  | { tube: Vector }
  /** width, height and depth; the point is above the middle */
  | { pyramid: Vector }
  /** width, height and depth; it rises to the back */
  | { ramp: Vector }
  /** what bulges around these points: x, y and z of one after the other */
  | { hull: number[] }
)

const BODIES = ['box', 'cylinder', 'cone', 'sphere', 'tube', 'pyramid', 'ramp']

export const SPOT_KINDS = [
  'surface',
  'light',
  'button',
  'knob',
  'lever',
  'spindle',
  'swivel',
  'touch',
  'eye',
  'anchor',
  'connector',
  'pen',
  'stick',
] as const

/** A named place on a module: a screen's surface, a light, a spindle. */
export interface Spot {
  kind: (typeof SPOT_KINDS)[number]
  at: Vector
  axis?: Vector
  size?: [number, number]
  /** A surface with a size of its own, `millimetres` in the state of its device: `at` is the middle of its front edge. */
  isPaper?: boolean
  /** The same for a screen whose glass is as large as the chosen one's: `at` is the middle of the left edge of its picture. */
  isGlass?: boolean
  /** How round the corners of a surface are, in millimetres; half its width makes it a circle. */
  corner?: number
  /** What a light without colours of its own shines in; `LIT` when not given. */
  color?: string
  /** The next one of several (the lights of a strip, the holes of a beam). */
  step?: Vector
  /** How many anchors there are in the row. */
  count?: number
  /** How far a knob or a swivel turns, in degrees. */
  turn?: [number, number]
  /** How far a lever or the knob of a slide potentiometer is pushed from its first place to its last, in millimetres. */
  slide?: Vector
  /** How far a lever leans to the left, and when it is on to the right, or a stick to every side, in degrees. */
  tilt?: number
  /** Which of several switches or buttons of its device this one is. */
  of?: string
  /**
   * What turns with a spindle, in the spot's own frame: z along its axis, y up (to the back when the axis points up or down) at
   * a servo's 90 degrees, x to the right for someone the axis points at. Without it: a servo's horn.
   */
  arm?: Body[]
  /** How what turns with a spindle is drawn in the 3D view in place of its `arm`: only seen, never touched. */
  armLook?: LookPart[]
  /** A spindle that is the other end of another one's shaft. */
  endOf?: string
  /** A spindle that another one of the module turns by gears. */
  gearedTo?: string
  /** How far it turns for each degree of that one, below 0 the other way round, each around its own axis. Without it: -1. */
  ratio?: number
  /**
   * What moves when a button is pressed, in the same frame as an `arm`, and how far. Without it: a round black cap as wide as
   * `size` that moves 0.7 mm. The knob and the lever have one too.
   */
  cap?: LookPart[]
  travel?: number
  /** An anchor that takes the turn of the spindle it sits on: it moves the module's jaws, the module itself stays. */
  isDrive?: boolean
}

/** A part of a module that a servo slides to and fro: at 0 degrees where the shape has it, at 180 `travel` away. */
export interface Jaw {
  shape: Body[]
  /** The direction it opens. */
  axis: Vector
  /** Millimetres. */
  travel: number
}

/** A part of a module that moves by itself, over and over: an own model with an animation. */
export interface Mover {
  shape: Body[]
  /** Where it is, `PATH_RATE` times a second: x, y, z and a quaternion, one place after the other; it starts at none. */
  path: number[]
}

/**
 * What an inner module's pin is joined to: a GPIO, a supply, the GPIO a board setting names, `{ pin }`: whatever that pin of the module
 * around it is joined to, or `{ module, out }`: an output of a module beside it.
 */
export type Join =
  number | 'gnd' | '3v3' | { setting: string; default: number } | { pin: string } | { module: string; out: string }

export interface InnerModule {
  use: string
  name: string
  at: Vector
  /** The way its own up points, and how far it is turned around that, in degrees; `turn` is both. */
  axis?: Vector
  yaw?: number
  turn: Turn
  connect: Record<string, Join>
  /** The module before it in the list that carries it on its spindle: `at` is where it is while that one is at 90 degrees. */
  on?: string
}

/** A module: a part, a board, or something made of them (docs/design-simulation.md). */
export interface Module {
  size: Vector
  /** What it is for everything that touches or measures it, and how it is drawn when it has no `look`. */
  shape: Body[]
  /** How it is drawn in the 3D view in place of its `shape`: only seen, never touched. */
  look?: LookPart[]
  spots: Record<string, Spot>
  /** The behaviour, its settings, and which of the part's pins are the behaviour's (the same names when not given). */
  behaviour?: {
    is: string
    pins: Record<string, string>
    /** The outputs that other parts run on: the behaviour's name -> the part's pin. */
    outs?: Record<string, string>
    settings: Record<string, Setting | number[] | string[]>
  }
  modules: Record<string, InnerModule>
  jaws?: Jaw[]
  movers?: Mover[]
  /** Only an object of the world: what it is made of when the item does not say, one of `MATERIALS`. */
  material?: string
  /** Stands still when the item does not say. */
  isFixed?: boolean
  /** Its colours are those of its picture: an item's own does not change them. */
  isPainted?: boolean
  /** Lies loose, never snaps to anything. */
  isLoose?: boolean
  /** Only marks a place: nothing touches it. */
  isZone?: boolean
  /** The side a flat drawing shows; from above when not given. The left and right are the module's own (it faces z). */
  seen?: Side
  /** A board's settings that its firmware reads: id -> the value that stands for "nothing chosen". */
  settings: Record<string, Setting>
  /** A board's sockets for a ribbon cable, by their pad in the wiring diagram: lead -> the GPIO it is on. */
  ribbons?: Record<string, Record<string, number>>
  /** The resistors on a board that pull a GPIO to 3.3 V, in ohms. */
  pulls?: Record<number, number>
}

/** The usual light of a plain LED: red. */
export const LIT = '#ff6a55'

/** The arm on a servo's spindle, in the spindle's frame: how it is drawn, and what it hits. */
export const HORN: readonly Body[] = [
  { box: [4, 14, 1.8], at: [0, 7, -0.9], color: '#f4f6f9' },
  { cylinder: [6, 1.8], at: [0, 0, -0.9], axis: [0, 0, 1], color: '#f4f6f9' },
]

/**
 * The colour of a body of a module whose item has a colour of its own: that takes the place of the first body's colour.
 * @param module - what the item is
 * @param body - one of its bodies
 * @param color - the item's own, if it has one
 * @returns its colour
 */
export const colorOf = (module: Module, body: Body, color?: string): string =>
  color !== undefined && !module.isPainted && body.color === module.shape[0].color ? color : body.color

export const SIDES = ['above', 'front', 'left', 'right'] as const
export type Side = (typeof SIDES)[number]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isVector = (value: unknown): value is Vector =>
  Array.isArray(value) && value.length === 3 && value.every((n) => typeof n === 'number' && Number.isFinite(n))

/** The looks that modules share, as their files have them. */
const LOOKS = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('../modules/looks/*.yaml', { query: '?raw', import: 'default', eager: true }),
  ).map(([file, text]): [string, unknown] => {
    const id = file.replace(/^.*\/(.*)\.yaml$/, '$1')
    const raw: unknown = parseYaml(text, `look ${id}`)
    if (!isRecord(raw) || raw.look !== 1) throw new Error(`look ${id}: "look: 1" is missing`)
    return [id, raw.parts]
  }),
)

const lookWith = (id: string): unknown => (Object.hasOwn(LOOKS, id) ? LOOKS[id] : undefined)

/** The ids of the looks that modules share. */
export const LOOK_IDS: readonly string[] = Object.keys(LOOKS).sort()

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
  const known = new Set([
    'module',
    'size',
    'shape',
    'look',
    'spots',
    'behaviour',
    'modules',
    'seen',
    'settings',
    'jaws',
    'material',
    'fixed',
    'ribbons',
    'pulls',
  ])
  for (const key of Object.keys(raw)) if (!known.has(key)) fail(`unknown key "${key}"`)
  if (raw.module !== 1) fail('"module: 1" is missing')
  if (!isVector(raw.size)) fail('"size" must be three numbers')
  const shape = (raw.shape ?? []) as Body[]
  const spots = (raw.spots ?? {}) as Record<string, Spot>
  for (const body of [shape, ...Object.values(spots).map(({ arm }) => arm ?? [])].flat()) {
    if (!isVector(body.at) || !BODIES.some((kind) => kind in body))
      fail(`a body needs "at" and one of ${BODIES.join(', ')}`)
  }
  if (raw.seen !== undefined && !SIDES.includes(raw.seen as Side)) fail(`cannot be seen from "${raw.seen as string}"`)
  const drawn = (list: unknown): LookPart[] => {
    try {
      return readLook(list, lookWith)
    } catch (error) {
      return fail((error as Error).message)
    }
  }
  for (const spot of Object.values(spots)) {
    if (spot.cap) spot.cap = drawn(spot.cap)
    if (spot.armLook) spot.armLook = drawn(spot.armLook)
  }
  for (const [name, spot] of Object.entries(spots)) {
    if (!SPOT_KINDS.includes(spot.kind) || !isVector(spot.at)) fail(`spot "${name}" needs a known "kind", and "at"`)
    // one number for what is as wide as it is high
    if (typeof spot.size === 'number') spot.size = [spot.size, spot.size]
  }
  let behaviour: Module['behaviour']
  if (isRecord(raw.behaviour)) {
    const { is, pins, outs, ...settings } = raw.behaviour
    if (typeof is !== 'string' || !Object.hasOwn(BEHAVIOURS, is)) fail(`no behaviour "${String(is)}"`)
    behaviour = {
      is: is as string,
      pins: (pins ?? {}) as Record<string, string>,
      ...(outs ? { outs: outs as Record<string, string> } : {}),
      settings: settings as Record<string, Setting>,
    }
  }
  const modules: Record<string, InnerModule> = {}
  for (const [name, inner] of Object.entries((raw.modules ?? {}) as Record<string, Partial<InnerModule>>)) {
    if (typeof inner.use !== 'string' || !isVector(inner.at)) return fail(`module "${name}" needs "use" and "at"`)
    const { axis, yaw, on } = inner
    if (on !== undefined && !Object.hasOwn(modules, on)) fail(`module "${name}" is on none before it`)
    if (axis !== undefined && !isVector(axis)) return fail(`module "${name}" has no "axis" of three numbers`)
    const spin = yaw ? around([0, 1, 0], yaw) : NO_TURN
    modules[name] = {
      ...{ use: inner.use, at: inner.at, name: inner.name ?? name, connect: inner.connect ?? {} },
      ...{ axis, yaw, turn: axis ? after(standing(axis), spin) : spin },
      ...(on === undefined ? {} : { on }),
    }
  }
  const jaws = raw.jaws as Jaw[] | undefined
  for (const jaw of jaws ?? []) {
    if (!isVector(jaw.axis) || typeof jaw.travel !== 'number' || !Array.isArray(jaw.shape))
      fail('a jaw needs "shape", "axis" and "travel"')
  }
  let look: LookPart[] | undefined
  if (raw.look !== undefined) {
    // an object of the world changes its size, and a look does not
    if (raw.material !== undefined) fail('an object of the world has no "look"')
    look = drawn(raw.look)
  }
  const settings = (raw.settings ?? {}) as Module['settings']
  const seen = raw.seen as Side | undefined
  const module = {
    size: raw.size as Vector,
    shape,
    spots,
    behaviour,
    modules,
    seen,
    settings,
    ...(jaws ? { jaws } : {}),
    ...(look ? { look } : {}),
    ...(raw.ribbons ? { ribbons: raw.ribbons as Module['ribbons'] } : {}),
    ...(raw.pulls ? { pulls: raw.pulls as Module['pulls'] } : {}),
  }
  if (raw.material === undefined) return module
  if (typeof raw.material !== 'string' || !Object.hasOwn(MATERIALS, raw.material)) return fail('unknown "material"')
  return { ...module, material: raw.material, isFixed: raw.fixed === true, isLoose: true }
}

const parseAll = (files: Record<string, string>): Record<string, Module> =>
  Object.fromEntries(
    Object.entries(files).map(([file, text]) => {
      const id = file.replace(/^.*\/(.*)\.yaml$/, '$1')
      return [id, parseModule(id, text)]
    }),
  )

const pieces = parseAll(
  import.meta.glob<string>('../modules/pieces/*.yaml', { query: '?raw', import: 'default', eager: true }),
)

/** The modules that come with the simulator, by the id of the part, board or building piece they describe. */
export const MODULES: Readonly<Partial<Record<string, Module>>> = {
  ...parseAll(import.meta.glob<string>('../modules/*.yaml', { query: '?raw', import: 'default', eager: true })),
  ...pieces,
}

/**
 * The id of the device of a module inside another one.
 * @param outer - the device of the module it is in, or the item of the outermost
 * @param name - its name there
 * @returns `board/leg`, `board/panel/left`, or `car/wheel` for the wheel of a part called `car`
 */
export const innerDevice = (outer: string, name: string): string => `${outer}/${name}`

/**
 * What a device belongs to.
 * @param device - its id
 * @returns the item of the outermost module it is in: `board`, or a part
 */
export const itemOf = (device: string): string => device.split('/', 1)[0]

/** A module inside another one, however deep. */
export interface Inside {
  /** The names on the way to it: `screen`, or `panel/left`. */
  path: string
  use: string
  name: string
  module: Module
  /** Where it is in the outermost module. */
  pose: Pose
  /** What its pins are joined to there; `{ pin }` is a pin of the outermost module, `{ module }` the path of one in it. */
  connect: Record<string, Join>
}

/**
 * All modules in a module, and those in them.
 * @param module - the outermost one
 * @returns them, each after the one it is in
 */
export function insideOf(module: Module): Inside[] {
  return Object.entries(module.modules).flatMap(([path, { use, name, at, turn, connect }]) => {
    const own = MODULES[use]
    if (!own) return []
    const pose = { at, turn }
    const deeper = insideOf(own).map((inner): Inside => {
      const joined = Object.entries(inner.connect).flatMap(([pin, join]): [string, Join][] => {
        if (typeof join !== 'object' || 'setting' in join) return [[pin, join]]
        if ('module' in join) return [[pin, { ...join, module: `${path}/${join.module}` }]]
        return Object.hasOwn(connect, join.pin) ? [[pin, connect[join.pin]]] : []
      })
      return {
        ...inner,
        path: `${path}/${inner.path}`,
        pose: within(pose, inner.pose),
        connect: Object.fromEntries(joined),
      }
    })
    return [{ path, use, name, module: own, pose, connect }, ...deeper]
  })
}

/**
 * What sits on the spindle of a module inside another one.
 * @param outer - the module around both
 * @param carrier - the name of the one with the spindle
 * @returns the name of each, and where it is in the spindle's own frame
 */
export function ridersOf(outer: Module, carrier: string): { name: string; pose: Pose }[] {
  return Object.entries(outer.modules).flatMap(([name, inner]) => {
    const host = outer.modules[carrier]
    const spindle = Object.values(MODULES[host.use]?.spots ?? {}).find(
      ({ kind, endOf, gearedTo }) => kind === 'spindle' && !endOf && !gearedTo,
    )
    if (inner.on !== carrier || !spindle) return []
    const frame = within(host, { at: spindle.at, turn: facing(unit(spindle.axis ?? [0, 1, 0])) })
    return [{ name, pose: seenFrom(frame, inner) }]
  })
}

/** The ready-made objects of the world in their own size, by their id. */
export const OBJECTS: Readonly<Partial<Record<string, Module>>> = parseAll(
  import.meta.glob<string>('../modules/objects/*.yaml', { query: '?raw', import: 'default', eager: true }),
)

/** The constructor's building pieces: the ids of modules, in the order they are offered. */
export const PIECES: readonly string[] = [
  'beam-3',
  'beam-5',
  'beam-9',
  'beam-15',
  'plate-5x5',
  'plate-9x5',
  'plate-15x9',
  'bracket',
  'post',
  'turntable',
  'hinge',
  'wheel',
  'wheel-65',
  'caster',
  'pen',
  'ball',
  'housing',
  'gripper',
]
