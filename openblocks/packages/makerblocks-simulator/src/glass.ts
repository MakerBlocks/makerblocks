type Point = [number, number]

/** One light of a display: a shape between points, or a round one. Millimetres from the top left. */
export type Lamp = { points: Point[] } | { at: Point; radius: number }

/** Red, green and blue, 0 to 255. */
type Colour = readonly [number, number, number]

export interface GlassColours {
  lit: Colour
  /** A lamp that is off. */
  dark: Colour
  back: Colour
}

/** The red ones most displays have. */
export const RED: GlassColours = { lit: [255, 58, 40], dark: [74, 62, 60], back: [24, 24, 27] }

/** Points of a picture to a millimetre, and looks a point is made of, each way. */
const FINE = 6
const LOOKS = 3
/** A digit leans to the right, by this share of its height, and its strokes are this wide. */
const LEAN = 0.14
const STROKE = 0.13

/**
 * The seven segments of a digit and its point, in the order a, b, c, d, e, f, g, dp.
 * @param at - the middle of the digit
 * @param height - from the top edge of a to the bottom edge of d
 * @returns its lamps
 */
export function digitLamps(at: Point, height: number): Lamp[] {
  const [x, y] = at
  const [half, wide, stroke, gap] = [height / 2, height * 0.27, (height * STROKE) / 2, height * 0.012]
  const lean = (point: Point): Point => [x + point[0] - point[1] * LEAN, y + point[1]]
  // six corners around the line between two points
  const bar = ([ax, ay]: Point, [bx, by]: Point): Lamp => {
    const isFlat = ay === by
    const [sx, sy] = isFlat ? [stroke, 0] : [0, stroke]
    const [px, py] = isFlat ? [0, stroke] : [stroke, 0]
    const [fx, fy, tx, ty] = isFlat ? [ax + gap, ay, bx - gap, by] : [ax, ay + gap, bx, by - gap]
    const points: Point[] = [
      [fx, fy],
      [fx + sx - px, fy + sy - py],
      [tx - sx - px, ty - sy - py],
      [tx, ty],
      [tx - sx + px, ty - sy + py],
      [fx + sx + px, fy + sy + py],
    ]
    return { points: points.map(lean) }
  }
  const [top, bottom] = [stroke - half, half - stroke]
  return [
    bar([-wide, top], [wide, top]),
    bar([wide, top], [wide, 0]),
    bar([wide, 0], [wide, bottom]),
    bar([-wide, bottom], [wide, bottom]),
    bar([-wide, 0], [-wide, bottom]),
    bar([-wide, top], [-wide, 0]),
    bar([-wide, 0], [wide, 0]),
    { at: lean([wide + stroke * 2.6, bottom]), radius: stroke * 1.1 },
  ]
}

const isInside = (points: Point[], x: number, y: number): boolean =>
  points.reduce((isIn, [ax, ay], i) => {
    const [bx, by] = points[(i + 1) % points.length]
    return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !isIn : isIn
  }, false)

/** The front of a display made of lamps, as a picture: each as bright as it is. */
export class Glass {
  readonly width: number
  readonly height: number
  readonly #colours: GlassColours
  /** For each point the lamp that is there, -1 for none, and how much of the point it takes. */
  readonly #lampAt: Int16Array
  readonly #share: Float32Array

  /**
   * @param size - its width and height in millimetres
   * @param lamps - what lights up
   * @param colours - of the lamps and of what is around them
   */
  constructor(size: Point, lamps: Lamp[], colours: GlassColours = RED) {
    this.width = Math.round(size[0] * FINE)
    this.height = Math.round(size[1] * FINE)
    this.#colours = colours
    this.#lampAt = new Int16Array(this.width * this.height).fill(-1)
    this.#share = new Float32Array(this.width * this.height)
    lamps.forEach((lamp, i) => {
      const round = 'at' in lamp ? [-lamp.radius, lamp.radius].map((n) => lamp.at.map((m) => m + n) as Point) : null
      const reach = round ?? (lamp as { points: Point[] }).points
      const [left, right, top, bottom] = [
        Math.min(...reach.map(([x]) => x)),
        Math.max(...reach.map(([x]) => x)),
        Math.min(...reach.map(([, y]) => y)),
        Math.max(...reach.map(([, y]) => y)),
      ].map((n) => Math.floor(n * FINE))
      for (let row = Math.max(0, top); row <= Math.min(this.height - 1, bottom); row++) {
        for (let column = Math.max(0, left); column <= Math.min(this.width - 1, right); column++) {
          let count = 0
          for (let look = 0; look < LOOKS * LOOKS; look++) {
            const x = (column + ((look % LOOKS) + 0.5) / LOOKS) / FINE
            const y = (row + (Math.floor(look / LOOKS) + 0.5) / LOOKS) / FINE
            const isIn =
              'at' in lamp ? Math.hypot(x - lamp.at[0], y - lamp.at[1]) < lamp.radius : isInside(lamp.points, x, y)
            if (isIn) count++
          }
          const point = row * this.width + column
          if (count / LOOKS ** 2 <= this.#share[point]) continue
          this.#share[point] = count / LOOKS ** 2
          this.#lampAt[point] = i
        }
      }
    })
  }

  /**
   * @param strengths - for each lamp how bright it is to the eye, 0 to 1
   * @returns the picture in RGB565, from the top left, row by row
   */
  paint(strengths: readonly number[]): Uint16Array {
    const { lit, dark, back } = this.#colours
    return Uint16Array.from(this.#lampAt, (lamp, point) => {
      const share = this.#share[point]
      const [r, g, b] = back.map((n, i) => {
        if (lamp < 0) return n
        const own = dark[i] + (lit[i] - dark[i]) * (strengths[lamp] || 0)
        return n + (own - n) * share
      })
      return ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)
    })
  }
}
