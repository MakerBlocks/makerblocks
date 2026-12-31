import type { DoubleBuffer, IntBuffer, MainModule, MjData, MjModel } from '@mujoco/mujoco'
import { isFixed, jointOf, joinedPose, posesOf, type AssemblyItem, type ModuleOf } from './assembly'
import { cornersOf, placeOf, plainOf } from './bodies'
import { MATERIALS, PADS_GRIP, PART, PIECE, TABLE_GRIP, type Material } from './materials'
import { colorOf, HORN, innerDevice, MODULES, ridersOf, type Body, type Module, type Spot } from './modules'
import { Race, type RaceState } from './race'
import { deckUnder, readShapeUse } from './shapes'
import { PATH_RATE } from './things'
import { isTile } from './tiles'
import type { DeviceState } from './types'
import {
  add,
  after,
  facing,
  NO_TURN,
  scale,
  seenFrom,
  turned,
  undo,
  unit,
  within,
  type Pose,
  type Turn,
  type Vector,
} from './vectors'
import { modulesWith, type World } from './world'

/** What the physics knows of a turning place now. */
export interface Turning {
  /** Degrees, as a servo counts them: 90 is the middle. A motor starts there and goes on and on. */
  angle: number
  /** The share of its strength it needs, 0 to 1. */
  load: number
  /** It pushes with all it has and does not get on. */
  isBlocked: boolean
}

/** One step, in seconds. MuJoCo counts in centimetres, grams and seconds here, so a force is in dynes. */
const STEP = 0.002
const GRAVITY = 981
/** The error, in radians, from which a servo gives all it has. */
const FULL_AT = (5 * Math.PI) / 180
/** Kilogram-force centimetres of an SG90 at 4.8 V. */
const TORQUE = 1.8
/** The share of its strength a servo without a pulse still holds: its gears turn hard. */
const GEAR_FRICTION = 0.05
/** Dyne centimetres with which a hinge or turntable without a motor stays where it is. */
const HINGE_FRICTION = 0.06 * 1000 * GRAVITY
/** What a servo's or motor's rotor weighs against a turn, seen through its gears, in g cm². */
const ROTOR = 300
/** Deeper in each other than this at the start, in centimetres: they were built so and never touch. */
const BUILT_IN = 0.05
/** Slower than this (cm/s and rad/s) for this many steps: nothing moves any more. */
const STILL = 0.02
const STILL_STEPS = 150
/** Steps of pushing in vain after which a servo is called blocked. */
const BLOCKED_STEPS = 150
/** The pull of a magnet of 1 cm³ on steel it touches, in dynes, and how far from it that is a sixteenth, in centimetres. */
const PULL = 2e5
const PULL_REACH = 0.7
/** A pen writes up to so far above the floor, and a line has a point about every so many millimetres. */
const PEN_ABOVE = 0.4
const PEN_STEP = 3
/** So many steps after each other the robot on a route is looked at. */
const RACE_STEPS = 5
/** The colour of the table. */
export const TABLE_COLOR = '#e5ecf6'
const WHITE_TABLE: Material = { density: 0, grip: TABLE_GRIP }

const mm = (n: number): string => (n / 10).toFixed(5)
const list = (numbers: readonly number[]): string => numbers.map(mm).join(' ')
// MuJoCo has w first.
const quat = ([x, y, z, w]: Turn): string => [w, x, y, z].map((n) => n.toFixed(7)).join(' ')
const place = ({ at, turn }: Pose): string => `pos="${list(at)}" quat="${quat(turn)}"`
// MuJoCo's round shapes stand along z, ours along y.
const Y_TO_Z: Turn = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]
/** What sits on these turns. */
const TURNING = new Set(['spindle', 'swivel'])
const NOTHING: Module = { size: [0, 0, 0], shape: [], spots: {}, modules: {}, settings: {} }
const clamp = (n: number, most: number): number => Math.min(most, Math.max(-most, n))

/**
 * Where something is on a way that starts again at its end.
 * @param path - `PATH_RATE` places a second: see `Mover`
 * @param time - milliseconds
 * @returns the place
 */
function alongPath(path: readonly number[], time: number): Pose {
  const count = path.length / 7
  const at = ((time / 1000) * PATH_RATE) % count
  const [from, to] = [Math.floor(at), (Math.floor(at) + 1) % count].map((n) => path.slice(n * 7, n * 7 + 7))
  const share = at - Math.floor(at)
  // a quaternion and its opposite are the same turn
  const sign = from[3] * to[3] + from[4] * to[4] + from[5] * to[5] + from[6] * to[6] < 0 ? -1 : 1
  const now = from.map((n, i) => n + ((i < 3 ? to[i] : to[i] * sign) - n) * share)
  const length = Math.hypot(...now.slice(3)) || 1
  return { at: now.slice(0, 3) as Vector, turn: now.slice(3).map((n) => n / length) as Turn }
}

/** A place on something a ray met. */
export interface Hit {
  /** The item, null for the table. */
  item: string | null
  /** Millimetres. */
  away: number
  at: Vector
  /** The way the surface faces. */
  normal: Vector
  color: string
  material: Material
  /** Whether it is where a picture lies on the item. */
  isPrinted?: boolean
}

interface Surface {
  item: string | null
  color: string
  material: Material
  isPrinted?: boolean
}

interface Hinge {
  device: string
  /**
   * 'turn': a servo's spindle, in radians from the middle. 'jaws': a slide, in centimetres from closed. 'motor': a
   * spindle that turns on and on.
   */
  kind: 'turn' | 'jaws' | 'motor'
  joint: string
  /** Of the joint's own unit to radians of the spindle. */
  perRadian: number
  /** Dyne centimetres. */
  torque: number
  /** Radians a second without a load. */
  speed: number
}

/** Something that is joined to an item. */
interface Fellow {
  item: AssemblyItem
  /** The item's spot it sits on. */
  name: string
  spot: Spot
  /** Its place on the item. */
  pose: Pose
  /** It is worked by the spindle it sits on, and does not turn with it. */
  isDrive: boolean
}

// The deck of a tile that lies above the floor.
const carriesOf = ({ use, place: at }: AssemblyItem): Body[] => ('to' in at ? [] : deckUnder(use, at.at[1]))

/** Writes MuJoCo's description of a world. */
class Writer {
  readonly hinges: Hinge[] = []
  /** What each shape is: `g<n>` -> it. */
  readonly surfaces: Surface[] = []
  /** What moves by itself: its body, where its item stands, and its way. */
  readonly movers: { name: string; pose: Pose; path: number[] }[] = []
  readonly #alone: string[] = []
  readonly #assets: string[] = []
  readonly #tied: string[] = []
  readonly #apart: string[] = []
  readonly #items: AssemblyItem[]
  readonly #moduleOf: ModuleOf
  readonly #poses: Map<string, Pose>

  constructor(world: World) {
    this.#moduleOf = modulesWith(world.modules, world.assembly.models)
    this.#items = world.assembly.items.filter((item) => {
      const module = this.#moduleOf(item.use)
      return module && (!module.isZone || carriesOf(item).length > 0)
    })
    this.#poses = posesOf(world.assembly, this.#moduleOf)
  }

  /**
   * @param apart - pairs of bodies that never touch
   * @returns the description as MJCF
   */
  write(apart: Iterable<string>): string {
    const here = new Set(this.#items.map(({ id }) => id))
    const roots = this.#items.filter(({ place }) => !('to' in place) || !here.has(place.to))
    const bodies = roots.map((item) => {
      const pose = this.#poses.get(item.id) ?? { at: [0, 0, 0], turn: NO_TURN }
      return this.#item(item, pose, this.#isFixed(item) ? '' : '<freejoint/>')
    })
    const actuators = this.hinges.map(({ joint, torque, speed, perRadian }) => {
      const force = torque / perRadian
      const damping = force / (speed * perRadian)
      return `<general joint="${joint}" ctrllimited="true" ctrlrange="-1 1" forcelimited="true" forcerange="${-force} ${force}" gainprm="${force}" biastype="affine" biasprm="0 0 ${-damping}"/>`
    })
    return `<mujoco>
<compiler angle="radian"/>
<option timestep="${STEP}" gravity="0 ${-GRAVITY} 0" integrator="implicitfast" cone="elliptic" impratio="10"/>
<default><geom condim="4" solref="0.006 1" solimp="0.95 0.99 0.01"/></default>
<asset>${this.#assets.join('')}</asset>
<worldbody>
<geom name="table" type="plane" size="0 0 10" quat="${quat(Y_TO_Z)}" friction="${TABLE_GRIP} 0.02 0.001"/>
${[...bodies, ...this.#alone].join('\n')}
</worldbody>
<contact>${[...this.#apart, ...apart].join('')}</contact>
<equality>${this.#tied.join('')}</equality>
<actuator>${actuators.join('')}</actuator>
</mujoco>`
  }

  // Whether something that is rigidly joined to an item, the item too, is fixed to the table.
  #isFixed(root: AssemblyItem): boolean {
    const module = this.#moduleOf(root.use)
    // an animation goes its own way, whatever is in it
    if (isFixed(root, module)) return true
    if (module?.movers) return true
    return this.#on(root).some(
      ({ item, spot, isDrive }) => (!TURNING.has(spot.kind) || isDrive) && this.#isFixed(item),
    )
  }

  // What is joined to an item.
  #on(host: AssemblyItem): Fellow[] {
    const module = this.#moduleOf(host.use)
    const from = this.#poses.get(host.id)
    return this.#items.flatMap((item) => {
      if (!('to' in item.place) || item.place.to !== host.id) return []
      const joint = jointOf(module, item.place.spot)
      const by = jointOf(this.#moduleOf(item.use), item.place.by)
      const now = this.#poses.get(item.id)
      if (!joint || !by || !from || !now) return []
      const isDrive = by.spot.isDrive === true
      // a spindle starts in its middle; everything else is as it was built
      const pose =
        joint.spot.kind === 'spindle'
          ? joinedPose({ at: [0, 0, 0], turn: NO_TURN }, joint, by, item.place.roll)
          : seenFrom(from, now)
      return [{ item, name: item.place.spot, spot: joint.spot, pose, isDrive }]
    })
  }

  #item(item: AssemblyItem, pose: Pose, joint: string): string {
    const module = this.#moduleOf(item.use) ?? NOTHING
    const name = `item:${item.id}`
    const on = this.#on(item)
    const inside: string[] = []
    for (const { item: other, name, spot, pose: at, isDrive } of on) {
      this.#keepApart(`item:${item.id}`, `item:${other.id}`)
      if (spot.kind === 'spindle' && !isDrive && this.#isDriven(module, name)) continue
      inside.push(this.#item(other, at, spot.kind === 'swivel' ? this.#swivel(other, spot, at) : ''))
      if (isDrive) inside.push(...this.#jaws(other, at, item.id, module))
    }
    const { material, thing } = this.#materialOf(item, module)
    // the colour it is drawn in: that of the material only where someone chose one
    const paint = {
      item: item.id,
      color: isTile(readShapeUse(item.use)?.kind)
        ? item.colors?.wall
        : (item.color ?? (item.material ? MATERIALS[item.material].color : undefined)),
      material,
    }
    this.#movers(item, module, pose, paint)
    const here: Pose = { at: [0, 0, 0], turn: NO_TURN }
    const shape = this.#module(module, item.id, here, paint, name, on, thing)
    const under = carriesOf(item).map((body) => this.#geom(body, here, { item: item.id, material }, false))
    return `<body name="${name}" ${place(pose)}>${joint}${shape}${under.join('')}${inside.join('')}</body>`
  }

  // Something on a hinge or turntable turns by hand: anything that pushes it does.
  #swivel(item: AssemblyItem, { at, axis = [0, 1, 0], turn: [least, most] = [-180, 180] }: Spot, pose: Pose): string {
    const way = turned(undo(pose.turn), unit(axis))
    const place = seenFrom(pose, { at, turn: NO_TURN }).at
    const roll = 'to' in item.place ? item.place.roll : 0
    const range = [least - roll, most - roll].map((degrees) => (degrees * Math.PI) / 180)
    const limits = most - least >= 360 ? 'limited="false"' : `limited="true" range="${range.join(' ')}"`
    return `<joint type="hinge" pos="${list(place)}" axis="${way.join(' ')}" ${limits} armature="1" damping="500" frictionloss="${HINGE_FRICTION}"/>`
  }

  // What moves by itself stands in the world, not on the item: the item says where, and stays.
  #movers(item: AssemblyItem, module: Module, pose: Pose, paint: Paint): void {
    for (const [n, { shape, path }] of (module.movers ?? []).entries()) {
      const name = `mover:${item.id}:${n}`
      this.movers.push({ name, pose, path })
      const bodies = shape.map((body) => this.#geom(body, { at: [0, 0, 0], turn: NO_TURN }, paint, false))
      this.#alone.push(`<body name="${name}" mocap="true" ${place(pose)}>${bodies.join('')}</body>`)
    }
  }

  #materialOf(item: AssemblyItem, module: Module): { material: Material; thing: boolean } {
    if (module.material) return { material: MATERIALS[item.material ?? module.material], thing: true }
    return { material: item.id.includes('+') ? PIECE : PART, thing: false }
  }

  #isDriven(module: Module, spot: string): boolean {
    return module.spots[spot].kind === 'spindle' && ['servo', 'motor', 'stepper'].includes(module.behaviour?.is ?? '')
  }

  // The bodies of a module and of those in it, and what turns with their spindles.
  #module(
    module: Module,
    device: string,
    pose: Pose,
    paint: Paint,
    body: string,
    on: Fellow[],
    isRolling: boolean,
    riding: (spindle: string) => string = () => '',
  ): string {
    const parts = module.shape.map((shape) =>
      this.#geom(shape, pose, { ...paint, color: colorOf(module, shape, paint.color) }, isRolling),
    )
    for (const [name, spot] of Object.entries(module.spots)) {
      if (!this.#isDriven(module, name) || spot.endOf || spot.gearedTo) continue
      const frame: Pose = { at: spot.at, turn: facing(unit(spot.axis ?? [0, 1, 0])) }
      const ends = Object.values(module.spots).filter(({ endOf }) => endOf === name)
      const mine = on.filter((other) => other.name === name || other.spot.endOf === name)
      // the servo's strength goes into the jaws
      if (mine.some(({ isDrive }) => isDrive)) continue
      const settings = module.behaviour?.settings as Record<string, number>
      const { torque = TORQUE, speed = 600, range = 180, friction = GEAR_FRICTION } = settings
      const joint = `turn:${device}`
      const half = (range / 360) * Math.PI
      const force = torque * 1000 * GRAVITY
      const kind = module.behaviour?.is === 'motor' ? 'motor' : 'turn'
      const isEndless = kind === 'motor' || module.behaviour?.is === 'stepper'
      const limits = isEndless ? 'limited="false"' : `limited="true" range="${-half} ${half}"`
      this.hinges.push({ device, kind, joint, perRadian: 1, torque: force, speed: (speed * Math.PI) / 180 })
      this.#keepApart(body, `arm:${device}`)
      const own = { item: paint.item, material: PART }
      const arm = [spot, ...ends].flatMap((end) => {
        const here = seenFrom(frame, { at: end.at, turn: facing(unit(end.axis ?? [0, 1, 0])) })
        return (end.arm ?? HORN).map((shape) => this.#geom(shape, here, own, false))
      })
      const items = mine.map(({ item, pose: at }) => this.#item(item, seenFrom(frame, at), ''))
      parts.push(
        `<body name="arm:${device}" ${place(within(pose, frame))}>` +
          `<joint name="${joint}" type="hinge" axis="0 0 1" ${limits} armature="${ROTOR}" frictionloss="${force * friction}"/>` +
          `${arm.join('')}${items.join('')}${riding(`arm:${device}`)}</body>`,
      )
      for (const [other, geared] of Object.entries(module.spots)) {
        if (geared.gearedTo === name) parts.push(this.#geared(geared, `${device}:${other}`, joint, pose, own))
      }
    }
    for (const [name, { on: carrier, ...inner }] of Object.entries(module.modules))
      if (carrier === undefined) parts.push(this.#inner(module, name, device, within(pose, inner), paint, body))
    return parts.join('')
  }

  // A module inside another one, with those that its spindle carries.
  #inner(outer: Module, name: string, device: string, pose: Pose, { item }: Paint, body: string): string {
    const used = MODULES[outer.modules[name].use]
    if (!used) return ''
    const own = { item, material: PART }
    const riding = (arm: string) =>
      ridersOf(outer, name)
        .map((rider) => this.#inner(outer, rider.name, device, rider.pose, own, arm))
        .join('')
    return this.#module(used, innerDevice(device, name), pose, own, body, [], false, riding)
  }

  // What a spindle turns by gears.
  #geared({ at, axis = [0, 1, 0], arm = [], ratio = -1 }: Spot, id: string, by: string, pose: Pose, own: Paint) {
    const name = `turn:${id}`
    this.#tied.push(`<joint joint1="${name}" joint2="${by}" polycoef="0 ${ratio} 0 0 0" solref="0.004 1"/>`)
    const shape = arm.map((body) => this.#geom(body, { at: [0, 0, 0], turn: NO_TURN }, own, false))
    return (
      `<body name="arm:${id}" ${place(within(pose, { at, turn: facing(unit(axis)) }))}>` +
      `<joint name="${name}" type="hinge" axis="0 0 1" armature="${ROTOR / 10}"/>${shape.join('')}</body>`
    )
  }

  // The jaws of an item that a servo works: they slide in the servo's own frame, both alike.
  #jaws(item: AssemblyItem, pose: Pose, device: string, servo: Module): string[] {
    const { torque = TORQUE, speed = 600, range = 180 } = servo.behaviour?.settings as Record<string, number>
    const jaws = this.#moduleOf(item.use)?.jaws ?? []
    const travel = (jaws[0]?.travel ?? 1) / 10
    const perRadian = travel / ((range * Math.PI) / 180)
    const force = (torque * 1000 * GRAVITY) / perRadian
    jaws.slice(1).forEach((jaw, i) => {
      const ratio = jaw.travel / jaws[0].travel
      this.#tied.push(
        `<joint joint1="jaw:${device}:${i + 1}" joint2="jaw:${device}:0" polycoef="0 ${ratio} 0 0 0" solref="0.004 1"/>`,
      )
    })
    this.hinges.push({
      device,
      kind: 'jaws',
      joint: `jaw:${device}:0`,
      perRadian,
      torque: torque * 1000 * GRAVITY,
      speed: (speed * Math.PI) / 180,
    })
    return jaws.map((jaw, i) => {
      const name = `jaw:${device}:${i}`
      this.#keepApart(`item:${item.id}`, name)
      this.#keepApart(`item:${device}`, name)
      const pads = { item: item.id, material: { density: PIECE.density, grip: PADS_GRIP } }
      const shape = jaw.shape.map((body) => this.#geom(body, { at: [0, 0, 0], turn: NO_TURN }, pads, false))
      return (
        `<body name="${name}" ${place(pose)}>` +
        `<joint name="${name}" type="slide" axis="${unit(jaw.axis).join(' ')}" limited="true" range="0 ${jaw.travel / 10}" armature="${ROTOR / perRadian ** 2}" frictionloss="${force * GEAR_FRICTION}"/>` +
        `${shape.join('')}</body>`
      )
    })
  }

  #geom(body: Body, pose: Pose, paint: Paint, isRolling: boolean): string {
    return plainOf(body)
      .map((plain) => this.#shape(plain, pose, paint, isRolling))
      .join('')
  }

  #shape(body: Body, pose: Pose, { item, color, material }: Paint, isRolling: boolean): string {
    const { density, bounce } = material
    const grip = body.grip ?? material.grip
    const isDeciding = body.grip !== undefined || material.isDeciding
    const name = `g${this.surfaces.push({ item, color: color ?? body.color, material, isPrinted: body.isPrinted }) - 1}`
    const at = within(pose, placeOf(body))
    const isRound = isRolling && ('sphere' in body || 'cylinder' in body)
    const feel =
      `name="${name}" density="${density}" friction="${grip} 0.05 ${isRound ? 0.01 : 0.001}"` +
      (isRound ? ' condim="6"' : '') +
      (isDeciding ? ' priority="1"' : '') +
      (bounce ? ` solref="0.012 ${1 - bounce}" solmix="20"` : '')
    if ('box' in body) return `<geom type="box" size="${list(body.box.map((n) => n / 2))}" ${place(at)} ${feel}/>`
    if ('sphere' in body) return `<geom type="sphere" size="${mm(body.sphere / 2)}" ${place(at)} ${feel}/>`
    if ('cylinder' in body) {
      const [width, height] = body.cylinder
      const turn = after(at.turn, Y_TO_Z)
      return `<geom type="cylinder" size="${mm(width / 2)} ${mm(height / 2)}" ${place({ at: at.at, turn })} ${feel}/>`
    }
    const mesh = `mesh${this.#assets.length}`
    const corners = cornersOf(body).map(list).join(' ')
    // MuJoCo moves a mesh to its centre of mass: `refpos` would do the same, and its geom is placed by our middle
    this.#assets.push(`<mesh name="${mesh}" vertex="${corners}"/>`)
    return `<geom type="mesh" mesh="${mesh}" ${place(at)} ${feel}/>`
  }

  #keepApart(a: string, b: string): void {
    this.#apart.push(`<exclude body1="${a}" body2="${b}"/>`)
  }
}

interface Paint {
  item: string
  color?: string
  material: Material
}

interface Drive extends Hinge {
  position: number
  velocity: number
  index: number
  vain: number
  state: DeviceState | null
}

/** The world as MuJoCo moves it, driven by the simulated clock. */
export class Physics {
  /** The simulated time it has come to, in milliseconds. */
  time = 0
  readonly #engine: MainModule
  readonly #model: MjModel
  readonly #data: MjData
  readonly #drives: Drive[]
  readonly #bodies: { id: string; body: number }[]
  readonly #goals: { id: string; pose: Pose; size: Vector }[]
  /** What can come into a goal: the middle of everything that is free. */
  readonly #movers: { id: string; body: number; middle: Vector }[]
  /** Of each of MuJoCo's shapes: what it is. */
  readonly #surfaces: Surface[]
  readonly #magnets: { geoms: number[]; others: { geoms: number[]; size: number }[]; size: number }[]
  /** What moves by itself, by its number among such bodies. */
  readonly #animated: { index: number; pose: Pose; path: number[] }[]
  readonly #pens: { id: string; body: number; tip: Vector; last: Vector | null }[]
  /** What the pens drew since the last look. */
  #drawn: Record<string, (Vector | null)[]> = {}
  /** goal id -> item id -> since when it is in it. */
  readonly #since = new Map<string, Map<string, number>>()
  readonly #race: Race | null
  readonly #hitGeom: IntBuffer
  readonly #hitNormal: DoubleBuffer
  readonly #between: DoubleBuffer
  #still = 0
  #steps = 0

  /**
   * @param engine - MuJoCo, from `loadPhysics`
   * @param world - what there is and where it starts
   */
  constructor(engine: MainModule, world: World) {
    this.#engine = engine
    let writer = new Writer(world)
    let model = engine.MjModel.from_xml_string(writer.write([]))
    const inEachOther = this.#overlaps(model)
    if (inEachOther.length > 0) {
      model.delete()
      writer = new Writer(world)
      model = engine.MjModel.from_xml_string(writer.write(inEachOther))
    }
    this.#model = model
    this.#data = this.#startOf(model)
    const jointAt = (name: string) => engine.mj_name2id(model, engine.mjtObj.mjOBJ_JOINT.value, name)
    this.#drives = writer.hinges.map((hinge, index) => {
      const joint = jointAt(hinge.joint)
      const position = (model.jnt_qposadr as Int32Array)[joint]
      const velocity = (model.jnt_dofadr as Int32Array)[joint]
      return { ...hinge, position, velocity, index, vain: 0, state: null }
    })
    this.#bodies = world.assembly.items.flatMap(({ id }) => {
      const body = engine.mj_name2id(model, engine.mjtObj.mjOBJ_BODY.value, `item:${id}`)
      return body < 0 ? [] : [{ id, body }]
    })
    const moduleOf = modulesWith(world.modules, world.assembly.models)
    const poses = posesOf(world.assembly, moduleOf)
    this.#race = Race.of(world.assembly, moduleOf)
    this.#goals = world.assembly.items.flatMap(({ id, use }) => {
      const [module, pose] = [moduleOf(use), poses.get(id)]
      return module && pose && readShapeUse(use)?.kind === 'goal' ? [{ id, pose, size: module.size }] : []
    })
    this.#surfaces = Array.from({ length: model.ngeom }, (_, geom) => {
      const name = engine.mj_id2name(model, engine.mjtObj.mjOBJ_GEOM.value, geom)
      return writer.surfaces[Number(name.slice(1))] ?? { item: null, color: TABLE_COLOR, material: WHITE_TABLE }
    })
    this.#animated = writer.movers.map(({ name, pose, path }) => {
      const body = engine.mj_name2id(model, engine.mjtObj.mjOBJ_BODY.value, name)
      return { index: (model.body_mocapid as Int32Array)[body], pose, path }
    })
    this.#magnets = this.#findMagnets()
    this.#pens = world.assembly.items.flatMap(({ id, use }) => {
      const spot = Object.values(moduleOf(use)?.spots ?? {}).find(({ kind }) => kind === 'pen')
      const body = this.#bodies.find((one) => one.id === id)?.body
      return spot && body !== undefined ? [{ id, body, tip: spot.at, last: null }] : []
    })
    this.#hitGeom = new engine.IntBuffer(1)
    this.#hitNormal = new engine.DoubleBuffer(3)
    this.#between = new engine.DoubleBuffer(6)
    const uses = new Map(world.assembly.items.map(({ id, use }) => [id, use]))
    this.#movers = this.#bodies
      .filter(({ body }) => (model.body_dofnum as Int32Array)[body] === 6)
      .map(({ id, body }) => ({ id, body, middle: [0, (moduleOf(uses.get(id) ?? '')?.size[1] ?? 0) / 2, 0] }))
  }

  // Every magnet with what it pulls at: other magnets and steel, each pair once.
  #findMagnets(): { geoms: number[]; others: { geoms: number[]; size: number }[]; size: number }[] {
    const {
      geom_bodyid: bodies,
      body_mass: masses,
      body_dofnum: freedoms,
    } = this.#model as {
      geom_bodyid: Int32Array
      body_mass: Float64Array
      body_dofnum: Int32Array
    }
    const things = new Map<string, { geoms: number[]; size: number; isMagnet: boolean; isFree: boolean }>()
    this.#surfaces.forEach(({ item, material }, geom) => {
      if (item === null || !material.magnetic) return
      const thing = things.get(item) ?? {
        geoms: [],
        size: masses[bodies[geom]] / material.density,
        isMagnet: material.magnetic === 'magnet',
        isFree: freedoms[bodies[geom]] > 0,
      }
      thing.geoms.push(geom)
      things.set(item, thing)
    })
    const all = Array.from(things.values())
    return all.flatMap((magnet, i) => {
      if (!magnet.isMagnet) return []
      const others = all.filter(
        (other, j) => j !== i && (!other.isMagnet || j > i) && (magnet.isFree || other.isFree),
      )
      return others.length > 0 ? [{ ...magnet, others }] : []
    })
  }

  // Everything where it is before the program starts.
  #startOf(model: MjModel): MjData {
    const engine = this.#engine
    const data = new engine.MjData(model)
    // jaws are half open while their servo is in the middle
    for (let joint = 0; joint < model.njnt; joint++) {
      const name = engine.mj_id2name(model, engine.mjtObj.mjOBJ_JOINT.value, joint)
      if (!name.startsWith('jaw:')) continue
      const most = (model.jnt_range as Float64Array)[joint * 2 + 1]
      ;(data.qpos as Float64Array)[(model.jnt_qposadr as Int32Array)[joint]] = most / 2
    }
    engine.mj_forward(model, data)
    return data
  }

  // Bodies that are in each other from the start.
  #overlaps(model: MjModel): string[] {
    const engine = this.#engine
    const data = this.#startOf(model)
    const pairs = new Set<string>()
    const contacts = data.contact
    for (let i = 0; i < data.ncon; i++) {
      const contact = contacts.get(i)
      if (!contact) continue
      const [a, b] = [contact.geom1, contact.geom2].map((geom) => (model.geom_bodyid as Int32Array)[geom])
      if (contact.dist < -BUILT_IN && a > 0 && b > 0) {
        const [first, second] = [a, b].map((body) => engine.mj_id2name(model, engine.mjtObj.mjOBJ_BODY.value, body))
        pairs.add(`<exclude body1="${first}" body2="${second}"/>`)
      }
      contact.delete()
    }
    contacts.delete()
    data.delete()
    return [...pairs]
  }

  /**
   * Whether nothing moves and nothing is on its way.
   * @returns true until the next change
   */
  get isAtRest(): boolean {
    return this.#still >= STILL_STEPS && this.#animated.length === 0
  }

  /** Something was changed from outside: look again. */
  wake(): void {
    this.#still = 0
  }

  /**
   * Go on to a time.
   * @param until - the simulated time in milliseconds
   * @param budget - the real milliseconds this may take
   * @param stateOf - the state of a device
   * @returns the time it came to
   */
  advance(until: number, budget: number, stateOf: (device: string) => DeviceState | undefined): number {
    for (const drive of this.#drives) {
      const state = stateOf(drive.device) ?? null
      if (state === drive.state) continue
      drive.state = state
      if (this.isAtRest) this.time = Math.max(this.time, Math.min(until, Number(state?.since ?? 0)))
      this.wake()
    }
    const end = performance.now() + budget
    while (!this.isAtRest && this.time + STEP * 1000 <= until + 1e-6) {
      this.#step()
      this.time += STEP * 1000
      if (++this.#steps % RACE_STEPS === 0) this.#race?.look(this.time, (id) => this.poseOf(id))
      if (performance.now() > end) return this.time
    }
    if (this.isAtRest) this.time = until
    return this.time
  }

  #step(): void {
    const { qpos, qvel, ctrl } = this.#data as { qpos: Float64Array; qvel: Float64Array; ctrl: Float64Array }
    for (const drive of this.#drives) {
      const { state, perRadian } = drive
      if (drive.kind === 'motor') {
        this.#runMotor(drive, ctrl)
        continue
      }
      const at = qpos[drive.position] / perRadian
      const middle = drive.kind === 'jaws' ? 0 : 90
      const to = ((Number(state?.to ?? 90) - middle) * Math.PI) / 180
      const push = state?.held === true ? clamp((to - at) / FULL_AT, 1) : 0
      ctrl[drive.index] = push
      const isStuck = Math.abs(push) > 0.9 && Math.abs(qvel[drive.velocity] / perRadian) < 0.1
      drive.vain = isStuck ? drive.vain + 1 : 0
    }
    this.#pull()
    this.#animate()
    this.#engine.mj_step(this.#model, this.#data)
    this.#write()
    const speeds = this.#data.qvel as Float64Array
    this.#still = speeds.every((speed) => Math.abs(speed) < STILL) ? this.#still + 1 : 0
  }

  // A motor turns as fast as its voltage says less what its load takes; with a wire open it only runs out.
  #runMotor(drive: Drive, ctrl: Float64Array): void {
    const share = drive.state?.share
    const isOpen = typeof share !== 'number'
    ctrl[drive.index] = isOpen ? 0 : share
    ;(this.#model.actuator_biasprm as Float64Array)[drive.index * 10 + 2] = isOpen ? 0 : -drive.torque / drive.speed
    const speed = (this.#data.qvel as Float64Array)[drive.velocity]
    const isStuck = !isOpen && Math.abs(share) > 0.25 && Math.abs(speed) < 0.1
    drive.vain = isStuck ? drive.vain + 1 : 0
  }

  // Magnets pull what is near, less and less with the distance between the surfaces. They have no poles here.
  #pull(): void {
    if (this.#magnets.length === 0) return
    const forces = this.#data.xfrc_applied as Float64Array
    const middles = this.#data.xipos as Float64Array
    const bodies = this.#model.geom_bodyid as Int32Array
    forces.fill(0)
    for (const magnet of this.#magnets) {
      for (const other of magnet.others) {
        const size = Math.cbrt(Math.min(magnet.size, other.size))
        const reach = PULL_REACH * Math.cbrt(magnet.size)
        let away = reach * 6
        let line: Float64Array | null = null
        for (const a of magnet.geoms) {
          for (const b of other.geoms) {
            const gap = this.#engine.mj_geomDistance(this.#model, this.#data, a, b, away, this.#between)
            if (gap >= away) continue
            away = gap
            line = (this.#between.GetView() as Float64Array).slice()
          }
        }
        if (!line) continue
        const [a, b] = [bodies[magnet.geoms[0]] * 3, bodies[other.geoms[0]] * 3]
        // where they are a little in each other, the points have changed sides
        const gap: Vector = [0, 1, 2].map((i) => (line[i + 3] - line[i]) * Math.sign(away)) as Vector
        const middle: Vector = [0, 1, 2].map((i) => middles[b + i] - middles[a + i]) as Vector
        const way = unit(Math.hypot(...gap) > 1e-6 ? gap : middle)
        const force = PULL * size ** 2 * (reach / (Math.max(0, away) + reach)) ** 4
        // on the middle of each, so that a thing comes to lie flat as it does under its weight
        way.forEach((n, i) => {
          forces[a * 2 + i] += n * force
          forces[b * 2 + i] -= n * force
        })
      }
    }
  }

  // Animations go on with the simulated time, over and over.
  #animate(): void {
    if (this.#animated.length === 0) return
    const { mocap_pos: places, mocap_quat: turns } = this.#data as {
      mocap_pos: Float64Array
      mocap_quat: Float64Array
    }
    for (const { index, pose, path } of this.#animated) {
      const { at, turn } = within(pose, alongPath(path, this.time))
      places.set(scale(at, 0.1), index * 3)
      turns.set([turn[3], turn[0], turn[1], turn[2]], index * 4)
    }
  }

  // The pens draw where they touch the floor.
  #write(): void {
    for (const pen of this.#pens) {
      const at = within(this.#poseOf(pen.body), { at: pen.tip, turn: NO_TURN }).at
      if (at[1] > PEN_ABOVE * 10) {
        if (pen.last) (this.#drawn[pen.id] ??= []).push(null)
        pen.last = null
      } else if (!pen.last || Math.hypot(at[0] - pen.last[0], at[2] - pen.last[2]) >= PEN_STEP) {
        ;(this.#drawn[pen.id] ??= []).push(at)
        pen.last = at
      }
    }
  }

  /**
   * What the pens drew on the floor since the last call.
   * @returns pen id -> the points of its line, null where it was lifted; empty when nothing was drawn
   */
  takeDrawn(): Record<string, (Vector | null)[]> {
    const drawn = this.#drawn
    if (Object.keys(drawn).length > 0) this.#drawn = {}
    return drawn
  }

  /**
   * Where an item is.
   * @param id - the item
   * @returns its pose in millimetres, null when it is not in the world
   */
  poseOf(id: string): Pose | null {
    const body = this.#bodies.find((one) => one.id === id)?.body
    return body === undefined ? null : this.#poseOf(body)
  }

  /**
   * The first thing in a direction.
   * @param from - where to look from, in millimetres
   * @param way - the direction, of length 1
   * @param without - the item that looks: it does not see itself
   * @param isThroughGlass - whether what is clear is not seen
   * @returns what is there, null when there is nothing
   */
  look(from: Vector, way: Vector, without: string | null, isThroughGlass = false): Hit | null {
    const self = this.#bodies.find((one) => one.id === without)?.body ?? -1
    let start = scale(from, 0.1)
    let passed = 0
    for (let i = 0; i < 8; i++) {
      const away = this.#engine.mj_ray(
        this.#model, this.#data, start, way, null as unknown as number[], true, self, this.#hitGeom, this.#hitNormal,
      ) // prettier-ignore
      if (away < 0) return null
      const surface = this.#surfaces[(this.#hitGeom.GetView() as Int32Array)[0]]
      const at = add(start, scale(way, away))
      passed += away
      if (!isThroughGlass || !surface.material.isClear) {
        const normal = Array.from(this.#hitNormal.GetView() as Float64Array) as Vector
        return { ...surface, away: passed * 10, at: scale(at, 10), normal }
      }
      start = add(at, scale(way, 0.001))
    }
    return null
  }

  /**
   * How near a magnet is.
   * @param at - where, in millimetres
   * @returns the strength, 1 at the surface of a magnet of 1 cm³
   */
  magnetismAt(at: Vector): number {
    const places = this.#data.geom_xpos as Float64Array
    let strength = 0
    this.#surfaces.forEach(({ material }, geom) => {
      if (material.magnetic !== 'magnet') return
      const volume =
        (this.#model.body_mass as Float64Array)[(this.#model.geom_bodyid as Int32Array)[geom]] / material.density
      const middle = Array.from(places.subarray(geom * 3, geom * 3 + 3)) as Vector
      const away = Math.max(0, Math.hypot(...add(scale(at, 0.1), scale(middle, -1))) - Math.cbrt(volume) / 2)
      const reach = PULL_REACH * Math.cbrt(volume)
      strength += (reach / (away + reach)) ** 2
    })
    return strength
  }

  /**
   * How fast the free things move.
   * @returns each one's middle in millimetres and its speed in millimetres a second
   */
  moving(): { id: string; at: Vector; speed: number }[] {
    const speeds = this.#data.cvel as Float64Array
    return this.#movers.map(({ id, body, middle }) => ({
      id,
      at: within(this.#poseOf(body), { at: middle, turn: NO_TURN }).at,
      speed: Math.hypot(...speeds.subarray(body * 6 + 3, body * 6 + 6)) * 10,
    }))
  }

  /**
   * Where everything is.
   * @returns item id -> its pose in millimetres
   */
  poses(): Record<string, Pose> {
    return Object.fromEntries(this.#bodies.map(({ id, body }) => [id, this.#poseOf(body)]))
  }

  #poseOf(body: number): Pose {
    const { xpos, xquat } = this.#data as { xpos: Float64Array; xquat: Float64Array }
    const [w, x, y, z] = xquat.subarray(body * 4, body * 4 + 4)
    return { at: Array.from(xpos.subarray(body * 3, body * 3 + 3), (n) => n * 10) as Vector, turn: [x, y, z, w] }
  }

  /**
   * How far the spindles are turned, and how hard that is.
   * @returns device id -> its spindle
   */
  turnings(): Record<string, Turning> {
    const { qpos, actuator_force: forces } = this.#data as { qpos: Float64Array; actuator_force: Float64Array }
    return Object.fromEntries(
      this.#drives.map(({ device, kind, position, perRadian, torque, index, vain }) => {
        const angle = ((qpos[position] / perRadian) * 180) / Math.PI + (kind === 'jaws' ? 0 : 90)
        const load = Math.min(1, Math.abs(forces[index] * perRadian) / torque)
        return [device, { angle, load, isBlocked: vain >= BLOCKED_STEPS }]
      }),
    )
  }

  /**
   * What is in the goals.
   * @returns goal id -> the free things whose middle is in it, each with the time it came in
   */
  goals(): Record<string, Record<string, number>> {
    if (this.#goals.length === 0) return {}
    const middles = this.#movers.map(({ id, body, middle }) => ({
      id,
      at: within(this.#poseOf(body), { at: middle, turn: NO_TURN }).at,
    }))
    return Object.fromEntries(
      this.#goals.map(({ id, pose, size: [width, height, depth] }) => {
        const inside = middles.filter(({ at }) => {
          const [x, y, z] = seenFrom(pose, { at, turn: NO_TURN }).at
          return Math.abs(x) <= width / 2 && y >= 0 && y <= height && Math.abs(z) <= depth / 2
        })
        const before = this.#since.get(id)
        const since = new Map(inside.map((mover) => [mover.id, before?.get(mover.id) ?? this.time]))
        this.#since.set(id, since)
        return [id, Object.fromEntries(since)]
      }),
    )
  }

  /**
   * How the robot does on its tiles.
   * @returns the times, null without a robot or tiles
   */
  race(): RaceState | null {
    return this.#race?.state(this.time) ?? null
  }

  /** Give MuJoCo's memory back. */
  delete(): void {
    for (const buffer of [this.#hitGeom, this.#hitNormal, this.#between]) buffer.delete()
    this.#data.delete()
    this.#model.delete()
  }
}
