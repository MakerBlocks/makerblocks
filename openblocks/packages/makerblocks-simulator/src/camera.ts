import type { Device, Wires } from './devices'
import type { DeviceSpec, DeviceState } from './types'

/** Where a camera's picture comes from. `live` is the computer's own camera. The page makes the pictures of all of them. */
export const PICTURE_SOURCES = ['world', 'picture', 'video', 'live'] as const
export type PictureSource = (typeof PICTURE_SOURCES)[number]

/** What stands in for a face or a hand in front of the camera, put there by the person. */
export interface Mark {
  is: 'face' | 'hand'
  /** Its middle and its size, as shares of the whole view. */
  x: number
  y: number
  width: number
  height: number
  /** What a hand shows, in the words of the firmware. */
  gesture?: string
}

/** What a hand can show, as the firmware names it (board-firmware/components/makerblocks_vision). */
export const GESTURES = ['1', '2', '3', '4', '5', 'thumb up', 'thumb down', 'ok', 'call me', 'none'] as const

/**
 * The Raspberry Pi Camera Modules as the firmware runs them: the picture it takes from the sensor, how much of the world that is
 * from top to bottom, in degrees, and how often. Raspberry Pi's angles (53.5 x 41.4, 62.2 x 48.8 and 66 x 41), less what the
 * drivers cut off: 1600 of 2592 x 1944 pixels for version 1, five sixths each way for version 3.
 */
const MODELS: Record<number, { address: number; width: number; height: number; angle: number; rate: number }> = {
  1: { address: 0x36, width: 800, height: 800, angle: 34.6, rate: 50 },
  2: { address: 0x10, width: 1640, height: 1232, angle: 48.8, rate: 30 },
  3: { address: 0x1a, width: 1920, height: 1080, angle: 34.6, rate: 28 },
}

/**
 * What a camera sees of the world.
 * @param version - of the Camera Module: 1, 2 or 3
 * @returns the size of its picture in pixels, and its angle from top to bottom in degrees
 */
export function cameraView(version: number): { width: number; height: number; angle: number } {
  const { width, height, angle } = MODELS[version] ?? MODELS[2]
  return { width, height, angle }
}

/** How long the program waits for a sign of the page, in real milliseconds; then the picture is black. */
const PATIENCE = 3000
/** How sure the pretend detectors are, per cent. */
const CERTAINTY = 90

const isShare = (value: unknown): boolean => typeof value === 'number' && value >= 0 && value <= 1

const isMark = (mark: unknown): mark is Mark => {
  if (typeof mark !== 'object' || mark === null) return false
  const { is, x, y, width, height, gesture } = mark as Partial<Mark>
  const isKnown = is === 'face' || (is === 'hand' && GESTURES.includes(gesture as (typeof GESTURES)[number]))
  return isKnown && [x, y, width, height].every(isShare)
}

const grayOf = (colour: number): number =>
  (77 * ((colour >> 11) << 3) + 150 * (((colour >> 5) & 0x3f) << 2) + 29 * ((colour & 0x1f) << 3)) >> 8

/**
 * A Raspberry Pi Camera Module on its ribbon cable (python/makerblocks_camera.py). Each picture the program takes is asked of
 * the page, with `wanted` in the state, and comes back as `frame`; the program's clock stands still until then. A page that needs
 * longer, for example to ask the person for the computer's camera, says so with a `frame` that has the `id` only.
 *
 * Its state: `source` and the name of its `file`; `marks`; `isOpen`; `view` (`width`, `height`, `angle` from top to bottom);
 * `wanted` (`id`, `width`, `height`) while the program waits for a picture; `taken`, how many there were; and `why` it has none:
 * `unwired`, or `late` when the page did not answer.
 * @param spec - its settings (`version`: 1, 2 or 3) and connections (SCL, SDA)
 * @param wires - the pins
 * @returns the device
 */
export function makeCamera(spec: DeviceSpec, wires: Wires): Device {
  const version = Number(spec.settings.version)
  const { address, rate } = MODELS[version] ?? MODELS[2]
  const { width, height, angle } = cameraView(version)
  const isThere = () => wires.gpioOn('SCL') !== null && wires.gpioOn('SDA') !== null
  let picture: Uint16Array | null = null
  let askedAt = 0
  let state: DeviceState = {
    source: 'world',
    file: null,
    marks: [],
    view: { width, height, angle },
    isOpen: false,
    wanted: null,
    taken: 0,
    why: isThere() ? null : 'unwired',
  }
  const show = (change: DeviceState) => {
    state = { ...state, ...change }
  }
  const wanted = () => state.wanted as { id: number; width: number; height: number } | null
  const isLate = () => performance.now() - askedAt > PATIENCE
  return {
    get state() {
      return state
    },
    set: ({ source, file, marks, frame }) => {
      if (PICTURE_SOURCES.includes(source as PictureSource))
        show({ source, file: typeof file === 'string' ? file : null })
      if (Array.isArray(marks) && marks.every(isMark)) show({ marks })
      const { id, pixels } = (frame ?? {}) as { id?: number; pixels?: unknown }
      const now = wanted()
      if (!now || id !== now.id) return
      if (pixels instanceof Uint16Array && pixels.length === now.width * now.height) picture = pixels
      if (pixels === undefined) askedAt = performance.now()
    },
    isAwaiting: () => wanted() !== null && picture === null && !isLate(),
    i2c: { address, isOn: isThere, write: () => undefined, read: (count) => new Uint8Array(count) },
    answers: {
      'camera.find': () => (isThere() ? version : undefined),
      'camera.open': () => {
        if (!isThere()) return undefined
        show({ isOpen: true })
        return version
      },
      'camera.close': () => {
        if (state.isOpen) show({ isOpen: false, wanted: null })
        return undefined
      },
      /**
       * Take a picture: ask the page for it.
       * @param wide - its width
       * @param high - its height
       * @returns how many pictures the camera takes in a second
       */
      'camera.shoot': (wide, high) => {
        if (!state.isOpen) return undefined
        picture = null
        askedAt = performance.now()
        show({ wanted: { id: Number(state.taken) + 1, width: Number(wide), height: Number(high) } })
        return rate
      },
      /**
       * @param to - where the picture goes in the interpreter's memory
       * @param isGray - one byte for each pixel, its brightness
       * @returns whether it is there
       */
      'camera.frame': (to, isGray) => {
        const now = wanted()
        if (!now) return undefined
        if (!picture && !isLate()) return false
        const pixels = picture ?? new Uint16Array(now.width * now.height)
        wires.memory().set(isGray ? Uint8Array.from(pixels, grayOf) : new Uint8Array(pixels.buffer), Number(to))
        show({ wanted: null, taken: now.id, why: picture ? null : 'late' })
        return true
      },
      /**
       * What the person put in front of the camera, as the firmware's detectors tell it of a picture: the camera's, or one made
       * smaller.
       * @param is - `face` or `hand`
       * @param wide - the picture's width
       * @param high - its height
       * @returns the rows as JSON; none before the first picture
       */
      'camera.seen': (is, wide, high) => {
        if (state.taken === 0) return undefined
        const [across, down] = [Number(wide), Number(high)]
        const scale = Math.min(width / across, height / down)
        const inPicture = (share: number, whole: number, part: number) =>
          (share * whole - (whole - part * scale) / 2) / scale
        const rows = (state.marks as Mark[]).flatMap((mark) => {
          const [x, y] = [inPicture(mark.x, width, across), inPicture(mark.y, height, down)]
          if (mark.is !== is || x < 0 || y < 0 || x >= across || y >= down) return []
          const [half, tall] = [(mark.width * width) / scale / 2, (mark.height * height) / scale / 2]
          const [left, right] = [Math.max(0, x - half), Math.min(across, x + half)]
          const [top, bottom] = [Math.max(0, y - tall), Math.min(down, y + tall)]
          const box = [(left + right) / 2, (top + bottom) / 2, right - left, bottom - top].map(Math.round)
          return [[...box, CERTAINTY, ...(mark.is === 'hand' ? [mark.gesture] : [])]]
        })
        return JSON.stringify(rows)
      },
    },
  }
}
