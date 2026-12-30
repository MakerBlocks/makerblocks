/** Runs a board's program in the browser (docs/design-simulation.md). The part that runs in a worker is `./worker`. */
import boards from './boards.json'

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
  isFixed,
  joinedPose,
  jointOf,
  jointsOf,
  LAMP_LIGHT,
  MOST_SCATTER,
  moveItem,
  shownOn,
  posesOf,
  raiseItem,
  readAssembly,
  removeItem,
  ROOM_LIGHT,
  roomOf,
  roomOfGroup,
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
export { cameraView, GESTURES, PICTURE_SOURCES, type Mark, type PictureSource } from './camera'
export { buildCircuit, UNSEEN_PARTS, type WiredPart, type Wiring } from './circuit'
export { servoAngle } from './devices'
export { blankPaper } from './epaper'
export { FINISHES, type Finish, type Hole, type LookPart } from './looks'
export { MATERIALS, type Material } from './materials'
export {
  HORN,
  innerDevice,
  itemOf,
  ridersOf,
  insideOf,
  LIT,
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
export { BUILT_IN_MODULES, doubtsOf, NATIVE_ABI, type Doubts } from './native-names'
export { outlineOf, type Drawn, type Lump } from './outline'
export { drawPicture, PICTURES, type Picture } from './pictures'
export { QUANTITIES, type Quantity } from './quantities'
export {
  linkedTiles,
  moveRoute,
  nextTile,
  openEnds,
  quarterTurn,
  removeRoute,
  resizeRoute,
  snapTile,
  type TileEnd,
} from './route'
export { SENSOR_SOURCES } from './sensors'
export { allowedSize, measuresOf, readShapeUse, shapeModule, SHAPES, shapeUse, weightOf } from './shapes'
export { MODEL_FILES, PATH_RATE, readThingUse, THING_LIMITS, thingModule, thingUse, type Model } from './things'
export { isTile, TILE_SIZE, TILES } from './tiles'
export type { Turning } from './physics'
export { SOUND_SOURCES } from './microphone'
export { SOUND_RATE } from './sound'
export type { Circuit, DeviceSpec, DeviceState, FromWorker, Reach, Setting, ToWorker } from './types'
export {
  add,
  after,
  around,
  cross,
  dot,
  facing,
  NO_TURN,
  scale,
  standing,
  turned,
  undo,
  unit,
  within,
  type Pose,
  type Turn,
  type Vector,
} from './vectors'

/** The boards that can be simulated. */
export const SIMULATED_BOARDS: readonly string[] = Object.keys(boards)
export { forRun, modulesWith, type World } from './world'
