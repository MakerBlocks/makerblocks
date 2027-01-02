import { readFile } from 'node:fs/promises'
import { describe, expect, test } from 'vitest'
import { SOUND_RATE } from '../src/index'
import { Surroundings } from '../src/microphone'
import { circuitWith, gpio, run, volts } from './helpers.js'

const driver = await readFile(
  new URL('../../makerblocks-boards/packs/drv-inmp441/i2s_mic.py', import.meta.url),
  'utf8',
)
const files = { 'lib/i2s_mic.py': driver }
const wired = { SCK: gpio(5), WS: gpio(4), SD: gpio(6), LR: volts(0), 'V+': volts(3.3), GND: volts(0) }
const mic = (pins = {}) => ({ id: 'm', is: 'microphone', pins: { ...wired, ...pins } })
const START = 'import i2s_mic, time\ni2s_mic.setup(6, 5, 4)\n'
const set =
  (change) =>
  (send, { is }) => {
    if (is === 'running') send({ do: 'set', device: 'm', change })
  }
/**
 * A pitch, as a page would send it.
 * @param {number} rate - samples a second
 * @param {number} seconds - its length
 * @param {number} strength - its amplitude
 * @returns {{samples: Float32Array, rate: number}} the sound
 */
const pitch = (rate, seconds, strength = 1) => ({
  samples: Float32Array.from(
    { length: rate * seconds },
    (_, i) => strength * Math.sin((i * 2 * Math.PI * 500) / rate),
  ),
  rate,
})

describe('an I2S microphone', () => {
  test('its test tone swells and fades; in quiet there is nothing', async () => {
    const program = `${START}
for i in range(12):
    time.sleep_ms(200)
    print(i2s_mic.loudness())`
    const { printed, end, states } = await run(circuitWith([mic()]), program, { files })
    expect(end.error).toBe(null)
    const levels = printed.map(Number)
    const most = Math.max(...levels)
    expect(most).toBeGreaterThan(75)
    expect(Math.min(...levels)).toBeLessThan(most - 20)
    expect(states.m).toMatchObject({ source: 'tone', why: null })
    const quiet = await run(circuitWith([mic()]), program, { files, act: set({ source: 'quiet' }) })
    expect(new Set(quiet.printed)).toEqual(new Set(['0']))
  })

  test('a clap is heard once; the tone, also a loud one that lasts, is none', async () => {
    const program = `${START}
claps = 0
until = time.ticks_add(time.ticks_ms(), 6000)
print("ready")
while time.ticks_diff(until, time.ticks_ms()) > 0:
    if i2s_mic.clap():
        claps += 1
        # long enough to hear it a second time
        until = time.ticks_add(time.ticks_ms(), 700)
    i2s_mic.loudness()
print(claps)`
    let isDone = false
    const clapAt = (send, message, result) => {
      if (isDone || !result.text.includes('ready') || message.t < 600) return
      isDone = true
      send({ do: 'set', device: 'm', change: { clap: true } })
    }
    const options = { files, speed: 1 }
    expect((await run(circuitWith([mic()]), program, { ...options, act: clapAt })).printed).toEqual(['ready', '1'])
    const loud = { source: 'file', file: 'a.wav', ...pitch(8000, 1) }
    const lasting = await run(circuitWith([mic()]), program, { files, act: set(loud) })
    expect(lasting.printed).toEqual(['ready', '0'])
    expect(lasting.states.m).toMatchObject({ source: 'file', file: 'a.wav' })
    expect(lasting.states.m.level).toBeGreaterThan(80)
    expect(lasting.states.m.samples).toBeUndefined()
  })

  test('records a sound and plays it on the PDM output', async () => {
    const program = `from makerblocks import *
enable_pdm(1, 7)
${START}
i2s_mic.record(0.5)
print(time.ticks_ms() // 100)
i2s_mic.play()
raise SystemExit`
    const speaker = { id: 's', is: 'sounder', settings: { ohms: 1000 }, pins: { A: gpio(7), B: volts(0) } }
    const { end, printed, sounds } = await run(circuitWith([mic(), speaker]), program, {
      files,
      speed: 1,
      act: set({ source: 'file', ...pitch(16000, 1, 0.3) }),
    })
    expect(end.error).toBe(null)
    expect(Number(printed[0])).toBeGreaterThanOrEqual(7)
    const samples = sounds.flatMap((piece) => Array.from(piece.samples))
    expect(samples.length / SOUND_RATE).toBeGreaterThan(0.45)
    const middle = samples.slice(6000, 18000)
    const ups = middle.filter((x, i) => i > 0 && middle[i - 1] < 0 && x >= 0).length
    expect(ups / (middle.length / SOUND_RATE)).toBeCloseTo(500, -1)
    expect(Math.max(...middle)).toBeGreaterThan(0.08)
  }, 15000)

  test('says why the program gets nothing from it', async () => {
    const program = `${START}time.sleep_ms(100)\nprint(i2s_mic.loudness() + i2s_mic.loudness())`
    const why = async (pins, text = program) => {
      const { printed, states, end } = await run(circuitWith([mic(pins)]), text, {
        files,
        act: set({ source: 'file', ...pitch(8000, 1) }),
      })
      expect(end.error).toBe(null)
      return [states.m.why, printed[0]]
    }
    expect((await why({}))[0]).toBe(null)
    expect(await why({ 'V+': null })).toEqual(['power', '0'])
    expect(await why({ SD: null })).toEqual(['unwired', '0'])
    expect(await why({ LR: volts(3.3) })).toEqual(['channel', '0'])
    expect(await why({ LR: null })).toEqual(['channel', '0'])
    expect(await why({ SD: gpio(7) })).toEqual(['pins', '0'])
    expect(await why({}, 'print(1)')).toEqual(['idle', '1'])
  })

  test('machine.I2S: 16 and 32 bits, both channels, a full buffer drops the oldest, an output takes its time', async () => {
    const program = `import time
from array import array
from machine import I2S, Pin
def open(**more):
    return I2S(0, sck=Pin(5), ws=Pin(4), sd=Pin(6), rate=8000, ibuf=8192, **more)
i2s = open(mode=I2S.RX, bits=32, format=I2S.STEREO)
both = array('i', bytes(4096))
print(i2s.readinto(both), max(both[::1][i] for i in range(0, 1024, 2)) > 1 << 24, [both[i] for i in (1, 3, 5)])
i2s = open(mode=I2S.RX, bits=16, format=I2S.MONO)
start = time.ticks_ms()
few = bytearray(1024)
i2s.readinto(few)
print(time.ticks_diff(time.ticks_ms(), start) // 10)
time.sleep(3)
start = time.ticks_ms()
for i in range(8):
    i2s.readinto(few)
print(time.ticks_diff(time.ticks_ms(), start) < 40)
i2s = open(mode=I2S.TX, bits=16, format=I2S.MONO)
start = time.ticks_ms()
print(i2s.write(bytes(16384)), time.ticks_diff(time.ticks_ms(), start) // 100)
try:
    i2s.readinto(few)
except OSError:
    print("write only")`
    const { printed, end } = await run(circuitWith([mic()]), program, {
      act: set({ source: 'file', ...pitch(8000, 1) }),
    })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['4096 True [0, 0, 0]', '6', 'True', '16384 10', 'write only'])
  })
})

describe('what there is to hear', () => {
  test("the computer's microphone: its pieces join, a late one starts anew, old ones are forgotten", () => {
    const around = new Surroundings()
    around.set({ source: 'live' }, 0)
    const piece = (value) => ({ live: new Float32Array(160).fill(value), rate: 16000 })
    around.set(piece(0.5), 100)
    around.set(piece(1), 109)
    expect(around.at(139)).toBeCloseTo(0, 3)
    expect(around.at(141)).toBeCloseTo(0.035, 3)
    expect(around.at(151)).toBeCloseTo(0.07, 3)
    expect(around.at(161)).toBeCloseTo(0, 3)
    around.set(piece(1), 300)
    expect(around.at(341)).toBeCloseTo(0.07, 3)
    around.set(piece(1), 2000)
    expect(around.at(341)).toBeCloseTo(0, 3)
    around.set({ source: 'quiet' }, 2050)
    expect(around.at(2045)).toBeCloseTo(0, 3)
  })
})

describe('a sound sensor', () => {
  test('its signal swings around the middle, and D0 is high while it is loud', async () => {
    const sensor = {
      id: 'm',
      is: 'sound-sensor',
      pins: { 'V+': volts(3.3), GND: volts(0), AO: gpio(1), DO: gpio(2) },
    }
    const program = `import time
from machine import ADC, Pin
a, d = ADC(1), Pin(2, Pin.IN)
v = []
for i in range(200):
    v.append(a.read_u16() / 65535 * 3.3)
    time.sleep_us(330)
print(abs(sum(v) / 200 - 1.65) < 0.03, round(max(v) - min(v), 1), d.value())`
    const loud = await run(circuitWith([sensor]), program, { act: set({ source: 'file', ...pitch(8000, 1, 0.5) }) })
    expect(loud.printed).toEqual(['True 2.1 1'])
    const quiet = await run(circuitWith([sensor]), program, { act: set({ source: 'quiet' }) })
    expect(quiet.printed).toEqual(['True 0.0 0'])
    expect(quiet.states.m.source).toBe('quiet')
  })
})

describe('a microphone with an analog output and its blocks', async () => {
  const analog = {
    'lib/analog_mic.py': await readFile(
      new URL('../../makerblocks-boards/packs/drv-analog-mic/analog_mic.py', import.meta.url),
      'utf8',
    ),
  }
  const amplifier = (pins = {}) => ({
    id: 'm',
    is: 'sound-sensor',
    settings: { chip: 'max9814' },
    pins: { 'V+': volts(3.3), GND: volts(0), AO: gpio(1), ...pins },
  })
  const ky = { id: 'm', is: 'sound-sensor', pins: { 'V+': volts(3.3), GND: volts(0), AO: gpio(1) } }
  const LEVELS = `import analog_mic, time
analog_mic.setup(1, 1)
time.sleep_ms(100)
print(max(analog_mic.level(1) for i in range(20)))`
  const levelOf = async (device, sound) => {
    const { printed, end } = await run(circuitWith([device]), LEVELS, { files: analog, act: set(sound) })
    expect(end.error).toBe(null)
    return Number(printed[0])
  }
  const voice = (strength) => ({ source: 'file', ...pitch(8000, 1, strength) })

  test('the MAX9814: quiet is near 0, a soft sound is heard, a loud one fills the range and no more', async () => {
    expect(await levelOf(amplifier(), { source: 'quiet' })).toBeLessThan(5)
    const soft = await levelOf(amplifier(), voice(0.02))
    expect(soft).toBeGreaterThan(55)
    expect(soft).toBeLessThan(75)
    const loud = await levelOf(amplifier(), voice(0.5))
    expect(loud).toBeGreaterThan(95)
  })

  test('its GAIN pin: open hears most, ground less, the supply least', async () => {
    const levels = []
    for (const pins of [{}, { GAIN: volts(0) }, { GAIN: volts(3.3) }])
      levels.push(await levelOf(amplifier(pins), voice(0.02)))
    expect(levels[0] - levels[1]).toBeGreaterThan(15)
    expect(levels[1] - levels[2]).toBeGreaterThan(15)
  })

  test('after a loud sound it hears soft ones less for a while', async () => {
    const program = `import analog_mic, time
analog_mic.setup(1, 1)
def most(): return max(analog_mic.level(1) for i in range(20))
time.sleep_ms(50)
before = most()
print('now')
time.sleep_ms(300)
after = most()
time.sleep_ms(5000)
print(before - after > 10, abs(before - most()) < 4)`
    const { printed } = await run(circuitWith([amplifier()]), program, {
      files: analog,
      speed: 1,
      act: (send, { is, text }) => {
        if (is === 'running') send({ do: 'set', device: 'm', change: voice(0.02) })
        if (is === 'print' && text.includes('now')) send({ do: 'set', device: 'm', change: { clap: true } })
      },
    })
    expect(printed.at(-1)).toBe('True True')
  })

  test('the sound sensor has the same blocks', async () => {
    expect(await levelOf(ky, { source: 'quiet' })).toBeLessThan(5)
    expect(await levelOf(ky, voice(0.5))).toBeGreaterThan(90)
  })

  test('without power its card says why it hears nothing', async () => {
    const { states } = await run(circuitWith([amplifier({ 'V+': null })]), LEVELS, { files: analog })
    expect(states.m.why).toBe('power')
  })
})
