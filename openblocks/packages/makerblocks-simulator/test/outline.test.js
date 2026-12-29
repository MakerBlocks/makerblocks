import { describe, expect, it } from 'vitest'
import { hullOf } from '../src/hull'
import { outlineOf } from '../src/outline'

// Models as a file has them: triangles in one list, every one with a colour.
const drawn = (faces, color = [200, 100, 50]) => {
  const points = []
  const corners = []
  const colors = []
  for (const face of faces) {
    const from = points.length / 3
    face.forEach((point) => points.push(...point))
    for (let i = 2; i < face.length; i++) {
      corners.push(from, from + i - 1, from + i)
      colors.push(...(face.color ?? color))
    }
  }
  return { points, corners, colors }
}
const box = ([x, y, z], [w, h, d]) => {
  const at = (i, j, k) => [x + i * w, y + j * h, z + k * d]
  return [
    [at(0, 0, 0), at(0, 0, 1), at(0, 1, 1), at(0, 1, 0)],
    [at(1, 0, 0), at(1, 1, 0), at(1, 1, 1), at(1, 0, 1)],
    [at(0, 0, 0), at(1, 0, 0), at(1, 0, 1), at(0, 0, 1)],
    [at(0, 1, 0), at(0, 1, 1), at(1, 1, 1), at(1, 1, 0)],
    [at(0, 0, 0), at(0, 1, 0), at(1, 1, 0), at(1, 0, 0)],
    [at(0, 0, 1), at(1, 0, 1), at(1, 1, 1), at(0, 1, 1)],
  ]
}
// A line of [distance, height] turned around the y axis.
const lathe = (line, count = 48) =>
  line.slice(1).flatMap(([r1, y1], n) => {
    const [r0, y0] = line[n]
    return Array.from({ length: count }, (_, i) => {
      const at = (r, y, k) => {
        const a = (k * 2 * Math.PI) / count
        return [Math.cos(a) * r, y, Math.sin(a) * r]
      }
      return [at(r0, y0, i), at(r1, y1, i), at(r1, y1, i + 1), at(r0, y0, i + 1)]
    })
  })
// A drawing pushed up out of the floor, its corners counter-clockwise seen from the front.
const pushed = (line, depth, parts) => [
  ...parts.map((part) => part.map((n) => [...line[n], depth])),
  ...parts.map((part) => part.map((n) => [...line[n], 0]).reverse()),
  ...line.map((from, n) => {
    const to = line[(n + 1) % line.length]
    return [
      [...from, 0],
      [...to, 0],
      [...to, depth],
      [...from, depth],
    ]
  }),
]

const pointsOf = ({ points }) => Array.from({ length: points.length / 3 }, (_, i) => points.slice(i * 3, i * 3 + 3))
const volume = (lumps) => lumps.reduce((sum, lump) => sum + hullOf(pointsOf(lump)).volume, 0)
// Whether a place is in one of the bodies.
const isIn = (lumps, at) =>
  lumps.some((lump) => {
    const { points, faces } = hullOf(pointsOf(lump))
    return faces.every(([i, j, k]) => {
      const [a, b, c] = [points[i], points[j], points[k]]
      const [u, v, w] = [b, c, at].map((p) => p.map((n, m) => n - a[m]))
      const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      return normal.reduce((sum, n, m) => sum + n * w[m], 0) <= 1e-6
    })
  })

describe('hullOf', () => {
  it('finds the corners of a box and its volume', () => {
    const inside = Array.from({ length: 200 }, (_, i) => [(i * 7) % 20, (i * 3) % 10, (i * 11) % 30])
    const { points, faces, volume: size } = hullOf([...box([0, 0, 0], [20, 10, 30]).flat(), ...inside])
    expect(points).toHaveLength(8)
    expect(faces).toHaveLength(12)
    expect(size).toBeCloseTo(6000, 6)
  })
  it('knows what is flat', () => {
    const { volume: size, flat } = hullOf([[0, 5, 0], [10, 5, 0], [10, 5, 10], [0, 5, 10], [4, 5, 4]]) // prettier-ignore
    expect(size).toBe(0)
    expect(Math.abs(flat[1])).toBeCloseTo(1)
  })
})

describe('outlineOf', () => {
  it('keeps what bulges as one body', () => {
    const [ball, ...more] = outlineOf([
      drawn(lathe(Array.from({ length: 33 }, (_, i) => [Math.sin((i * Math.PI) / 32) * 20, -Math.cos((i * Math.PI) / 32) * 20]))),
    ]) // prettier-ignore
    expect(more).toHaveLength(0)
    expect(ball.color).toBe('#c86432')
    expect(volume([ball])).toBeGreaterThan(((4 / 3) * Math.PI * 20 ** 3) * 0.92) // prettier-ignore
  })
  it('leaves the room in a cup', () => {
    const lumps = outlineOf([drawn(lathe([[0, 0], [40, 0], [40, 90], [36, 90], [36, 4], [0, 4]]))]) // prettier-ignore
    expect(lumps.length).toBeGreaterThan(6)
    expect(lumps.length).toBeLessThanOrEqual(24)
    for (const [x, z] of [[0, 0], [25, 0], [0, -30], [-20, 20]]) expect(isIn(lumps, [x, 45, z])).toBe(false) // prettier-ignore
    for (const angle of [0, 1, 2, 3, 4, 5]) {
      expect(isIn(lumps, [Math.cos(angle) * 38, 45, Math.sin(angle) * 38])).toBe(true)
      expect(isIn(lumps, [Math.cos(angle) * 30, 2, Math.sin(angle) * 30])).toBe(true)
    }
    const real = Math.PI * (40 ** 2 * 90 - 36 ** 2 * 86)
    expect(volume(lumps) / real).toBeGreaterThan(0.9)
    expect(volume(lumps) / real).toBeLessThan(1.2)
  })
  it('cuts a table into its top and its legs', () => {
    const legs = [[0, 0], [90, 0], [0, 50], [90, 50]].flatMap(([x, z]) => box([x, 0, z], [10, 60, 10])) // prettier-ignore
    const table = outlineOf([drawn([...legs, ...box([0, 60, 0], [100, 8, 60])])])
    expect(table).toHaveLength(5)
    expect(volume(table)).toBeCloseTo(4 * 6000 + 48000, 0)
  })
  it('cuts one closed body at its own flat sides, and fills it', () => {
    const line = [[0, 0], [90, 0], [90, 10], [60, 10], [60, 20], [30, 20], [30, 30], [0, 30]] // prettier-ignore
    const parts = [[0, 1, 2, 3], [0, 3, 4, 5], [0, 5, 6, 7]] // prettier-ignore
    const stairs = outlineOf([drawn(pushed(line, 50, parts))])
    expect(stairs).toHaveLength(3)
    expect(volume(stairs)).toBeCloseTo(90000, 0)
    expect(isIn(stairs, [75, 15, 25])).toBe(false)
    expect(isIn(stairs, [45, 15, 25])).toBe(true)
  })
  it('gives a sheet a thickness', () => {
    const [sheet, ...more] = outlineOf([drawn([[[0, 0, 0], [0, 0, 80], [50, 0, 80], [50, 0, 0]]])]) // prettier-ignore
    expect(more).toHaveLength(0)
    expect(volume([sheet])).toBeCloseTo(4000, 0)
  })
  it('keeps colours apart', () => {
    const half = drawn(box([0, 0, 0], [20, 40, 40]), [255, 0, 0])
    const rest = drawn(box([20, 0, 0], [20, 40, 40]), [0, 0, 255])
    const both = outlineOf([half, rest])
    expect(both.map(({ color }) => color).sort()).toEqual(['#0000ff', '#ff0000'])
    expect(volume(both)).toBeCloseTo(64000, 0)
  })
  it('makes do with few bodies, in time', () => {
    const leaves = Array.from({ length: 150 }, (_, i) =>
      box([(i * 37) % 100, (i * 53) % 100, (i * 71) % 100], [6, 6, 6]),
    )
    const knot = lathe(
      Array.from({ length: 60 }, (_, i) => [
        30 + Math.cos((i * 2 * Math.PI) / 59) * 12,
        Math.sin((i * 2 * Math.PI) / 59) * 12,
      ]),
      400,
    )
    const start = performance.now()
    expect(outlineOf([drawn(leaves.flat())]).length).toBeLessThanOrEqual(24)
    const ring = outlineOf([drawn(knot)])
    expect(ring.length).toBeLessThanOrEqual(24)
    expect(isIn(ring, [0, 0, 0])).toBe(false)
    expect(performance.now() - start).toBeLessThan(20000)
  })
  it('keeps the walls of an open box without a thickness apart', () => {
    const walls = outlineOf([drawn(box([0, 0, 0], [40, 40, 40]).filter((_, n) => n !== 3))])
    expect(walls).toHaveLength(5)
    expect(isIn(walls, [3, 20, 3])).toBe(false)
  })
  it('finds nothing in nothing', () => {
    expect(outlineOf([])).toEqual([])
    expect(outlineOf([drawn([[[1, 1, 1], [1, 1, 1], [1, 1, 1]]])])).toEqual([]) // prettier-ignore
  })
})
