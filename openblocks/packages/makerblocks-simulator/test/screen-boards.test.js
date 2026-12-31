import { getBundledBoard } from '@makerblocks/boards'
import { describe, expect, test } from 'vitest'
import { buildCircuit, TOUCH_GESTURES } from '../src/index'
import { run } from './helpers.js'

const RED = 0xf800
const GREEN = 0x07e0
const BLUE = 0x001f
const at = ({ picture, width }, x, y) => picture[y * width + x]

/** The boards with a colour screen: its size, and what else is in them. */
const BOARDS = {
  'lilygo-t-dongle-s3': { width: 160, height: 80 },
  'spotpear-s3-lcd-128-box': { width: 240, height: 240, hasTouch: true, codec: true, volts: 'battery' },
  'waveshare-s3-touch-lcd-169': { width: 240, height: 280, hasTouch: true, hasMotion: true, volts: 'battery' },
  'lilygo-t-watch-2020-v3': { width: 240, height: 240, hasTouch: true, hasMotion: true, volts: 'crown' },
  'lilygo-t-watch-s3': { width: 240, height: 240, hasTouch: true, hasMotion: true, volts: 'crown' },
  'spotpear-s3-amoled-143': {
    width: 466,
    height: 466,
    hasTouch: true,
    codec: true,
    volts: 'battery',
    // its firmware exchanges them for this panel, which nobody has looked at yet (docs/TODO.md 49)
    isGreenBlue: true,
  },
}

describe.each(Object.entries(BOARDS))(
  '%s',
  (id, { width, height, hasTouch, hasMotion, codec, volts, isGreenBlue }) => {
    const circuit = buildCircuit(id, null)
    const [right, bottom] = [width - 20, height - 20]

    test('its screen shows what is drawn, the right way up and in the right colours', async () => {
      const program = `from makerblocks import *
clear_screen(0x000000)
draw_rectangle(0, 0, 20, 20, 0xff0000)
draw_rectangle(${right}, 0, 20, 20, 0x00ff00)
draw_rectangle(0, ${bottom}, 20, 20, 0x0000ff)
time.sleep(0.2)
print('done')`
      const { printed, end, states } = await run(circuit, program)
      expect(end.error).toBe(null)
      expect(printed).toEqual(['done'])
      const screen = states['board/screen']
      expect(screen).toMatchObject({ on: true, width, height })
      expect(screen.light).toBeGreaterThan(0.7)
      expect([at(screen, 0, 0), at(screen, 19, 19), at(screen, 20, 20)]).toEqual([RED, RED, 0])
      expect([at(screen, width - 1, 0), at(screen, 0, height - 1)]).toEqual(
        isGreenBlue ? [BLUE, GREEN] : [GREEN, BLUE],
      )
      expect([at(screen, right - 1, 0), at(screen, width - 1, height - 1)]).toEqual([0, 0])
    })

    test('its brightness', async () => {
      const { end, states } = await run(circuit, 'from makerblocks import *\nclear_screen()\nset_brightness(20)')
      expect(end.error).toBe(null)
      expect(states['board/screen'].light).toBeCloseTo(0.2, 2)
    })

    test.runIf(hasTouch)('its touch screen says where the finger is, and what it did', async () => {
      const program = `from makerblocks import *
init_display()
seen = []
def touched(pressed, x, y, gesture):
    seen.append((pressed, x, y, gesture))
set_touch_callback(touched)
print('ready')
while not (seen and not seen[-1][0]):
    time.sleep(0.01)
time.sleep(0.05)
set_touch_callback(None)
print([s for s in seen if s[0]][0][:3])
print(seen[-1])
raise SystemExit`
      const { printed, end } = await run(circuit, program, {
        speed: 1,
        act: (send, message) => {
          if (message.is !== 'print' || !message.text.includes('ready')) return
          const touch = (ms, place) =>
            setTimeout(() => send({ do: 'set', device: 'board/touch', change: { touch: place } }), ms)
          touch(20, [0.25, 0.75])
          touch(80, [0.5, 0.75])
          touch(120, [0.75, 0.75])
          touch(180, null)
        },
      })
      expect(end.error).toBe(null)
      const [x, y] = [Math.floor(width / 4), Math.floor((height * 3) / 4)]
      expect(printed[1]).toBe(`(True, ${x}, ${y})`)
      expect(printed[2]).toBe(`(False, ${Math.floor((width * 3) / 4)}, ${y}, 4)`)
    })

    test.runIf(hasTouch).each([1, Infinity])(
      'a finger that makes the gestures by itself, at speed %s',
      async (speed) => {
        const program = `from makerblocks import *
init_display()
for _ in range(${TOUCH_GESTURES.length}):
    print('ready')
    while not touch_get()[0]:
        time.sleep(0.005)
    made = 0
    left = time.ticks_ms()
    while time.ticks_diff(time.ticks_ms(), left) < 400:
        pressed, x, y, gesture = touch_get()
        if pressed:
            left = time.ticks_ms()
        made = gesture or made
        time.sleep(0.005)
    print(made)
raise SystemExit`
        const left = [...TOUCH_GESTURES]
        const { printed, end } = await run(circuit, program, {
          speed,
          act: (send, message) => {
            if (message.is !== 'print' || !message.text.includes('ready')) return
            send({ do: 'set', device: 'board/touch', change: { gesture: left.shift() } })
          },
        })
        expect(end.error).toBe(null)
        expect(printed.filter((line) => /\d/.test(line))).toEqual(['1', '2', '3', '4', '5', '11', '12'])
      },
    )

    test.runIf(hasTouch)('a hat of a gesture runs once for each', async () => {
      const { hats } = getBundledBoard(id).blocks
      const { gesture_made: helper } = hats.find(({ opcode }) => opcode.endsWith('gesture')).python.definitions
      const program = `from makerblocks import *
${helper}
init_display()
times = [0, 0]
print('ready')
begun = time.ticks_ms()
while time.ticks_diff(time.ticks_ms(), begun) < 4000:
  if gesture_made(4): times[0] += 1
  if gesture_made(1): times[1] += 1
  time.sleep(0.005)
print(times)
raise SystemExit`
      const { printed, end } = await run(circuit, program, {
        speed: 2,
        act: (send, message) => {
          if (message.is !== 'print' || !message.text.includes('ready')) return
          const swipe = (gesture) => send({ do: 'set', device: 'board/touch', change: { gesture } })
          ;['swipe-right', 'swipe-right', 'swipe-up'].forEach((gesture, i) =>
            setTimeout(swipe, 50 + i * 400, gesture),
          )
        },
      })
      expect(end.error).toBe(null)
      expect(printed).toEqual(['ready', '[2, 1]'])
    })

    test.runIf(hasTouch)(
      'a timer that reads the touch chip does not come between a register and its value',
      async () => {
        const program = `import makerblocks, machine, time
makerblocks.init_display()
touch = makerblocks._touch
timer = machine.Timer(1, period=2, callback=lambda timer: touch.read())
seen = set()
begun = time.ticks_ms()
while time.ticks_diff(time.ticks_ms(), begun) < 1500:
  seen.add(touch.i2c.readfrom_mem(touch.addr, ${id.startsWith('lilygo') ? '0xA3' : '0xA7'}, 1)[0])
timer.deinit()
print(len(seen))
raise SystemExit`
        const { printed, end } = await run(circuit, program, { speed: 1 })
        expect(end.error).toBe(null)
        expect(printed).toEqual(['1'])
      },
    )

    test.runIf(hasTouch)('a gesture that is told of once reaches its hat, whichever hat looks first', async () => {
      const { hats } = getBundledBoard(id).blocks
      const { gesture_made: helper } = hats.find(({ opcode }) => opcode.endsWith('gesture')).python.definitions
      const program = `told = [0, 3, 0, 0, 0, 0, 1, 1, 1, 0, 3, 3, 0, 5, 0, 0]
def touch_get():
  return (False, 0, 0, told.pop(0) if told else 0)
${helper}
made = []
for _ in range(12):
  for which in (1, 3):
    if gesture_made(which): made.append(which)
print(made)`
      const { printed, end } = await run(circuit, program)
      expect(end.error).toBe(null)
      expect(printed).toEqual(['[3, 1, 3]'])
    })

    test.runIf(volts)('its battery', async () => {
      const [module, millivolts] = volts === 'crown' ? ['power', 'battery_mv'] : ['battery', 'voltage_mv']
      const percent = volts === 'crown' ? 'battery_percent' : 'percent'
      const program = `from makerblocks import *
import ${module} as b
print(b.${millivolts}(), b.is_charging())
while abs(b.${millivolts}() - 3700) > 20:
    time.sleep(0.01)
print(b.${percent}(), b.is_charging())`
      const { printed, end } = await run(circuit, program, {
        speed: 20,
        act: (send, message) => {
          if (message.is !== 'print') return
          send({ do: 'set', device: `board/${volts}`, change: { isCharging: true } })
          send({ do: 'set', device: `board/${volts}`, change: { volts: 3.7 } })
        },
      })
      expect(end.error).toBe(null)
      const [first, then] = printed.map((line) => line.split(' '))
      expect(Math.abs(Number(first[0]) - 3900)).toBeLessThan(5)
      expect(Math.abs(Number(then[0]) - 20)).toBeLessThanOrEqual(3)
      const canTell = !['spotpear-s3-lcd-128-box', 'waveshare-s3-touch-lcd-169'].includes(id)
      expect([first[1], then[1]]).toEqual(['False', canTell ? 'True' : 'False'])
    })

    test.runIf(hasMotion)('its clock and its motion sensor', async () => {
      const program = `from makerblocks import *
import makerblocks_clock, makerblocks_motion
print(makerblocks_clock.text('date'))
makerblocks_clock.set(2027, 1, 31, 9, 5, 58)
time.sleep(3)
print(makerblocks_clock.text('seconds'), makerblocks_clock.get('weekday'))
print(makerblocks_motion.tilted('faceup'), makerblocks_motion.shaken())
while not makerblocks_motion.tilted('right'):
    time.sleep(0.01)
print('right')
while not makerblocks_motion.shaken():
    pass
print('shaken')`
      let isTilted = false
      const { printed, end, states } = await run(circuit, program, {
        act: (send, message) => {
          if (message.is !== 'print') return
          if (message.text.includes('False') && !isTilted) {
            isTilted = true
            send({ do: 'set', device: 'board/motion', change: { source: 'hand', reading: [60, 0] } })
          }
          if (message.text.includes('right')) send({ do: 'set', device: 'board/motion', change: { shake: true } })
        },
      })
      expect(end.error).toBe(null)
      expect(printed[0]).toMatch(/^20\d\d-\d\d-\d\d$/)
      expect(printed.slice(1)).toEqual(['09:06:01 7', 'True False', 'right', 'shaken'])
      expect(states['board/clock'].time).toMatch(/^2027-01-31 09:06/)
    })

    test.runIf(codec)('its speaker and its microphones', async () => {
      const program = `from makerblocks import *
set_volume(80)
play_tone(440, 300)
set_speaker_mute(1)
play_tone(440, 300)
while mic_level() < 15:
    pass
print('loud')
while mic_level() > 0:
    pass
print('quiet')`
      const { printed, end, sounds, log } = await run(circuit, program, {
        speed: 1,
        act: (send, message) => {
          if (message.is === 'print' && message.text.includes('loud'))
            send({ do: 'set', device: 'board/microphone', change: { source: 'quiet' } })
        },
      })
      expect(end.error).toBe(null)
      expect(printed).toEqual(['loud', 'quiet'])
      const loudest = Math.max(...sounds.flatMap(({ samples }) => Array.from(samples, Math.abs)))
      expect(loudest).toBeGreaterThan(0.1)
      const sounding = log.filter(({ states }) => states['board/speaker']?.isSounding)
      expect(sounding.length).toBe(1)
    })
  },
)

describe('buttons, lights and motors of the boards', () => {
  test.each([
    ['lilygo-t-dongle-s3', 1, 'boot'],
    ['spotpear-s3-lcd-128-box', 1, 'boot'],
    ['spotpear-s3-amoled-143', 1, 'boot'],
    ['waveshare-s3-touch-lcd-169', 1, 'boot'],
    ['waveshare-s3-touch-lcd-169', 4, 'pwr'],
    ['lilygo-t-watch-2020-v3', 1, 'crown'],
    ['lilygo-t-watch-s3', 1, 'crown'],
  ])('%s: button %i is %s', async (id, number, name) => {
    const program = `from makerblocks import *
get_button(${number}, 'pressed')
print('ready')
while not get_button(${number}, 'pressed'):
    time.sleep(0.01)
print('pressed')
raise SystemExit`
    const { printed, end } = await run(buildCircuit(id, null), program, {
      // not faster: a release that comes late would make it a long press
      speed: 1,
      act: (send, message) => {
        if (message.is !== 'print' || !message.text.includes('ready')) return
        const press = (pressed) => send({ do: 'set', device: `board/${name}`, change: { pressed } })
        press(true)
        setTimeout(() => press(false), 200)
      },
    })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['ready', 'pressed'])
  })

  test.each([
    ['lilygo-t-dongle-s3', 'set_led_color(0xff8000)'],
    ['spotpear-s3-lcd-128-box', 'import led\nled.color(255, 128, 0)'],
  ])('%s: its colour LED', async (id, line) => {
    const { end, states } = await run(buildCircuit(id, null), `from makerblocks import *\n${line}`)
    expect(end.error).toBe(null)
    const [red, green, blue] = states['board/led'].colours[0]
    expect([red > green, green > 0, blue]).toEqual([true, true, 0])
  })

  test("the AMOLED's LED lights while its pin is low", async () => {
    const light = async (on) =>
      (await run(buildCircuit('spotpear-s3-amoled-143', null), `from makerblocks import *\nset_led(${on})`)).states[
        'board/led'
      ].brightness
    expect([(await light(1)) > 0.3, await light(0)]).toEqual([true, 0])
  })

  test.each([
    ['lilygo-t-watch-2020-v3', 1],
    ['lilygo-t-watch-s3', 0.5],
  ])('%s vibrates', async (id, strength) => {
    const program = 'from makerblocks import *\nimport haptic\nhaptic.vibrate(100, 50)\ntime.sleep(0.3)'
    const { end, log, states } = await run(buildCircuit(id, null), program)
    expect(end.error).toBe(null)
    const strengths = log.map(({ states: seen }) => seen['board/vibration']?.strength ?? 0)
    expect(Math.max(...strengths)).toBeCloseTo(strength, 1)
    expect(states['board/vibration'].strength).toBe(0)
  })

  test("Waveshare's buzzer, and a watch's speaker that can be muted", async () => {
    const program = `from makerblocks import *
play_tone(1000, 300)
set_speaker_mute(1)
play_tone(1000, 100)`
    for (const [id, name] of [
      ['waveshare-s3-touch-lcd-169', 'buzzer'],
      ['lilygo-t-watch-2020-v3', 'speaker'],
      ['lilygo-t-watch-s3', 'speaker'],
    ]) {
      const { end, log } = await run(buildCircuit(id, null), program, { speed: 1 })
      expect(end.error).toBe(null)
      const heard = log.map(({ states }) => states[`board/${name}`]?.isSounding).filter((is) => is !== undefined)
      expect([heard.filter(Boolean).length, heard.at(-1)], id).toEqual([1, false])
    }
  })

  test('a motion sensor follows how its board lies', async () => {
    const lying = async (turn) => {
      const world = {
        assembly: { version: 1, items: [{ id: 'board', use: 'lilygo-t-watch-s3', place: { at: [0, 0, 0], turn } }] },
        modules: {},
      }
      const program = 'import makerblocks\nfrom makerblocks_motion import read\nprint([round(v) for v in read()])'
      return JSON.parse((await run(buildCircuit('lilygo-t-watch-s3', null), program, { world })).printed[0])
    }
    const half = Math.SQRT1_2
    expect(await lying([0, 0, 0, 1])).toEqual([0, 0, 1])
    // turned on its right edge, on its top edge, and on its face
    expect(await lying([0, 0, -half, half])).toEqual([1, 0, 0])
    expect(await lying([-half, 0, 0, half])).toEqual([0, 1, 0])
    expect(await lying([1, 0, 0, 0])).toEqual([0, 0, -1])
  })
})
