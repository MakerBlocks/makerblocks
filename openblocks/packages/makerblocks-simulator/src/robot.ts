import { groupOf, isFixed, moveItem, posesOf, roomOfGroup, type Assembly, type ModuleOf } from './assembly'
import { insideOf, type Module } from './modules'
import { tilesOf } from './route'
import { readShapeUse } from './shapes'
import { BLOCK, cellsOf, isTile, TILES } from './tiles'
import { add, after, around, dot, scale, seenFrom, turned, unit, within, type Pose, type Vector } from './vectors'

/** A robot of the world: everything that is joined to what its motors are on. */
export interface Robot {
  /** The item that carries the others. */
  root: string
  /** What is meant by where it is: the middle of the sensors that look at the floor, else its own middle; low down. */
  point: Vector
  /** The way it drives, level. */
  ahead: Vector
  /** Half of what it is wide or long, whichever is less. */
  reach: number
  /** Its middle, on the floor. */
  middle: Vector
}

/** What moves a robot, and how sure that is. */
const DRIVES: Readonly<Record<string, number>> = { motor: 3, 'pybit-chip': 3, stepper: 1, servo: 1 }
/** Servos that are built in are legs. */
const LEGS = 2
/** Nearer than this to the middle, in millimetres, sensors do not say where the front is. */
const FRONT = 5

const level = ([x, , z]: Vector): Vector => [x, 0, z]

function driveOf(module: Module): number {
  const own = DRIVES[module.behaviour?.is ?? ''] ?? 0
  const inner = insideOf(module).map(({ module: one }) => {
    const { is } = one.behaviour ?? { is: '' }
    return is === 'servo' ? LEGS : (DRIVES[is] ?? 0)
  })
  return Math.max(own, ...inner)
}

// The places a module looks from, and the ways.
function eyesOf(module: Module, pose: Pose): { at: Vector; way: Vector }[] {
  const all = [{ module, pose }, ...insideOf(module).map((inner) => ({ ...inner, pose: within(pose, inner.pose) }))]
  return all.flatMap(({ module: one, pose: place }) =>
    Object.values(one.spots)
      .filter(({ kind }) => kind === 'eye')
      .map(({ at, axis = [0, 1, 0] }) => ({
        at: within(place, { at, turn: place.turn }).at,
        way: turned(place.turn, unit(axis)),
      })),
  )
}
const middleOf = (points: Vector[]): Vector =>
  scale(
    points.reduce((sum, at) => add(sum, at), [0, 0, 0]),
    1 / points.length,
  )

/**
 * Find the robot of a world.
 * @param assembly - what there is
 * @param moduleOf - what each item is
 * @returns the one with motors, else the one with legs or servos; null when nothing drives
 */
export function robotOf(assembly: Assembly, moduleOf: ModuleOf): Robot | null {
  const poses = posesOf(assembly, moduleOf)
  const items = new Map(assembly.items.map((item) => [item.id, item]))
  let best: { root: string; members: string[]; drive: number } | null = null
  for (const item of assembly.items) {
    if ('to' in item.place || isTile(readShapeUse(item.use)?.kind) || isFixed(item, moduleOf(item.use))) continue
    const members = groupOf(assembly, item.id)
    const drives = members.map((id) => {
      const module = moduleOf(items.get(id)?.use ?? '')
      return module ? driveOf(module) : 0
    })
    const drive = Math.max(...drives)
    if (drive > (best?.drive ?? 0)) best = { root: item.id, members, drive }
  }
  const pose = best && poses.get(best.root)
  const room = best && roomOfGroup(assembly, best.root, moduleOf)
  if (!best || !pose || !room) return null
  const { least, most } = room
  const middle: Vector = [(least[0] + most[0]) / 2, least[1], (least[2] + most[2]) / 2]
  const eyes = best.members.flatMap((id) => {
    const [module, place] = [moduleOf(items.get(id)?.use ?? ''), poses.get(id)]
    return module && place ? eyesOf(module, place) : []
  })
  const low = eyes.filter(({ way }) => way[1] < -0.7).map(({ at }) => at)
  const wide = eyes.filter(({ way }) => Math.abs(way[1]) < 0.7).map(({ way }) => level(way))
  const point: Vector = low.length > 0 ? middleOf(low) : middle
  const hints = [
    level(add(point, scale(middle, -1))),
    ...(wide.length > 0 ? [scale(middleOf(wide), 2 * FRONT)] : []),
    level(turned(pose.turn, [0, 0, 2 * FRONT])),
  ]
  // it drives along one of the sides of what carries it
  const ways = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vector[]) // prettier-ignore
    .map((axis) => level(turned(pose.turn, axis)))
    .filter((way) => Math.hypot(...way) > 0.7)
    .flatMap((way) => [unit(way), scale(unit(way), -1)])
  const hint = hints.find((one) => Math.hypot(...one) >= FRONT) ?? [0, 0, 1]
  const ahead = ways.reduce((a, b) => (dot(b, hint) > dot(a, hint) + 1e-9 ? b : a))
  return {
    root: best.root,
    point: [point[0], least[1], point[2]],
    ahead,
    reach: Math.min(most[0] - least[0], most[2] - least[2]) / 2,
    middle,
  }
}

/**
 * Put the robot on a tile, so that it drives along the line: its sensors on the line of a start, or where the line of
 * another tile begins; its middle in the middle between walls.
 * @param assembly - what there is
 * @param id - the tile
 * @param moduleOf - what each item is
 * @returns the new assembly; the same one when there is no robot or no such tile
 */
export function putRobot(assembly: Assembly, id: string, moduleOf: ModuleOf): Assembly {
  const tile = tilesOf(assembly).find((one) => one.id === id)
  const item = assembly.items.find((one) => one.id === id)
  const before = robotOf(assembly, moduleOf)
  const root = assembly.items.find((one) => one.id === before?.root)
  if (!tile || !item || !before || !root || 'to' in root.place) return assembly
  const { ends, shifts = {} } = TILES[tile.kind]
  const cell = tile.side / cellsOf(tile.kind)
  const isCentred = ends.length === 0 || item.look === 'bare' || (moduleOf(item.use)?.shape.length ?? 0) > 0
  const isStart = !ends.includes('front')
  // over the front a robot comes in; from a start it goes out at the back
  const along = isStart ? -((BLOCK + 1) / 2) * (cell / 2) : tile.side / 2 - cell * 0.08
  const target: Vector = isCentred ? [0, 0, 0] : [(shifts.front ?? 0) * cell, 0, along]
  const to = within(tile.pose, { at: target, turn: tile.pose.turn }).at
  const heading = turned(tile.pose.turn, [0, 0, -1])
  const angleOf = ([x, , z]: Vector) => (Math.atan2(x, z) * 180) / Math.PI
  const turn = after(around([0, 1, 0], angleOf(heading) - angleOf(before.ahead)), root.place.turn)
  const facing = moveItem(assembly, root.id, { at: root.place.at, turn })
  const now = robotOf(facing, moduleOf)
  if (!now) return assembly
  const from = isCentred ? now.middle : now.point
  const at = add(root.place.at, [to[0] - from[0], to[1] - now.middle[1], to[2] - from[2]])
  return moveItem(assembly, root.id, { at, turn })
}

/**
 * Where a point of a robot is while it drives.
 * @param robot - as it was at the start
 * @param from - where the item that carries it was then
 * @returns the way from that item's pose to the point
 */
export function pointOn(robot: Robot, from: Pose): (now: Pose) => Vector {
  const { at } = seenFrom(from, { at: robot.point, turn: from.turn })
  return (now) => within(now, { at, turn: now.turn }).at
}
