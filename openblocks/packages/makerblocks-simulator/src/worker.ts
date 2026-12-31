/** The simulator's half in a Web Worker: runs one program and tells the page what the hardware does. */
import { posesOf } from './assembly'
import { EarlyTouches } from './early-touches'
import { loadPhysics } from './load-physics'
import { Machine } from './machine'
import { Physics } from './physics'
import { runProgram } from './run'
import { Senses } from './senses'
import type { DeviceState, FromWorker, ToWorker } from './types'
import { modulesWith, needsPhysics } from './world'

/** What the worker talks through: `self` in a worker. */
export interface Port {
  postMessage(message: FromWorker, transfer?: ArrayBuffer[]): void
  onmessage: ((event: { data: ToWorker }) => void) | null
}

/** Real milliseconds between two looks for what a person did while the program started. */
const LOOK_EVERY = 10

/** Characters kept of what a program prints between two moments the page is told, as many as its console holds. */
const MOST_PRINTED = 32768

/**
 * Answer the page.
 * @param port - the worker's `self`
 */
export function serveSimulator(port: Port): void {
  let machine: Machine | null = null
  const early: ToWorker[] = []
  const touches = new EarlyTouches()
  let looking: ReturnType<typeof setInterval> | undefined
  const giveOn = () => {
    if (!machine?.hasBegun) return
    const mine = machine
    for (const { device, change } of touches.due(mine.clock.now(), (id) => mine.isHeeded(id)))
      mine.set(device, change)
    if (!touches.isEmpty) return
    clearInterval(looking)
    looking = undefined
  }
  const run = async ({ circuit, program, files, natives, speed, world }: Extract<ToWorker, { do: 'run' }>) => {
    const mine = new Machine(circuit, speed)
    machine = mine
    let shown: Record<string, DeviceState> = {}
    let printed = ''
    let physics: Physics | null = null
    let lookedAt = -1
    const look = () => {
      if (!physics || physics.time === lookedAt) return
      lookedAt = physics.time
      port.postMessage({
        is: 'world',
        t: mine.clock.now(),
        poses: physics.poses(),
        turnings: physics.turnings(),
        goals: physics.goals(),
        race: physics.race(),
        drawn: physics.takeDrawn(),
        rate: mine.rate,
      })
    }
    const show = () => {
      look()
      if (printed) port.postMessage({ is: 'print', t: mine.clock.now(), text: printed })
      printed = ''
      for (const { device, t, samples } of mine.sound.take()) {
        port.postMessage({ is: 'sound', t, device, samples }, [samples.buffer])
      }
      const states = mine.states()
      const changed = Object.fromEntries(Object.entries(states).filter(([id, state]) => shown[id] !== state))
      if (Object.keys(changed).length === 0) return
      shown = states
      port.postMessage({ is: 'states', t: mine.clock.now(), states: changed })
    }
    mine.onRest = show
    mine.onFloating = (gpio) => {
      port.postMessage({ is: 'floating', t: mine.clock.now(), gpio })
    }
    for (const message of early.splice(0)) take(message)
    let result
    try {
      if (world && needsPhysics(world, circuit)) {
        physics = new Physics(await loadPhysics(), world)
        mine.setPhysics(physics, new Senses(physics, world, circuit, (device) => mine.stateOf(device)))
      } else if (world) {
        mine.setStill(posesOf(world.assembly, modulesWith(world.modules, world.assembly.models)))
      }
      port.postMessage({ is: 'running' })
      const onPrint = (text: string) => {
        // a program that prints without a pause: the page gets the end of it
        printed = (printed + text).slice(-MOST_PRINTED)
      }
      result = await runProgram(mine, {
        board: circuit.board,
        program,
        files,
        natives,
        settings: circuit.settings,
        onPrint,
        onBlocked: (host, why) => {
          port.postMessage({ is: 'blocked', t: mine.clock.now(), host, why })
        },
      })
    } catch (error) {
      result = { error: String((error as Error).message || error), reset: false }
    }
    clearInterval(looking)
    show()
    port.postMessage({ is: 'ended', t: mine.clock.now(), ...result })
  }
  const take = (message: ToWorker) => {
    if (message.do === 'run') void run(message)
    else if (
      message.do === 'set' &&
      touches.keep(
        message.device,
        message.change,
        machine?.hasBegun ? machine.clock.now() : null,
        machine?.isHeeded(message.device) === true,
      )
    )
      looking ??= setInterval(giveOn, LOOK_EVERY)
    else if (!machine) early.push(message)
    else if (message.do === 'pause') machine.setClock({ paused: message.paused })
    else if (message.do === 'speed') machine.setClock({ speed: message.speed })
    else machine.set(message.device, message.change)
  }
  port.onmessage = ({ data }) => {
    take(data)
  }
}
