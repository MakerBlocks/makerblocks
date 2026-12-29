import { buildNets, bundledPartsFor, getBundledBoard, i2cAddress } from '@makerblocks/boards'
import { describe, expect, test } from 'vitest'
import { buildCircuit } from '../src/index'
import { run as runOn } from './helpers'

const BOARD = 'bbc-microbit'
const catalogue = bundledPartsFor(getBundledBoard(BOARD).manifest)

/**
 * The circuit of a diagram with the micro:bit on it.
 * @param {object} parts - instance id -> its part, or `[part, settings]`
 * @param {string[]} wires - each `from to`
 * @returns {object} for the simulator to run on
 */
const circuitOf = (parts = {}, wires = []) => {
  const diagram = {
    version: 1,
    parts: Object.entries({ board: BOARD, ...parts }).map(([id, of]) => {
      const [part, config] = [of].flat()
      return { id, part, config, name: id.toUpperCase(), x: 0, y: 0 }
    }),
    wires: wires.map((wire, i) => {
      const [from, to] = wire.split(' ')
      return { id: `w${i}`, from, to }
    }),
  }
  return buildCircuit(BOARD, {
    parts: diagram.parts,
    nets: buildNets(diagram, catalogue),
    addressOf: (part) => i2cAddress(catalogue[part.part], part.config),
  })
}
const START = 'from microbit import *\nimport music, radio, audio, neopixel, time\n'
const run = (program, options = {}) => runOn(options.circuit ?? circuitOf(), START + program, options)

/**
 * Does things to the board when the program prints their names.
 * @param {object} steps - what is printed -> `[device, change]`
 * @returns {(send: object, message: object) => void} for `act`
 */
const onPrint = (steps) => (send, message) => {
  if (message.is !== 'print') return
  for (const line of message.text.split('\n')) {
    const step = steps[line]
    if (step) send({ do: 'set', device: `board/${step[0]}`, change: step[1] })
  }
}
const lampsOf = ({ log }) => log.map(({ states }) => states['board/display']?.lit).filter(Boolean)
const rows = (lit) => lit.join('').match(/.{5}/g).join(':')

describe('the display', () => {
  test('shows an image, a pixel, and nothing', async () => {
    const { printed, end, log } = await run(
      'display.show(Image.HEART)\nsleep(100)\nprint(display.get_pixel(1, 0), display.get_pixel(0, 0))\n' +
        'display.clear()\ndisplay.set_pixel(4, 0, 5)\nsleep(100)',
    )
    expect(end.error).toBe(null)
    expect(printed).toEqual(['9 0'])
    const seen = lampsOf({ log }).map(rows)
    expect(seen).toContain('09090:99999:99999:09990:00900')
    expect(seen.at(-1)).toBe('00005:00000:00000:00000:00000')
  })

  test('scrolls a text at its speed, and waits for the end', async () => {
    const { printed, end } = await run(
      't = running_time()\ndisplay.scroll("Hi")\nprint(running_time() - t)\ndisplay.show("AB", delay=200)\nprint(running_time() - t)',
    )
    expect(end.error).toBe(null)
    expect(Number(printed[0])).toBeGreaterThan(1500)
    expect(Number(printed[0])).toBeLessThan(3000)
    expect(Number(printed[1]) - Number(printed[0])).toBeGreaterThanOrEqual(390)
  })
})

describe('buttons, logo and rings', () => {
  test('a button is pressed, was pressed and is counted', async () => {
    const { printed, end } = await run(
      'print("down")\nsleep(100)\nprint(button_a.is_pressed(), button_b.is_pressed())\nprint("up")\nsleep(100)\n' +
        'print(button_a.is_pressed(), button_a.was_pressed(), button_a.was_pressed(), button_a.get_presses())',
      { speed: 5, act: onPrint({ down: ['button-a', { pressed: true }], up: ['button-a', { pressed: false }] }) },
    )
    expect(end.error).toBe(null)
    expect(printed).toEqual(['down', 'True False', 'up', 'False True False 1'])
  })

  test('a finger is felt on the logo and on a ring', async () => {
    const { printed, end } = await run(
      'print(pin_logo.is_touched(), pin0.is_touched())\nprint("logo")\nsleep(100)\nprint(pin_logo.is_touched(), pin0.is_touched())\n' +
        'print("ring")\nsleep(100)\nprint(pin_logo.is_touched(), pin0.is_touched(), pin1.is_touched())',
      { speed: 5, act: onPrint({ logo: ['logo', { pressed: true }], ring: ['ring-0', { pressed: true }] }) },
    )
    expect(end.error).toBe(null)
    expect(printed).toEqual(['False False', 'logo', 'True False', 'ring', 'True True False'])
  })
})

describe('sensors', () => {
  test('a tilt is a gesture', async () => {
    const { printed, end } = await run(
      'sleep(300)\nprint(accelerometer.current_gesture(), accelerometer.get_values())\nprint("tilt")\nsleep(400)\n' +
        'print(accelerometer.current_gesture(), accelerometer.get_x(), accelerometer.was_gesture("right"), accelerometer.was_gesture("right"))',
      { speed: 5, act: onPrint({ tilt: ['motion', { source: 'hand', reading: [90, 0] }] }) },
    )
    expect(end.error).toBe(null)
    expect(printed).toEqual(['face up (0, 0, -1024)', 'tilt', 'right 1024 True False'])
  })

  test('a shake is told once', async () => {
    const { printed, end } = await run(
      'sleep(300)\naccelerometer.get_gestures()\nprint("shake")\nsleep(1000)\nprint(accelerometer.get_gestures().count("shake"))\nprint(accelerometer.was_gesture("shake"))',
      { speed: 5, act: onPrint({ shake: ['motion', { shake: true }] }) },
    )
    expect(end.error).toBe(null)
    expect(printed).toEqual(['shake', '1', 'True'])
  })

  test('light, warmth, direction and loudness', async () => {
    const { printed, end } = await run(
      'print(display.read_light_level(), temperature(), compass.heading())\nprint(microphone.sound_level() < 120)\nprint("change")\nsleep(200)\n' +
        'print(display.read_light_level(), temperature(), compass.heading())\nmicrophone.set_threshold(SoundEvent.LOUD, 128)\nprint("clap")\nsleep(300)\n' +
        'print(microphone.was_event(SoundEvent.LOUD))',
      {
        speed: 5,
        act: (send, message) => {
          onPrint({ clap: ['microphone', { clap: true }] })(send, message)
          if (message.is !== 'print' || !message.text.includes('change')) return
          const set = (device, change) => send({ do: 'set', device: `board/${device}`, change })
          set('light', { source: 'hand', reading: 1500 })
          set('temperature', { readings: { temperature: 31 } })
          set('compass', { source: 'hand', reading: 90 })
        },
      },
    )
    expect(end.error).toBe(null)
    expect(printed).toEqual(['51 22 0', 'True', 'change', '255 31 90', 'clap', 'True'])
  })
})

describe('sound', () => {
  test('a melody, a tone on the speaker and a sound come out', async () => {
    const { end, states, printed, log } = await run(
      't = running_time()\nmusic.play(["C4:4", "E4:4"])\nprint(running_time() - t)\nmusic.pitch(880, 200)\naudio.play(Sound.HELLO)\nprint(audio.is_playing())',
      { speed: 5 },
    )
    expect(end.error).toBe(null)
    expect(Math.abs(Number(printed[0]) - 1000)).toBeLessThan(60)
    const tones = log
      .map(({ states: seen }) => seen['board/speaker']?.frequency)
      .filter(Boolean)
      .map(Math.round)
    expect(tones).toEqual(expect.arrayContaining([262, 330, 880]))
    expect(states['board/speaker'].isSounding).toBe(false)
  })
})

describe('radio', () => {
  test('texts go both ways, and nothing is heard while it is off', async () => {
    const { printed, end, states } = await run(
      'radio.on()\nradio.send("hello")\nprint("one")\nsleep(200)\nprint(radio.receive(), radio.receive())\nradio.off()\nprint("two")\nsleep(200)\n' +
        'radio.on()\nprint(radio.receive())\nradio.off()\nradio.send("x")',
      { speed: 5, act: onPrint({ one: ['radio', { say: 'hi you' }], two: ['radio', { say: 'lost' }] }) },
    )
    expect(printed).toEqual(['one', 'hi you None', 'two', 'None'])
    expect(states['board/radio'].heard).toBe('hello\n')
    expect(end.error).toContain('ValueError: radio is not enabled')
  })
})

describe('the edge', () => {
  test('its pins drive and read parts', async () => {
    const circuit = circuitOf({ knob: 'potentiometer', lights: 'neopixel', led: 'led', r: 'resistor' }, [
      'knob:A board:GND',
      'knob:B board:3V',
      'knob:W board:P1',
      'lights:VCC board:3V',
      'lights:GND board:GND',
      'lights:DIN board:P8',
      'board:P2 r:A',
      'r:B led:A',
      'led:K board:GND',
    ])
    const { printed, end, states } = await run(
      'print(400 < pin1.read_analog() < 620)\nnp = neopixel.NeoPixel(pin8, 4)\nnp[0] = (255, 0, 0)\nnp.show()\npin2.write_analog(512)\nsleep(100)',
      { circuit },
    )
    expect(end.error).toBe(null)
    expect(printed).toEqual(['True'])
    expect(states.led.brightness).toBeGreaterThan(0.05)
    expect(JSON.stringify(states.lights)).toMatch(/255|ff0000/)
  })

  test('a pin that the display uses says so', async () => {
    const { end } = await run('pin3.write_digital(1)')
    expect(end.error).toContain('ValueError: Pin 3 in display mode')
  })
})

describe('the rest of its modules', () => {
  test.each([
    [
      'images',
      "i = Image('90000:' * 5)\nprint(i.shift_right(1).get_pixel(1, 0), i.width(), (i + i).get_pixel(0, 0), repr(Image('90:09')))",
      ["9 5 9 Image('90:09:')"],
    ],
    [
      'a clock of its own',
      'n = 0\n@run_every(ms=100)\ndef tick():\n  global n\n  n += 1\nsleep(1050)\nprint(n)\ntick._timer.deinit()',
      ['10'],
    ],
    ['numbers', 'print(scale(50, from_=(0, 100), to=(0, 9)), scale(1, from_=(0, 4), to=(0.0, 1.0)))', ['4 0.25']],
    [
      'the volume',
      'set_volume(0)\nmusic.pitch(440, 50)\nset_volume(255)\nspeaker.off()\nmusic.play(music.BA_DING)\nprint("ok")',
      ['ok'],
    ],
    [
      'sound frames',
      'f = audio.AudioFrame()\nfor i in range(len(f)):\n  f[i] = i * 8 & 255\naudio.play([f] * 20)\nprint(len(f), audio.is_playing())',
      ['32 False'],
    ],
    [
      'an own sound effect',
      'audio.play(audio.SoundEffect(freq_start=400, freq_end=2000, duration=300))\nprint(audio.is_playing())',
      ['False'],
    ],
    ['the serial line and its bus', "uart.write('hey\\n')\nprint(uart.any(), i2c.scan())", ['hey', 'False []']],
    ['a log', "import log\nlog.set_labels('t')\nlog.add(t=3)\nprint('ok')", ['ok']],
    [
      'modules',
      'import os, machine, power, random\nprint(machine.freq() > 0, os.listdir() is not None)',
      ['True True'],
    ],
  ])('%s', async (_name, program, wanted) => {
    const { printed, end } = await run(program, { speed: 20 })
    expect(end.error).toBe(null)
    expect(printed).toEqual(wanted)
  })
})
