/**
 * What a drawn 3D model is for the physics and the sensors: a few convex bodies. MuJoCo takes a mesh as its convex hull,
 * and in the hull of a cup there is no room for a ball.
 *
 * Every connected piece of the model is cut into cells, at its own flat sides and at regular distances between them, and
 * the cells are joined again as long as the hull around them holds hardly anything that the model does not.
 */
import { hullOf, outermost, type Hull } from './hull'
import { add, cross, scale, unit, type Vector } from './vectors'

/** Triangles of one drawing, in millimetres. */
export interface Drawn {
  /** x, y and z of each corner, one corner after the other. */
  points: ArrayLike<number>
  /** Three corners for each triangle, counter-clockwise from outside. */
  corners: ArrayLike<number>
  /** Red, green and blue of each triangle, 0 to 255. */
  colors: ArrayLike<number>
}

/** A convex body of a model. */
export interface Lump {
  /** x, y and z of each of its corners. */
  points: number[]
  color: string
}

/** So many bodies at most: each costs time in every step of the physics. */
const MOST_LUMPS = 24
/** The share of the whole that joining two cells may fill in. */
const FILLED = 0.004
/** Two colours nearer than this are the same for a sensor (of 441, black to white). */
const SAME_COLOR = 60
/** More pieces than this are no pieces but leaves, or a file whose triangles hang loose. */
const MOST_PIECES = 200
/** Cells along the longest side where the model has no flat sides of its own to cut at. */
const CELLS = 5
const MOST_FLATS = 8
/** What is flat gets this thickness, in millimetres. */
const THICKNESS = 1

/**
 * What is in a cell that is filled up to a corner is one thing. In the others walls meet: they are kept apart by the
 * axis they face, so that no corner between them is filled.
 */
const FILLED_LAYER = 3
const LAYERS = [0, 1, 2, FILLED_LAYER]

type Triangle = [Vector, Vector, Vector]
interface Room {
  least: Vector
  most: Vector
}
interface Part {
  triangles: Triangle[]
  colors: Vector[]
}
/** Something that becomes a body, or a part of one. */
interface Cell extends Room {
  hull: Hull
  /** The colours of its surface, each times its area, and the area. */
  paint: Vector
  area: number
}

const roomOf = (points: Vector[]): Room => {
  const least: Vector = [Infinity, Infinity, Infinity]
  const most: Vector = [-Infinity, -Infinity, -Infinity]
  for (const point of points) {
    for (let i = 0; i < 3; i++) {
      if (point[i] < least[i]) least[i] = point[i]
      if (point[i] > most[i]) most[i] = point[i]
    }
  }
  return { least, most }
}
const longestOf = ({ least, most }: Room): number => Math.max(...most.map((n, i) => n - least[i]))
const less = (a: Vector, b: Vector): Vector => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const colorOf = ({ paint, area }: Cell): Vector => scale(paint, 1 / (area || 1))
const isSameColor = (a: Cell, b: Cell): boolean =>
  a.area === 0 || b.area === 0 || Math.hypot(...less(colorOf(a), colorOf(b))) < SAME_COLOR
const areaOf = (polygon: Vector[]): number => {
  let sum: Vector = [0, 0, 0]
  for (let i = 2; i < polygon.length; i++)
    sum = add(sum, cross(less(polygon[i - 1], polygon[0]), less(polygon[i], polygon[0])))
  return Math.hypot(...sum) / 2
}

// The triangles that hang together, by corners in the same place.
function piecesOf(drawn: Drawn[], fine: number): Part[] {
  const places = new Map<string, number>()
  const parent: number[] = []
  const rootOf = (n: number): number => {
    let root = n
    while (parent[root] !== root) root = parent[root]
    while (parent[n] !== root) [parent[n], n] = [root, parent[n]]
    return root
  }
  const all: { triangle: Triangle; color: Vector; at: number }[] = []
  for (const { points, corners, colors } of drawn) {
    for (let i = 0; i + 2 < corners.length; i += 3) {
      const triangle = [0, 1, 2].map((k): Vector => {
        const at = corners[i + k] * 3
        return [points[at], points[at + 1], points[at + 2]]
      }) as Triangle
      if (areaOf(triangle) < fine * fine) continue
      const ids = triangle.map((point) => {
        const key = point.map((n) => Math.round(n / fine)).join()
        let id = places.get(key)
        if (id === undefined) {
          id = parent.push(parent.length) - 1
          places.set(key, id)
        }
        return rootOf(id)
      })
      parent[ids[1]] = ids[0]
      parent[rootOf(ids[2])] = rootOf(ids[0])
      all.push({ triangle, color: [colors[i], colors[i + 1], colors[i + 2]], at: ids[0] })
    }
  }
  const parts = new Map<number, Part>()
  for (const { triangle, color, at } of all) {
    const root = rootOf(at)
    const part = parts.get(root) ?? { triangles: [], colors: [] }
    part.triangles.push(triangle)
    part.colors.push(color)
    parts.set(root, part)
  }
  if (parts.size <= MOST_PIECES) return [...parts.values()]
  return [{ triangles: all.map(({ triangle }) => triangle), colors: all.map(({ color }) => color) }]
}

// Where to cut along an axis: at the flat sides that face it, and in between where there is none for long.
function cutsOf({ triangles }: Part, axis: number, { least, most }: Room, longest: number): number[] {
  const flats = new Map<number, { at: number; area: number }>()
  const step = longest / 500
  const [i, j] = [(axis + 1) % 3, (axis + 2) % 3]
  for (const [a, b, c] of triangles) {
    if (Math.abs(a[axis] - b[axis]) > step / 100 || Math.abs(a[axis] - c[axis]) > step / 100) continue
    const area = Math.abs((b[i] - a[i]) * (c[j] - a[j]) - (b[j] - a[j]) * (c[i] - a[i])) / 2
    const key = Math.round((a[axis] - least[axis]) / step)
    const flat = flats.get(key)
    // exactly where one of them is, so that they lie on the cut
    if (flat) flat.area += area
    else flats.set(key, { at: a[axis], area })
  }
  const whole = (most[i] - least[i]) * (most[j] - least[j])
  const [from, to] = [least[axis], most[axis]]
  const at = [...flats]
    .map(([, flat]) => flat)
    .filter((flat) => flat.area > whole * 0.01 && flat.at > from + step && flat.at < to - step)
    .sort((a, b) => b.area - a.area)
    .slice(0, MOST_FLATS)
    .map((flat) => flat.at)
  const cuts = [from, ...at.sort((a, b) => a - b), to]
  return cuts.flatMap((cut, n) => {
    if (n === 0) return [cut]
    const gap = cut - cuts[n - 1]
    const count = Math.max(1, Math.ceil(gap / (longest / CELLS) - 0.01))
    return Array.from({ length: count }, (_, k) => cuts[n - 1] + (gap * (k + 1)) / count)
  })
}

// Whether the model is filled near each corner of each cell, just inside the cell: a surface that is closed has as many
// ways in as out along any line.
function filledAt({ triangles }: Part, cuts: number[][]): (at: Vector) => boolean {
  const nudged = cuts.map((list) =>
    list.flatMap((cut, n) => [
      ...(n > 0 ? [cut - (cut - list[n - 1]) * 0.0213] : []),
      ...(n < list.length - 1 ? [cut + (list[n + 1] - cut) * 0.0187] : []),
    ]),
  )
  const size = nudged.map((list) => list.length)
  const votes = new Uint8Array(size[0] * size[1] * size[2])
  const index = (at: number[]): number => (at[0] * size[1] + at[1]) * size[2] + at[2]
  for (const axis of [0, 1, 2]) {
    const [i, j] = [(axis + 1) % 3, (axis + 2) % 3]
    const crossings = new Map<number, [number, number][]>()
    for (const [a, b, c] of triangles) {
      const turned = (b[i] - a[i]) * (c[j] - a[j]) - (b[j] - a[j]) * (c[i] - a[i])
      if (turned === 0) continue
      const { least: low, most: high } = roomOf([a, b, c])
      nudged[i].forEach((p, u) => {
        if (p < low[i] || p > high[i]) return
        nudged[j].forEach((q, v) => {
          if (q < low[j] || q > high[j]) return
          const s = ((p - a[i]) * (c[j] - a[j]) - (q - a[j]) * (c[i] - a[i])) / turned
          const t = ((b[i] - a[i]) * (q - a[j]) - (b[j] - a[j]) * (p - a[i])) / turned
          if (s < 0 || t < 0 || s + t > 1) return
          const key = u * size[j] + v
          const line = crossings.get(key) ?? []
          line.push([a[axis] + s * (b[axis] - a[axis]) + t * (c[axis] - a[axis]), Math.sign(turned)])
          crossings.set(key, line)
        })
      })
    }
    for (const [key, line] of crossings) {
      nudged[axis].forEach((at, n) => {
        const ways = [0, 0]
        for (const [where, sign] of line) ways[where > at ? 1 : 0] += sign
        const place = [0, 0, 0]
        ;[place[axis], place[i], place[j]] = [n, Math.floor(key / size[j]), key % size[j]]
        if (ways[0] !== 0 && ways[1] !== 0) votes[index(place)]++
      })
    }
  }
  return (at) => votes[index(at)] === 3
}

// A polygon's parts below and above a plane.
function cutAt(polygon: Vector[], axis: number, cut: number): [Vector[], Vector[]] {
  const [below, above]: [Vector[], Vector[]] = [[], []]
  polygon.forEach((from, n) => {
    const to = polygon[(n + 1) % polygon.length]
    if (from[axis] <= cut) below.push(from)
    if (from[axis] >= cut) above.push(from)
    if ((from[axis] - cut) * (to[axis] - cut) < 0) {
      const share = (cut - from[axis]) / (to[axis] - from[axis])
      const at = from.map((value, i) => (i === axis ? cut : value + (to[i] - value) * share)) as Vector
      below.push(at)
      above.push(at)
    }
  })
  return [below, above]
}

// The parts of a triangle in each cell, by the cell's number along each axis.
function shared(triangle: Triangle, cuts: number[][]): { cell: number[]; polygon: Vector[] }[] {
  const facing = cross(less(triangle[1], triangle[0]), less(triangle[2], triangle[0]))
  let parts: { cell: number[]; polygon: Vector[] }[] = [{ cell: [], polygon: triangle }]
  for (const axis of [0, 1, 2]) {
    const list = cuts[axis]
    parts = parts.flatMap(({ cell, polygon }) => {
      const found: { cell: number[]; polygon: Vector[] }[] = []
      const { least, most } = roomOf(polygon)
      const near = (list[list.length - 1] - list[0]) * 1e-6
      const flat = list.findIndex((cut) => Math.abs(least[axis] - cut) < near && Math.abs(most[axis] - cut) < near)
      if (flat >= 0) {
        // on a cut: it belongs to what is behind it
        const n = facing[axis] > 0 ? flat - 1 : flat
        return [{ cell: [...cell, Math.min(list.length - 2, Math.max(0, n))], polygon }]
      }
      let rest = polygon
      for (let n = 0; n < list.length - 1; n++) {
        if (most[axis] <= list[n] || least[axis] >= list[n + 1]) continue
        const isLast = n === list.length - 2 || most[axis] <= list[n + 1]
        const [below, above] = isLast ? [rest, []] : cutAt(rest, axis, list[n + 1])
        if (below.length > 2) found.push({ cell: [...cell, n], polygon: below })
        rest = above
      }
      return found
    })
  }
  return parts
}

const joined = (a: Cell, b: Cell): Cell => {
  const hull = hullOf([...a.hull.points, ...b.hull.points])
  return {
    hull,
    least: a.least.map((n, i) => Math.min(n, b.least[i])) as Vector,
    most: a.most.map((n, i) => Math.max(n, b.most[i])) as Vector,
    paint: add(a.paint, b.paint),
    area: a.area + b.area,
  }
}
const cellOf = (points: Vector[], paint: Vector, area: number): Cell => ({
  hull: hullOf(points),
  ...roomOf(points),
  paint,
  area,
})

// A connected piece as few convex bodies.
function lumpsOf(part: Part, whole: number): Cell[] {
  const corners = part.triangles.flat()
  const room = roomOf(corners)
  const longest = longestOf(room)
  let paint: Vector = [0, 0, 0]
  let area = 0
  let volume = 0
  let spread = 0
  part.triangles.forEach((triangle, n) => {
    const own = areaOf(triangle)
    paint = add(paint, scale(part.colors[n], own))
    area += own
    const [a, b, c] = triangle.map((point) => less(point, room.least))
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
    spread = Math.max(spread, Math.hypot(...less(part.colors[n], part.colors[0])))
  }) // prettier-ignore
  const one = cellOf(corners, paint, area)
  const isBulging = one.hull.volume - Math.abs(volume) <= one.hull.volume * 0.02
  if (longest < whole * 0.08 || (isBulging && spread < SAME_COLOR)) return [one]
  const cuts = [0, 1, 2].map((axis) => cutsOf(part, axis, room, longest))
  const isFilled = filledAt(part, cuts)
  const cells = new Map<string, { at: number[]; layer: number; points: Vector[]; paint: Vector; area: number }>()
  const cellAt = (at: number[], layer: number) => {
    const key = [...at, layer].join()
    const cell = cells.get(key) ?? { at, layer, points: [], paint: [0, 0, 0], area: 0 }
    cells.set(key, cell)
    return cell
  }
  for (let x = 0; x < cuts[0].length - 1; x++) {
    for (let y = 0; y < cuts[1].length - 1; y++) {
      for (let z = 0; z < cuts[2].length - 1; z++) {
        for (const [i, j, k] of [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [n & 1, (n >> 1) & 1, n >> 2])) {
          // the places just inside a cell are its two along each axis
          if (isFilled([x * 2 + i, y * 2 + j, z * 2 + k]))
            cellAt([x, y, z], FILLED_LAYER).points.push([cuts[0][x + i], cuts[1][y + j], cuts[2][z + k]])
        }
      }
    }
  }
  part.triangles.forEach((triangle, n) => {
    const facing = cross(less(triangle[1], triangle[0]), less(triangle[2], triangle[0])).map(Math.abs)
    const way = facing.indexOf(Math.max(...facing))
    for (const { cell: at, polygon } of shared(triangle, cuts)) {
      const own = areaOf(polygon)
      if (own < longest * longest * 1e-10) continue
      const cell = cellAt(at, cells.has([...at, FILLED_LAYER].join()) ? FILLED_LAYER : way)
      cell.points.push(...polygon)
      cell.paint = add(cell.paint, scale(part.colors[n], own))
      cell.area += own
    }
  })
  const numbers = new Map(Array.from(cells.keys(), (key, n) => [key, n]))
  const all = Array.from(cells.values())
  const lumps = new Map(all.map((cell, n) => [n, cellOf(cell.points, cell.paint, cell.area)]))
  const beside: Beside[] = []
  for (const [from, { at, layer }] of all.entries()) {
    const near = (other: number[], layers: number[], axis: number) => {
      for (const one of layers) {
        const to = numbers.get([...other, one].join())
        if (to !== undefined) beside.push([from, to, axis])
      }
    }
    near(at, LAYERS.filter((other) => other > layer), -1) // prettier-ignore
    for (const axis of [0, 1, 2]) {
      const next = at.map((value, i) => (i === axis ? value + 1 : value))
      near(next, layer === FILLED_LAYER ? LAYERS : [layer, FILLED_LAYER], axis)
    }
  }
  const allowed = one.hull.volume * FILLED
  let best = stacked(lumps, beside, [0, 1, 2], allowed / 1000)
  // hardly anything fits together exactly where the model is round
  if (best.lumps.size < lumps.size * 0.7) {
    for (const order of ORDERS) {
      const other = stacked(lumps, beside, order, allowed / 1000)
      if (other.lumps.size < best.lumps.size) best = other
    }
  }
  return join(best.lumps, best.beside, allowed)
}

/** Two cells beside each other, and the axis along which they are; -1 when they are in the same place. */
type Beside = [number, number, number]
const ORDERS = [[0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] // prettier-ignore

// Join the cells that fit together exactly, along one axis after the other: rows, then layers of rows, then blocks.
function stacked(
  cells: Map<number, Cell>,
  beside: Beside[],
  order: number[],
  least: number,
): { lumps: Map<number, Cell>; beside: Beside[] } {
  const lumps = new Map(cells)
  const parent = new Map<number, number>()
  const rootOf = (n: number): number => {
    const up = parent.get(n)
    return up === undefined ? n : rootOf(up)
  }
  let next = Math.max(...cells.keys()) + 1
  for (const axis of [-1, ...order]) {
    const failed = new Set<string>()
    for (const [from, to, along] of beside) {
      if (along !== axis) continue
      const [a, b] = [rootOf(from), rootOf(to)]
      if (a === b || failed.has(`${a},${b}`)) continue
      const [one, other] = [lumps.get(a), lumps.get(b)] as [Cell, Cell]
      const both = isSameColor(one, other) ? joined(one, other) : null
      if (!both || both.hull.volume - one.hull.volume - other.hull.volume > least) {
        failed.add(`${a},${b}`)
        continue
      }
      lumps.delete(a)
      lumps.delete(b)
      lumps.set(next, both)
      parent.set(a, next)
      parent.set(b, next)
      next++
    }
  }
  const pairs = new Map<string, Beside>()
  for (const [from, to] of beside) {
    const [a, b] = [rootOf(from), rootOf(to)].sort((x, y) => x - y)
    if (a !== b) pairs.set(`${a},${b}`, [a, b, 0])
  }
  return { lumps, beside: [...pairs.values()] }
}

// Join neighbours, those first that fill in least.
function join(lumps: Map<number, Cell>, beside: Beside[], allowed: number): Cell[] {
  interface Pair {
    a: number
    b: number
    both: Cell
    cost: number
    isSame: boolean
  }
  const pairOf = (a: number, b: number): Pair => {
    const [one, other] = [lumps.get(a), lumps.get(b)] as [Cell, Cell]
    const both = joined(one, other)
    return {
      a,
      b,
      both,
      cost: both.hull.volume - one.hull.volume - other.hull.volume,
      isSame: isSameColor(one, other),
    }
  }
  const isBefore = (one: Pair, other: Pair): boolean =>
    one.isSame === other.isSame ? one.cost < other.cost : one.isSame
  let pairs = beside.map(([a, b]) => pairOf(a, b))
  let next = Math.max(...lumps.keys()) + 1
  while (pairs.length > 0) {
    const isTooMany = lumps.size > MOST_LUMPS
    let best: Pair | null = null
    for (const pair of pairs) {
      if (!pair.isSame && !isTooMany) continue
      if (!best || isBefore(pair, best)) best = pair
    }
    if (!best || (best.cost > allowed && !isTooMany)) break
    const { a, b, both } = best
    const others = new Set(pairs.flatMap((pair) => (pair.a === a || pair.a === b ? [pair.b] : pair.b === a || pair.b === b ? [pair.a] : []))) // prettier-ignore
    pairs = pairs.filter((pair) => ![pair.a, pair.b].some((n) => n === a || n === b))
    lumps.delete(a)
    lumps.delete(b)
    lumps.set(next, both)
    for (const other of others) if (lumps.has(other) && other !== next) pairs.push(pairOf(next, other))
    next++
  }
  return [...lumps.values()]
}

// Fewer bodies, whatever they fill in: those first that make the smallest room together.
function squeezed(lumps: Cell[]): Cell[] {
  const left = lumps.slice()
  const roomy = ({ least, most }: Room): number => (most[0] - least[0]) * (most[1] - least[1]) * (most[2] - least[2])
  while (left.length > MOST_LUMPS) {
    let best: [number, number] = [0, 1]
    let least = Infinity
    left.forEach((a, i) => {
      for (let j = i + 1; j < left.length; j++) {
        const b = left[j]
        const both = roomy({
          least: a.least.map((n, k) => Math.min(n, b.least[k])) as Vector,
          most: a.most.map((n, k) => Math.max(n, b.most[k])) as Vector,
        })
        const cost = (both - roomy(a) - roomy(b)) * (isSameColor(a, b) ? 1 : 2)
        if (cost < least) [least, best] = [cost, [i, j]]
      }
    })
    const [b] = left.splice(best[1], 1)
    left[best[0]] = joined(left[best[0]], b)
  }
  return left
}

// Something flat has no weight and no inside: it becomes a thin plate.
function thickened({ points, faces, flat }: Hull): Vector[] {
  let way = flat
  if (!way) {
    const thickness = faces.map(([i, j, k]) => {
      const normal = unit(cross(less(points[j], points[i]), less(points[k], points[i])))
      const reach = points.map((point) => normal[0] * point[0] + normal[1] * point[1] + normal[2] * point[2])
      return { normal, thick: Math.max(...reach) - Math.min(...reach) }
    })
    const thinnest = thickness.reduce((a, b) => (b.thick < a.thick ? b : a))
    if (thinnest.thick >= THICKNESS / 2) return points
    way = thinnest.normal
  }
  const half = scale(way, THICKNESS / 2)
  return points.flatMap((point) => [add(point, half), add(point, scale(half, -1))])
}

const hex = (color: Vector): string =>
  `#${color
    .map((n) =>
      Math.min(255, Math.max(0, Math.round(n)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`

/**
 * What a model is for the physics and the sensors.
 * @param drawn - its triangles
 * @returns few convex bodies that together are nearly the model, each with the average colour of its surface
 */
export function outlineOf(drawn: Drawn[]): Lump[] {
  const points = drawn.flatMap(({ points: list }) =>
    outermost(
      Array.from({ length: list.length / 3 }, (_, i): Vector => [list[i * 3], list[i * 3 + 1], list[i * 3 + 2]]),
    ),
  )
  const whole = longestOf(roomOf(points))
  if (!(whole > 0)) return []
  return squeezed(piecesOf(drawn, whole / 1e5).flatMap((part) => lumpsOf(part, whole))).map((cell) => ({
    points: thickened(cell.hull).flatMap((point) => point.map((n) => Math.round(n * 1000) / 1000)),
    color: hex(colorOf(cell)),
  }))
}
