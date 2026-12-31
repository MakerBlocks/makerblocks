import type { Netlist } from './electric'
import type { NativeModule } from './native'
import type { Turning } from './physics'
import type { RaceState } from './race'
import type { Pose, Vector } from './vectors'
import type { World } from './world'

/**
 * What a pin of a device is joined to: a GPIO of the board, a supply (0 volts is ground), an output of another device (by the
 * name its behaviour gives it), or nothing.
 */
export type Reach =
  | { gpio: number; ohms: number }
  | { volts: number; ohms: number }
  | { device: string; pin: string; ohms: number }
  | null

export type Setting = number | string | boolean

/** A device of the simulated hardware: a module's behaviour with its settings and connections. */
export interface DeviceSpec {
  /** Stable name: the part's instance id, or `<item>/<name>` for what sits on the board (`board`) or on a part. */
  id: string
  /** The module it is made from, for its shape and spots. */
  module: string
  /** What the person calls it ("Servo 1"). */
  name: string
  /** One of the built-in behaviours (`devices.ts`). */
  is: string
  settings: Record<string, Setting | number[] | string[]>
  pins: Record<string, Reach>
}

/** The hardware a program runs on. */
export interface Circuit {
  board: string
  /** The wired parts that are made of devices: a robot car. */
  hosts?: { id: string; module: string; name: string }[]
  devices: DeviceSpec[]
  /** The board's settings that the program's modules read: setting id -> value. */
  settings: Record<string, string>
  /** GPIO -> the supply a resistor pulls it to. */
  pulls: Record<number, number>
  /** What is joined to what; made from what the devices' pins reach when not given. */
  nets?: Netlist
  /** Names of wired parts the simulator has no behaviour for. */
  notSimulated: string[]
}

/** The state of a device, as its view shows it. */
export type DeviceState = Record<string, unknown>

/** From the page to the worker. */
export type ToWorker =
  | {
      do: 'run'
      circuit: Circuit
      program: string
      files: Record<string, string | Uint8Array>
      /** The C++ of extensions: the name of the Python module -> what was built of it. */
      natives?: Record<string, NativeModule>
      speed: number
      world?: World
    }
  | { do: 'pause'; paused: boolean }
  | { do: 'speed'; speed: number }
  | { do: 'set'; device: string; change: DeviceState }

/**
 * Why a program gets nothing from a server, though a board might. `refused`: it answers, but does not let web pages read it
 * (CORS). `insecure`: the page came by https and the server does not answer that way. `local`: it is in the person's own
 * network. `offline`: the computer is. `missing`: nothing answers. `raw`: the connection is not for a web page. `sending`: the
 * program does not get something, it sends.
 */
export type WebBlock = 'refused' | 'insecure' | 'local' | 'offline' | 'missing' | 'raw' | 'sending'

/** From the worker to the page. `t` is the simulated time in milliseconds. */
export type FromWorker =
  | { is: 'running' }
  | { is: 'states'; t: number; states: Record<string, DeviceState> }
  /**
   * Where everything is, when something can move. `rate` is the share of the wanted speed the simulated time runs at:
   * less than 1 where the computer is too slow for all that moves.
   */
  | {
      is: 'world'
      t: number
      poses: Record<string, Pose>
      turnings: Record<string, Turning>
      /** goal id -> what is in it, each with the simulated time it came in */
      goals: Record<string, Record<string, number>>
      /** How the robot does on its tiles, null without a robot or tiles. */
      race: RaceState | null
      /** pen id -> what it drew on the floor since the last message, null where it was lifted */
      drawn: Record<string, (Vector | null)[]>
      rate: number
    }
  /** What was printed since the last one; may end in the middle of a line. */
  | { is: 'print'; t: number; text: string }
  | { is: 'floating'; t: number; gpio: number }
  /** A server the program gets nothing from, once for each reason. */
  | { is: 'blocked'; t: number; host: string; why: WebBlock }
  /** What a device sounds like, `SOUND_RATE` samples a second from -1 to 1, piece after piece; only up to speed 1. */
  | { is: 'sound'; t: number; device: string; samples: Float32Array<ArrayBuffer> }
  | { is: 'ended'; t: number; error: string | null; reset: boolean }
