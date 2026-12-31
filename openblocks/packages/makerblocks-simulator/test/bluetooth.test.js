import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { circuitOf, run } from './helpers.js'

/**
 * @param {string} name - a file of the packs
 * @returns {string} its text
 */
const pack = (name) => readFileSync(new URL(`../../makerblocks-boards/packs/${name}`, import.meta.url), 'utf8')
const files = {
  'lib/bluetooth_sound.py': pack('bluetooth-sound/bluetooth_sound.py'),
  'lib/makerblocks_i2s.py': pack('drv-i2s-speaker/makerblocks_i2s.py'),
}
const START = 'import makerblocks as mb, bluetooth_sound as bt, time\n'
const SETUP = `${START}bt.setup(1, 5, 4, 6, 7, 15)\n`

const WIRES = ['IO32 IO4', 'IO33 IO5', 'IO25 IO6', 'IO26 IO7', 'IO27 IO15', 'GND GND'].map((wire) =>
  wire.replace(/^(\w+) /, 'b:$1 board:'),
)
const without = (pin) => WIRES.filter((wire) => !wire.startsWith(`b:${pin} `))
const goWith = (wires, program, options) =>
  run(circuitOf({ b: 'bluetooth-adapter' }, wires), program, { files, speed: 20, ...options })
const loudest = (sounds) =>
  sounds.flatMap(({ samples }) => [...samples]).reduce((most, v) => Math.max(most, Math.abs(v)), 0)

describe('the Bluetooth adapter, with the driver of its pack', () => {
  test('finds a speaker and a headset, connects by the beginning of a name, and forgets', async () => {
    const program = `${SETUP}print(bt.connect("speaker"), bt.connected())
print(bt.search(2), bt.device(1), bt.device(2))
print(bt.connect("head"), bt.name())
bt.disconnect()
print(bt.connected(), bt.connect(), bt.name())
print(bt.connect("Speaker"), bt.name())
bt.forget()
time.sleep_ms(500)
print(bt.connected(), bt.connect())`
    const { printed, end, states } = await goWith(WIRES, program)
    expect(end.error).toBe(null)
    expect(printed).toEqual([
      'False False',
      '2 Speaker Headset',
      'True Headset',
      'False True Headset',
      'True Speaker',
      'False False',
    ])
    expect(states.b).toMatchObject({ connected: null, why: null })
  })

  test('is a sound output that is heard only while something is connected, as loud as it is told', async () => {
    const play = 'mb.play_tone(500, 200)\ntime.sleep_ms(300)\nprint("next")\n'
    const program = `${SETUP}${play}bt.search(2)
bt.connect("Speaker")
print("next")
${play}bt.volume(10)
time.sleep_ms(50)
${play}`
    // how many pieces of sound there were at each "next"
    const ends = [0]
    const { sounds, end, states } = await goWith(WIRES, program, {
      speed: 1,
      act: (send, { is }, { text, sounds: heard }) => {
        if (is === 'print' && text.split('next\n').length > ends.length) ends.push(heard.length)
      },
    })
    expect(end.error).toBe(null)
    const [nobody, , half, quiet] = [0, 1, 2, 3].map((i) => loudest(sounds.slice(ends[i], ends[i + 1])))
    expect(nobody).toBe(0)
    expect(half).toBeGreaterThan(0.05)
    expect(quiet / half).toBeCloseTo(0.2, 1)
    expect(states.b).toMatchObject({ connected: 'Speaker', volume: 10, brightness: 1 })
  })

  test('tells of the buttons of the headset', async () => {
    const program = `${SETUP}bt.search(2)
bt.connect("Headset")
print("set")
while not bt.pressed("next"):
    time.sleep_ms(10)
print(bt.pressed("next"), bt.pressed("play"))`
    let isAsked = false
    const { printed, end } = await goWith(WIRES, program, {
      act: (send, { is }, { text }) => {
        if (isAsked || is !== 'print' || !text.includes('set')) return
        isAsked = true
        send({ do: 'set', device: 'b', change: { press: 'next' } })
      },
    })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['set', 'False False'])
  })

  test('does not answer when a wire of the commands is missing, or both are swapped', async () => {
    const swapped = [
      ...without('IO32').filter((wire) => !wire.startsWith('b:IO33 ')),
      'b:IO32 board:IO5',
      'b:IO33 board:IO4',
    ]
    for (const wires of [without('IO32'), without('IO33'), swapped]) {
      const { end } = await goWith(wires, SETUP)
      expect(end.error).toContain('the Bluetooth adapter does not answer')
    }
  })

  test('says so when the wires of the sound are not on it', async () => {
    const { end, states } = await goWith(without('IO27'), SETUP)
    expect(end.error).toBe(null)
    expect(states.b.why).toBe('unwired')
  })
})
