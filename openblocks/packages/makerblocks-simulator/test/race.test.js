import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { addTile, layCourse, linkedTiles, nextTile, NO_TURN, putRobot, robotOf, shapeUse } from '../src/index'
import { around, turned } from '../src/vectors'
import { modulesWith } from '../src/world'
import { carCircuit, carWorld } from './car'
import { run } from './helpers'

const files = {
  'lib/dcmotor.py': fs.readFileSync(
    new URL('../../makerblocks-boards/packs/drv-dc-motor/dcmotor.py', import.meta.url),
    'utf8',
  ),
}
const moduleOf = modulesWith({})
const rounded = (at) => at.map((n) => Math.round(n) + 0)

// The car on a route of tiles, put on the first one.
const carOn = (...kinds) => {
  const { assembly } = carWorld()
  const laid = kinds.reduce(
    ({ assembly: before, id }, kind) => {
      const next = nextTile(before, shapeUse(`tile-${kind}`), id)
      return addTile(before, next?.use ?? shapeUse(`tile-${kind}`), next?.place ?? { at: [0, 0, 0], turn: NO_TURN })
    },
    { assembly, id: null },
  )
  return { modules: {}, assembly: putRobot(laid.assembly, 'tile+1', moduleOf) }
}
const FOLLOW = `import dcmotor, time
from machine import Pin
dcmotor.setup(1, 4, 5)
dcmotor.setup(2, 6, 7)
left, right = Pin(10, Pin.IN), Pin(11, Pin.IN)
for _ in range(STEPS):
    a, b = left.value(), right.value()
    if a and not b: dcmotor.drive(5, 45)
    elif b and not a: dcmotor.drive(45, 5)
    elif a and b: dcmotor.drive(40, 40)
    else: dcmotor.drive(40, 40)
    time.sleep_ms(10)
dcmotor.stop_driving()
`
const drive = async (world, steps, program = FOLLOW) => {
  const seen = []
  const act = (_, message) => {
    if (message.is === 'world') seen.push(message)
  }
  const { end } = await run(carCircuit(), program.replace('STEPS', steps), { world, files, act })
  expect(end.error).toBe(null)
  return seen
}

describe('the robot of a world', () => {
  it('is what the motors are on; its sensors say where its front is', () => {
    const robot = robotOf(carWorld().assembly, moduleOf)
    expect(robot.root).toBe('plate-15x9+1')
    expect(rounded(robot.ahead)).toEqual([0, 0, 1])
    // the two sensors are before the plate, one on each side
    expect(Math.abs(robot.point[0])).toBeLessThan(1)
    expect(robot.point[2]).toBeGreaterThan(20)
    expect(robotOf({ version: 1, items: [] }, moduleOf)).toBe(null)
  })

  it('goes onto a tile, however the tile lies, with its sensors on the line', () => {
    for (const angle of [0, 90, 205]) {
      const { assembly } = carWorld()
      const turn = around([0, 1, 0], angle)
      const { assembly: laid, id } = addTile(assembly, 'tile-start.300x1x300', { at: [700, 0, -200], turn })
      const robot = robotOf(putRobot(laid, id, moduleOf), moduleOf)
      const way = turned(turn, [0, 0, -1])
      robot.ahead.forEach((n, i) => expect(n).toBeCloseTo(way[i], 5))
      const from = [robot.point[0] - 700, 0, robot.point[2] + 200]
      // on the line that begins at the green square
      const along = from[0] * way[0] + from[2] * way[2]
      expect(along).toBeCloseTo(99.75, 1)
      expect(Math.hypot(...from)).toBeCloseTo(along, 3)
    }
  })

  it('a course takes the place of the tiles, and keeps everything else', () => {
    const { assembly } = carOn('straight', 'straight')
    const { assembly: laid, id } = layCourse(assembly, 'challenge', {}, moduleOf)
    expect(laid.items.filter(({ use }) => !use.startsWith('tile-')).map(({ id: one }) => one)).toEqual(
      carWorld().assembly.items.map(({ id: one }) => one),
    )
    expect(id).toBe('tile+1')
    expect(linkedTiles(laid, id)).toHaveLength(laid.items.filter(({ use }) => use.startsWith('tile-')).length)
  })
})

describe('a race', () => {
  it('takes the time from the start to the finish, and sees that the robot stays on the line', async () => {
    // standing on the start takes no time
    const later = FOLLOW.replace('for _', 'time.sleep(4)\nfor _')
    const seen = await drive(carOn('start', 'straight', 'curve-left', 'finish'), 700, later)
    const { race } = seen.at(-1)
    expect(race).toMatchObject({ isFinished: true, laps: [], left: 0 })
    // about 90 cm at 13 cm a second
    expect(race.time).toBeGreaterThan(3000)
    expect(race.time).toBeLessThan(6900)
  })

  it('counts laps where there is no finish', async () => {
    const seen = await drive(
      carOn('straight', 'curve-left', 'curve-left', 'straight', 'curve-left', 'curve-left'),
      2400,
    )
    const { race } = seen.at(-1)
    expect(race.laps.length).toBeGreaterThanOrEqual(1)
    expect(race.isFinished).toBe(false)
    expect(race.left).toBe(0)
  })

  it('a gap is no way off the line', async () => {
    const { race } = (await drive(carOn('start', 'gap', 'straight', 'finish'), 700)).at(-1)
    expect(race).toMatchObject({ isFinished: true, left: 0 })
  })

  it('a robot that drives straight on leaves the line', async () => {
    const blind =
      'import dcmotor, time\ndcmotor.setup(1, 4, 5)\ndcmotor.setup(2, 6, 7)\ndcmotor.drive(50, 50)\ntime.sleep(3)'
    const seen = await drive(carOn('straight', 'corner-left', 'straight'), 0, blind)
    expect(seen.at(-1).race.left).toBe(1)
  })

  it('follows the line over a ramp and a bridge, up and down', async () => {
    const seen = await drive(carOn('start', 'ramp', 'bridge', 'ramp', 'finish'), 1100)
    const { race } = seen.at(-1)
    const heights = seen.map(({ poses }) => poses['plate-15x9+1'].at[1])
    expect(Math.max(...heights) - heights[0]).toBeGreaterThan(70)
    expect(race).toMatchObject({ isFinished: true, left: 0 })
  })

  it('goes round an eight, over its bridge and under it', async () => {
    const { assembly } = layCourse(carWorld().assembly, 'eight', {}, moduleOf)
    const seen = await drive({ modules: {}, assembly }, 3600)
    const { race } = seen.at(-1)
    expect(race.left).toBe(0)
    expect(race.laps).toHaveLength(1)
    const [bridge] = assembly.items.filter(({ use }) => use.startsWith('tile-bridge'))
    const near = seen
      .map(({ poses }) => poses['plate-15x9+1'].at)
      .filter(([x, , z]) => Math.hypot(x - bridge.place.at[0], z - bridge.place.at[2]) < 60)
      .map(([, y]) => Math.round((y - 44) / 75))
    expect(new Set(near)).toEqual(new Set([0, 1]))
  })

  it('walls stop it', async () => {
    const world = carOn('start', 'end')
    const items = world.assembly.items.map((item) => ({
      ...item,
      use: item.use.replace('300x1x', '300x80x'),
      ...(item.use.startsWith('tile-') ? { look: 'bare' } : {}),
    }))
    const blind =
      'import dcmotor, time\ndcmotor.setup(1, 4, 5)\ndcmotor.setup(2, 6, 7)\ndcmotor.drive(50, 50)\ntime.sleep(3)'
    const seen = await drive({ ...world, assembly: { ...world.assembly, items } }, 0, blind)
    const { poses, race } = seen.at(-1)
    // the back wall of the second tile is 45 cm from the middle of the first
    expect(poses['plate-15x9+1'].at[2]).toBeGreaterThan(-440)
    expect(race.left).toBe(null)
  })
})
