import { serveSimulator } from '../src/worker'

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
 * Run a program as the page would, without a worker around it.
 * @param {object} circuit - as `circuitWith` makes it
 * @param {string} program - main.py
 * @param {object} [options] - how to run it
 * @param {number} [options.speed] - simulated milliseconds per real one
 * @param {object} [options.files] - further modules: name -> text
 * @param {(send: object, message: object, result: object) => void} [options.act] - called with a function that sends to the worker, each message, and the result so far
 * @returns {Promise<object>} `{printed, end, states, log, floating, sounds}`
 */
export const run = (circuit, program, { speed = Infinity, files = {}, act = () => {} } = {}) =>
  new Promise((resolve) => {
    const result = { text: '', states: {}, log: [], floating: [], sounds: [] }
    const port = {
      onmessage: null,
      postMessage: (message) => {
        if (message.is === 'print') result.text += message.text
        if (message.is === 'sound') result.sounds.push(message)
        if (message.is === 'floating') result.floating.push(message.gpio)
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
    port.onmessage({ data: { do: 'run', circuit, program, files, speed } })
  })
