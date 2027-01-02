import type { Device, Wires } from './devices'
import { infraredOf } from './light'
import type { Eye, Senses } from './senses'
import { Reading } from './sensors'
import type { DeviceSpec } from './types'
import { turned, unit, type Vector } from './vectors'

/**
 * The chips: what they say they are and when they take their program, where their list of results is, and how far they see to all sides
 * together, in degrees.
 */
const CHIPS = {
  VL53L5CX: { revision: 0x02, ready: 0x10, list: 0xd980, view: 45 },
  VL53L7CX: { revision: 0x02, ready: 0x10, list: 0xcd78, view: 60 },
  VL53L8CX: { revision: 0x0c, ready: 0x04, list: 0xd980, view: 45 },
}
/** Millimetres to the farthest white thing. */
const MOST = 4000
/** What light only grazes throws next to nothing back, in degrees. */
const SLANT = 75
/** Looks to each side for one measurement: two or four of them make one direction. */
const LOOKS = 16

/** The page of the commands, and in it the first place of their answers and the end of what is sent. */
const COMMANDS = 2
const ANSWER = 0x2c04
const END = 0x3000
/** Settings by their place in the chip: how many directions to a side, measurements a second, and what a measurement brings. */
const SIDE = 0x5450
const RATE = 0x5458
const TAKEN = 0x5440
/** The results a program asks for, by where the chip has them: the later chips first, then the VL53L7CX. */
const TARGETS = [0xdb84, 0xcf7c]
const DISTANCES = [0xdf44, 0xd33c]
const STATES = [0xe084, 0xd47c]
/** The state of a measurement that is good, and of one with nothing there. */
const GOOD = 5
const NOTHING = 255

/**
 * The bytes of each 32-bit word the other way round.
 * @param bytes - whole words
 * @returns them as the chip has them, or as the program does
 */
const swapped = (bytes: Uint8Array): Uint8Array => bytes.map((_, i) => bytes[(i & ~3) + 3 - (i & 3)])

const zeros = (count: number): number[] => new Array<number>(count).fill(0)

const wordsOf = (bytes: Uint8Array | undefined): number[] => {
  if (!bytes) return []
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  return Array.from({ length: bytes.length >> 2 }, (_, i) => view.getUint32(i * 4, true))
}

/**
 * How far things are in every direction. The chip itself turns what it measures into the distance straight ahead, so that a wall before
 * it has the same one everywhere.
 * @param senses - the world
 * @param eye - where it looks from
 * @param side - directions to a side
 * @param view - degrees to all sides together
 * @returns millimetres for each direction, from the top left as the sensor sees it, and the line to the nearest thing
 */
function lookAround(senses: Senses, eye: Eye, side: number, view: number) {
  const cells = new Array<number | null>(side * side).fill(null)
  let nearest: { mm: number; at: Vector } | null = null
  const slopes = Array.from({ length: LOOKS }, (_, i) =>
    Math.tan((((LOOKS - 1) / 2 - i) * view * Math.PI) / LOOKS / 180),
  )
  for (const [row, up] of slopes.entries()) {
    for (const [column, left] of slopes.entries()) {
      const way = unit([left, up, 1])
      const hit = senses.nearest({ ...eye, way: turned(eye.turn, way) }, 0, (_, slant) => slant <= SLANT, true)
      if (!hit || hit.away > MOST * (0.25 + 0.75 * infraredOf(hit.color))) continue
      const mm = Math.round(hit.away * way[2])
      const cell = Math.floor((row * side) / LOOKS) * side + Math.floor((column * side) / LOOKS)
      cells[cell] = Math.min(cells[cell] ?? MOST, mm)
      if (!nearest || mm < nearest.mm) nearest = { mm, at: hit.at }
    }
  }
  return { cells, nearest }
}

/**
 * A distance sensor that looks in 4x4 or 8x8 directions at once: VL53L5CX, VL53L7CX or VL53L8CX, as far as ST's driver and ours ask. It
 * takes the program it is sent without running it, keeps its settings and sends measurements in the form of the real one.
 * @param spec - its settings (`chip`) and connections
 * @param wires - the pins
 * @returns the device; the reading is the millimetres to the nearest thing, null for nothing in reach; `cells` are those of every
 * direction, row by row from the top left as the sensor sees it. Set by hand every direction has the same.
 */
export function makeDistanceGrid(spec: DeviceSpec, wires: Wires): Device {
  const name = spec.settings.chip as keyof typeof CHIPS
  const chip = name in CHIPS ? CHIPS[name] : CHIPS.VL53L5CX
  const settings = new Map<number, Uint8Array>()
  const side = (): number => (settings.get(SIDE)?.[0] === 4 ? 4 : 8)
  const reading = new Reading<number | null>(
    wires,
    null,
    () => {
      const senses = wires.senses()
      const eye = senses?.eyeOf(spec.id)
      if (!senses || !eye) return { reading: null }
      const { cells, nearest } = lookAround(senses, eye, side(), chip.view)
      reading.show({ cells })
      return nearest ? { reading: nearest.mm, beam: [eye.at, nearest.at] } : { reading: null }
    },
    (value) =>
      typeof value === 'number' && Number.isFinite(value) ? Math.min(MOST, Math.max(0, Math.round(value))) : null,
  )
  let page = 0
  let at = 0
  let answer = new Uint8Array()
  let frame: Uint8Array | null = null
  let count = 0
  let next = 0

  const sizes = (): Uint8Array => settings.get(chip.list - 0x18) ?? new Uint8Array(8)
  const command = (data: Uint8Array): void => {
    const [kind, what] = data.subarray(-4)
    if (data.length === 4) {
      // 3: measure from now on
      frame = kind === 0 && what === 3 ? new Uint8Array(4) : frame
      next = wires.now()
      return
    }
    const place = (data[0] << 8) | data[1]
    const size = (data[2] << 4) | (data[3] >> 4)
    if (kind === 5 && what === 1 && data.length === size + 12) settings.set(place, swapped(data.slice(4, 4 + size)))
    if (kind !== 0 || what !== 2) return
    const known = place === TAKEN ? Uint8Array.from([...zeros(8), ...sizes().subarray(0, 4)]) : settings.get(place)
    const value = new Uint8Array(size)
    value.set((known ?? value).subarray(0, size))
    answer = Uint8Array.from([...data.subarray(0, 4), ...swapped(value)])
  }

  const measure = (): Uint8Array => {
    const nearest = reading.now()
    const zones = side() ** 2
    const seen = reading.state.source === 'hand' ? null : (reading.state.cells as (number | null)[] | undefined)
    const cells = Array.from({ length: zones }, (_, i) => (seen ? (seen[i] ?? null) : nearest))
    const sent = wordsOf(settings.get(chip.list - 0x10))[0] ?? 0
    const parts: number[] = [...zeros(8), 0xa5, count, 0, 0, 0, 0, 0, 0]
    for (const [i, block] of wordsOf(settings.get(chip.list)).entries()) {
      if (!((sent >> i) & 1)) continue
      parts.push(block & 255, (block >> 8) & 255, (block >> 16) & 255, block >>> 24)
      const [what, each, many] = [block >>> 16, block & 15, (block >> 4) & 0xfff]
      if (TARGETS.includes(what)) parts.push(...cells.map((mm) => (mm === null ? 0 : 1)))
      else if (DISTANCES.includes(what)) parts.push(...cells.flatMap((mm) => [((mm ?? 0) * 4) & 255, (mm ?? 0) >> 6]))
      else if (STATES.includes(what)) parts.push(...cells.map((mm) => (mm === null ? NOTHING : GOOD)))
      else parts.push(...zeros(many * (each >= 1 && each < 13 ? each : 1)))
    }
    parts.push(0, 0, 0, 0, 0xa5, count, 0, 0)
    const whole = swapped(Uint8Array.from(parts))
    whole.set([count, 5, 5, 0x10])
    return whole
  }

  const read = (register: number, length: number): Uint8Array => {
    const from = (bytes: ArrayLike<number>, start: number) =>
      Uint8Array.from({ length }, (_, i) => bytes[start + i] ?? 0)
    if (page === 0) return from([0xf0, chip.revision, 0, 0, 0, 0, 1], register)
    if (page !== COMMANDS) return new Uint8Array(length).fill(chip.ready)
    if (register >= ANSWER) return from(answer, register - ANSWER)
    // every command is done as soon as it is there
    if (register >= ANSWER - 4) return from([2, 3, 0, 0], register - ANSWER + 4)
    if (!frame) return new Uint8Array(length)
    if (register === 0 && wires.now() >= next) {
      next = wires.now() + 1000 / Math.max(1, settings.get(RATE)?.[1] ?? 1)
      // 255 stands for a chip that has not measured yet
      count = (count + 1) % 255
      frame = measure()
    }
    return from(frame, register)
  }

  return {
    get state() {
      return reading.state
    },
    set: (change) => {
      reading.set(change)
      if (change.source === 'hand') reading.show({ cells: null })
    },
    i2c: {
      address: 0x29,
      isOn: () => wires.isPowered(),
      write: (bytes) => {
        at = (bytes[0] << 8) | bytes[1]
        const data = bytes.subarray(2)
        if (data.length === 0) return
        if (at === 0x7fff) page = data[0]
        else if (page === COMMANDS && data.length > 1 && at + data.length === END) command(data)
      },
      read: (length) => read(at, length),
    },
  }
}
