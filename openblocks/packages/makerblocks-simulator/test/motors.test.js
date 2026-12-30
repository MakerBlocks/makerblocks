import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { addPiece, EMPTY_ASSEMBLY, nextTile, openEnds, shapeUse } from '../src/index'
import { makeBridge, makeMotor } from '../src/motors'
import { carCircuit, carWorld, mat } from './car'
import { run } from './helpers'

const driver = fs.readFileSync(
  new URL('../../makerblocks-boards/packs/drv-dc-motor/dcmotor.py', import.meta.url),
  'utf8',
)
const files = { 'lib/dcmotor.py': driver }

/**
 * A bridge whose inputs have the voltages given; null is no wire.
 * @param {object} levels - pin -> volts
 * @param {object} [settings] - of its module
 * @returns {Array<?number>} the volts of its two motors
 */
const bridge = (levels, settings = {}) => {
  const pins = Object.fromEntries(Object.entries(levels).map(([pin, v]) => [pin, v === null ? null : { volts: v }]))
  return makeBridge({ id: 'b', settings, pins }, { at: (pin) => levels[pin] ?? null }).state.volts
}

describe('a motor driver', () => {
  it('gives its motors the supply one way or the other, and brakes or lets go', () => {
    const with6V = { VM: 6, GND: 0, SLP: null }
    expect(bridge({ ...with6V, A1: 3.3, A2: 0, B1: 0, B2: 1.65 })).toEqual([6, -3])
    expect(bridge({ ...with6V, A1: 3.3, A2: 3.3, B1: 0, B2: 0 })).toEqual([0, null])
    expect(bridge({ ...with6V, SLP: 0, A1: 3.3, A2: 0, B1: 0, B2: 0 })).toEqual([null, null])
    expect(bridge({ GND: 0, VM: null, A1: 3.3, A2: 0, B1: 0, B2: 0 })).toEqual([null, null])
  })

  it('an L298N takes two volts for itself and brakes at rest; a TB6612 needs its enable pins', () => {
    const levels = { VM: 6, GND: 0, A1: 3.3, A2: 0, B1: 0, B2: 0 }
    expect(bridge({ ...levels, AE: null, BE: null }, { drop: 2, coasts: false })).toEqual([4, 0])
    expect(bridge({ ...levels, AE: null, BE: null, SLP: 3.3 }, { enabled: false })).toEqual([null, null])
    expect(bridge({ ...levels, AE: 1.65, BE: 3.3, SLP: 3.3 }, { enabled: false })).toEqual([3, null])
  })
})

describe('a motor', () => {
  const motor = (M1, M2) =>
    makeMotor(
      { id: 'm', settings: { volts: 6, speed: 1200 }, pins: { M1, M2 } },
      { at: (pin) => ({ M1, M2 })[pin]?.volts ?? null, isWired: (pin) => ({ M1, M2 })[pin] !== null },
    ).state

  it('turns with its voltage, and says why it does not', () => {
    expect(motor({ volts: 3 }, { volts: 0 })).toEqual({ volts: 3, share: 0.5, rpm: 100, why: null })
    expect(motor({ volts: 3 }, null)).toMatchObject({ share: null, why: 'unwired' })
    // a pin gives a tenth of the current it needs
    expect(motor({ gpio: 4 }, { volts: 0 })).toMatchObject({ share: null, why: 'pin' })
  })
})

describe('a robot car', () => {
  const drive = (program, world) => {
    const track = []
    const act = (_, message) => {
      if (message.is === 'world') track.push(message.poses['plate-15x9+1'].at)
    }
    return run(carCircuit(), program, { world, files, act }).then((result) => ({ ...result, track }))
  }

  it('drives on two motors and stops', async () => {
    const { end, world, track } = await drive(
      `import dcmotor, time
dcmotor.setup(1, 4, 5)
dcmotor.setup(2, 6, 7)
dcmotor.drive(50, 50)
time.sleep(1)
dcmotor.stop_driving()
time.sleep(1)`,
      carWorld(),
    )
    expect(end.error).toBe(null)
    const [x, , z] = track.at(-1)
    // 100 turns a minute of a wheel of 65 mm: 34 cm a second, less what it needs to get going, and more
    // when the computer is slow to stop it
    expect(z).toBeGreaterThan(220)
    expect(z).toBeLessThan(500)
    expect(Math.abs(x)).toBeLessThan(5)
    // about one turn
    expect(Math.abs(world.turnings.left.angle)).toBeGreaterThan(330)
  })

  it('follows the line of a mat', async () => {
    // the mat's long side runs to the front, its line under the car
    const world = carWorld([mat('oval', [1200, 1, 800], [350, 0, 0], [0, Math.SQRT1_2, 0, Math.SQRT1_2])])
    const { end, track } = await drive(
      `import dcmotor, time
from machine import Pin
left, right = Pin(10, Pin.IN), Pin(11, Pin.IN)
dcmotor.setup(1, 4, 5)
dcmotor.setup(2, 6, 7)
until = time.ticks_add(time.ticks_ms(), 11000)
while time.ticks_diff(until, time.ticks_ms()) > 0:
    a, b = left.value(), right.value()
    if a and b: dcmotor.drive(40, 40)
    elif a: dcmotor.drive(5, 45)
    elif b: dcmotor.drive(45, 5)
    time.sleep_ms(10)
dcmotor.stop_driving()`,
      world,
    )
    expect(end.error).toBe(null)
    // half a lap: it is on the other long side, 700 mm away
    expect(track.at(-1)[0]).toBeGreaterThan(640)
    expect(track.at(-1)[0]).toBeLessThan(760)
  }, 60000)
  it.each(['curve', 'corner'])(
    'follows a ring of tiles with every %s to the left',
    async (bend) => {
      // the first one lies under the car, which drives to +z
      let { assembly, id } = addPiece(EMPTY_ASSEMBLY, shapeUse('tile-straight'), {
        at: [0, 0, 0],
        turn: [0, 1, 0, 0],
      })
      for (const kind of ['A', 'straight', 'A', 'straight', 'A', 'straight', 'A']) {
        const tile = shapeUse(kind === 'A' ? `tile-${bend}-left` : 'tile-straight')
        const { use, place } = nextTile(assembly, tile, id)
        ;({ assembly, id } = addPiece(assembly, use, place))
      }
      expect(openEnds(assembly)).toEqual([])
      const { end, track } = await drive(
        `import dcmotor, time
from machine import Pin
left, right = Pin(10, Pin.IN), Pin(11, Pin.IN)
dcmotor.setup(1, 4, 5)
dcmotor.setup(2, 6, 7)
until = time.ticks_add(time.ticks_ms(), 9000)
while time.ticks_diff(until, time.ticks_ms()) > 0:
    a, b = left.value(), right.value()
    if a and b: dcmotor.drive(40, 40)
    elif a: dcmotor.drive(5, 45)
    elif b: dcmotor.drive(45, 5)
    else: dcmotor.drive(-40, 40)
    time.sleep_ms(10)
dcmotor.stop_driving()`,
        carWorld(assembly.items),
      )
      expect(end.error).toBe(null)
      // over the far side of the ring, 300 mm on, and back along the other one, 600 mm to the left
      expect(track.some(([x, , z]) => Math.abs(x - 300) < 40 && Math.abs(z - 300) < 20)).toBe(true)
      const [x, , z] = track.at(-1)
      expect(Math.abs(x - 600)).toBeLessThan(40)
      expect(z).toBeLessThan(-100)
    },
    60000,
  )
})
