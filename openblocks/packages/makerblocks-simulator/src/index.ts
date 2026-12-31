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
export { COURSES, layCourse, makeCourse, type CourseName, type CourseOptions } from './course'
export { drawPicture, drawTile, PICTURES, type Picture, type TilePaint } from './pictures'
export { printsOf, type Print } from './prints'
export type { RaceState } from './race'
export { putRobot, robotOf, type Robot } from './robot'
export { QUANTITIES, type Quantity } from './quantities'
export {
  addTile,
  changeTile,
  dressTiles,
  layTile,
  linkedTiles,
  moveRoute,
  nextTile,
  openEnds,
  quarterTurn,
  removeRoute,
  resizeRoute,
  snapTile,
  styleOf,
  tilesOf,
  tileUse,
  type TileEnd,
  type TileStyle,
} from './route'
export { SENSOR_SOURCES } from './sensors'
export { allowedSize, deckUnder, measuresOf, readShapeUse, shapeModule, SHAPES, shapeUse, weightOf } from './shapes'
export { MODEL_FILES, PATH_RATE, readThingUse, THING_LIMITS, thingModule, thingUse, type Model } from './things'
export {
  cellsOf,
  FLAT,
  isTile,
  LOOK_COLORS,
  TILE_LIMITS,
  TILE_LOOKS,
  TILE_MARKERS,
  TILE_SIZE,
  TILES,
  WALL,
  WALL_HEIGHT,
  WALL_LIMITS,
  type TileColors,
  type TileLook,
  type TileMarker,
} from './tiles'
export type { Turning } from './physics'
export { SOUND_SOURCES } from './microphone'
export { SOUND_RATE } from './sound'
export { TOUCH_GESTURES, type TouchGesture } from './touch'
export type { Circuit, DeviceSpec, DeviceState, FromWorker, Reach, Setting, ToWorker, WebBlock } from './types'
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
