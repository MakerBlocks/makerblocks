import { shapeUse } from '../src/shapes'
import { circuitWith, gpio, volts } from './helpers'

const FLAT = [0, 0, 0, 1]
const out = (pin) => ({ device: 'driver', pin, ohms: 0 })

/**
 * A robot car: a plate with two gear motors and wheels, a ball at the front, and two line sensors before it. It drives to
 * the front (+z); its left wheel is at +x.
 * @param {object[]} items - what else there is
 * @param {object} [more] - of the assembly
 * @returns {object} its world
 */
export const carWorld = (items = [], more = {}) => ({
  modules: {},
  assembly: {
    version: 1,
    items: [
      {
        id: 'plate-15x9+1',
        use: 'plate-15x9',
        place: { at: [0, 43.75, 0], turn: [0, Math.SQRT1_2, 0, Math.SQRT1_2] },
      },
      { id: 'board', use: 'esp32-s3-devkitc-1', place: { to: 'plate-15x9+1', spot: 'top5.7', by: 'base', roll: 90 } },
      ...[
        ['left', 'bottom9.12', 'end'],
        ['right', 'bottom1.12', 'spindle'],
      ].flatMap(([side, spot, end]) => [
        { id: side, use: 'dc-motor', place: { to: 'plate-15x9+1', spot, by: 'top.1', roll: 180 } },
        { id: `wheel-65+${side}`, use: 'wheel-65', place: { to: side, spot: end, by: 'hub', roll: 0 } },
      ]),
      { id: 'post+1', use: 'post', place: { to: 'plate-15x9+1', spot: 'bottom5.3', by: 'top', roll: 0 } },
      { id: 'caster+1', use: 'caster', place: { to: 'post+1', spot: 'bottom', by: 'top.2', roll: 0 } },
      ...[
        ['eye-left', 'post+2', 'bottom6.1'],
        ['eye-right', 'post+3', 'bottom4.1'],
      ].flatMap(([id, post, spot]) => [
        { id: post, use: 'post', place: { to: 'plate-15x9+1', spot, by: 'top', roll: 0 } },
        { id, use: 'tcrt5000', place: { to: post, spot: 'bottom', by: 'top', roll: 90 } },
      ]),
      ...items,
    ],
    ...more,
  },
})

export const carCircuit = () =>
  circuitWith([
    {
      id: 'driver',
      is: 'bridge',
      module: 'drv8833',
      pins: { VM: volts(6), GND: volts(0), SLP: null, A1: gpio(4), A2: gpio(5), B1: gpio(6), B2: gpio(7) },
    },
    ...['left', 'right'].map((id, i) => ({
      id,
      is: 'motor',
      module: 'dc-motor',
      settings: { volts: 6, speed: 1200, torque: 0.8 },
      pins: { M1: out('AB'[i] + 'O2'), M2: out('AB'[i] + 'O1') },
    })),
    ...['eye-left', 'eye-right'].map((id, i) => ({
      id,
      is: 'line-sensor',
      module: 'tcrt5000',
      pins: { 'V+': volts(3.3), GND: volts(0), AO: gpio(8 + i), DO: gpio(10 + i) },
    })),
  ])

export const mat = (picture, size = [1200, 1, 800], at = [0, 0, 0], turn = FLAT) => ({
  id: 'mat+1',
  use: shapeUse('mat', size),
  picture,
  place: { at, turn },
})
