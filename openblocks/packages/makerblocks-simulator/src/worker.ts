/** The simulator's half in a Web Worker: runs one program and tells the page what the hardware does. */
import { Machine } from './machine'
import { runProgram } from './run'
import type { DeviceState, FromWorker, ToWorker } from './types'

/** What the worker talks through: `self` in a worker. */
export interface Port {
  postMessage(message: FromWorker, transfer?: ArrayBuffer[]): void
  onmessage: ((event: { data: ToWorker }) => void) | null
}

/** Characters kept of what a program prints between two moments the page is told, as many as its console holds. */
const MOST_PRINTED = 32768

/**
 * Answer the page.
 * @param port - the worker's `self`
 */
export function serveSimulator(port: Port): void {
  let machine: Machine | null = null
  const early: ToWorker[] = []
  const run = async ({ circuit, program, files, speed }: Extract<ToWorker, { do: 'run' }>) => {
    const mine = new Machine(circuit, speed)
    machine = mine
    let shown: Record<string, DeviceState> = {}
    let printed = ''
    const show = () => {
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
      port.postMessage({ is: 'running' })
      const onPrint = (text: string) => {
        // a program that prints without a pause: the page gets the end of it
        printed = (printed + text).slice(-MOST_PRINTED)
      }
      result = await runProgram(mine, { board: circuit.board, program, files, settings: circuit.settings, onPrint })
    } catch (error) {
      result = { error: String((error as Error).message || error), reset: false }
    }
    show()
    port.postMessage({ is: 'ended', t: mine.clock.now(), ...result })
  }
  const take = (message: ToWorker) => {
    if (message.do === 'run') void run(message)
    else if (!machine) early.push(message)
    else if (message.do === 'pause') machine.setClock({ paused: message.paused })
    else if (message.do === 'speed') machine.setClock({ speed: message.speed })
    else machine.set(message.device, message.change)
  }
  port.onmessage = ({ data }) => {
    take(data)
  }
}
