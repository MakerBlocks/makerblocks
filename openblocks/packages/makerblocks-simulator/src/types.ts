/** What a pin of a device is joined to: a GPIO of the board, a supply (0 volts is ground), or nothing. */
export type Reach = { gpio: number; ohms: number } | { volts: number; ohms: number } | null

export type Setting = number | string | boolean

/** A device of the simulated hardware: a module's behaviour with its settings and connections. */
export interface DeviceSpec {
  /** Stable name: the part's instance id, or `board/<module id>` for what sits on the board. */
  id: string
  /** The module it is made from, for its shape and spots. */
  module: string
  /** What the person calls it ("Servo 1"). */
  name: string
  /** One of the built-in behaviours (`devices.ts`). */
  is: string
  settings: Record<string, Setting | number[]>
  pins: Record<string, Reach>
}

/** The hardware a program runs on. */
export interface Circuit {
  board: string
  devices: DeviceSpec[]
  /** The board's settings that say where something is wired: setting id -> value. */
  settings: Record<string, string>
  /** GPIO -> the supply a resistor pulls it to. */
  pulls: Record<number, number>
  /** Names of wired parts the simulator has no behaviour for. */
  notSimulated: string[]
}

/** The state of a device, as its view shows it. */
export type DeviceState = Record<string, unknown>

/** From the page to the worker. */
export type ToWorker =
  | { do: 'run'; circuit: Circuit; program: string; files: Record<string, string | Uint8Array>; speed: number }
  | { do: 'pause'; paused: boolean }
  | { do: 'speed'; speed: number }
  | { do: 'set'; device: string; change: DeviceState }

/** From the worker to the page. `t` is the simulated time in milliseconds. */
export type FromWorker =
  | { is: 'running' }
  | { is: 'states'; t: number; states: Record<string, DeviceState> }
  /** What was printed since the last one; may end in the middle of a line. */
  | { is: 'print'; t: number; text: string }
  | { is: 'floating'; t: number; gpio: number }
  /** What a device sounds like, `SOUND_RATE` samples a second from -1 to 1, piece after piece; only up to speed 1. */
  | { is: 'sound'; t: number; device: string; samples: Float32Array<ArrayBuffer> }
  | { is: 'ended'; t: number; error: string | null; reset: boolean }
