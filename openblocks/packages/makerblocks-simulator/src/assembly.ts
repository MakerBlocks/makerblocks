import { MATERIALS } from './materials'
import { PIECES, type Module, type Spot } from './modules'
import { readShapeUse } from './shapes'
import { MODEL_FILES, PATH_RATE, readThingUse, thingUse, type Model } from './things'
import { isTile, TILE_LOOKS, TILE_MARKERS, type TileColors, type TileLook, type TileMarker } from './tiles'
import {
  add,
  after,
  around,
  facing,
  NO_TURN,
  scale,
  turned,
  undo,
  unit,
  within,
  type Pose,
  type Turn,
  type Vector,
} from './vectors'

/**
 * Where an item is: standing free, or its anchor `by` on the spot `spot` of the item `to`, turned `roll` degrees around
 * that spot's axis.
 */
export type Place = Pose | Joined
export interface Joined {
  to: string
  spot: string
  by: string
  roll: number
}

/** A part of the wiring diagram (by its instance id) or a building piece. */
export interface AssemblyItem {
  id: string
  /** The module it is. */
  use: string
  color?: string
  /** What a world object is made of, one of `MATERIALS`; its kind says it when not given. */
  material?: string
  /** Whether it stays where it is, whatever pushes it; `isFixed` says it when not given. */
  fixed?: boolean
  /** How bright a lamp is, 0 to 100; `LAMP_LIGHT` when not given. */
  brightness?: number
  /**
   * What a mat or a picture shows: one of `PICTURES`, `own.<key>` of the assembly's `pictures`, or on a picture
   * `video.<key>` of its `videos`; what `shownOn` says when not given.
   */
  picture?: string
  /** It starts somewhere else at each run: up to so many millimetres to each side, turned to any side. */
  scatter?: number
  /** Of a tile: what is drawn on it, `line` when not given. Its walls are in its `use`: their height. */
  look?: TileLook
  /** Of a tile: its colours where they are not those of its look. The one of its coloured square is `color`. */
  colors?: TileColors
  /** Of a tile with a crossing. */
  marker?: TileMarker
  /** It was lifted off what it stood on, and keeps that height when it is moved or turned. Only of what stands free. */
  raised?: boolean
  place: Place
}

/** Where everything sits (docs/design-simulation.md): a project keeps it beside its wiring diagram. */
export interface Assembly {
  version: 1
  items: AssemblyItem[]
  /** The light of the room, 0 (dark) to 100; `ROOM_LIGHT` when not given. */
  light?: number
  /** The person's own pictures for mats and pictures: key -> a data URL. */
  pictures?: Record<string, string>
  /** The person's own videos for pictures: key -> a data URL. */
  videos?: Record<string, string>
  /** The person's own 3D models, by the key their items name: `model-<key>.<size>`. */
  models?: Record<string, Model>
}

export const ROOM_LIGHT = 50
export const LAMP_LIGHT = 60
/**
 * What a mat, a picture or a tile shows.
 * @param item - which one
 * @returns as its `picture`; the kind of a tile
 */
export function shownOn(item: AssemblyItem): string {
  const kind = readShapeUse(item.use)?.kind ?? ''
  return isTile(kind) ? kind : (item.picture ?? (kind === 'picture' ? 'landscape' : 'oval'))
}
/** The farthest a random start may be from the place given. */
export const MOST_SCATTER = 500

/** The module of an id: a bundled one, or the box that stands for a part without one. */
export type ModuleOf = (use: string) => Module | undefined

/** How far a spindle or knob is turned now, in degrees. */
export type DriveOf = (item: string, spot: Spot) => number

/** A place on a module where something can be joined. */
export interface Joint {
  name: string
  at: Vector
  axis: Vector
  spot: Spot
}

const JOINTS = new Set(['anchor', 'connector', 'spindle', 'swivel', 'knob'])
/** The way a plug goes into a socket: its upper side to the front of what the socket is on. */
const PLUGGED = 180
/** Every module can stand on something, also one whose file names no anchor. */
const BASE: Spot = { kind: 'anchor', at: [0, 0, 0], axis: [0, -1, 0] }
const NO_DRIVE: DriveOf = () => 0
/** Around a joint, half a turn that brings the two axes face to face. */
const FACE_TO_FACE: Turn = [0, 1, 0, 0]

export const EMPTY_ASSEMBLY: Assembly = { version: 1, items: [] }

const joints = new WeakMap<Module, Joint[]>()

/**
 * The places of a module where something can be joined. Those of a row are numbered from 1: `top.1`.
 * @param module - whose places
 * @returns its anchors, connectors, spindles, swivels and knobs
 */
export function jointsOf(module: Module): Joint[] {
  const known = joints.get(module)
  if (known) return known
  if (module.isLoose) return []
  const spots = Object.entries(module.spots).filter(([, { kind }]) => JOINTS.has(kind))
  if (!spots.some(([, { kind }]) => kind === 'anchor')) spots.unshift(['base', BASE])
  const list = spots.flatMap(([name, spot]) => {
    const axis = unit(spot.axis ?? [0, 1, 0])
    const { count, step = [0, 0, 0] } = spot
    if (count === undefined) return [{ name, at: spot.at, axis, spot }]
    return Array.from({ length: count }, (_, i) => ({
      name: `${name}.${i + 1}`,
      at: add(spot.at, scale(step, i)),
      axis,
      spot,
    }))
  })
  joints.set(module, list)
  return list
}

/**
 * A place of a module by its name.
 * @param module - whose place
 * @param name - as in `jointsOf`
 * @returns the joint, or undefined when the module has none of that name
 */
export const jointOf = (module: Module | undefined, name: string): Joint | undefined =>
  module && jointsOf(module).find((joint) => joint.name === name)

/**
 * Whether an item stays where it is, whatever pushes it: as chosen, or as its kind does. What was lifted would fall:
 * only what lies loose in the world does.
 * @param item - which one
 * @param module - what it is
 * @returns whether it does
 */
export function isFixed(item: AssemblyItem, module: Module | undefined): boolean {
  if (item.fixed !== undefined) return item.fixed
  return module?.isFixed === true || (item.raised === true && module?.isLoose !== true)
}

/**
 * Keep an angle in what a joint allows.
 * @param joint - the joint that is turned
 * @param roll - degrees
 * @returns the angle, -180 to 180
 */
export function allowedRoll(joint: Joint, roll: number): number {
  const round = ((((roll + 180) % 360) + 360) % 360) - 180
  const [least, most] = joint.spot.kind === 'swivel' ? (joint.spot.turn ?? [-180, 180]) : [-180, 180]
  return Math.min(most, Math.max(least, round))
}

/**
 * Where an item is when one of its anchors sits on a joint of another.
 * @param host - where the other item is
 * @param joint - the other item's joint
 * @param by - the item's own anchor
 * @param roll - how far it is turned around the joint, in degrees
 * @param drive - how far the joint itself is turned, in degrees
 * @returns the item's pose
 */
export function joinedPose(host: Pose, joint: Joint, by: Joint, roll: number, drive = 0): Pose {
  const place = within(host, { at: joint.at, turn: after(around(joint.axis, drive), facing(joint.axis)) })
  const turn = after(after(after(place.turn, around([0, 0, 1], roll)), FACE_TO_FACE), undo(facing(by.axis)))
  return { at: add(place.at, scale(turned(turn, by.at), -1)), turn }
}

/**
 * How to join a piece so that it keeps the way it faces as far as it can.
 * @param module - what is joined
 * @param turn - the way it faces before
 * @param grab - where it is held, in its own millimetres; of equally good anchors the nearest one is taken
 * @param host - where the other item is
 * @param joint - the other item's joint
 * @param isFree - whether an anchor of the piece holds nothing yet
 * @returns its anchor and the turn around the joint, or null when no anchor is free
 */
export function bestJoin(
  module: Module,
  turn: Turn,
  grab: Vector,
  host: Pose,
  joint: Joint,
  isFree: (anchor: string) => boolean = () => true,
): { by: string; roll: number } | null {
  let best: { by: string; roll: number } | null = null
  let least = Infinity
  // a plug goes only into a socket
  const kind = joint.spot.kind === 'connector' ? 'connector' : 'anchor'
  const anchors = jointsOf(module).filter(({ spot, name }) => spot.kind === kind && isFree(name))
  // what a servo works sits with that place on its spindle, and with another one elsewhere
  const isDriven = joint.spot.kind === 'spindle' && anchors.some(({ spot }) => spot.isDrive)
  for (const by of anchors) {
    if (Boolean(by.spot.isDrive) !== isDriven) continue
    const away = Math.hypot(by.at[0] - grab[0], by.at[1] - grab[1], by.at[2] - grab[2])
    for (const roll of kind === 'connector' ? [PLUGGED] : [0, 90, 180, -90]) {
      const now = joinedPose(host, joint, by, roll).turn
      const change = Math.acos(Math.min(1, Math.abs(now.reduce((sum, n, i) => sum + n * turn[i], 0))))
      // a different direction weighs more than any distance
      const cost = Math.round(change * 100) * 1e4 + away
      if (cost < least - 1e-6) {
        least = cost
        best = { by: by.name, roll }
      }
    }
  }
  return best
}

/**
 * Where every item is.
 * @param assembly - what is joined to what
 * @param moduleOf - what each item is
 * @param driveOf - how far spindles and knobs are turned
 * @returns item id -> pose
 */
export function posesOf(assembly: Assembly, moduleOf: ModuleOf, driveOf: DriveOf = NO_DRIVE): Map<string, Pose> {
  const items = new Map(assembly.items.map((item) => [item.id, item]))
  const poses = new Map<string, Pose>()
  const poseOf = (item: AssemblyItem): Pose => {
    const known = poses.get(item.id)
    if (known) return known
    const { place } = item
    let pose: Pose = { at: [0, 0, 0], turn: NO_TURN }
    poses.set(item.id, pose) // also ends a circle
    if ('to' in place) {
      const host = items.get(place.to)
      const joint = host && jointOf(moduleOf(host.use), place.spot)
      const by = jointOf(moduleOf(item.use), place.by)
      if (host && joint && by) {
        const isTurned = (joint.spot.kind === 'spindle' && !by.spot.isDrive) || joint.spot.kind === 'knob'
        const drive = isTurned ? driveOf(host.id, joint.spot) : 0
        pose = joinedPose(poseOf(host), joint, by, allowedRoll(joint, place.roll), drive)
      }
    } else {
      pose = place
    }
    poses.set(item.id, pose)
    return pose
  }
  for (const item of assembly.items) poseOf(item)
  return poses
}

/**
 * The room a module takes where it stands.
 * @param module - what stands there
 * @param pose - its place
 * @returns the least and the most x, y and z
 */
export function roomOf(module: Module, pose: Pose): { least: Vector; most: Vector } {
  const [width, height, depth] = module.size
  const least: Vector = [Infinity, Infinity, Infinity]
  const most: Vector = [-Infinity, -Infinity, -Infinity]
  for (const x of [-width / 2, width / 2]) {
    for (const y of [0, height]) {
      for (const z of [-depth / 2, depth / 2]) {
        const corner = add(pose.at, turned(pose.turn, [x, y, z]))
        corner.forEach((n, i) => {
          least[i] = Math.min(least[i], n)
          most[i] = Math.max(most[i], n)
        })
      }
    }
  }
  return { least, most }
}

const GAP = 12
const DEEPEST = 60

/**
 * A free place on the floor, to the right of the middle, near the front and the back of a board.
 * @param assembly - what is there
 * @param moduleOf - what each item is
 * @param module - what needs a place
 * @returns where it stands
 */
export function freePlace(assembly: Assembly, moduleOf: ModuleOf, module: Module): Pose {
  if (assembly.items.length === 0) return { at: [0, 0, 0], turn: NO_TURN }
  const taken = [...posesOf(assembly, moduleOf)].flatMap(([id, pose]) => {
    const used = moduleOf(assembly.items.find((item) => item.id === id)?.use ?? '')
    return used ? [roomOf(used, pose)] : []
  })
  const [width, , depth] = module.size
  const isFree = (x: number, z: number) =>
    taken.every(
      ({ least, most }) =>
        x - width / 2 >= most[0] + GAP ||
        x + width / 2 <= least[0] - GAP ||
        z - depth / 2 >= most[2] + GAP ||
        z + depth / 2 <= least[2] - GAP,
    )
  const last = Math.max(-DEEPEST / 2 + depth / 2, DEEPEST - depth / 2)
  for (let x = width / 2; ; x += 4) {
    for (let z = -DEEPEST / 2 + depth / 2; z <= last; z += 4) {
      if (isFree(x, z)) return { at: [x, 0, z], turn: NO_TURN }
    }
  }
}

/**
 * An item with everything that is joined to it.
 * @param assembly - what is joined to what
 * @param id - which one
 * @returns the ids, the item's first
 */
export function groupOf(assembly: Assembly, id: string): string[] {
  const group = [id]
  for (const at of group) {
    for (const { id: other, place } of assembly.items) {
      if ('to' in place && place.to === at && !group.includes(other)) group.push(other)
    }
  }
  return group
}

/**
 * The joints that hold something: `<item>:<joint>`.
 * @param assembly - what is joined to what
 * @returns both ends of every join
 */
export function takenJoints(assembly: Assembly): Set<string> {
  return new Set(
    assembly.items.flatMap(({ id, place }) =>
      'to' in place ? [`${place.to}:${place.spot}`, `${id}:${place.by}`] : [],
    ),
  )
}

// Pictures and videos that nothing shows any more leave with the change, and models that are nowhere.
function withItems(assembly: Assembly, items: AssemblyItem[]): Assembly {
  const { pictures, videos, models, ...rest } = assembly
  const shown = new Set(items.map(({ picture }) => picture))
  const used = new Set(items.map(({ use }) => readThingUse(use)?.model))
  return {
    ...rest,
    items,
    ...only('pictures', pictures, (key) => shown.has(`own.${key}`)),
    ...only('videos', videos, (key) => shown.has(`video.${key}`)),
    ...only('models', models, (key) => used.has(key)),
  }
}
function only<Name extends string, Value>(
  name: Name,
  all: Record<string, Value> | undefined,
  isUsed: (key: string) => boolean,
): Partial<Record<Name, Record<string, Value>>> {
  const keys = Object.keys(all ?? {})
  const left = keys.filter(isUsed)
  if (!all || left.length === 0) return {}
  // the same ones where all stay: whoever looks at them sees that nothing changed
  const kept = left.length === keys.length ? all : Object.fromEntries(left.map((key) => [key, all[key]]))
  return { [name]: kept } as Record<Name, Record<string, Value>>
}

/**
 * Put an item somewhere else; what is joined to it goes along.
 * @param assembly - what is joined to what
 * @param id - which one
 * @param place - its new place
 * @returns the new assembly; the same one when the item would be joined to itself
 */
export function moveItem(assembly: Assembly, id: string, place: Place): Assembly {
  if ('to' in place && groupOf(assembly, id).includes(place.to)) return assembly
  return withItems(
    assembly,
    assembly.items.map((item) => {
      if (item.id !== id) return item
      const { raised, ...rest } = item
      // what is joined is as high as the other one
      return { ...rest, ...(raised && !('to' in place) ? { raised } : {}), place }
    }),
  )
}

/**
 * The room that an item takes together with everything that is joined to it.
 * @param assembly - what is joined to what
 * @param id - which one
 * @param moduleOf - what each item is
 * @returns the least and the most x, y and z; null when nothing of it has a module
 */
export function roomOfGroup(
  assembly: Assembly,
  id: string,
  moduleOf: ModuleOf,
): { least: Vector; most: Vector } | null {
  const uses = new Map(assembly.items.map((item) => [item.id, item.use]))
  const poses = posesOf(assembly, moduleOf)
  const rooms = groupOf(assembly, id).flatMap((member) => {
    const module = moduleOf(uses.get(member) ?? '')
    const pose = poses.get(member)
    return module && pose ? [roomOf(module, pose)] : []
  })
  if (rooms.length === 0) return null
  const least = rooms[0].least.map((_, i) => Math.min(...rooms.map((room) => room.least[i]))) as Vector
  const most = rooms[0].most.map((_, i) => Math.max(...rooms.map((room) => room.most[i]))) as Vector
  return { least, most }
}

/**
 * Put what an item belongs to on the floor: up when a part of it is below, down when all of it is above and nobody
 * lifted it.
 * @param assembly - what is joined to what
 * @param id - which one
 * @param moduleOf - what each item is
 * @returns the new assembly; the same one when it stands already
 */
export function standItem(assembly: Assembly, id: string, moduleOf: ModuleOf): Assembly {
  const items = new Map(assembly.items.map((item) => [item.id, item]))
  let root = items.get(id)
  while (root && 'to' in root.place && items.has(root.place.to)) root = items.get(root.place.to)
  if (!root || 'to' in root.place) return assembly
  const above = roomOfGroup(assembly, root.id, moduleOf)?.least[1]
  if (above === undefined || Math.abs(above) < 1e-6 || (root.raised && above > 0)) return assembly
  const { at, turn } = root.place
  return moveItem(assembly, root.id, { at: [at[0], at[1] - above, at[2]], turn })
}

/**
 * Lift an item with everything that is joined to it, or put it down.
 * @param assembly - what is joined to what
 * @param id - an item that stands free
 * @param height - of its lowest point above the table, in millimetres; 0 or less puts it on the floor
 * @param moduleOf - what each item is
 * @returns the new assembly; the same one when the item is joined to another
 */
export function raiseItem(assembly: Assembly, id: string, height: number, moduleOf: ModuleOf): Assembly {
  const item = assembly.items.find((other) => other.id === id)
  const room = item && roomOfGroup(assembly, id, moduleOf)
  if (!item || !room || 'to' in item.place) return assembly
  const { raised: _, ...rest } = item
  const { at, turn } = item.place
  const place: Pose = { at: [at[0], at[1] + Math.max(0, height) - room.least[1], at[2]], turn }
  const next: AssemblyItem = { ...rest, ...(height > 0 ? { raised: true } : {}), place }
  return withItems(
    assembly,
    assembly.items.map((other) => (other === item ? next : other)),
  )
}

/**
 * Add a building piece.
 * @param assembly - what is joined to what
 * @param use - which one
 * @param place - where it goes
 * @returns the new assembly, and the piece's id
 */
export function addPiece(assembly: Assembly, use: string, place: Place): { assembly: Assembly; id: string } {
  const ids = new Set(assembly.items.map((item) => item.id))
  let n = 1
  // "+" is in no part's id, so a part placed later cannot have the same one; a world object keeps its id when its size
  // changes
  const [name] = use.split('.')
  // and a tile when it becomes another one
  const kind = isTile(name) ? 'tile' : name
  while (ids.has(`${kind}+${n}`)) n++
  const id = `${kind}+${n}`
  return { assembly: withItems(assembly, [...assembly.items, { id, use, place }]), id }
}

/**
 * Take an own 3D model into an assembly. It stays as long as something is made of it.
 * @param assembly - what is joined to what
 * @param model - what was read from the person's file
 * @returns the assembly with it, and the `use` of an item that is the model in its own size
 */
export function addModel(assembly: Assembly, model: Model): { assembly: Assembly; use: string } {
  const { models = {} } = assembly
  let key = Object.keys(models).find((one) => models[one].file === model.file)
  if (key !== undefined) return { assembly, use: thingUse(`model-${key}`, undefined, models) }
  for (let n = 1; key === undefined; n++) if (!(`own${n}` in models)) key = `own${n}`
  const all = { ...models, [key]: model }
  return { assembly: { ...assembly, models: all }, use: thingUse(`model-${key}`, undefined, all) }
}

/**
 * Show an own picture on a mat or a picture, or an own video on a picture.
 * @param assembly - what is joined to what
 * @param id - the item
 * @param url - a data URL
 * @returns the new assembly
 */
export function showPicture(assembly: Assembly, id: string, url: string): Assembly {
  const [list, name, prefix] = url.startsWith('data:video/')
    ? (['videos', 'video', 'video'] as const)
    : (['pictures', 'picture', 'own'] as const)
  const files = assembly[list] ?? {}
  let key = Object.keys(files).find((one) => files[one] === url)
  for (let n = 1; key === undefined; n++) if (!(`${name}${n}` in files)) key = `${name}${n}`
  return changeItem({ ...assembly, [list]: { ...files, [key]: url } }, id, { picture: `${prefix}.${key}` })
}

/**
 * The start of a run: what starts somewhere else each time has a place.
 * @param assembly - what is joined to what
 * @param random - 0 to 1, a new one at each call
 * @returns the assembly with those moved and turned on the spot
 */
export function scattered(assembly: Assembly, random: () => number = Math.random): Assembly {
  if (!assembly.items.some(({ scatter }) => scatter)) return assembly
  const items = assembly.items.map((item) => {
    const { place, scatter } = item
    if (!scatter || 'to' in place) return item
    const [x, z] = [place.at[0], place.at[2]].map((n) => n + (random() * 2 - 1) * scatter)
    const turn = after(around([0, 1, 0], random() * 360), place.turn)
    return { ...item, place: { at: [x, place.at[1], z] as Vector, turn } }
  })
  return { ...assembly, items }
}

/**
 * Give an item another colour, material or size, or fix it to the table.
 * @param assembly - what is joined to what
 * @param id - which one
 * @param change - what is different about it
 * @returns the new assembly
 */
export function changeItem(
  assembly: Assembly,
  id: string,
  change: Partial<Omit<AssemblyItem, 'id' | 'place'>>,
): Assembly {
  return withItems(
    assembly,
    assembly.items.map((item) => (item.id === id ? { ...item, ...change } : item)),
  )
}

/**
 * Take items out. What was joined to them stays where it was.
 * @param assembly - what is joined to what
 * @param isLeft - which items stay
 * @param moduleOf - what each item is
 * @param poses - where the items are
 * @returns the new assembly
 */
function without(
  assembly: Assembly,
  isLeft: (item: AssemblyItem) => boolean,
  moduleOf: ModuleOf,
  poses: Map<string, Pose>,
): Assembly {
  const left = new Map(assembly.items.filter(isLeft).map((item) => [item.id, item]))
  const items = [...left.values()].map((item) => {
    if (!('to' in item.place)) return item
    const host = left.get(item.place.to)
    const { spot, by } = item.place
    if (host && jointOf(moduleOf(host.use), spot) && jointOf(moduleOf(item.use), by)) return item
    return { ...item, place: poses.get(item.id) ?? { at: [0, 0, 0] as Vector, turn: NO_TURN } }
  })
  return items.length === assembly.items.length && items.every((item, i) => item === assembly.items[i])
    ? assembly
    : withItems(assembly, items)
}

/**
 * Remove a building piece. What was joined to it stays where it was.
 * @param assembly - what is joined to what
 * @param id - which one
 * @param moduleOf - what each item is
 * @param poses - where the items are
 * @returns the new assembly
 */
export function removeItem(
  assembly: Assembly,
  id: string,
  moduleOf: ModuleOf,
  poses = posesOf(assembly, moduleOf),
): Assembly {
  return without(assembly, (item) => item.id !== id, moduleOf, poses)
}

/** Of a wiring diagram: a header of a part in a socket of another; a module has a connector of the same name for each. */
interface Plug {
  part: string
  header: string
  into: { part: string; header: string }
}

/**
 * Make an assembly fit the wiring diagram: a new part gets a free place, one that is gone leaves.
 * @param assembly - what is joined to what
 * @param wired - the diagram's parts and their modules, the board first
 * @param moduleOf - what each item is
 * @param plugs - the diagram's plugs: what is plugged into something goes there when one of the two is new
 * @returns the assembly; the same one when nothing had to change
 */
export function fitAssembly(
  assembly: Assembly,
  wired: { id: string; use: string }[],
  moduleOf: ModuleOf,
  plugs: readonly Plug[] = [],
): Assembly {
  const uses = new Map(wired.map(({ id, use }) => [id, use]))
  const poses = posesOf(assembly, moduleOf)
  const isPiece = ({ id, use }: AssemblyItem) =>
    id.includes('+') &&
    (PIECES.includes(use) ||
      readShapeUse(use) !== null ||
      (readThingUse(use) !== null && moduleOf(use) !== undefined))
  let fitted = assembly
  if (assembly.items.some(({ id, use }) => uses.has(id) && uses.get(id) !== use)) {
    fitted = withItems(
      assembly,
      assembly.items.map((item) => ({ ...item, use: uses.get(item.id) ?? item.use })),
    )
  }
  fitted = without(fitted, (item) => isPiece(item) || uses.has(item.id), moduleOf, poses)
  for (const { id, use } of wired) {
    const module = moduleOf(use)
    if (!module || fitted.items.some((item) => item.id === id)) continue
    fitted = withItems(fitted, [...fitted.items, { id, use, place: freePlace(fitted, moduleOf, module) }])
  }
  const known = new Set(assembly.items.map(({ id }) => id))
  const hasSpot = (id: string, name: string) => jointOf(moduleOf(uses.get(id) ?? ''), name)?.spot.kind === 'connector'
  for (const { part, header, into } of plugs) {
    if (known.has(part) && known.has(into.part)) continue
    if (hasSpot(part, header) && hasSpot(into.part, into.header))
      fitted = moveItem(fitted, part, { to: into.part, spot: into.header, by: header, roll: PLUGGED })
  }
  return fitted
}

/** More than this is no construction of a person but a broken or hostile file. */
const MOST_ITEMS = 1000
const isNumbers = (value: unknown, count: number): value is number[] =>
  Array.isArray(value) &&
  value.length === count &&
  value.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e5)
const isVector = (value: unknown): value is Vector => isNumbers(value, 3)
const isWithin = (value: unknown, most: number): value is number =>
  typeof value === 'number' && value >= 0 && value <= most
/** A picture is made small before it goes in: more than this is not ours. */
const MOST_PICTURE = 1e6
const isName = (value: unknown): value is string => typeof value === 'string' && /^[\w.+-]{1,80}$/.test(value)

/** The file of a model, as text: about 6 MB of it. */
const MOST_FILE = 8.5e6
const MOST_MODELS = 20
const MOST_VIDEOS = 5
const MOST_LUMPS = 64
const MOST_CORNERS = 200
const MOST_MOVERS = 32
const MOST_SECONDS = 60

const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
// The colours of a tile; those that are none are left out.
function readColors(raw: unknown): TileColors {
  const { line, ground, wall } = (raw ?? {}) as Record<string, unknown>
  return {
    ...(isColor(line) ? { line } : {}),
    ...(isColor(ground) ? { ground } : {}),
    ...(isColor(wall) ? { wall } : {}),
  }
}
const isManyNumbers = (value: unknown, by: number, most: number): value is number[] =>
  Array.isArray(value) &&
  value.length % by === 0 &&
  value.length > 0 &&
  value.length <= most * by &&
  isNumbers(value, value.length)

// The lumps of a model's file part, null when they are none.
function readLumps(raw: unknown): Model['lumps'] | null {
  if (!Array.isArray(raw) || raw.length > MOST_LUMPS) return null
  const lumps = (raw as (Partial<Model['lumps'][number]> | null)[]).map((lump) => {
    const { points, color } = lump ?? {}
    return isManyNumbers(points, 3, MOST_CORNERS) && points.length >= 12 && isColor(color) ? { points, color } : null
  })
  return lumps.includes(null) ? null : (lumps as Model['lumps'])
}

// A model of a project's file, null when it is none.
function readModel(raw: unknown): Model | null {
  const { name, file, size, scale: by, shift, lumps: list, movers: moving, isPlain } = (raw ?? {}) as Partial<Model>
  const lumps = readLumps(list)
  const kinds = Object.keys(MODEL_FILES).map((kind) => kind.replace(/[+/]/g, '\\$&'))
  const isFile =
    typeof file === 'string' &&
    file.length <= MOST_FILE &&
    new RegExp(`^data:(${kinds.join('|')});base64,[\\w+/=]+$`).test(file)
  if (typeof name !== 'string' || !isFile || !lumps || !isVector(size) || !isVector(shift)) return null
  if (typeof by !== 'number' || !(by > 0 && by < 1e9) || !size.every((n) => n >= 0) || Math.max(...size) <= 0)
    return null
  const movers = (Array.isArray(moving) ? moving.slice(0, MOST_MOVERS) : []).map(
    (mover: Partial<NonNullable<Model['movers']>[number]> | null) => {
      const own = readLumps(mover?.lumps)
      return own && isManyNumbers(mover?.path, 7, MOST_SECONDS * PATH_RATE) ? { lumps: own, path: mover.path } : null
    },
  )
  if (movers.includes(null) || lumps.length + movers.length === 0) return null
  return {
    name: name.slice(0, 80),
    file,
    size,
    scale: by,
    shift,
    lumps,
    ...(movers.length > 0 ? { movers: movers as NonNullable<Model['movers']> } : {}),
    ...(isPlain === true ? { isPlain } : {}),
  }
}

/**
 * Read the assembly of a project.
 * @param raw - what the file has
 * @returns the assembly, or null when it is not one
 */
export function readAssembly(raw: unknown): Assembly | null {
  const {
    version,
    items: list,
    light,
    pictures: shown,
    videos: filmed,
    models: brought,
  } = (raw ?? {}) as Partial<Assembly>
  if (version !== 1 || !Array.isArray(list) || list.length > MOST_ITEMS) return null
  const items: AssemblyItem[] = []
  const hosts = new Map<string, string>()
  for (const item of list as (Partial<Record<keyof AssemblyItem, unknown>> | null)[]) {
    const { id, use, color, material, fixed, brightness, picture, scatter, raised } = item ?? {}
    const colors = readColors(item?.colors)
    const look = TILE_LOOKS.find((one) => one === item?.look)
    const marker = TILE_MARKERS.find((one) => one === item?.marker)
    const place = item?.place as Place | null | undefined
    if (!isName(id) || !isName(use) || hosts.has(id) || !place || typeof place !== 'object') return null
    const own = {
      ...(isColor(color) ? { color } : {}),
      ...(typeof material === 'string' && Object.hasOwn(MATERIALS, material) ? { material } : {}),
      ...(typeof fixed === 'boolean' ? { fixed } : {}),
      ...(isWithin(brightness, 100) ? { brightness } : {}),
      ...(isName(picture) ? { picture } : {}),
      ...(isWithin(scatter, MOST_SCATTER) ? { scatter } : {}),
      ...(look ? { look } : {}),
      ...(marker ? { marker } : {}),
      ...(Object.keys(colors).length > 0 ? { colors } : {}),
    }
    if ('to' in place) {
      const { to, spot, by, roll } = place
      if (!isName(to) || !isName(spot) || !isName(by) || !isNumbers([roll], 1)) return null
      hosts.set(id, to)
      items.push({ id, use, ...own, place: { to, spot, by, roll } })
    } else {
      const { at, turn } = place
      if (!isNumbers(at, 3) || !isNumbers(turn, 4) || Math.abs(Math.hypot(...turn) - 1) > 0.01) return null
      hosts.set(id, '')
      items.push({ id, use, ...own, ...(raised === true ? { raised } : {}), place: { at, turn } })
    }
  }
  for (const id of hosts.keys()) {
    let steps = 0
    for (let at = hosts.get(id); at; at = hosts.get(at)) if (++steps > items.length) return null
  }
  const filesOf = (raw: unknown, most: number, kinds: RegExp) =>
    Object.entries((raw ?? {}) as Record<string, unknown>).filter((entry): entry is [string, string] => {
      const [key, url] = entry
      return /^\w{1,30}$/.test(key) && typeof url === 'string' && url.length <= most && kinds.test(url)
    })
  const pictures = filesOf(shown, MOST_PICTURE, /^data:image\/(png|jpeg|webp);base64,[\w+/=]+$/)
  const videos = filesOf(filmed, MOST_FILE, /^data:video\/(mp4|webm|ogg|quicktime);base64,[\w+/=]+$/).slice(
    0,
    MOST_VIDEOS,
  )
  const models = Object.entries((brought ?? {}) as Record<string, unknown>)
    .slice(0, MOST_MODELS)
    .flatMap(([key, value]) => {
      const model = /^\w{1,30}$/.test(key) ? readModel(value) : null
      return model ? [[key, model] as const] : []
    })
  return {
    version: 1,
    items,
    ...(isWithin(light, 100) ? { light } : {}),
    ...(pictures.length > 0 ? { pictures: Object.fromEntries(pictures) } : {}),
    ...(videos.length > 0 ? { videos: Object.fromEntries(videos) } : {}),
    ...(models.length > 0 ? { models: Object.fromEntries(models) } : {}),
  }
}
