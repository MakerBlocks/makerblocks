import { describe, expect, test } from 'vitest'
import { servoAngle } from '../src/devices'
import { buildCircuit, MODULES, SOUND_RATE } from '../src/index'
import { run } from './helpers'

const start = 'from makerblocks import *\nimport machine\n'
const arm = () => buildCircuit('siyeenove-earm', null, {})
const JOINTS = ['base', 'rear-arm', 'forearm', 'gripper'].map((name) => `board/${name}`)
const sits = (id, use, at, more = {}) => ({ id, use, ...more, place: { at, turn: [0, 0, 0, 1] } })
const table = (...items) => ({
  assembly: { version: 1, items: [sits('board', 'siyeenove-earm', [0, 0, 0]), ...items] },
  modules: {},
})

describe('the eArm, four servos that sit on each other', () => {
  test('its joints go where the program says', async () => {
    const program = `${start}move_arm(120, 60, 100, 40, 500)\nprint(joint_angle(2))`
    const { end, printed, states } = await run(arm(), program)
    expect(end.error).toBe(null)
    expect(printed).toEqual(['60'])
    expect(JOINTS.map((id) => Math.round(servoAngle(states[id], end.t)))).toEqual([120, 60, 100, 40])
  })

  test('its joysticks: up and left are up and left, pushed in is a button', async () => {
    const program = `${start}joystick(1, "x"), joystick(2, "y")\nprint("go")
while not get_button(2, "pressed"): time.sleep_ms(10)
print(joystick(1, "x"), joystick(1, "y"), joystick(2, "x"), joystick(2, "y"))
for pin in (8, 10): machine.Pin(pin).irq(None)`
    const { end, printed } = await run(arm(), program, {
      act: (post, message) => {
        if (message.is !== 'print') return
        // the modules sit turned round: their left is the right of the arm
        post({ do: 'set', device: 'board/stick-left', change: { x: 1, y: 0.5 } })
        post({ do: 'set', device: 'board/stick-right', change: { x: 0.5, y: 1, pressed: true } })
      },
    })
    expect(end.error).toBe(null)
    expect(printed.at(-1)).toBe('-100 0 0 100')
  })

  test('its buzzer plays a tone', async () => {
    const { end, sounds } = await run(arm(), `${start}play_tone(880, 300)`, { speed: 1 })
    expect(end.error).toBe(null)
    const samples = sounds.flatMap((piece) => (piece.device === 'board/buzzer' ? Array.from(piece.samples) : []))
    expect(samples.length / SOUND_RATE).toBeGreaterThan(0.2)
  })

  test('it says what sits on what', () => {
    const { modules } = MODULES['siyeenove-earm']
    expect(Object.entries(modules).flatMap(([name, { on }]) => (on ? [[on, name]] : []))).toEqual([
      ['base', 'rear-arm'],
      ['rear-arm', 'forearm'],
      ['forearm', 'gripper'],
    ])
  })

  // what the world was like when the program printed something
  const seen = async (program, world) => {
    const marks = {}
    let now = null
    await run(arm(), start + program, {
      world,
      speed: 5,
      act: (_post, message) => {
        if (message.is === 'world') now = message
        if (message.is === 'print') marks[message.text.trim()] = now
      },
    })
    return marks
  }

  test('with weight it still gets there, and stands still', async () => {
    const { done } = await seen(
      'move_arm(90, 90, 90, 90, 100)\nmove_arm(150, 50, 110, 60, 1000)\ntime.sleep_ms(1000)\nprint("done")\nrelax_arm()',
      table(),
    )
    const angles = JOINTS.map((id) => done.turnings[id].angle)
    ;[150, 50, 110, 60].forEach((angle, i) => expect(Math.abs(angles[i] - angle)).toBeLessThan(2))
    expect(Math.hypot(...done.poses.board.at)).toBeLessThan(1)
  })

  test('it lifts a block from a post, and lets it fall', async () => {
    const { closed, up, done } = await seen(
      `move_arm(90, 90, 90, 90, 100)
move_arm(90, 60, 150, 90, 1500)
move_joint(4, 0, 800)
time.sleep_ms(800)
print("closed")
time.sleep_ms(300)
move_joint(2, 85, 1000)
time.sleep_ms(500)
print("up")
time.sleep_ms(300)
move_joint(4, 90, 500)
time.sleep_ms(1500)
print("done")
relax_arm()`,
      table(
        sits('pole+1', 'pole.16x116x16', [0, 0, -228], { fixed: true }),
        sits('block+1', 'block.20x20x20', [0, 116, -228], { material: 'wood' }),
      ),
    )
    // the claws are stopped by it, and it stays on the post
    expect(closed.turnings['board/gripper'].angle).toBeGreaterThan(25)
    expect(closed.turnings['board/gripper'].isBlocked).toBe(true)
    expect(Math.abs(closed.poses['block+1'].at[1] - 116)).toBeLessThan(4)
    expect(up.poses['block+1'].at[1]).toBeGreaterThan(140)
    expect(Math.abs(up.poses['block+1'].at[0])).toBeLessThan(5)
    expect(done.poses['block+1'].at[1]).toBeLessThan(120)
  })
})
