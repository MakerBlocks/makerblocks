import { LAMP_LIGHT, ROOM_LIGHT } from './assembly'
import { mix, type Light } from './light'
import { innerDevice, insideOf, itemOf } from './modules'
import type { Hit, Physics } from './physics'
import type { Picture } from './pictures'
import { printsOf } from './prints'
import { readShapeUse } from './shapes'
import type { Circuit, DeviceState } from './types'
import {
  add,
  dot,
  facing,
  NO_TURN,
  scale,
  seenFrom,
  turned,
  unit,
  within,
  type Pose,
  type Turn,
  type Vector,
} from './vectors'
import { modulesWith, type World } from './world'

/** The light of a room at full strength, in lux. */
const ROOM_LUX = 600
/** Candelas at full strength: a bulb of 800 lumens, a spot of 40 degrees, an LED at 20 mA. */
const CANDELAS = { bulb: 64, spotlight: 400, led: 1 }
/** Half the opening of a spot, in degrees: full light, and none any more. */
const SPOT = [15, 22]
/** So deep into a button's cap something may be, in millimetres. */
const PRESSED = 2
/** Nearer than this a lamp counts as this near, in metres. */
const NEAREST = 0.01
/** Lower than this, in millimetres, something lies on the floor. */
const ON_FLOOR = 1

/** Where a sensor looks from. */
export interface Eye {
  item: string
  at: Vector
  /** The way it faces. */
  way: Vector
  /** Its turn: z is the way it faces, y is up on it. */
  turn: Turn
}

interface Lamp {
  item: string
  /** Its place on the item. */
  pose: Pose
  /** A lamp that shines one way. */
  isSpot: boolean
  candelas: number
  /** The colour and share of its strength now. */
  shine: () => Light
}

interface Mat {
  seen: Pose
  width: number
  depth: number
  picture: Picture | undefined
  color: string | undefined
}

/** What sensors find out about the world: what is in front of them, how light it is, where a magnet is. */
export class Senses {
  readonly #physics: Physics
  readonly #eyes = new Map<string, { item: string; pose: Pose }>()
  readonly #lamps: Lamp[] = []
  readonly #mats: Mat[]
  /** The pictures on what stands above the floor: a ramp, a bridge. */
  readonly #tops = new Map<string, Mat>()
  readonly #room: number

  /**
   * @param physics - where everything is
   * @param world - what there is
   * @param circuit - the devices, for their eyes and lights
   * @param stateOf - what a device shows: an LED is a small lamp
   */
  constructor(
    physics: Physics,
    world: World,
    circuit: Circuit,
    stateOf: (device: string) => DeviceState | undefined,
  ) {
    this.#physics = physics
    this.#room = ((world.assembly.light ?? ROOM_LIGHT) / 100) * ROOM_LUX
    const moduleOf = modulesWith(world.modules, world.assembly.models)
    const uses = new Map(world.assembly.items.map((item) => [item.id, item.use]))
    const inside = new Map(
      Array.from(uses).flatMap(([item, use]) => {
        const module = moduleOf(use)
        return (module ? insideOf(module) : []).map(({ path, pose }) => [innerDevice(item, path), pose] as const)
      }),
    )
    for (const { id, module: use, is } of circuit.devices) {
      const item = itemOf(id)
      const base: Pose = inside.get(id) ?? { at: [0, 0, 0], turn: NO_TURN }
      if (!uses.has(item)) continue
      const module = moduleOf(use)
      for (const spot of Object.values(module?.spots ?? {})) {
        const pose = within(base, { at: spot.at, turn: facing(unit(spot.axis ?? [0, 1, 0])) })
        if (spot.kind === 'eye' || spot.kind === 'button') this.#eyes.set(id, { item, pose })
        if (spot.kind !== 'light' || !['led', 'pixels', 'apa102', 'pybit-chip'].includes(is)) continue
        const count = is !== 'led' ? Number(module?.behaviour?.settings.count ?? 1) : 1
        for (let i = 0; i < count; i++) {
          this.#lamps.push({
            item,
            pose: { ...pose, at: add(pose.at, turned(base.turn, scale(spot.step ?? [0, 0, 0], i))) },
            isSpot: false,
            candelas: CANDELAS.led,
            shine: () => shineOf(stateOf(id), i),
          })
        }
      }
    }
    for (const { id, use, color, brightness = LAMP_LIGHT } of world.assembly.items) {
      const kind = readShapeUse(use)?.kind
      if (kind !== 'bulb' && kind !== 'spotlight') continue
      const spot = Object.values(moduleOf(use)?.spots ?? {}).find((one) => one.kind === 'light')
      if (!spot) continue
      const light = mix(color ?? '#ffffff', brightness / 100)
      const pose = { at: spot.at, turn: facing(unit(spot.axis ?? [0, 1, 0])) }
      this.#lamps.push({
        item: id,
        pose,
        isSpot: kind === 'spotlight',
        candelas: CANDELAS[kind],
        shine: () => light,
      })
    }
    // the last one lies on top
    const mats = world.assembly.items.flatMap((item) => {
      const { id, use, place, color } = item
      const shape = readShapeUse(use)
      if (!shape || 'to' in place) return []
      const [width, , depth] = shape.size
      return printsOf(item, world.pictures).flatMap(({ picture, above, rise }) => {
        const mat = { seen: place, width, depth, picture, color }
        if (place.at[1] + above + rise < ON_FLOOR) return [mat]
        this.#tops.set(id, mat)
        return []
      })
    })
    this.#mats = mats.reverse()
  }

  /**
   * Where a device looks from.
   * @param device - its id in the circuit
   * @returns its eye in the world, null when it is not in it
   */
  eyeOf(device: string): Eye | null {
    const eye = this.#eyes.get(device)
    const pose = eye && this.#physics.poseOf(eye.item)
    if (!pose) return null
    const { at, turn } = within(pose, eye.pose)
    return { item: eye.item, at, way: turned(turn, [0, 0, 1]), turn }
  }

  /**
   * The nearest thing in a cone.
   * @param eye - where to look from
   * @param width - half the cone's opening, in degrees; 0 for one straight look
   * @param counts - whether a sensor notices what a look meets; `slant` is the angle it is met at, 0 is head on
   * @param isThroughGlass - whether what is clear is not seen
   * @returns what is there, null when there is nothing
   */
  nearest(
    eye: Eye,
    width: number,
    counts: (hit: Hit, slant: number) => boolean = () => true,
    isThroughGlass = false,
  ): Hit | null {
    let nearest: Hit | null = null
    const turn = facing(eye.way)
    const rings = width === 0 ? [[0, 1]] : [[0, 1], [width / 2, 6], [width, 10]] // prettier-ignore
    for (const [slope, count] of rings) {
      const [out, along] = [Math.sin((slope * Math.PI) / 180), Math.cos((slope * Math.PI) / 180)]
      for (let i = 0; i < count; i++) {
        const round = (i / count) * Math.PI * 2
        const way = turned(turn, [Math.cos(round) * out, Math.sin(round) * out, along])
        const hit = this.#physics.look(eye.at, way, eye.item, isThroughGlass)
        if (!hit || (nearest && hit.away >= nearest.away)) continue
        const slant = (Math.acos(Math.min(1, Math.abs(dot(hit.normal, way)))) * 180) / Math.PI
        if (counts(hit, slant)) nearest = hit
      }
    }
    if (!nearest) return null
    const top = nearest.isPrinted && nearest.item !== null ? this.#tops.get(nearest.item) : undefined
    const shown = nearest.item === null ? this.colorOf(nearest.at) : top ? colorOn(top, nearest.at) : null
    return shown === null ? nearest : { ...nearest, color: shown }
  }

  /**
   * The colour of the floor.
   * @param at - a place on it
   * @returns that of the mat there, null beside every mat
   */
  colorOf(at: Vector): string | null {
    for (const mat of this.#mats) {
      const shown = colorOn(mat, at)
      if (shown !== null) return shown
    }
    return null
  }

  /**
   * The light at a place: of the room, and of every lamp that nothing stands before.
   * @param at - the place
   * @param normal - the way the surface there faces
   * @param item - the item it is on, which casts no shadow on itself
   * @returns red, green and blue, in lux of white
   */
  lightAt(at: Vector, normal: Vector, item: string | null): Light {
    const sum: Light = [this.#room, this.#room, this.#room]
    for (const lamp of this.#lamps) {
      if (lamp.item === item) continue
      const shine = lamp.shine()
      if (shine.every((n) => n === 0)) continue
      const pose = this.#physics.poseOf(lamp.item)
      if (!pose) continue
      const from = within(pose, lamp.pose)
      const line = add(from.at, scale(at, -1))
      const away = Math.hypot(...line)
      const way = unit(line)
      const slope = dot(way, normal)
      if (slope <= 0) continue
      let share = 1
      if (lamp.isSpot) {
        const angle = (Math.acos(Math.min(1, -dot(way, turned(from.turn, [0, 0, 1])))) * 180) / Math.PI
        share = Math.min(1, Math.max(0, (SPOT[1] - angle) / (SPOT[1] - SPOT[0])))
        if (share === 0) continue
      }
      const start = add(at, scale(normal, 0.05))
      const hit = this.#physics.look(start, way, item, true)
      if (hit && hit.item !== lamp.item && hit.away < away - 1) continue
      const lux = (lamp.candelas * share * slope) / Math.max(NEAREST, away / 1000) ** 2
      shine.forEach((n, i) => {
        sum[i] += n * lux
      })
    }
    return sum
  }

  /**
   * Whether something pushes a button.
   * @param device - the button
   * @returns true while something is right in front of its cap
   */
  touches(device: string): boolean {
    const eye = this.eyeOf(device)
    if (!eye) return false
    // from under the cap: something heavy sinks into it a little
    const hit = this.#physics.look(add(eye.at, scale(eye.way, -PRESSED)), eye.way, eye.item)
    return hit !== null && hit.away < PRESSED + 1
  }

  /**
   * How strong the magnets are at a device.
   * @param device - its id in the circuit
   * @returns 1 at the surface of a magnet of 1 cm³, 0 far from every magnet
   */
  magnetismAt(device: string): number {
    const at = this.eyeOf(device)?.at
    return at ? this.#physics.magnetismAt(at) : 0
  }

  /**
   * Whether something moves in front of a device.
   * @param device - its id in the circuit
   * @param reach - how far it sees, in millimetres
   * @param width - half the opening of what it sees, in degrees
   * @param least - the slowest speed it notices, in millimetres a second
   * @returns true when it does
   */
  sees(device: string, reach: number, width: number, least: number): boolean {
    const eye = this.eyeOf(device)
    if (!eye) return false
    return this.#physics.moving().some(({ id, at, speed }) => {
      if (speed < least || id === eye.item) return false
      const line = add(at, scale(eye.at, -1))
      const away = Math.hypot(...line)
      const way = unit(line)
      if (away > reach || dot(way, eye.way) < Math.cos((width * Math.PI) / 180)) return false
      return this.#physics.look(eye.at, way, eye.item)?.item === id
    })
  }
}

// The colour of a picture at a place over or on it, null beside it.
function colorOn({ seen, width, depth, picture, color }: Mat, at: Vector): string | null {
  const [x, , z] = seenFrom(seen, { at, turn: NO_TURN }).at
  const [across, deep] = [x / width + 0.5, z / depth + 0.5]
  if (across < 0 || across >= 1 || deep < 0 || deep >= 1) return null
  if (!picture) return color ?? '#ffffff'
  const i = (Math.floor(deep * picture.height) * picture.width + Math.floor(across * picture.width)) * 4
  return `#${Array.from(picture.data.subarray(i, i + 3), (n) => n.toString(16).padStart(2, '0')).join('')}`
}

// What an LED or a colour light gives, as shares of an LED at its full current.
function shineOf(state: DeviceState | undefined, i: number): Light {
  const colours = state?.colours as number[][] | undefined
  if (colours) return colours[i].map((n) => n / 255) as Light
  return mix('#ff4030', Number(state?.brightness ?? 0))
}
