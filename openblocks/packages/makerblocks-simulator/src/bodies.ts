import { hullOf } from './hull'
import type { Body, Module } from './modules'
import { around, NO_TURN, scale, standing, within, type Pose, type Vector } from './vectors'

/**
 * Numbers in a row as places.
 * @param points - x, y and z of one after the other
 * @returns a vector for each three
 */
export const inThrees = (points: readonly number[]): Vector[] =>
  Array.from({ length: points.length / 3 }, (_, i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]])

/** A round thing is this many flat sides for what cannot be round. */
const SIDES = 16
const ring = (width: number, y: number): Vector[] =>
  Array.from({ length: SIDES }, (_, i) => (i * 2 * Math.PI) / SIDES).map((a) => [
    (Math.cos(a) * width) / 2,
    y,
    (Math.sin(a) * width) / 2,
  ])

/**
 * Where a body is on its module.
 * @param body - one of a module's shape
 * @returns the place of its middle and the way it stands
 */
export const placeOf = (body: Body): Pose => ({
  at: body.at,
  turn: body.axis ? standing(body.axis) : body.yaw ? around([0, 1, 0], body.yaw) : NO_TURN,
})

/**
 * The corners of a body, around its middle; a round one has many. A sphere has none.
 * @param body - one of a module's shape
 * @returns the points it is stretched over
 */
export function cornersOf(body: Body): Vector[] {
  if ('hull' in body) return inThrees(body.hull)
  if ('cone' in body) return [...ring(body.cone[0], -body.cone[2] / 2), ...ring(body.cone[1], body.cone[2] / 2)]
  if ('cylinder' in body || 'tube' in body) {
    const [width, height] = 'cylinder' in body ? body.cylinder : [body.tube[0], body.tube[2]]
    return [...ring(width, -height / 2), ...ring(width, height / 2)]
  }
  if ('sphere' in body) return []
  const [w, h, d] = ('box' in body ? body.box : 'pyramid' in body ? body.pyramid : body.ramp).map((n) => n / 2)
  const floor: Vector[] = [[-w, -h, -d], [w, -h, -d], [w, -h, d], [-w, -h, d]] // prettier-ignore
  if ('pyramid' in body) return [...floor, [0, h, 0]]
  if ('ramp' in body) return [...floor, [-w, h, -d], [w, h, -d]]
  return [...floor, [-w, h, -d], [w, h, -d], [w, h, d], [-w, h, d]]
}

/**
 * A body as bodies without a hole.
 * @param body - one of a module's shape
 * @returns the body itself; for a tube the staves around its hole
 */
export function plainOf(body: Body): Body[] {
  if (!('tube' in body)) return [body]
  const { tube, ...rest } = body
  const [outer, inner, height] = tube
  const wall = (outer - inner) / 2
  const middle = (outer + inner) / 4
  const wide = Math.tan(Math.PI / SIDES) * outer
  const here = placeOf(body)
  return Array.from({ length: SIDES }, (_, i) => {
    const angle = (i * 360) / SIDES
    const place = within(here, within({ at: [0, 0, 0], turn: around([0, 1, 0], angle) }, { at: [0, 0, middle], turn: NO_TURN }))
    return { ...rest, at: place.at, yaw: (body.yaw ?? 0) + angle, box: [wide, height, wall] }
  })
} // prettier-ignore

/**
 * How much room a body fills.
 * @param body - one of a module's shape
 * @returns cubic millimetres
 */
export function volumeOf(body: Body): number {
  if ('box' in body) return body.box[0] * body.box[1] * body.box[2]
  if ('sphere' in body) return (Math.PI / 6) * body.sphere ** 3
  if ('cylinder' in body) return (Math.PI / 4) * body.cylinder[0] ** 2 * body.cylinder[1]
  if ('cone' in body) {
    const [below, above, height] = body.cone
    return (Math.PI / 12) * height * (below ** 2 + below * above + above ** 2)
  }
  if ('tube' in body) return (Math.PI / 4) * (body.tube[0] ** 2 - body.tube[1] ** 2) * body.tube[2]
  if ('pyramid' in body) return (body.pyramid[0] * body.pyramid[1] * body.pyramid[2]) / 3
  if ('ramp' in body) return (body.ramp[0] * body.ramp[1] * body.ramp[2]) / 2
  return hullOf(inThrees(body.hull)).volume
}

/**
 * A module in another size.
 * @param module - one made of bodies only
 * @param by - how many times as large
 * @returns it with everything as many times larger
 */
export function resized(module: Module, by: number): Module {
  const larger = (body: Body): Body =>
    Object.fromEntries(
      Object.entries(body).map(([key, value]: [string, unknown]) => {
        if (['color', 'axis', 'grip', 'yaw'].includes(key)) return [key, value]
        return [key, typeof value === 'number' ? value * by : (value as number[]).map((n) => n * by)]
      }),
    ) as unknown as Body
  return {
    ...module,
    size: scale(module.size, by),
    shape: module.shape.map(larger),
    ...(module.movers
      ? {
          movers: module.movers.map(({ shape, path }) => ({
            shape: shape.map(larger),
            path: path.map((n, i) => (i % 7 < 3 ? n * by : n)),
          })),
        }
      : {}),
  }
}

/**
 * How an object is seen from the front, or from the right where its file says so, for a small picture of it.
 * @param module - what is seen
 * @returns how wide it is, and from the back to the front for each body its corners, or a ball's middle and width
 */
export function pictureOf(module: Module): {
  width: number
  bodies: { color: string; points: [number, number][]; round?: number }[]
} {
  const isAside = module.seen === 'right'
  const bodies = [...module.shape, ...(module.movers ?? []).flatMap(({ shape }) => shape)]
    .map((body) => {
      const place = placeOf(body)
      const round = 'sphere' in body ? body.sphere : undefined
      const corners = round === undefined ? cornersOf(body) : [[0, 0, 0] as Vector]
      const points = corners
        .map((at) => within(place, { at, turn: NO_TURN }).at)
        .map(([x, y, z]): Vector => (isAside ? [-z, y, x] : [x, y, z]))
      return {
        near: Math.max(...points.map((point) => point[2])) + (round ?? 0) / 2,
        color: body.color,
        points,
        round,
      }
    })
    .sort((a, b) => a.near - b.near)
  return {
    width: module.size[isAside ? 2 : 0],
    bodies: bodies.map(({ color, points, round }) => ({
      color,
      points: points.map(([x, y]) => [x, y]),
      ...(round === undefined ? {} : { round }),
    })),
  }
}
