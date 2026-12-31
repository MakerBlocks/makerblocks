import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { SOUND_RATE } from '../src/index'
import { PdmPort } from '../src/pdm-port'
import { circuitWith, gpio, run, volts } from './helpers.js'

const buzzer = (pins = {}, ohms = 1000) => ({
  id: 'b',
  is: 'sounder',
  settings: { ohms },
  pins: { A: gpio(5), B: volts(0), ...pins },
})

/**
 * The pieces of a run joined to one sound; a gap between two is kept as zeros.
 * @param {object[]} sounds - the messages, in order
 * @returns {{t: number, samples: number[]}} the time it starts and its samples
 */
const joined = (sounds) => {
  const samples = []
  for (const piece of sounds) {
    const at = Math.round(((piece.t - sounds[0].t) * SOUND_RATE) / 1000)
    expect(at).toBeGreaterThanOrEqual(samples.length - 1)
    while (samples.length < at) samples.push(0)
    samples.push(...piece.samples)
  }
  return { t: sounds[0]?.t, samples }
}
const peak = (samples) => samples.reduce((most, x) => Math.max(most, Math.abs(x)), 0)

/**
 * How much of a pitch is in a sound.
 * @param {number[]} samples - the sound
 * @param {number} frequency - the pitch in Hz
 * @returns {number} its amplitude
 */
const amplitudeAt = (samples, frequency) => {
  const turn = (2 * Math.PI * frequency) / SOUND_RATE
  const [re, im] = samples.reduce(([a, b], x, i) => [a + x * Math.cos(turn * i), b + x * Math.sin(turn * i)], [0, 0])
  return (2 * Math.hypot(re, im)) / samples.length
}
const between = ({ samples }, from, to) => samples.slice((from * SOUND_RATE) / 1000, (to * SOUND_RATE) / 1000)

describe('a buzzer', () => {
  test('sounds at the frequency of its PWM, as long as it is on, and says so', async () => {
    const program = `from machine import PWM, Pin
import time
p = PWM(Pin(5), freq=440, duty_u16=32768)
time.sleep_ms(200)
p.freq(880)
time.sleep_ms(200)
p.duty_u16(0)
time.sleep_ms(200)`
    const { sounds, log, states, end } = await run(circuitWith([buzzer()]), program, { speed: 1 })
    expect(end.error).toBe(null)
    const sound = joined(sounds)
    const [low, high] = [between(sound, 20, 180), between(sound, 230, 380)]
    // a square wave of 3.3 V has 2 / pi of its swing in its first harmonic
    expect(amplitudeAt(low, 440)).toBeCloseTo((0.6 * 2) / Math.PI, 1)
    expect(amplitudeAt(low, 1320)).toBeCloseTo((0.6 * 2) / Math.PI / 3, 1)
    // with room for a busy computer
    expect(amplitudeAt(low, 880)).toBeLessThan(0.05)
    expect(amplitudeAt(high, 880)).toBeCloseTo((0.6 * 2) / Math.PI, 1)
    expect(peak(between(sound, 420, 440))).toBeLessThan(0.05)
    expect(sound.samples.length).toBeLessThan(0.5 * SOUND_RATE)
    expect(sounds.length).toBeGreaterThan(10)
    expect(log.map((message) => message.states.b?.frequency).filter((f) => f !== undefined)).toEqual([
      440, 880, null,
    ]) // prettier-ignore
    expect(states.b).toEqual({ frequency: null, isSounding: false, why: null })
  })

  test('a high note has no false tones below it, and a lower duty makes it quieter', async () => {
    const program = `from machine import PWM, Pin
import time
p = PWM(Pin(5), freq=5000, duty_u16=32768)
time.sleep_ms(120)
p.duty_u16(3277)
time.sleep_ms(120)
raise SystemExit`
    const sound = joined((await run(circuitWith([buzzer()]), program, { speed: 1 })).sounds)
    const loud = between(sound, 20, 100)
    // 35 and 45 kHz, harmonics 7 and 9, would fold down to 13 and 3 kHz
    expect(amplitudeAt(loud, 3000)).toBeLessThan(0.004)
    expect(amplitudeAt(loud, 5000)).toBeGreaterThan(0.3)
    const quiet = amplitudeAt(between(sound, 150, 200), 5000)
    expect(quiet).toBeGreaterThan(0.05)
    expect(quiet).toBeLessThan(0.15)
  })

  test('a pin switched by hand clicks; a servo’s or an LED’s pin beside it is silent', async () => {
    const program = `from machine import PWM, Pin
import time
PWM(Pin(6), freq=1000, duty_u16=32768)
p = Pin(5, Pin.OUT)
time.sleep_ms(50)
print('quiet')
for i in range(20):
  p.value(i % 2)
  time.sleep_ms(5)`
    const { sounds, printed } = await run(circuitWith([buzzer()]), program, { speed: 1 })
    expect(printed).toEqual(['quiet'])
    const sound = joined(sounds)
    expect(sound.t).toBeGreaterThan(45)
    expect(peak(sound.samples)).toBeGreaterThan(0.3)
  })

  test('the other way round it sounds the same; with one end on nothing it says so', async () => {
    const program = `from machine import PWM, Pin
import time
PWM(Pin(5), freq=440, duty_u16=32768)
time.sleep_ms(100)`
    const turned = await run(circuitWith([buzzer({ A: volts(3.3), B: gpio(5) })]), `${program}\nraise SystemExit`, {
      speed: 1,
    })
    expect(amplitudeAt(between(joined(turned.sounds), 20, 90), 440)).toBeGreaterThan(0.3)
    const open = await run(circuitWith([buzzer({ B: null })]), program)
    expect(open.sounds).toEqual([])
    expect(open.states.b).toEqual({ frequency: null, isSounding: false, why: 'unwired' })
  })

  test('faster than real time there is no sound, and it takes no time', async () => {
    const program = `from makerblocks import *
enable_buzzer(1, 5)
play_tone(440, 3000)
print(time.ticks_ms() >= 3000)`
    const { sounds, printed, end } = await run(circuitWith([buzzer()]), program)
    expect([end.error, printed, sounds]).toEqual([null, ['True'], []])
  })
})

describe('a loudspeaker on the sampled output', () => {
  const speaker = buzzer({}, 8)

  test('plays the tone blocks as a sine, and warns of the current of the pin', async () => {
    const program = `from makerblocks import *
enable_pdm(1, 5)
play_tone(1000, 200)`
    const { sounds, log, end } = await run(circuitWith([speaker]), program, { speed: 1 })
    expect(end.error).toBe(null)
    const sound = joined(sounds)
    const tone = between(sound, 40, 180)
    expect(amplitudeAt(tone, 1000)).toBeCloseTo((30000 / 32768) * 0.5 * 0.6, 2)
    expect(amplitudeAt(tone, 3000)).toBeLessThan(0.004)
    expect(log.map((message) => message.states.b).find((state) => state?.isSounding)).toMatchObject({
      frequency: 1000,
      why: 'current',
    })
    const amplified = await run(circuitWith([buzzer({ A: gpio(5, 220) }, 8)]), program, { speed: 1 })
    expect(amplified.log.some((message) => message.states.b?.why === 'current')).toBe(false)
  })

  test('plays a sound file to its end, also after the last line of the program', async () => {
    // 0.25 s of 500 Hz at 8 kHz, 16-bit PCM
    const count = 2000
    const wav = new DataView(new ArrayBuffer(44 + count * 2))
    const put = (at, text) => [...text].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)))
    put(0, 'RIFF')
    wav.setUint32(4, 36 + count * 2, true)
    put(8, 'WAVEfmt ')
    wav.setUint32(16, 16, true)
    wav.setUint16(20, 1, true)
    wav.setUint16(22, 1, true)
    wav.setUint32(24, 8000, true)
    wav.setUint32(28, 16000, true)
    wav.setUint16(32, 2, true)
    wav.setUint16(34, 16, true)
    put(36, 'data')
    wav.setUint32(40, count * 2, true)
    for (let i = 0; i < count; i++) wav.setInt16(44 + i * 2, Math.sin((i * 2 * Math.PI) / 16) * 16000, true)
    const files = { 'assets/sounds/beep.wav': new Uint8Array(wav.buffer) }
    const start = 'from makerblocks import *\nenable_pdm(1, 5)\n'
    const { sounds, end } = await run(circuitWith([speaker]), `${start}sound_play("beep")`, { speed: 1, files })
    expect(end.error).toBe(null)
    const sound = joined(sounds)
    expect(sound.samples.length / SOUND_RATE).toBeGreaterThan(0.24)
    expect(amplitudeAt(between(sound, 60, 220), 500)).toBeCloseTo((16000 / 32768) * 0.5 * 0.6, 2)
    // the same at once, when waits are skipped
    const program = `${start}t = time.ticks_ms()\nsound_play("beep", True)\nprint(240 < time.ticks_ms() - t < 420)`
    const skipped = await run(circuitWith([speaker]), program, { files })
    expect([skipped.end.error, skipped.printed]).toEqual([null, ['True']])
  })
})

describe('the sampled output', () => {
  test('takes what it has room for and plays it at its rate', () => {
    const port = new PdmPort()
    port.start(100, 5, 16000)
    expect(port.due()).toBe(Infinity)
    const samples = Int16Array.from({ length: 3000 }, (_, i) => i)
    expect(port.write(samples)).toBe(2048)
    expect(port.queued).toBe(2048)
    expect(port.due()).toBe(100)
    port.advance(100 + 16)
    expect(port.queued).toBe(2048 - 512)
    expect(port.write(samples.subarray(0, 100))).toBe(100)
    expect(port.queued).toBe(1636)
    // three samples late
    expect(port.valueAt(100 + 100 / 16) * 32768).toBeCloseTo(97)
    port.advance(1000)
    expect([port.queued, port.isPlaying, port.due()]).toEqual([0, false, Infinity])
  })
})

describe('the I2S speaker of the pack drv-i2s-speaker', () => {
  const driver = readFileSync(
    new URL('../../makerblocks-boards/packs/drv-i2s-speaker/makerblocks_i2s.py', import.meta.url),
    'utf8',
  )
  const files = { 'lib/makerblocks_i2s.py': driver }
  const speaker = (pins = {}) => ({
    id: 'a',
    is: 'amplifier',
    settings: {},
    pins: { SCK: gpio(10), WS: gpio(11), SD: gpio(18), 'V+': volts(5), GND: volts(0), ...pins },
  })
  const START = 'import makerblocks as mb, makerblocks_i2s, time\nmakerblocks_i2s.setup(1, 18, 10, 11)\n'

  test('plays tones of the Sound blocks at their pitch, and a held one while the program goes on', async () => {
    const program = `${START}mb.play_tone(500, 400)
start = time.ticks_ms()
mb.tone_start(1000)
print(time.ticks_diff(time.ticks_ms(), start) < 50, mb.sound_output_name())
time.sleep_ms(900)
mb.tone_stop()`
    const { sounds, printed, end } = await run(circuitWith([speaker()]), program, { speed: 1, files })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['True speaker #1'])
    const sound = joined(sounds)
    const strong = (from, frequency) => amplitudeAt(between(sound, from, from + 200), frequency)
    // the output starts with a quarter of a second of silence
    expect(peak(between(sound, 0, 200))).toBeLessThan(0.01)
    expect(strong(400, 500)).toBeGreaterThan(0.4)
    expect(strong(900, 1000)).toBeGreaterThan(0.4)
    expect(strong(900, 500)).toBeLessThan(0.1)
  })

  test('a project sound plays in the background to its end; "until done" waits for it', async () => {
    const program = `${START}import math, struct
from array import array
import makerblocks_sound
pcm = bytes(array('h', [int(20000 * math.sin(2 * math.pi * 400 * i / 16000)) for i in range(16000)]))
makerblocks_sound.SOUND_DIR = '.'
with open('beep.wav', 'wb') as f:
    f.write(b'RIFF' + struct.pack('<I', 36 + len(pcm)) + b'WAVEfmt ' + struct.pack('<IHHIIHH', 16, 1, 1, 16000, 32000, 2, 16) + b'data' + struct.pack('<I', len(pcm)) + pcm)
start = time.ticks_ms()
mb.sound_play('beep.wav')
back = time.ticks_diff(time.ticks_ms(), start)
rounds = 0
while mb.sound_playing():
    time.sleep_ms(10)
    rounds += 1
print(back < 200, rounds > 50, 950 < time.ticks_diff(time.ticks_ms(), start) < 1600)
start = time.ticks_ms()
mb.sound_play('beep.wav', True)
print(950 < time.ticks_diff(time.ticks_ms(), start) < 1400)`
    const { sounds, printed, end } = await run(circuitWith([speaker()]), program, { speed: 1, files })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['True True True', 'True'])
    // full volume, times the loudness the tab gives everything
    expect(amplitudeAt(between(joined(sounds), 350, 1150), 400)).toBeCloseTo((20000 / 32768) * 0.6, 2)
  })

  test('is silent without power, while SD is low, and on other pins', async () => {
    const program = `${START}mb.play_tone(500, 300)`
    for (const pins of [{ 'V+': null }, { EN: volts(0) }, { SD: gpio(17) }]) {
      const { sounds, end } = await run(circuitWith([speaker(pins)]), program, { speed: 1, files })
      expect(end.error).toBe(null)
      expect(sounds.every(({ samples }) => peak(samples) < 0.01)).toBe(true)
    }
  })
})
