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
