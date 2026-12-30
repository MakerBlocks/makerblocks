import { addPiece, changeItem, removeItem, type Assembly, type AssemblyItem, type ModuleOf } from './assembly'
import { readShapeUse, shapeUse } from './shapes'
import { cellsOf, isTile, riseOf, TILES, type Side4, type TileColors, type TileLook } from './tiles'
import { add, after, around, scale, turned, undo, type Pose, type Turn, type Vector } from './vectors'

const WAYS: Readonly<Record<Side4, Vector>> = {
  back: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  front: [0, 0, 1],
}
/** Along a side: the way a shifted end is shifted. */
const ALONG: Readonly<Record<Side4, Vector>> = {
  back: [1, 0, 0],
  left: [0, 0, 1],
  right: [0, 0, 1],
  front: [1, 0, 0],
}
/** In this order a route goes on from a tile. */
const SIDES = Object.keys(WAYS) as Side4[]
/** Millimetres: nearer to its place than this, a tile lies right. */
const EXACT = 2
/** A tile snaps when it is as near to its place as this share of its side. */
const NEAR = 0.5
/** Nearer than this share of the distance of two neighbours, two tiles are on the same place. */
const SAME = 0.9

export interface Laid {
  id: string
  kind: string
  side: number
  pose: Pose
}

/** Where another tile can lie beside a tile: one at each side, two at those of a tile of two by two. */
interface Slot {
  side: Side4
  /** From the middle of the tile, in millimetres. */
  at: Vector
  /** Whether the line goes on there. */
  hasLine: boolean
}

/** Where a line leaves a tile. */
export interface TileEnd {
  item: string
  side: Side4
  at: Vector
  /** The way the line goes there. */
  way: Vector
}
interface Edge extends TileEnd {
  hasLine: boolean
}

/** What a tile looks like, and takes over from the one it follows. */
export interface TileStyle {
  look?: TileLook
  colors?: TileColors
  /** The height of its walls; `FLAT` without. */
  high?: number
}

const far = (a: Vector, b: Vector): number => Math.hypot(a[0] - b[0], a[2] - b[2])
const isAt = (a: Vector, b: Vector): boolean => far(a, b) < EXACT && Math.abs(a[1] - b[1]) < EXACT
const angleOf = ([x, , z]: Vector): number => (Math.atan2(x, z) * 180) / Math.PI
const upright = (angle: number): Turn => around([0, 1, 0], angle)
// A thousandth of a millimetre: what is left of the sines of a quarter turn.
const even = (at: Vector): Vector => at.map((n) => Math.round(n * 1000) / 1000 + 0) as Vector
// How far apart two directions are, 0 to 180 degrees.
const apart = (a: number, b: number): number => Math.abs(((((a - b + 180) % 360) + 360) % 360) - 180)
const cellOf = ({ kind, side }: Pick<Laid, 'kind' | 'side'>): number => side / cellsOf(kind)

/**
 * The tiles of an assembly.
 * @param assembly - what there is
 * @returns each one's kind, side and place
 */
export function tilesOf(assembly: Assembly): Laid[] {
  return assembly.items.flatMap(({ id, use, place }) => {
    const shape = readShapeUse(use)
    return shape && isTile(shape.kind) && !('to' in place)
      ? [{ id, kind: shape.kind, side: shape.size[0], pose: place }]
      : []
  })
}

const known = new Map<string, Slot[]>()
function slotsOf(kind: string, side: number): Slot[] {
  const key = `${kind} ${side}`
  let slots = known.get(key)
  if (!slots) {
    const { ends, high = [], shifts = {} } = TILES[kind]
    const cell = side / cellsOf(kind)
    slots = SIDES.flatMap((name) =>
      (cellsOf(kind) === 1 ? [0] : [-0.5, 0.5]).map((shift) => {
        const [x, , z] = add(scale(WAYS[name], side / 2), scale(ALONG[name], shift * cell))
        const at: Vector = [x, high.includes(name) ? riseOf(cell) : 0, z]
        return { side: name, at, hasLine: ends.includes(name) && shift === (shifts[name] ?? 0) }
      }),
    )
    known.set(key, slots)
  }
  return slots
}
const edgesOf = ({ id, kind, side, pose }: Laid): Edge[] =>
  slotsOf(kind, side).map((slot) => ({
    item: id,
    side: slot.side,
    at: add(pose.at, turned(pose.turn, slot.at)),
    way: turned(pose.turn, WAYS[slot.side]),
    hasLine: slot.hasLine,
  }))
const endOf = ({ item, side, at, way }: Edge): TileEnd => ({ item, side, at, way })

// Where a tile lies so that one of its sides is at an edge of another.
function meeting({ at, way }: TileEnd, slot: Slot): Pose {
  const turn = upright(angleOf(scale(way, -1)) - angleOf(WAYS[slot.side]))
  return { at: even(add(at, scale(turned(turn, slot.at), -1))), turn }
}

// Whether a tile would lie where another one is: beside, above and below it there is room.
const isTaken = (tile: Omit<Laid, 'id'>, others: Laid[]): boolean => {
  const topOf = ({ kind, side, pose }: Omit<Laid, 'id'>) =>
    pose.at[1] + ((TILES[kind].high ?? []).length > 0 ? riseOf(side / cellsOf(kind)) : 0)
  return others.some((other) => {
    const [x, , z] = turned(undo(other.pose.turn), add(tile.pose.at, scale(other.pose.at, -1)))
    const reach = ((other.side + tile.side) / 2) * SAME
    const room = riseOf(Math.min(cellOf(tile), cellOf(other))) / 2
    return (
      Math.max(Math.abs(x), Math.abs(z)) < reach &&
      tile.pose.at[1] < topOf(other) + room &&
      other.pose.at[1] < topOf(tile) + room
    )
  })
}

/**
 * The tiles that lie side by side with a tile, and those beside them.
 * @param assembly - what there is
 * @param id - the tile
 * @returns the ids, the tile's first and the nearest ones next
 */
export function linkedTiles(assembly: Assembly, id: string): string[] {
  const tiles = tilesOf(assembly).map((tile) => ({ id: tile.id, edges: edgesOf(tile) }))
  const first = tiles.find((tile) => tile.id === id)
  if (!first) return []
  const linked = [first]
  const left = new Set(tiles.filter((tile) => tile !== first))
  for (const { edges } of linked) {
    for (const other of left) {
      if (!edges.some(({ at }) => other.edges.some((edge) => isAt(edge.at, at)))) continue
      linked.push(other)
      left.delete(other)
    }
  }
  return linked.map((tile) => tile.id)
}

const BLANK = 'tile-blank'
/**
 * Where a line ends at the side of a tile and no other tile lies.
 * @param assembly - what there is
 * @param id - only of this tile; of all when not given
 * @returns the ends, those a robot reaches first when it drives straight on
 */
export function openEnds(assembly: Assembly, id?: string): TileEnd[] {
  const tiles = tilesOf(assembly)
  return tiles
    .filter((tile) => id === undefined || tile.id === id)
    .flatMap((tile) => {
      const others = tiles.filter((other) => other !== tile)
      const side = cellOf(tile)
      const [probe] = slotsOf(BLANK, side)
      return edgesOf(tile)
        .filter((edge) => edge.hasLine && !isTaken({ kind: BLANK, side, pose: meeting(edge, probe) }, others))
        .map(endOf)
    })
}

/**
 * How a tile continues the line at an end.
 * @param assembly - what there is
 * @param end - an open one
 * @param kind - of the new tile
 * @param cell - the side of one tile there
 * @returns its place: over its front where it can, and down from a height; null when there is no room
 */
export function placeAt(assembly: Assembly, end: TileEnd, kind: string, cell: number): Pose | null {
  const side = cell * cellsOf(kind)
  const slots = slotsOf(kind, side)
  const lines = slots.filter(({ hasLine }) => hasLine)
  // over the front first: then left is left for the robot
  const entries = (lines.length > 0 ? lines : slots).sort(
    (a, b) => Number(b.side === 'front') - Number(a.side === 'front'),
  )
  const tiles = tilesOf(assembly)
  const poses = entries
    .map((slot) => meeting(end, slot))
    .filter((pose) => pose.at[1] > -EXACT && !isTaken({ kind, side, pose }, tiles))
  return poses.find(({ at }) => at[1] < EXACT) ?? poses.at(0) ?? null
}

/**
 * The look of a tile, for the next one.
 * @param item - the tile
 * @returns its look, its colours but not that of its own square, and the height of its walls
 */
export function styleOf(item: AssemblyItem): TileStyle {
  const { use, look, colors } = item
  return { ...(look ? { look } : {}), ...(colors ? { colors } : {}), high: readShapeUse(use)?.size[1] }
}

/**
 * Where a new tile goes so that it continues the route: at an open end of the selected tile, else at the nearest one of
 * its route, else at that of the newest tile that has one.
 * @param assembly - what there is
 * @param use - the new tile
 * @param selected - the item that is selected
 * @returns the tile in the size of the one it follows, its place, and that one's look; null when no line is open
 */
export function nextTile(
  assembly: Assembly,
  use: string,
  selected: string | null,
): { use: string; place: Pose; style: TileStyle } | null {
  const kind = readShapeUse(use)?.kind
  if (kind === undefined || !isTile(kind)) return null
  const tiles = tilesOf(assembly)
  const linked = selected === null ? [] : linkedTiles(assembly, selected)
  for (const id of new Set([...linked, ...tiles.map((tile) => tile.id).reverse()])) {
    const tile = tiles.find((one) => one.id === id)
    const item = assembly.items.find((one) => one.id === id)
    if (!tile || !item) continue
    const cell = cellOf(tile)
    for (const end of openEnds(assembly, id)) {
      const place = placeAt(assembly, end, kind, cell)
      const style = styleOf(item)
      if (place) return { use: tileUse(kind, cell, style.high), place, style }
    }
  }
  return null
}

/**
 * What a tile is, by the side of one tile and the height of its walls.
 * @param kind - one of `TILES`
 * @param cell - in millimetres; one of two by two is twice as wide
 * @param high - in millimetres, `FLAT` without walls
 * @returns the `use` of the item
 */
export const tileUse = (kind: string, cell: number, high = 1): string =>
  shapeUse(kind, [cell * cellsOf(kind), high, cell * cellsOf(kind)])

/**
 * Lay a new tile.
 * @param assembly - what there is
 * @param use - its kind and size
 * @param place - on the floor, or as high as a ramp
 * @param style - how it looks; the height of its walls is in `use`
 * @returns the new assembly, and the tile's id
 */
export function addTile(
  assembly: Assembly,
  use: string,
  place: Pose,
  style: TileStyle = {},
): { assembly: Assembly; id: string } {
  const { look, colors } = style
  const { assembly: added, id } = addPiece(assembly, use, place)
  const styled = changeItem(added, id, { ...(look ? { look } : {}), ...(colors ? { colors } : {}) })
  return { assembly: layTile(styled, id, place), id }
}

/**
 * Put a tile somewhere, also above the floor: after a ramp.
 * @param assembly - what there is
 * @param id - which one
 * @param place - on the floor or above it
 * @returns the new assembly
 */
export function layTile(assembly: Assembly, id: string, place: Pose): Assembly {
  const items = assembly.items.map((item) => {
    if (item.id !== id) return item
    const { raised: _, ...rest } = item
    return { ...rest, ...(place.at[1] > EXACT ? { raised: true } : {}), place }
  })
  return { ...assembly, items }
}

/**
 * Make another kind of tile of one. Its first end stays where it was.
 * @param assembly - what there is
 * @param id - which one
 * @param kind - one of `TILES`
 * @returns the new assembly
 */
export function changeTile(assembly: Assembly, id: string, kind: string): Assembly {
  const tile = tilesOf(assembly).find((one) => one.id === id)
  const item = assembly.items.find((one) => one.id === id)
  if (!tile || !item) return assembly
  const cell = cellOf(tile)
  const next = changeItem(assembly, id, { use: tileUse(kind, cell, styleOf(item).high) })
  if (cellsOf(kind) === cellsOf(tile.kind)) return next
  const entry = (name: string, wide: number) => {
    const slots = slotsOf(name, wide).filter((slot) => slot.side === 'front')
    return (slots.find(({ hasLine }) => hasLine) ?? slots[0]).at
  }
  const shift = add(entry(tile.kind, tile.side), scale(entry(kind, cell * cellsOf(kind)), -1))
  return layTile(next, id, { ...tile.pose, at: even(add(tile.pose.at, turned(tile.pose.turn, shift))) })
}

/**
 * Give a tile, or its whole route, another look.
 * @param assembly - what there is
 * @param ids - which ones
 * @param style - what changes about them: of the colours only those that are given
 * @returns the new assembly
 */
export function dressTiles(assembly: Assembly, ids: string[], style: TileStyle): Assembly {
  const { look, colors, high } = style
  return ids.reduce((next, id) => {
    const item = next.items.find((one) => one.id === id)
    const shape = item && readShapeUse(item.use)
    if (!shape || !isTile(shape.kind)) return next
    const [side, now] = shape.size
    return changeItem(next, id, {
      use: shapeUse(shape.kind, [side, high ?? now, side]),
      // the colours of a line are not those of a road
      ...(look && look !== (item.look ?? 'line') ? { look, colors: { wall: item.colors?.wall } } : {}),
      ...(colors ? { colors: { ...item.colors, ...colors } } : {}),
    })
  }, assembly)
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
  const tiles = tilesOf(assembly)
  const tile = tiles.find((one) => one.id === id)
  if (!tile) return null
  const others = tiles.filter((one) => one !== tile)
  const edges = others.flatMap(edgesOf)
  const near = edges
    .flatMap((edge) =>
      slotsOf(tile.kind, tile.side).map((slot) => {
        const pose = meeting(edge, slot)
        return { host: edge.item, pose, away: far(pose.at, tile.pose.at) }
      }),
    )
    .filter(({ pose, away }) => away < cellOf(tile) * NEAR && pose.at[1] > -EXACT)
    .filter(({ pose }) => !isTaken({ ...tile, pose }, others))
    .sort((a, b) => a.away - b.away)
  if (near.length === 0) return null
  const mine = angleOf(turned(tile.pose.turn, WAYS.front))
  const choices = near
    .filter(({ pose }) => far(pose.at, near[0].pose.at) < EXACT)
    .map(({ pose, host }) => {
      const meets: TileEnd[] = []
      // the smallest turn, unless the lines say more
      let worth = -apart(angleOf(turned(pose.turn, WAYS.front)), mine) / 1000
      for (const own of edgesOf({ ...tile, pose })) {
        const facing = edges.find((edge) => isAt(edge.at, own.at))
        if (!facing) continue
        if (own.hasLine && facing.hasLine) meets.push(endOf(own))
        if (!isNew) continue
        if (own.hasLine !== facing.hasLine) worth -= 1
        // over its entry first: then left is left for the robot
        else if (own.hasLine) worth += own.side === 'front' ? 2.5 : 2
      }
      return { pose, host, meets, worth }
    })
  const best = choices.reduce((a, b) => (b.worth > a.worth + 1e-9 ? b : a))
  return { place: best.pose, host: best.host, meets: best.meets }
}

/**
 * Move a tile with its whole route.
 * @param assembly - what there is
 * @param id - the tile
 * @param place - where that tile goes
 * @returns the assembly with every linked tile moved and turned along
 */
export function moveRoute(assembly: Assembly, id: string, place: Pose): Assembly {
  const from = tilesOf(assembly).find((tile) => tile.id === id)?.pose
  if (!from) return assembly
  const by = after(place.turn, undo(from.turn))
  const linked = new Set(linkedTiles(assembly, id))
  return tilesOf(assembly)
    .filter((tile) => linked.has(tile.id))
    .reduce((next, tile) => {
      const at = even(add(place.at, turned(by, add(tile.pose.at, scale(from.at, -1)))))
      return layTile(next, tile.id, { at, turn: after(by, tile.pose.turn) })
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
 * @param cell - the new side of one tile, in millimetres
 * @returns the new assembly
 */
export function resizeRoute(assembly: Assembly, id: string, cell: number): Assembly {
  const tiles = tilesOf(assembly)
  const tile = tiles.find((one) => one.id === id)
  if (!tile) return assembly
  const share = (readShapeUse(tileUse(tile.kind, cell))?.size[0] ?? tile.side) / tile.side
  const linked = new Set(linkedTiles(assembly, id))
  return tiles
    .filter((one) => linked.has(one.id))
    .reduce((next, { id: other, kind, side: before, pose }) => {
      const item = assembly.items.find((one) => one.id === other)
      const use = tileUse(kind, (before * share) / cellsOf(kind), item && styleOf(item).high)
      const [x, , z] = add(tile.pose.at, scale(add(pose.at, scale(tile.pose.at, -1)), share))
      // so many ramps high, whatever the new size
      const steps = Math.round(pose.at[1] / riseOf(before / cellsOf(kind)))
      const at = even([x, steps * riseOf((before * share) / cellsOf(kind)), z])
      return layTile(changeItem(next, other, { use }), other, { ...pose, at })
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
  return after(upright(Math.round((to - from) / 90) * 90), before)
}
