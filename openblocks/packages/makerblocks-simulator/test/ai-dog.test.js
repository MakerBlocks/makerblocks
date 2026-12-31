import { describe, expect, test } from 'vitest'
import { servoAngle } from '../src/devices'
import { buildCircuit, SOUND_RATE } from '../src/index'
import { run } from './helpers'

const start = 'from makerblocks import *\ninit_display()\n'
const dog = (settings) => buildCircuit('spotpear-s3-ai-dog', null, settings)
// the pixels of the dog's screen as rows of text
const rows = ({ pixels }) =>
  Array.from({ length: 64 }, (_, y) =>
    Array.from({ length: 128 }, (_, x) => (pixels[(y >> 3) * 128 + x] & (1 << (y & 7)) ? '#' : '.')).join(''),
  )
const box = (picture) => {
  const ys = picture.flatMap((row, y) => (row.includes('#') ? [y] : []))
  const xs = picture.flatMap((row) => Array.from(row).flatMap((c, x) => (c === '#' ? [x] : [])))
  return { left: Math.min(...xs), right: Math.max(...xs), top: ys[0], bottom: ys.at(-1) }
}

const sits = (id, use, at, more = {}) => ({ id, use, ...more, place: { at, turn: [0, 0, 0, 1] } })
// the dog on the floor, looking to the front, with more around it
const floor = (...items) => ({
  assembly: { version: 1, items: [sits('board', 'spotpear-s3-ai-dog', [0, 0, 0]), ...items] },
  modules: {},
})
// How far something is turned about the vertical, in degrees, to the left when positive; and how far it leans.
const facing = ({ turn: [x, y, z, w] }) => ({
  left: (Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)) * 180) / Math.PI,
  leans: (Math.acos(1 - 2 * (x * x + z * z)) * 180) / Math.PI,
})

describe('the AI Dog, a board that draws with LVGL', () => {
  test('shapes and text come upright on its screen, and the program ends', async () => {
    const program = `${start}draw_rectangle(10, 4, 30, 20, 0xffffff)\ndisplay_text_at_position("Hi", 80, 40, 0xffffff, 16)`
    const { end, states } = await run(dog(), program)
    expect(end.error).toBe(null)
    const picture = rows(states['board/screen'])
    expect(picture[14].slice(0, 60)).toBe('.'.repeat(10) + '#'.repeat(30) + '.'.repeat(20))
    expect(box(picture)).toMatchObject({ left: 10, top: 4 })
    const text = box(picture.map((row) => '.'.repeat(60) + row.slice(60)))
    expect(text.left).toBeGreaterThanOrEqual(80)
    expect(text.top).toBeGreaterThanOrEqual(40)
    expect(text.bottom).toBeLessThan(60)
  })

  test('the screen turned over in the settings', async () => {
    const program = `${start}draw_rectangle(10, 4, 30, 20, 0xffffff)`
    const { states } = await run(dog({ 'dog-flip': 'on' }), program)
    expect(box(rows(states['board/screen']))).toEqual({ left: 88, right: 117, top: 40, bottom: 59 })
  })

  test('its legs go where the program says, mirrored on the two sides', async () => {
    const { end, printed, states } = await run(dog(), `${start}set_leg(1, 120)\nprint(leg_angle(1))\ndog_pose("sit")`)
    expect(end.error).toBe(null)
    expect(printed).toEqual(['120'])
    const angles = ['front-left', 'front-right', 'back-left', 'back-right'].map((leg) =>
      Math.round(servoAngle(states[`board/leg-${leg}`], end.t)),
    )
    expect(angles).toEqual([90, 90, 20, 160])
  })

  test('a step moves all four legs', async () => {
    const { end, log } = await run(dog(), `${start}dog_walk("forward", 1, 80)`, { speed: 4 })
    expect(end.error).toBe(null)
    for (const leg of ['front-left', 'front-right', 'back-left', 'back-right']) {
      const goals = new Set(log.flatMap(({ states }) => states[`board/leg-${leg}`]?.to ?? []))
      expect(goals.size).toBeGreaterThan(2)
    }
  })

  test('lamp, status light and battery', async () => {
    const program = `${start}import led\nset_lamp(0x200000, 1)\nset_lamp(0x002000, 2)\nled.color(0, 0, 40)\nprint(battery_percent())`
    const { printed, states } = await run(dog(), program)
    expect(states['board/lamp'].colours).toEqual([
      [32, 0, 0],
      [0, 32, 0],
    ])
    expect(states['board/status-light'].colours).toEqual([[0, 0, 40]])
    expect(Number(printed[0])).toBeGreaterThan(40)
    expect(Number(printed[0])).toBeLessThan(80)
  })

  test('its speaker plays a tone at its pitch, until the sound is over', async () => {
    const program = `${start}t = time.ticks_ms()\nplay_tone(440, 500)\nprint(time.ticks_ms() - t)`
    const { end, log, printed, sounds } = await run(dog(), program, { speed: 1 })
    expect(end.error).toBe(null)
    // the output starts with a quarter of a second of silence, and the last moment of the tone is not waited for
    expect(Number(printed[0])).toBeGreaterThan(650)
    expect(Number(printed[0])).toBeLessThan(850)
    const samples = sounds.flatMap((piece) => (piece.device === 'board/speaker' ? Array.from(piece.samples) : []))
    expect(samples.length / SOUND_RATE).toBeGreaterThan(0.7)
    expect(samples.length / SOUND_RATE).toBeLessThan(0.9)
    const middle = samples.slice(0.35 * SOUND_RATE, 0.65 * SOUND_RATE)
    const rises = middle.filter((sample, i) => i > 0 && middle[i - 1] < 0 && sample >= 0).length
    expect(rises / 0.3).toBeGreaterThan(425)
    expect(rises / 0.3).toBeLessThan(455)
    expect(Math.max(...middle)).toBeGreaterThan(0.2)
    const playing = log.map(({ states }) => states['board/speaker']?.isSounding).filter((is) => is !== undefined)
    expect(playing).toEqual([false, true, false])
  })

  test('a tone that goes on beside the program stops when it is told to', async () => {
    const program = `${start}tone_start(1000)\ntime.sleep_ms(300)\ntone_stop()\ntime.sleep_ms(200)`
    const { end, sounds } = await run(dog(), program, { speed: 1 })
    expect(end.error).toBe(null)
    const last = sounds.at(-1)
    expect(last.t + (last.samples.length * 1000) / SOUND_RATE - sounds[0].t).toBeLessThan(420)
  })

  test('its microphone hears loud and quiet, and records', async () => {
    const program = `${start}mic_level()\nlevels = []\nfor i in range(12):\n  levels.append(mic_level())\n  time.sleep_ms(200)
print(min(levels), max(levels))\nprint(record_wav("/a.wav", 500))`
    const { end, printed, states } = await run(dog(), program)
    expect(end.error).toBe(null)
    const [least, most] = printed[0].split(' ').map(Number)
    expect(least).toBeLessThan(15)
    expect(most).toBeGreaterThan(40)
    expect(printed[1]).toBe('16000')
    expect(states['board/microphone'].why).toBe(null)
  })

  test('something that glides is drawn on its way', async () => {
    const program = `${start}shape_create("ball", "circle", 10, 20, 16, 16, 0xffffff)\nshape_glide("ball", 90, 20, 500)`
    const { end, log } = await run(dog(), program, { speed: 4 })
    expect(end.error).toBe(null)
    const lefts = log.flatMap(({ states }) =>
      states['board/screen'] ? [box(rows(states['board/screen'])).left] : [],
    )
    expect(new Set(lefts.filter(Number.isFinite)).size).toBeGreaterThan(5)
  })

  test('an error keeps what was drawn; a deep sleep ends the run', async () => {
    const drawn = `${start}draw_rectangle(10, 4, 30, 20, 0xffffff)\n`
    const failed = await run(dog(), `${drawn}1/0`)
    expect(failed.end.error).toMatch(/line 4[^]*ZeroDivisionError/)
    expect(rows(failed.states['board/screen'])[14]).toContain('#'.repeat(30))
    const slept = await run(dog(), `${drawn}import machine\nmachine.deepsleep(1000)\nprint("never")`)
    expect(slept).toMatchObject({ printed: [], end: { error: null, reset: true } })
  })

  test('code for the board’s processor runs as bytecode', async () => {
    const program =
      '@micropython.viper\ndef swap(b, n: int):\n  p = ptr8(b)\n  for i in range(n): p[i] = 255 - p[i]\nb = bytearray(3)\nswap(b, 2)\nprint(b)'
    const { printed } = await run(dog(), `import micropython\n${program}`)
    expect(printed).toEqual(["bytearray(b'\\xff\\xff\\x00')"])
  })

  test('it walks on its legs, forward and backward, and stays on its feet', async () => {
    const { end, world } = await run(dog(), `${start}dog_walk("forward", 4, 50)`, { world: floor() })
    expect(end.error).toBe(null)
    const forward = world.poses.board
    expect(forward.at[2]).toBeGreaterThan(40)
    expect(forward.at[2]).toBeLessThan(140)
    expect(Math.abs(forward.at[0])).toBeLessThan(40)
    expect(facing(forward).leans).toBeLessThan(5)
    const back = await run(dog(), `${start}dog_walk("backward", 4, 50)`, { world: floor() })
    expect(back.world.poses.board.at[2]).toBeLessThan(-40)
    expect(facing(back.world.poses.board).leans).toBeLessThan(5)
  }, 60000)

  test('it turns to the side it is told to', async () => {
    const turned = async (way) => {
      const { world } = await run(dog(), `${start}dog_walk("${way}", 2, 50)`, { world: floor() })
      return facing(world.poses.board).left
    }
    expect(await turned('left')).toBeGreaterThan(25)
    expect(await turned('right')).toBeLessThan(-25)
  }, 60000)

  test('it pushes a ball into a goal', async () => {
    const world = floor(
      sits('sphere+1', 'sphere.40x40x40', [0, 0, 60], { material: 'plastic' }),
      sits('goal+1', 'goal.120x60x120', [0, 0, 230]),
    )
    const { end, world: last } = await run(dog(), `${start}dog_walk("forward", 8, 50)`, { world })
    expect(end.error).toBe(null)
    // on a busy computer the dog gets a little further, and is in it as well
    expect(Object.keys(last.goals['goal+1'])).toContain('sphere+1')
  }, 60000)
})
