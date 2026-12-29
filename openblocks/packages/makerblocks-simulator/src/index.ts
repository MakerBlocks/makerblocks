/** Runs a board's program in the browser (docs/design-simulation.md). The part that runs in a worker is `./worker`. */
export {
  addModel,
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
  LAMP_LIGHT,
  MAT_PICTURE,
  MOST_SCATTER,
  moveItem,
  posesOf,
  readAssembly,
  removeItem,
  ROOM_LIGHT,
  roomOf,
  scattered,
  showPicture,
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
export { cornersOf, inThrees, pictureOf, placeOf } from './bodies'
export { buildCircuit, UNSEEN_PARTS, type WiredPart, type Wiring } from './circuit'
export { servoAngle } from './devices'
export { FINISHES, type Finish, type Hole, type LookPart } from './looks'
export { MATERIALS, type Material } from './materials'
export {
  HORN,
  innerDevice,
  insideOf,
  LOOK_IDS,
  MODULES,
  OBJECTS,
  parseModule,
  PIECES,
  type Body,
  type InnerModule,
  type Inside,
  type Module,
  type Mover,
  type Side,
  type Spot,
} from './modules'
export { hullOf, type Hull } from './hull'
export { outlineOf, type Drawn, type Lump } from './outline'
export { drawPicture, PICTURES, type Picture } from './pictures'
export { SENSOR_SOURCES } from './sensors'
export { allowedSize, measuresOf, readShapeUse, shapeModule, SHAPES, shapeUse, weightOf } from './shapes'
export { MODEL_FILES, PATH_RATE, readThingUse, THING_LIMITS, thingModule, thingUse, type Model } from './things'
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
export const SIMULATED_BOARDS: readonly string[] = [
  'esp32-s3-devkitc-1',
  'spotpear-c3-minitv-144',
  'spotpear-s3-ai-dog',
]
export { forRun, modulesWith, type World } from './world'
