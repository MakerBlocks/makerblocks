import type { Body } from './modules'
import { after, around, NO_TURN, standing, within, type Pose, type Vector } from './vectors'

/** How a surface takes the light. */
export const FINISHES = ['matt', 'satin', 'gloss', 'metal', 'glass'] as const
export type Finish = (typeof FINISHES)[number]

type Omitted = 'at' | 'color' | 'axis' | 'yaw' | 'grip'
type Bare<T> = T extends unknown ? Omit<T, Omitted> : never

/**
 * What a drawn part of a look is, around its own middle: a body of `Body`, or one of the shapes that are only drawn. Each
 * stands along y; the face of a plate, a print and a grille is seen from above, x to the right and z to the bottom.
 */
export type LookShape =
  | (Bare<Body> & {
      /** How far the edges of a box or a cylinder are rounded. */
      round?: number
      /** A cylinder with this many flat sides: a nut, a hexagonal post. */
      sides?: number
    })
  /** width, thickness and depth, with round corners: a circuit board, a cover */
  | { plate: Vector; corner?: number; round?: number; holes?: Hole[] }
  /** the same with an outline of its own: x and z of one corner after the other */
  | { outline: number[]; height: number; round?: number; holes?: Hole[] }
  /** printed text, and how high its capital letters are */
  | { print: string; height: number }
  /** a round piece of wire mesh: its width, and from one wire to the next */
  | { grille: [number, number] }

/** A hole through a plate: x, z and its width when it is round; x, z, width, depth and its corners' radius when not. */
export type Hole = [number, number, number] | [number, number, number, number, number?]

/** A drawn part in its place. */
export type LookPart = LookShape & Pose & { color: string; finish: Finish }

const KINDS = [
  'box',
  'cylinder',
  'cone',
  'sphere',
  'tube',
  'pyramid',
  'ramp',
  'plate',
  'outline',
  'print',
  'grille',
] as const

const isNumbers = (value: unknown, least: number, most = least): value is number[] =>
  Array.isArray(value) &&
  value.length >= least &&
  value.length <= most &&
  value.every((n) => typeof n === 'number' && Number.isFinite(n))

/**
 * A part as a file has it: `use` stands for all parts of another look, `count` for a row of them. A list of texts is a row
 * too, one after the other; an empty text leaves its place free.
 */
interface Entry {
  use?: string
  print?: string | string[]
  at: Vector
  axis?: Vector
  yaw?: number
  color?: string
  finish?: Finish
  count?: number
  step?: Vector
}

// Along `axis`, and turned around itself.
const poseOf = ({ at, axis, yaw }: Pick<Entry, 'at' | 'axis' | 'yaw'>): Pose => {
  const spin = yaw ? around([0, 1, 0], yaw) : NO_TURN
  return { at, turn: axis ? after(standing(axis), spin) : spin }
}

/** More looks in each other than this are a circle. */
const DEEPEST = 8

/**
 * The parts a look is drawn with.
 * @param raw - the list of a file
 * @param entriesOf - the list of the look with this id, undefined when there is none
 * @returns each part in its place, the looks that are used replaced by their own parts
 * @throws {Error} that says what is wrong with the list
 */
export function readLook(raw: unknown, entriesOf: (id: string) => unknown): LookPart[] {
  const read = (list: unknown, depth: number): LookPart[] => {
    if (!Array.isArray(list)) throw new Error('a look must be a list of parts')
    if (depth > DEEPEST) throw new Error('a look uses itself')
    return list.flatMap((entry: Entry) => {
      if (Array.isArray(entry.print)) {
        const { print, count: _count, step = [0, 0, 0], ...rest } = entry
        if (!isNumbers(rest.at, 3) || !isNumbers(step, 3)) throw new Error('a row of texts needs "at" and "step"')
        return read(
          print.flatMap((text, i) => {
            const at = rest.at.map((n, j) => n + step[j] * i)
            return text === '' ? [] : [{ ...rest, print: String(text), at }]
          }),
          depth,
        )
      }
      const { use, at, axis, yaw, color, finish = 'matt', count = 1, step = [0, 0, 0], ...shape } = entry
      if (!isNumbers(at, 3)) throw new Error('a part of a look needs "at"')
      if (!Number.isInteger(count) || count < 1 || !isNumbers(step, 3))
        throw new Error('"count" and "step" do not fit')
      if (axis !== undefined && !isNumbers(axis, 3)) throw new Error('"axis" must be three numbers')
      let parts: LookPart[]
      if (use === undefined) {
        const kind = KINDS.find((key) => key in shape)
        if (!kind) throw new Error(`a part of a look needs "use" or one of ${KINDS.join(', ')}`)
        if (!color) throw new Error(`a ${kind} needs "color"`)
        if (!FINISHES.includes(finish)) throw new Error(`no finish "${finish}"`)
        const { holes = [] } = shape as { holes?: unknown[] }
        if (!holes.every((hole) => isNumbers(hole, 3, 5))) throw new Error('a hole is three to five numbers')
        parts = [{ ...(shape as LookShape), at: [0, 0, 0], turn: NO_TURN, color, finish }]
      } else {
        const used = entriesOf(use)
        if (used === undefined) throw new Error(`no look "${use}"`)
        parts = read(used, depth + 1)
      }
      const { turn } = poseOf({ at, axis, yaw })
      return Array.from({ length: count }, (_, i): Pose => ({
        at: at.map((n, j) => n + step[j] * i) as Vector,
        turn,
      })).flatMap((place) => parts.map((part): LookPart => ({ ...part, ...within(place, part) })))
    })
  }
  return read(raw, 0)
}
