/** A picture as its points: `width` × `height`, four bytes each (red, green, blue, opacity), the back left first. */
export interface Picture {
  width: number
  height: number
  data: Uint8ClampedArray<ArrayBuffer>
}

const WHITE = '#ffffff'
const BLACK = '#16181d'
/** The width of a line to follow, in millimetres: electrical tape. */
const LINE = 19
/** From the edge of a mat to its line. */
const INSET = 50
const MOST_POINTS = 1000

const COLOURS = ['#e0443a', '#f08a24', '#f6d32d', '#2fa84f', '#2a6fdb', '#8a63d2', '#ffffff', '#16181d']

// The distance to a rectangle with round corners, at millimetres from the middle.
const toRound = (x: number, z: number, [w, d]: [number, number], corner: number): number => {
  const [a, b] = [Math.abs(x) - w / 2 + corner, Math.abs(z) - d / 2 + corner]
  return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(0, Math.max(a, b)) - corner
}
const isOn = (line: number): boolean => Math.abs(line) < LINE / 2

type Drawing = (x: number, z: number, size: [number, number]) => string

/** What a mat can show, in the order it is offered. `x` and `z` are millimetres from its middle. */
const DRAWINGS: Readonly<Record<string, Drawing>> = {
  oval: (x, z, [w, d]) => {
    const size: [number, number] = [Math.max(LINE, w - INSET * 2), Math.max(LINE, d - INSET * 2)]
    return isOn(toRound(x, z, size, Math.min(...size) / 2)) ? BLACK : WHITE
  },
  eight: (x, z, [w, d]) => {
    const isWide = w >= d
    const [along, across] = isWide ? [x, z] : [z, x]
    const radius = Math.max(LINE, Math.min(Math.max(w, d) / 4, Math.min(w, d) / 2) - INSET / 2)
    return isOn(Math.hypot(Math.abs(along) - radius, across) - radius) ? BLACK : WHITE
  },
  cross: (x, z) => (isOn(x) || isOn(z) ? BLACK : WHITE),
  stripes: (x) => (Math.floor(x / LINE) & 1 ? BLACK : WHITE),
  colours: (x, z, [w, d]) =>
    COLOURS[Math.min(3, Math.floor((x / w + 0.5) * 4)) + (z < 0 ? 0 : 4)] ?? (d > 0 ? WHITE : BLACK),
  grey: (x, _, [w]) => {
    const level = Math.round((Math.min(9, Math.max(0, Math.floor((x / w + 0.5) * 10))) / 9) * 235 + 20)
    return `#${level.toString(16).padStart(2, '0').repeat(3)}`
  },
  target: (x, z, [w, d]) => {
    const ring = Math.floor((Math.hypot(x, z) / (Math.min(w, d) / 2)) * 5)
    return ring > 4 ? WHITE : ['#f6d32d', '#e0443a', '#2a6fdb', '#16181d', '#ffffff'][ring]
  },
  squares: (x, z) => ((Math.floor(x / 50) + Math.floor(z / 50)) & 1 ? '#c7d2e2' : WHITE),
}

/** The pictures that come with the simulator; a plain mat has the colour of its item. */
export const PICTURES: readonly string[] = [...Object.keys(DRAWINGS), 'plain']

/**
 * The bytes of a colour.
 * @param color - `#rrggbb`
 * @returns red, green and blue, 0 to 255
 */
export const bytesOf = (color: string): [number, number, number] => {
  const n = parseInt(color.slice(1), 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}

const drawn = new Map<string, Picture>()

/**
 * One of the simulator's own pictures.
 * @param name - one of `PICTURES`
 * @param width - of the mat, in millimetres: a line keeps its width on a larger one
 * @param depth - of the mat
 * @returns the picture, the same one each time; undefined for `plain` and an unknown name
 */
export function drawPicture(name: string, width: number, depth: number): Picture | undefined {
  if (!Object.hasOwn(DRAWINGS, name)) return undefined
  const key = `${name} ${width} ${depth}`
  let picture = drawn.get(key)
  if (!picture) {
    const scale = Math.min(1, MOST_POINTS / Math.max(width, depth))
    const [across, deep] = [width, depth].map((n) => Math.max(1, Math.round(n * scale)))
    picture = { width: across, height: deep, data: new Uint8ClampedArray(across * deep * 4) }
    for (let i = 0; i < across * deep; i++) {
      const x = (((i % across) + 0.5) / across - 0.5) * width
      const z = ((Math.floor(i / across) + 0.5) / deep - 0.5) * depth
      picture.data.set([...bytesOf(DRAWINGS[name](x, z, [width, depth])), 255], i * 4)
    }
    // sizes come and go while a mat is changed
    if (drawn.size > 20) drawn.clear()
    drawn.set(key, picture)
  }
  return picture
}
