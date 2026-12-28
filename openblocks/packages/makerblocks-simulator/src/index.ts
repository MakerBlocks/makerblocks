/** Runs a board's program in the browser (docs/design-simulation.md). The part that runs in a worker is `./worker`. */
export {
  addPiece,
  allowedRoll,
  bestJoin,
  changeItem,
  EMPTY_ASSEMBLY,
  fitAssembly,
  freePlace,
  groupOf,
  joinedPose,
  jointsOf,
  moveItem,
  posesOf,
  readAssembly,
  removeItem,
  roomOf,
  standItem,
  takenJoints,
  type Assembly,
  type AssemblyItem,
  type DriveOf,
  type Joined,
  type Joint,
  type ModuleOf,
  type Place,
} from './assembly'
export { buildCircuit, UNSEEN_PARTS, type WiredPart, type Wiring } from './circuit'
export { servoAngle } from './devices'
export { MATERIALS, type Material } from './materials'
export {
  HORN,
  MODULES,
  parseModule,
  PIECES,
  type Body,
  type InnerModule,
  type Module,
  type Side,
  type Spot,
} from './modules'
export { allowedSize, measuresOf, readShapeUse, shapeModule, SHAPES, shapeUse, weightOf } from './shapes'
export type { Turning } from './physics'
export { SOUND_SOURCES } from './microphone'
export { SOUND_RATE } from './sound'
export type { Circuit, DeviceSpec, DeviceState, FromWorker, Reach, Setting, ToWorker } from './types'
export {
  after,
  around,
  facing,
  NO_TURN,
  standing,
  turned,
  undo,
  within,
  type Pose,
  type Turn,
  type Vector,
} from './vectors'

/** The boards that can be simulated. */
export const SIMULATED_BOARDS: readonly string[] = ['esp32-s3-devkitc-1', 'spotpear-s3-ai-dog']
export { modulesWith, type World } from './world'
