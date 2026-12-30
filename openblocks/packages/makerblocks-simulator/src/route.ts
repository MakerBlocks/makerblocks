import { changeItem, moveItem, removeItem, type Assembly, type ModuleOf } from './assembly'
import { readShapeUse, shapeUse } from './shapes'
import { isTile, TILES, type Side4 } from './tiles'
import { add, after, around, scale, turned, undo, type Pose, type Vector } from './vectors'

const WAYS: Readonly<Record<Side4, Vector>> = {
  back: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  front: [0, 0, 1],
}
/** In this order a route goes on from a tile. */
const SIDES = Object.keys(WAYS) as Side4[]
/** Millimetres: nearer to its place than this, a tile lies right. */
const EXACT = 2
/** A tile snaps when it is as near to its place as this share of its side. */
const NEAR = 0.5
/** Nearer than this share of the distance of two neighbours, two tiles are on the same place. */
const SAME = 0.9

interface Laid {
  id: string
  kind: string
  side: number
  pose: Pose
}

/** Where a line leaves a tile. */
export interface TileEnd {
  item: string
  side: Side4
  at: Vector
  /** The way the line goes there. */
  way: Vector
}

const far = (a: Vector, b: Vector): number => Math.hypot(a[0] - b[0], a[2] - b[2])
const angleOf = ([x, , z]: Vector): number => (Math.atan2(x, z) * 180) / Math.PI
// A thousandth of a millimetre: what is left of the sines of a quarter turn.
const even = (at: Vector): Vector => at.map((n) => Math.round(n * 1000) / 1000 + 0) as Vector
// How far apart two directions are, 0 to 180 degrees.
const apart = (a: number, b: number): number => Math.abs(((((a - b + 180) % 360) + 360) % 360) - 180)

function laid(assembly: Assembly): Laid[] {
  return assembly.items.flatMap(({ id, use, place }) => {
    const shape = readShapeUse(use)
    return shape && isTile(shape.kind) && !('to' in place)
      ? [{ id, kind: shape.kind, side: shape.size[0], pose: place }]
      : []
  })
}

const endAt = ({ id, side, pose }: Laid, name: Side4): TileEnd => {
  const way = turned(pose.turn, WAYS[name])
  return { item: id, side: name, at: add(pose.at, scale(way, side / 2)), way }
}
const endsOf = (tile: Laid): TileEnd[] =>
  SIDES.filter((name) => TILES[tile.kind].ends.includes(name)).map((name) => endAt(tile, name))

// The middle of a tile that lies at an end, or at any side, of another.
const beyond = ({ at, way }: TileEnd, side: number): Vector => even(add(at, scale(way, side / 2)))
const isTaken = (at: Vector, side: number, tiles: Laid[]): boolean =>
  tiles.some((other) => far(other.pose.at, at) < ((other.side + side) / 2) * SAME)

const areNeighbours = (one: Laid, other: Laid): boolean =>
  SIDES.some((name) => far(beyond(endAt(one, name), other.side), other.pose.at) < EXACT)

/**
 * The tiles that lie side by side with a tile, and those beside them.
 * @param assembly - what there is
 * @param id - the tile
 * @returns the ids, the tile's first and the nearest ones next
 */
export function linkedTiles(assembly: Assembly, id: string): string[] {
  const tiles = laid(assembly)
  const first = tiles.find((tile) => tile.id === id)
  if (!first) return []
  const linked = [first]
  for (const tile of linked)
    linked.push(...tiles.filter((other) => !linked.includes(other) && areNeighbours(tile, other)))
  return linked.map((tile) => tile.id)
}

/**
 * Where a line ends at the side of a tile and no other tile lies.
 * @param assembly - what there is
 * @param id - only of this tile; of all when not given
 * @returns the ends, those a robot reaches first when it drives straight on
 */
export function openEnds(assembly: Assembly, id?: string): TileEnd[] {
  const tiles = laid(assembly)
  return tiles
    .filter((tile) => id === undefined || tile.id === id)
    .flatMap((tile) =>
      endsOf(tile).filter(
        (end) =>
          !isTaken(
            beyond(end, tile.side),
            tile.side,
            tiles.filter((other) => other !== tile),
          ),
      ),
    )
}

// The side of a tile where a robot comes in: the front, or the only end of a start.
const entryOf = (kind: string): Side4 => {
  const { ends } = TILES[kind]
  return ends.length === 0 || ends.includes('front') ? 'front' : ends[0]
}

/**
 * Where a new tile goes so that it continues the route: at an open end of the selected tile, else at the nearest one of
 * its route, else at that of the newest tile that has one.
 * @param assembly - what there is
 * @param use - the new tile
 * @param selected - the item that is selected
 * @returns the tile in the size of the one it follows, and its place; null when no line is open
 */
export function nextTile(
  assembly: Assembly,
  use: string,
  selected: string | null,
): { use: string; place: Pose } | null {
  const shape = readShapeUse(use)
  const tiles = laid(assembly)
  if (!shape || !isTile(shape.kind)) return null
  const order = [
    ...(selected === null ? [] : linkedTiles(assembly, selected)),
    ...tiles.map(({ id }) => id).reverse(),
  ]
  for (const id of order) {
    const end = openEnds(assembly, id).at(0)
    const side = tiles.find((tile) => tile.id === id)?.side
    if (!end || side === undefined) continue
    const entry = WAYS[entryOf(shape.kind)]
    const turn = around([0, 1, 0], angleOf(scale(end.way, -1)) - angleOf(entry))
    return { use: shapeUse(shape.kind, [side, 1, side]), place: { at: beyond(end, side), turn } }
  }
  return null
}

/**
 * Where a tile lies when it is let go near others: side by side with the nearest one.
 * @param assembly - what there is, with the tile where it is held
 * @param id - of that tile
 * @param isNew - whether nobody has turned it yet: then it turns so that the lines meet
 * @returns its place, the tile it lies beside, and the ends where its line meets another; null when it is near no other tile
 */
export function snapTile(
  assembly: Assembly,
  id: string,
  isNew = false,
): { place: Pose; host: string; meets: TileEnd[] } | null {
  const tiles = laid(assembly)
  const tile = tiles.find((one) => one.id === id)
  if (!tile) return null
  const others = tiles.filter((one) => one !== tile)
  const nearest = others
    .flatMap((host) =>
      SIDES.map((name) => {
        const at = beyond(endAt(host, name), tile.side)
        return { host, at, away: far(at, tile.pose.at) }
      }),
    )
    .filter(({ at, away }) => away < tile.side * NEAR && !isTaken(at, tile.side, others))
    .sort((a, b) => a.away - b.away)
    .at(0)
  if (!nearest) return null
  const { host, at } = nearest
  const [mine, its] = [tile, host].map(({ pose }) => angleOf(turned(pose.turn, WAYS.front)))
  const open = others.flatMap((other) => SIDES.map((name) => ({ ...endAt(other, name), kind: other.kind })))
  const choices = [0, 90, 180, 270].map((quarter) => {
    const angle = its + quarter
    const pose: Pose = { at: [at[0], tile.pose.at[1], at[2]], turn: around([0, 1, 0], angle) }
    const meets: TileEnd[] = []
    // the smallest turn, unless the lines say more
    let worth = -apart(angle, mine) / 1000
    for (const name of SIDES) {
      const end = endAt({ ...tile, pose }, name)
      const facing = open.find((other) => far(other.at, end.at) < EXACT)
      if (!facing) continue
      const hasLine = TILES[tile.kind].ends.includes(name)
      const goesOn = TILES[facing.kind].ends.includes(facing.side)
      if (hasLine && goesOn) meets.push(end)
      if (!isNew) continue
      if (hasLine !== goesOn) worth -= 1
      // over its entry first: then left is left for the robot
      else if (hasLine) worth += name === entryOf(tile.kind) ? 2.5 : 2
    }
    return { pose, meets, worth }
  })
  const best = choices.reduce((a, b) => (b.worth > a.worth + 1e-9 ? b : a))
  return { place: best.pose, host: host.id, meets: best.meets }
}

/**
 * Move a tile with its whole route.
 * @param assembly - what there is
 * @param id - the tile
 * @param place - where that tile goes
 * @returns the assembly with every linked tile moved and turned along
 */
export function moveRoute(assembly: Assembly, id: string, place: Pose): Assembly {
  const from = laid(assembly).find((tile) => tile.id === id)?.pose
  if (!from) return assembly
  const by = after(place.turn, undo(from.turn))
  const linked = new Set(linkedTiles(assembly, id))
  return laid(assembly)
    .filter((tile) => linked.has(tile.id))
    .reduce((next, tile) => {
      const at = even(add(place.at, turned(by, add(tile.pose.at, scale(from.at, -1)))))
      return moveItem(next, tile.id, { at, turn: after(by, tile.pose.turn) })
    }, assembly)
}

/**
 * Take a tile out with its whole route.
 * @param assembly - what there is
 * @param id - the tile
 * @param moduleOf - what each item is
 * @returns the assembly without them
 */
export const removeRoute = (assembly: Assembly, id: string, moduleOf: ModuleOf): Assembly =>
  linkedTiles(assembly, id).reduce((next, tile) => removeItem(next, tile, moduleOf), assembly)

/**
 * Give a tile and its route another size, so that they still lie side by side.
 * @param assembly - what there is
 * @param id - the tile, which stays where it is
 * @param side - its new side, in millimetres
 * @returns the new assembly
 */
export function resizeRoute(assembly: Assembly, id: string, side: number): Assembly {
  const tiles = laid(assembly)
  const tile = tiles.find((one) => one.id === id)
  if (!tile) return assembly
  const now = readShapeUse(shapeUse(tile.kind, [side, 1, side]))?.size[0] ?? tile.side
  const share = now / tile.side
  const linked = new Set(linkedTiles(assembly, id))
  return tiles
    .filter((one) => linked.has(one.id))
    .reduce((next, { id: other, kind, side: before, pose }) => {
      const use = shapeUse(kind, [before * share, 1, before * share])
      const at = even(add(tile.pose.at, scale(add(pose.at, scale(tile.pose.at, -1)), share)))
      return moveItem(changeItem(next, other, { use }), other, { ...pose, at })
    }, assembly)
}

/**
 * The quarter turn that is nearest to a turn: a tile between others lies square to them.
 * @param before - how the tile lay
 * @param now - how it is held
 * @returns `before`, turned by 0, 90, 180 or 270 degrees
 */
export function quarterTurn(before: Pose['turn'], now: Pose['turn']): Pose['turn'] {
  const [from, to] = [before, now].map((turn) => angleOf(turned(turn, WAYS.front)))
  return after(around([0, 1, 0], Math.round((to - from) / 90) * 90), before)
}
