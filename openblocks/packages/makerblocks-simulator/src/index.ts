/** Runs a board's program in the browser (docs/design-simulation.md). The part that runs in a worker is `./worker`. */
export { buildCircuit, type WiredPart, type Wiring } from './circuit'
export { servoAngle } from './devices'
export { MODULES, parseModule, type Body, type InnerModule, type Module, type Spot, type Vector } from './modules'
export type { Circuit, DeviceSpec, DeviceState, FromWorker, Reach, Setting, ToWorker } from './types'

/** The boards that can be simulated. */
export const SIMULATED_BOARDS: readonly string[] = ['esp32-s3-devkitc-1']
