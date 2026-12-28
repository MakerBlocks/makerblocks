import type { MainModule, MjData, MjModel } from '@mujoco/mujoco'
import { jointOf, joinedPose, posesOf, type AssemblyItem, type ModuleOf } from './assembly'
import { MATERIALS, PADS_GRIP, PART, PIECE, TABLE_GRIP, type Material } from './materials'
import { HORN, MODULES, type Body, type Module, type Spot } from './modules'
import { readShapeUse, SHAPES } from './shapes'
import type { DeviceState } from './types'
import {
  after,
  facing,
  NO_TURN,
  seenFrom,
  standing,
  unit,
  within,
  type Pose,
  type Turn,
  type Vector,
} from './vectors'
import { modulesWith, type World } from './world'

/** What the physics knows of a turning place now. */
export interface Turning {
  /** Degrees, as the servo counts them: 90 is the middle. */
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
/** What a motor's rotor weighs against a turn, seen through its gears, in g cm². */
const ROTOR = 300
/** Deeper in each other than this at the start, in centimetres: they were built so and never touch. */
const BUILT_IN = 0.05
/** Slower than this (cm/s and rad/s) for this many steps: nothing moves any more. */
const STILL = 0.02
const STILL_STEPS = 150
/** Steps of pushing in vain after which a servo is called blocked. */
const BLOCKED_STEPS = 150

const mm = (n: number): string => (n / 10).toFixed(5)
const list = (numbers: readonly number[]): string => numbers.map(mm).join(' ')
// MuJoCo has w first.
const quat = ([x, y, z, w]: Turn): string => [w, x, y, z].map((n) => n.toFixed(7)).join(' ')
const place = ({ at, turn }: Pose): string => `pos="${list(at)}" quat="${quat(turn)}"`
// MuJoCo's round shapes stand along z, ours along y.
const Y_TO_Z: Turn = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]
const NOTHING: Module = { size: [0, 0, 0], shape: [], spots: {}, modules: {}, settings: {} }
const clamp = (n: number, most: number): number => Math.min(most, Math.max(-most, n))

/**
 * The corners of a body that is no box, cylinder or ball, around its middle.
 * @param body - a pyramid, a ramp or a cone
 * @returns the points it is stretched over
 */
function cornersOf(body: Body): Vector[] {
  if ('pyramid' in body) {
    const [w, h, d] = body.pyramid.map((n) => n / 2)
    return [[-w, -h, -d], [w, -h, -d], [w, -h, d], [-w, -h, d], [0, h, 0]] // prettier-ignore
  }
  if ('ramp' in body) {
    const [w, h, d] = body.ramp.map((n) => n / 2)
    return [[-w, -h, -d], [w, -h, -d], [w, -h, d], [-w, -h, d], [-w, h, -d], [w, h, -d]] // prettier-ignore
  }
  if ('cone' in body) {
    const [below, above, height] = body.cone
    return Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8).flatMap((a): Vector[] =>
      [below, above].map((width, i) => [(Math.cos(a) * width) / 2, (i - 0.5) * height, (Math.sin(a) * width) / 2]),
    )
  }
  return []
}

interface Hinge {
  device: string
  /** 'turn': a spindle, in radians from the middle. 'jaws': a slide, in centimetres from closed. */
  kind: 'turn' | 'jaws'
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

/** Writes MuJoCo's description of a world. */
class Writer {
  readonly hinges: Hinge[] = []
  readonly #assets: string[] = []
  readonly #tied: string[] = []
  readonly #apart: string[] = []
  readonly #items: AssemblyItem[]
  readonly #moduleOf: ModuleOf
  readonly #poses: Map<string, Pose>

  constructor(world: World) {
    this.#moduleOf = modulesWith(world.modules)
    this.#items = world.assembly.items.filter(({ use }) => this.#moduleOf(use) && !this.#moduleOf(use)?.isZone)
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
${bodies.join('\n')}
</worldbody>
<contact>${[...this.#apart, ...apart].join('')}</contact>
<equality>${this.#tied.join('')}</equality>
<actuator>${actuators.join('')}</actuator>
</mujoco>`
  }

  // Whether something that is rigidly joined to an item, the item too, is fixed to the table.
  #isFixed(root: AssemblyItem): boolean {
    const fixed = (item: AssemblyItem) =>
      item.fixed ?? (readShapeUse(item.use) ? SHAPES[readShapeUse(item.use)?.kind ?? ''].isFixed : false)
    if (fixed(root)) return true
    return this.#on(root).some(
      ({ item, spot, isDrive }) => (spot.kind !== 'spindle' || isDrive) && this.#isFixed(item),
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
    for (const {
      item: other,
      name: spot,
      spot: { kind },
      pose: at,
      isDrive,
    } of on) {
      this.#keepApart(name, `item:${other.id}`)
      if (kind === 'spindle' && !isDrive && this.#isServo(module, spot)) continue
      inside.push(this.#item(other, at, ''))
      if (isDrive) inside.push(...this.#jaws(other, at, item.id, module))
    }
    const { material, thing } = this.#materialOf(item)
    const shape = this.#module(module, item.id, { at: [0, 0, 0], turn: NO_TURN }, material, name, on, thing)
    return `<body name="${name}" ${place(pose)}>${joint}${shape}${inside.join('')}</body>`
  }

  #materialOf(item: AssemblyItem): { material: Material; thing: boolean } {
    const shape = readShapeUse(item.use)
    if (shape) return { material: MATERIALS[item.material ?? SHAPES[shape.kind].material], thing: true }
    return { material: item.id.includes('+') ? PIECE : PART, thing: false }
  }

  #isServo(module: Module, spot: string): boolean {
    return module.spots[spot].kind === 'spindle' && module.behaviour?.is === 'servo'
  }

  // The bodies of a module and of those in it, and what turns with their spindles.
  #module(
    module: Module,
    device: string,
    pose: Pose,
    material: Material,
    body: string,
    on: Fellow[],
    isRolling: boolean,
  ): string {
    const parts = module.shape.map((shape) => this.#geom(shape, pose, material, isRolling))
    for (const [name, spot] of Object.entries(module.spots)) {
      if (!this.#isServo(module, name)) continue
      const frame: Pose = { at: spot.at, turn: facing(unit(spot.axis ?? [0, 1, 0])) }
      const mine = on.filter((other) => other.name === name)
      // the servo's strength goes into the jaws
      if (mine.some(({ isDrive }) => isDrive)) continue
      const { torque = TORQUE, speed = 600, range = 180 } = module.behaviour?.settings as Record<string, number>
      const joint = `turn:${device}`
      const half = (range / 360) * Math.PI
      const force = torque * 1000 * GRAVITY
      this.hinges.push({ device, kind: 'turn', joint, perRadian: 1, torque: force, speed: (speed * Math.PI) / 180 })
      this.#keepApart(body, `arm:${device}`)
      const arm = (spot.arm ?? HORN).map((shape) => this.#geom(shape, { at: [0, 0, 0], turn: NO_TURN }, PART, false))
      const items = mine.map(({ item, pose: at }) => this.#item(item, seenFrom(frame, at), ''))
      parts.push(
        `<body name="arm:${device}" ${place(within(pose, frame))}>` +
          `<joint name="${joint}" type="hinge" axis="0 0 1" limited="true" range="${-half} ${half}" armature="${ROTOR}" frictionloss="${force * GEAR_FRICTION}"/>` +
          `${arm.join('')}${items.join('')}</body>`,
      )
    }
    for (const [name, inner] of Object.entries(module.modules)) {
      const used = MODULES[inner.use]
      const at = within(pose, { at: inner.at, turn: NO_TURN })
      if (used) parts.push(this.#module(used, `board/${name}`, at, material, body, [], false))
    }
    return parts.join('')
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
      const pads = { density: PIECE.density, grip: PADS_GRIP }
      const shape = jaw.shape.map((body) => this.#geom(body, { at: [0, 0, 0], turn: NO_TURN }, pads, false))
      return (
        `<body name="${name}" ${place(pose)}>` +
        `<joint name="${name}" type="slide" axis="${unit(jaw.axis).join(' ')}" limited="true" range="0 ${jaw.travel / 10}" armature="${ROTOR / perRadian ** 2}" frictionloss="${force * GEAR_FRICTION}"/>` +
        `${shape.join('')}</body>`
      )
    })
  }

  #geom(body: Body, pose: Pose, { density, grip, isDeciding, bounce }: Material, isRolling: boolean): string {
    const at = within(pose, { at: body.at, turn: body.axis ? standing(body.axis) : NO_TURN })
    const isRound = isRolling && ('sphere' in body || 'cylinder' in body)
    const feel =
      `density="${density}" friction="${grip} 0.05 ${isRound ? 0.01 : 0.001}"` +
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
  #still = 0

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
    const moduleOf = modulesWith(world.modules)
    const poses = posesOf(world.assembly, moduleOf)
    this.#goals = world.assembly.items.flatMap(({ id, use }) => {
      const [module, pose] = [moduleOf(use), poses.get(id)]
      return module?.isZone && pose ? [{ id, pose, size: module.size }] : []
    })
    const uses = new Map(world.assembly.items.map(({ id, use }) => [id, use]))
    this.#movers = this.#bodies
      .filter(({ body }) => (model.body_dofnum as Int32Array)[body] === 6)
      .map(({ id, body }) => ({ id, body, middle: [0, (moduleOf(uses.get(id) ?? '')?.size[1] ?? 0) / 2, 0] }))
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
    return this.#still >= STILL_STEPS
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
      if (performance.now() > end) return this.time
    }
    if (this.isAtRest) this.time = until
    return this.time
  }

  #step(): void {
    const { qpos, qvel, ctrl } = this.#data as { qpos: Float64Array; qvel: Float64Array; ctrl: Float64Array }
    for (const drive of this.#drives) {
      const { state, perRadian } = drive
      const at = qpos[drive.position] / perRadian
      const middle = drive.kind === 'jaws' ? 0 : 90
      const to = ((Number(state?.to ?? 90) - middle) * Math.PI) / 180
      const push = state?.held === true ? clamp((to - at) / FULL_AT, 1) : 0
      ctrl[drive.index] = push
      const isStuck = Math.abs(push) > 0.9 && Math.abs(qvel[drive.velocity] / perRadian) < 0.1
      drive.vain = isStuck ? drive.vain + 1 : 0
    }
    this.#engine.mj_step(this.#model, this.#data)
    const speeds = this.#data.qvel as Float64Array
    this.#still = speeds.every((speed) => Math.abs(speed) < STILL) ? this.#still + 1 : 0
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
   * @returns goal id -> the ids of the free things whose middle is in it
   */
  goals(): Record<string, string[]> {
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
        return [id, inside.map((mover) => mover.id)]
      }),
    )
  }

  /** Give MuJoCo's memory back. */
  delete(): void {
    this.#data.delete()
    this.#model.delete()
  }
}
