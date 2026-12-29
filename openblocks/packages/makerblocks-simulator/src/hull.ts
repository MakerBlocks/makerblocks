/** Convex hulls: the smallest bulging body around some points. */
import { add, cross, dot, scale, unit, type Vector } from './vectors'

export interface Hull {
  /** Its corners, and points that are nearly corners. */
  points: Vector[]
  /** Its triangles, counter-clockwise from outside: numbers of `points`. */
  faces: [number, number, number][]
  /** Cubic millimetres; 0 when all the points lie in a plane. */
  volume: number
  /** Where the points lie in a plane: the way it faces. */
  flat?: Vector
}

const less = (a: Vector, b: Vector): Vector => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]

/** The directions in which the outermost points are kept: the sides, edges and corners of a cube, and a ball's. */
const WAYS: readonly Vector[] = [
  ...[-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z): Vector => [x, y, z]))),
  ...Array.from({ length: 70 }, (_, i): Vector => {
    const y = 1 - (2 * (i + 0.5)) / 70
    const around = i * Math.PI * (3 - Math.sqrt(5))
    const out = Math.sqrt(1 - y * y)
    return [Math.cos(around) * out, y, Math.sin(around) * out]
  }),
].filter((way) => Math.hypot(...way) > 0)

/**
 * The points that matter for a hull: the outermost in many directions.
 * @param points - any number of them
 * @returns at most `WAYS.length` of them; the corners of anything made of a few flat sides are always among them
 */
export function outermost(points: Vector[]): Vector[] {
  if (points.length <= 8) return points
  const kept = new Set<Vector>()
  for (const [x, y, z] of WAYS) {
    let far = -Infinity
    let best = points[0]
    for (const point of points) {
      const reach = point[0] * x + point[1] * y + point[2] * z
      if (reach > far) {
        far = reach
        best = point
      }
    }
    kept.add(best)
  }
  return [...kept]
}

interface Face {
  corners: [number, number, number]
  normal: Vector
  /** How far its plane is from the origin. */
  away: number
}

/**
 * The convex hull of some points.
 * @param all - the points, in millimetres
 * @returns it, with only the outermost points
 */
export function hullOf(all: Vector[]): Hull {
  const points = outermost(all)
  const extent = Math.max(
    ...[0, 1, 2].map((i) => Math.max(...points.map((p) => p[i])) - Math.min(...points.map((p) => p[i]))),
  )
  const fine = Math.max(extent * 1e-6, 1e-9)
  const farthest = (reach: (point: Vector) => number): number => {
    let best = 0
    let far = -Infinity
    points.forEach((point, i) => {
      const now = reach(point)
      if (now > far) [far, best] = [now, i]
    })
    return best
  }
  // four points that are no plane
  const a = 0
  const b = farthest((p) => Math.hypot(...less(p, points[a])))
  const line = unit(less(points[b], points[a]))
  const c = farthest((p) => Math.hypot(...cross(less(p, points[a]), line)))
  const plane = unit(cross(line, less(points[c], points[a])))
  const d = farthest((p) => Math.abs(dot(less(p, points[a]), plane)))
  if (points.length < 4 || Math.abs(dot(less(points[d], points[a]), plane)) <= fine) {
    return { points, faces: [], volume: 0, flat: Math.hypot(...plane) > 0.5 ? plane : [0, 1, 0] }
  }
  const middle = scale(add(add(points[a], points[b]), add(points[c], points[d])), 0.25)
  const faceOf = (i: number, j: number, k: number): Face => {
    const normal = unit(cross(less(points[j], points[i]), less(points[k], points[i])))
    const away = dot(normal, points[i])
    return dot(normal, middle) <= away
      ? { corners: [i, j, k], normal, away }
      : { corners: [i, k, j], normal: scale(normal, -1), away: -away }
  }
  let faces = [faceOf(a, b, c), faceOf(a, b, d), faceOf(a, c, d), faceOf(b, c, d)]
  points.forEach((point, n) => {
    if (n === a || n === b || n === c || n === d) return
    const seen = faces.filter(({ normal, away }) => dot(normal, point) > away + fine)
    if (seen.length === 0) return
    const edges = new Set(seen.flatMap(({ corners: [i, j, k] }) => [i * 4096 + j, j * 4096 + k, k * 4096 + i]))
    const rim = [...edges].filter((edge) => !edges.has((edge % 4096) * 4096 + Math.floor(edge / 4096)))
    const hidden = new Set(seen)
    faces = faces.filter((face) => !hidden.has(face))
    for (const edge of rim) faces.push(faceOf(Math.floor(edge / 4096), edge % 4096, n))
  })
  const volume = faces.reduce((sum, { corners: [i, j, k] }) => {
    const from = points[i]
    return sum + dot(less(from, middle), cross(less(points[j], from), less(points[k], from))) / 6
  }, 0)
  const used = [...new Set(faces.flatMap(({ corners }) => corners))]
  const place = new Map(used.map((n, i) => [n, i]))
  return {
    points: used.map((n) => points[n]),
    faces: faces.map(({ corners }) => corners.map((n) => place.get(n) ?? 0) as [number, number, number]),
    volume,
  }
}
