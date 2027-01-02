import { buildNets, bundledPartsFor, getBundledBoard, i2cAddress, sharedModules } from '@makerblocks/boards'
import { buildCircuit } from '../src/index'
import { serveSimulator } from '../src/worker'

/** What the drivers of several packs import, as files for a program. */
export const SHARED = Object.fromEntries(sharedModules().map(({ module, text }) => [`${module}.py`, text]))

export const gpio = (n, ohms = 0) => ({ gpio: n, ohms })
export const volts = (n, ohms = 0) => ({ volts: n, ohms })

/**
 * A circuit of the DevKitC-1 with the devices given.
 * @param {object[]} devices - what is wired up, each `{id, is, settings, pins}`
 * @param {object} pulls - GPIO -> volts
 * @returns {object} for the simulator to run on
 */
export const circuitWith = (devices, pulls = {}) => ({
  board: 'esp32-s3-devkitc-1',
  devices: devices.map((device) => ({ module: device.is, name: device.id, settings: {}, ...device })),
  pulls,
  settings: {},
  notSimulated: [],
})

/**
 * A world with a servo on a fixed plate that has a beam on its spindle, and more.
 * @param {object[]} items - what else there is, as the items of an assembly
 * @returns {object} for `run`
 */
export const armWorld = (...items) => ({
  assembly: {
    version: 1,
    items: [
      { id: 'base+1', use: 'base.160x6x160', place: { at: [0, 0, 0], turn: [0, 0, 0, 1] } },
      { id: 'servo-1', use: 'servo', place: { to: 'base+1', spot: 'top10.10', by: 'bottom', roll: 0 } },
      { id: 'beam-9+1', use: 'beam-9', place: { to: 'servo-1', spot: 'spindle', by: 'bottom.1', roll: 0 } },
      ...items,
    ],
  },
  modules: {},
})

/**
 * Run a program as the page would, without a worker around it.
 * @param {object} circuit - as `circuitWith` makes it
 * @param {string} program - main.py
 * @param {object} [options] - how to run it
 * @param {number} [options.speed] - simulated milliseconds per real one
 * @param {object} [options.files] - further modules: name -> text
 * @param {object} [options.natives] - the C++ of extensions: Python module -> what was built of it
 * @param {object} [options.world] - what the board stands in
 * @param {(send: object, message: object, result: object) => void} [options.act] - called with a function that sends to the worker, each message, and the result so far
 * @returns {Promise<object>} `{printed, end, states, log, floating, sounds, blocked}`
 */
export const run = (circuit, program, { speed = Infinity, files = {}, natives, world, act = () => {} } = {}) =>
  new Promise((resolve) => {
    const result = { text: '', states: {}, log: [], floating: [], sounds: [], blocked: [] }
    const port = {
      onmessage: null,
      postMessage: (message) => {
        if (message.is === 'print') result.text += message.text
        if (message.is === 'sound') result.sounds.push(message)
        if (message.is === 'floating') result.floating.push(message.gpio)
        if (message.is === 'blocked') result.blocked.push([message.host, message.why])
        if (message.is === 'world') result.world = message
        if (message.is === 'states') {
          Object.assign(result.states, message.states)
          result.log.push(message)
        }
        act((data) => port.onmessage({ data }), message, result)
        if (message.is === 'ended') {
          resolve({ ...result, printed: result.text.split('\n').slice(0, -1), end: message })
        }
      },
    }
    serveSimulator(port)
    port.onmessage({ data: { do: 'run', circuit, program, files, natives, speed, world } })
  })

export const BOARD = 'esp32-s3-devkitc-1'
export const catalogue = bundledPartsFor(getBundledBoard(BOARD).manifest)

/**
 * The circuit of a diagram with the DevKitC-1 on it.
 * @param {object} parts - instance id -> its part, or `[part, settings]`
 * @param {string[]} wires - each `from to`
 * @returns {object} for the simulator to run on
 */
export const circuitOf = (parts, wires) => {
  const diagram = {
    version: 1,
    parts: Object.entries({ board: BOARD, ...parts }).map(([id, of]) => {
      const [part, config] = [of].flat()
      return { id, part, config, name: id.toUpperCase(), x: 0, y: 0 }
    }),
    wires: wires.map((wire, i) => {
      const [from, to] = wire.split(' ')
      return { id: `w${i}`, from, to }
    }),
  }
  return buildCircuit(BOARD, {
    parts: diagram.parts,
    nets: buildNets(diagram, catalogue),
    addressOf: (part) => i2cAddress(catalogue[part.part], part.config),
  })
}

export const pads = Object.entries(catalogue[BOARD].pins)
export const padOf = (test) => `board:${pads.find(([, pin]) => test(pin))[0]}`
export const io = (gpio) => padOf((pin) => pin.gpio === gpio)
export const GND = padOf((pin) => pin.type === 'ground')
export const V3 = padOf((pin) => pin.type === 'power-out' && pin.volts === 3.3)
export const V5 = padOf((pin) => pin.type === 'power-out' && pin.volts === 5)
