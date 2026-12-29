/** The little vector arithmetic an assembly needs: places in millimetres, turns as unit quaternions [x, y, z, w]. */

export type Vector = [number, number, number]
export type Turn = [number, number, number, number]

/** Where something is and which way it faces. */
export interface Pose {
  at: Vector
  turn: Turn
}

export const NO_TURN: Turn = [0, 0, 0, 1]

export const add = (a: Vector, b: Vector): Vector => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const scale = (a: Vector, by: number): Vector => [a[0] * by, a[1] * by, a[2] * by]
export const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vector, b: Vector): Vector => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
export const unit = (a: Vector): Vector => scale(a, 1 / (Math.hypot(...a) || 1))

/**
 * Two turns as one.
 * @param a - the turn made last
 * @param b - the turn made first
 * @returns the turn that does both
 */
export const after = (a: Turn, b: Turn): Turn => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]

export const undo = (a: Turn): Turn => [-a[0], -a[1], -a[2], a[3]]

export const turned = (turn: Turn, v: Vector): Vector => {
  const [x, y, z] = after(after(turn, [v[0], v[1], v[2], 0]), undo(turn))
  return [x, y, z]
}

/**
 * A turn around an axis, counter-clockwise for someone the axis points at.
 * @param axis - of length 1
 * @param degrees - how far
 * @returns the turn
 */
export const around = (axis: Vector, degrees: number): Turn => {
  const half = (degrees * Math.PI) / 360
  return [...scale(axis, Math.sin(half)), Math.cos(half)] as Turn
}

/**
 * The turn that brings the z axis to `axis` and the y axis to the side of it that is up (to the back when the axis
 * itself points up or down), so that every direction has one fixed "no roll".
 * @param axis - of length 1
 * @returns the turn
 */
export function facing(axis: Vector): Turn {
  const up: Vector = Math.abs(axis[1]) > 0.9 ? [0, 0, -1] : [0, 1, 0]
  const x = unit(cross(up, axis))
  const y = cross(axis, x)
  // the matrix with the columns x, y and axis, as a quaternion
  const [m00, m11, m22] = [x[0], y[1], axis[2]]
  const w = 1 + m00 + m11 + m22
  let turn: number[]
  if (w > 0.001) turn = [y[2] - axis[1], axis[0] - x[2], x[1] - y[0], w]
  else if (m00 > m11 && m00 > m22) turn = [1 + m00 - m11 - m22, y[0] + x[1], axis[0] + x[2], y[2] - axis[1]]
  else if (m11 > m22) turn = [y[0] + x[1], 1 + m11 - m00 - m22, axis[1] + y[2], axis[0] - x[2]]
  else turn = [axis[0] + x[2], axis[1] + y[2], 1 + m22 - m00 - m11, x[1] - y[0]]
  const length = Math.hypot(...turn)
  return turn.map((n) => n / length) as Turn
}

/**
 * A pose given in another one.
 * @param outer - what it sits on
 * @param inner - its place there
 * @returns where it is
 */
export const within = (outer: Pose, inner: Pose): Pose => ({
  at: add(outer.at, turned(outer.turn, inner.at)),
  turn: after(outer.turn, inner.turn),
})

/**
 * A pose of the world given in another one: the opposite of `within`.
 * @param outer - what it is seen from
 * @param pose - where it is
 * @returns its place there
 */
export const seenFrom = (outer: Pose, pose: Pose): Pose => ({
  at: turned(undo(outer.turn), add(pose.at, scale(outer.at, -1))),
  turn: after(undo(outer.turn), pose.turn),
})

/**
 * The turn of something that stands along y and is to stand along another axis.
 * @param axis - the direction, of any length
 * @returns the turn
 */
export const standing = (axis: Vector): Turn => after(facing(unit(axis)), [Math.SQRT1_2, 0, 0, Math.SQRT1_2])
