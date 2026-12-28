import { afterEach, describe, expect, it } from 'vitest'
import { loadPhysics } from '../src/load-physics'
import { Physics } from '../src/physics'
import { shapeUse } from '../src/shapes'

const FLAT = [0, 0, 0, 1]
const free = (id, use, at, more = {}) => ({ id, use, place: { at, turn: FLAT }, ...more })
const joined = (id, use, to, spot, by, roll = 0, more = {}) => ({ id, use, place: { to, spot, by, roll }, ...more })
const servo = (to, held = true) => ({ from: 90, to, since: 0, speed: 600, held })

let physics = null
afterEach(() => {
  physics?.delete()
  physics = null
})

/**
 * A world with the items given.
 * @param {object[]} items - of its assembly
 * @returns {Promise<object>} the physics of it
 */
const worldOf = async (...items) => {
  physics = new Physics(await loadPhysics(), { assembly: { version: 1, items }, modules: {} })
  return physics
}
/**
 * Go on for a while.
 * @param {number} ms - how long
 * @param {object} [states] - device id -> state
 */
const goOn = (ms, states = {}) => {
  physics.advance(physics.time + ms, Infinity, (id) => states[id])
}
const at = (id) => physics.poses()[id].at

describe('what lies loose', () => {
  it('falls on the table and rests there', async () => {
    await worldOf(free('block+1', shapeUse('block'), [0, 100, 0]))
    goOn(100)
    expect(Math.abs(at('block+1')[1] - (100 - 49))).toBeLessThan(1.5)
    goOn(2000)
    expect(at('block+1')[1]).toBeCloseTo(0, 0)
    expect(physics.isAtRest).toBe(true)
  })

  it('slides down a ramp of ice, and wood stays', async () => {
    const slope = (id, x, material) => [
      free(`ramp+${id}`, shapeUse('ramp'), [x, 0, 0]),
      { ...free(`block+${id}`, shapeUse('block', [20, 20, 20]), [x, 22, 0], { material }) },
    ]
    await worldOf(...slope(1, 0, 'ice'), ...slope(2, 200, 'wood'))
    goOn(3000)
    expect(at('block+1')[2]).toBeGreaterThan(80)
    expect(Math.abs(at('block+2')[2])).toBeLessThan(20)
  })

  it('does not go through a wall', async () => {
    await worldOf(
      free('wall+1', shapeUse('wall'), [0, 0, 60]),
      free('sphere+1', shapeUse('sphere'), [0, 70, -60]),
      free('ramp+1', shapeUse('ramp'), [0, 0, -50]),
    )
    goOn(4000)
    expect(at('sphere+1')[2]).toBeLessThan(45)
    expect(at('wall+1')).toEqual([0, 0, 60])
  })
})

describe('a goal', () => {
  it('knows what is in it', async () => {
    await worldOf(
      free('goal+1', shapeUse('goal'), [0, 0, 0]),
      free('sphere+1', shapeUse('sphere'), [0, 100, 0]),
      free('block+1', shapeUse('block'), [90, 0, 0]),
    )
    expect(physics.goals()).toEqual({ 'goal+1': {} })
    goOn(1000)
    expect(physics.goals()).toEqual({ 'goal+1': { 'sphere+1': expect.any(Number) } })
    expect(Object.keys(physics.poses())).toEqual(['sphere+1', 'block+1'])
  })
})

describe('a servo', () => {
  const arm = [
    free('base+1', shapeUse('base'), [0, 0, 0]),
    joined('servo-1', 'servo', 'base+1', 'top10.10', 'bottom'),
    joined('beam-9+1', 'beam-9', 'servo-1', 'spindle', 'bottom.1'),
  ]

  it('turns what is joined to it, as fast as it can', async () => {
    await worldOf(...arm)
    goOn(150, { 'servo-1': servo(180) })
    const { angle } = physics.turnings()['servo-1']
    expect(angle).toBeGreaterThan(165)
    goOn(300, { 'servo-1': servo(180) })
    expect(physics.turnings()['servo-1'].angle).toBeCloseTo(180, 0)
  })

  it('pushes what is in its way', async () => {
    await worldOf(...arm)
    const beam = at('beam-9+1')
    physics.delete()
    const block = free('block+1', shapeUse('block', [20, 60, 20]), [beam[0] - 45, 0, beam[2]])
    await worldOf(...arm, block)
    const states = { 'servo-1': servo(180) }
    goOn(1500, states)
    expect(Math.hypot(at('block+1')[0] - block.place.at[0], at('block+1')[2] - block.place.at[2])).toBeGreaterThan(5)
  })

  it('is stopped by a wall and says so', async () => {
    await worldOf(...arm)
    const beam = at('beam-9+1')
    physics.delete()
    await worldOf(
      ...arm,
      free('wall+1', shapeUse('wall', [200, 80, 10]), [beam[0], 0, beam[2] - 20]),
      free('wall+2', shapeUse('wall', [200, 80, 10]), [beam[0], 0, beam[2] + 20]),
    )
    goOn(2000, { 'servo-1': servo(180) })
    const { angle, isBlocked, load } = physics.turnings()['servo-1']
    expect(angle).toBeLessThan(150)
    expect(load).toBeGreaterThan(0.9)
    expect(isBlocked).toBe(true)
  })

  it('tips over what it stands on when that is not fixed', async () => {
    await worldOf(
      free('servo-1', 'servo', [0, 0, 0]),
      joined('beam-15+1', 'beam-15', 'servo-1', 'spindle', 'bottom.1', 0),
    )
    goOn(100)
    goOn(3000, { 'servo-1': servo(180) })
    expect(at('servo-1')).not.toEqual([0, 0, 0])
  })
})

describe('a gripper', () => {
  const gripper = [
    free('base+1', shapeUse('base', [96, 6, 96]), [0, 0, 0]),
    joined('servo-1', 'servo', 'base+1', 'top6.6', 'bottom'),
    joined('gripper+1', 'gripper', 'servo-1', 'spindle', 'mount'),
  ]

  it('opens and closes its jaws with the angle of the servo', async () => {
    await worldOf(...gripper)
    for (const angle of [180, 0, 90]) {
      goOn(1500, { 'servo-1': servo(angle) })
      expect(Math.abs(physics.turnings()['servo-1'].angle - angle)).toBeLessThan(3)
    }
  })

  it('stops at the ball between its jaws and holds it', async () => {
    await worldOf(...gripper)
    const [x, y, z] = at('gripper+1')
    physics.delete()
    await worldOf(...gripper, free('sphere+1', shapeUse('sphere', [18, 18, 18]), [x, y + 6, z]))
    goOn(1500, { 'servo-1': servo(180) })
    goOn(1500, { 'servo-1': servo(0) })
    const { angle, load } = physics.turnings()['servo-1']
    expect(angle).toBeGreaterThan(60)
    expect(load).toBeGreaterThan(0.9)
    const ball = at('sphere+1')
    expect(Math.hypot(ball[0] - x, ball[2] - z)).toBeLessThan(5)
  })
})

describe('a turntable', () => {
  it('turns when something pushes what is on it', async () => {
    await worldOf(
      free('turntable+1', 'turntable', [0, 0, 0], { fixed: true }),
      joined('beam-15+1', 'beam-15', 'turntable+1', 'swivel', 'bottom.8'),
      free('ramp+1', shapeUse('ramp'), [45, 0, -100]),
      free('sphere+1', shapeUse('sphere'), [45, 40, -160]),
    )
    goOn(3000)
    const [, turn] = physics.poses()['beam-15+1'].turn
    expect(Math.abs(turn)).toBeGreaterThan(0.1)
    expect(Math.hypot(at('beam-15+1')[0], at('beam-15+1')[2])).toBeLessThan(1)
  })
})

describe('magnets', () => {
  it('lift steel and leave wood', async () => {
    const hang = (n, x, material) => [
      free(`wall+${n}`, shapeUse('wall', [20, 20, 20]), [x, 24, 0], { material: 'magnet' }),
      free(`block+${n}`, shapeUse('block', [15, 15, 15]), [x, 0, 0], { material }),
    ]
    await worldOf(...hang(1, 0, 'steel'), ...hang(2, 200, 'wood'))
    goOn(1100)
    expect(at('block+1')[1]).toBeGreaterThan(7)
    expect(at('block+2')[1]).toBeCloseTo(0, 0)
  })
})

describe('a pen', () => {
  it('draws where it is pushed along the floor', async () => {
    await worldOf(
      free('plate-5x5+1', 'plate-5x5', [0, 19.75, 0]),
      joined('pen+1', 'pen', 'plate-5x5+1', 'bottom3.3', 'top'),
    )
    goOn(20)
    expect(physics.takeDrawn()['pen+1'].length).toBe(1)
    expect(physics.takeDrawn()).toEqual({})
  })
})
