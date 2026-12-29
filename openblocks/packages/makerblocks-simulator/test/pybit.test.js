import { readFileSync } from 'node:fs'
import { buildNets, bundledPartsFor, getBundledBoard, i2cAddress } from '@makerblocks/boards'
import { describe, expect, test } from 'vitest'
import { buildCircuit, EMPTY_ASSEMBLY, fitAssembly, MODULES, posesOf, shapeUse, turned } from '../src/index'
import { run as runOn } from './helpers'

const BOARD = 'bbc-microbit'
const CAR = 'siyeenove-pybit'
const catalogue = bundledPartsFor(getBundledBoard(BOARD).manifest)
const parts = [
  { id: 'board', part: BOARD, name: 'micro:bit', x: 0, y: 0 },
  { id: 'pybit', part: CAR, name: 'Pybit', x: 0, y: 0 },
]
const plugs = [{ part: 'board', header: 'edge', into: { part: 'pybit', header: 'socket' } }]
const circuit = buildCircuit(BOARD, {
  parts,
  nets: buildNets({ version: 1, parts, wires: [], plugs }, catalogue),
  addressOf: (part) => i2cAddress(catalogue[part.part], part.config),
})
const files = {
  'pybit.py': readFileSync(new URL('../../makerblocks-boards/packs/pybit/pybit.py', import.meta.url), 'utf8'),
}

const built = fitAssembly(
  EMPTY_ASSEMBLY,
  parts.map(({ id, part }) => ({ id, use: part })),
  (use) => MODULES[use],
  plugs,
)
const start = posesOf(built, (use) => MODULES[use]).get('pybit').at
/**
 * The car on a table, with the micro:bit in it.
 * @param {object[]} items - what else there is
 * @returns {object} its world
 */
const worldWith = (...items) => ({ modules: {}, assembly: { ...built, items: [...built.items, ...items] } })
const thing = (id, use, at, more = {}) => ({ id, use, place: { at, turn: [0, 0, 0, 1] }, ...more })

const START = 'from microbit import *\nimport pybit\n'
const run = (program, options = {}) => runOn(circuit, START + program, { files, ...options })
const FOLLOW = `
t = running_time()
while running_time() - t < 15000:
    seen = pybit.tracking()
    if seen in (0b011, 0b001):
        pybit.wheel_speeds(10, 60)
    elif seen in (0b110, 0b100):
        pybit.wheel_speeds(60, 10)
    elif seen != 7:
        pybit.wheel_speeds(45, 45)
    sleep(10)
pybit.car_stop()
`
const followed = async (track) => {
  const places = []
  const result = await run(FOLLOW, {
    world: {
      modules: {},
      assembly: {
        ...built,
        items: [
          ...built.items.map((item) =>
            item.id === 'pybit' ? { ...item, place: { at: start, turn: [0, Math.SQRT1_2, 0, Math.SQRT1_2] } } : item,
          ),
          track,
        ],
      },
    },
    act: (_, { is, poses }) => {
      if (is === 'world') places.push(poses.pybit.at.map(Math.round))
    },
  })
  return { ...result, places }
}
const placeOf = ({ world }, id) => world.poses[id].at
const aheadOf = ({ world }) => turned(world.poses.pybit.turn, [0, 0, 1])

describe('the micro:bit in its socket', () => {
  test('stands upright and shows its lamps to the front', () => {
    const pose = posesOf(built, (use) => MODULES[use]).get('board')
    expect(turned(pose.turn, [0, 1, 0]).map(Math.round)).toEqual([0, 0, 1])
    expect(turned(pose.turn, [0, 0, 1]).map((n) => Math.round(n) + 0)).toEqual([0, -1, 0])
  })

  test('everything on the car is a device of its own, joined to the pins of the micro:bit', () => {
    const pinsOf = (id) => circuit.devices.find((device) => device.id === `pybit/${id}`).pins
    expect(circuit.notSimulated).toEqual([])
    expect(pinsOf('chip').SDA).toEqual({ gpio: 20, ohms: 0 })
    expect(pinsOf('line-left').DO).toEqual({ gpio: 14, ohms: 0 })
    expect(pinsOf('wheel-left').M1).toEqual({ device: 'pybit/chip', pin: 'L1', ohms: 0 })
  })
})

describe('driving', () => {
  const drive = (program) => run(program, { world: worldWith() })

  test('forward, and it stops', async () => {
    const result = await drive('pybit.car_go("forward", 60)\nsleep(1500)\npybit.car_stop()\nsleep(300)')
    expect(result.end.error).toBe(null)
    const [x, , z] = placeOf(result, 'pybit')
    expect(z - start[2]).toBeGreaterThan(100)
    expect(result.states['pybit/wheel-left']).toMatchObject({ rpm: 0, why: null })
    expect(Math.abs(x - start[0])).toBeLessThan(20)
  })

  test('backward, and turns to the side it is told', async () => {
    const back = await drive('pybit.car_go("backward", 60)\nsleep(800)\npybit.car_stop()')
    expect(placeOf(back, 'pybit')[2]).toBeLessThan(start[2] - 50)
    const left = await drive('pybit.car_spin("left", 40)\nsleep(300)\npybit.car_stop()')
    // its left is where x grows
    expect(aheadOf(left)[0]).toBeGreaterThan(0.3)
  })
})

test('follows a line', async () => {
  const track = {
    ...{ id: 'mat+1', use: shapeUse('mat', [1200, 1, 800]), picture: 'oval' },
    place: { at: [start[0], 0, start[2] - 350], turn: [0, 0, 0, 1] },
  }
  const { places, end } = await followed(track)
  expect(end.error).toBe(null)
  // its oval: two half circles of 350 mm around x and z, 400 mm apart
  const [x, z] = [start[0], start[2] - 350]
  const away = places.map(([px, , pz]) => Math.abs(Math.hypot(Math.max(0, Math.abs(px - x) - 200), pz - z) - 350))
  expect(Math.max(...away)).toBeLessThan(30)
  expect(places.at(-1)[2]).toBeLessThan(start[2] - 400)
})

describe('what it senses', () => {
  test('a line sensor reads 1 on white and 0 on black, and its lamp shows black', async () => {
    const black = thing('block+1', shapeUse('block', [16, 0.5, 60]), [start[0] + 10.6, 0, start[2] + 14.5], {
      color: '#101010',
      fixed: true,
    })
    const result = await run(
      'sleep(200)\nprint(pybit.tracking(), pybit.tracking_sensor("left"), pybit.tracking_sensor("right"))\nsleep(100)',
      { world: worldWith(black) },
    )
    expect(result.end.error).toBe(null)
    expect(result.printed).toEqual(['3 0 1'])
    expect(result.states['pybit/line-left-lamp'].brightness).toBeGreaterThan(0.3)
    expect(result.states['pybit/line-right-lamp']?.brightness ?? 0).toBe(0)
  })

  test('the sonar measures how far a wall is', async () => {
    const wall = thing('block+2', shapeUse('block', [200, 100, 10]), [start[0], 0, start[2] + 255], { fixed: true })
    const { printed, end } = await run('sleep(100)\nprint(pybit.sonar())', { world: worldWith(wall), speed: 5 })
    expect(end.error).toBe(null)
    expect(Number(printed[0])).toBeGreaterThan(18)
    expect(Number(printed[0])).toBeLessThan(22)
  })

  test('the sonar says 0 every time while nothing is in reach', async () => {
    const { printed, end } = await run('print([pybit.sonar() for i in range(8)])', { world: worldWith(), speed: 1 })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['[0, 0, 0, 0, 0, 0, 0, 0]'])
  })

  test('the battery: volts and charge', async () => {
    const { printed, end } = await run(
      'print(pybit.version(), pybit.battery_voltage(), pybit.battery_level())\nprint("low")\nsleep(100)\nprint(pybit.battery_voltage(), pybit.battery_level())',
      {
        speed: 5,
        act: (send, { is, text }) => {
          if (is === 'print' && text.includes('low'))
            send({ do: 'set', device: 'pybit/chip', change: { volts: 3.6 } })
        },
      },
    )
    expect(end.error).toBe(null)
    expect(printed).toEqual(['V2 4500 100', 'low', '3600 25'])
  })
})

test('the lights: both headlights, and the two lamps under the car', async () => {
  const { states, end } = await run(
    'pybit.headlights("all", 0x102030)\npybit.headlights("left", 0xff0000)\npybit.pixels_fill(0x00ff00)\npybit.pixels_show()\nsleep(100)',
  )
  expect(end.error).toBe(null)
  expect(states['pybit/chip'].colours).toEqual([
    [255, 0, 0],
    [16, 32, 48],
  ])
  expect(states['pybit/lamps'].colours).toEqual([
    [0, 255, 0],
    [0, 255, 0],
  ])
})
