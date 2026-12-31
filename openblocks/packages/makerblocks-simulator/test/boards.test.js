import { getBundledBoard } from '@makerblocks/boards'
import { describe, expect, test } from 'vitest'
import { buildCircuit, insideOf, MODULES, SIMULATED_BOARDS } from '../src/index'
import { run } from './helpers.js'

/** The boards with pins and without much else: where BOOT is, and what their LED block lights. */
const PLAIN = {
  'esp32-s3-devkitc-1': { boot: 0, led: 'colour' },
  'esp32-s3-n8r2': { boot: 0, led: 'colour' },
  'freenove-esp32-s3-wroom-lite': { boot: 0, led: 'colour' },
  'yd-esp32-s3': { boot: 0, led: 'colour' },
  'xiao-esp32s3': { boot: 0, led: 'orange' },
  'esp32-wroom-32e': { boot: 0, led: 'colour' },
  'freenove-esp32-wroom': { boot: 0, led: 'colour' },
  'esp32-c6-devkitc-1': { boot: 9, led: 'colour' },
  'nanoesp32-c6': { boot: 9, led: 'colour' },
  'makergo-esp32c3-supermini': { boot: 9, led: 'blue' },
  'esp32-c3-oled-042': { boot: 9, led: 'blue' },
}

test('every simulated board is in the catalogue and has a module as large as what is on it', () => {
  for (const id of SIMULATED_BOARDS) {
    expect(getBundledBoard(id).manifest.id).toBe(id)
    const { size, shape } = MODULES[id]
    for (const { box, at, axis } of shape) {
      if (!box || axis) continue
      for (const i of [0, 2])
        expect(Math.abs(at[i]) + box[i] / 2, `${id}: ${box}`).toBeLessThanOrEqual(size[i] / 2 + 0.6)
    }
  }
})

describe.each(Object.entries(PLAIN))('%s', (id, { boot, led }) => {
  const circuit = buildCircuit(id, null)
  // what the editor writes before every program for the board (the XIAO says which board it is)
  const { imports, setup } = getBundledBoard(id).manifest.python
  const start = `${imports.join('\n')}\n${setup}`

  test('its firmware lights its LED and reads its BOOT button', async () => {
    const program = `${start}
set_led(1)
time.sleep(0.1)  # in the first 50 ms of the clock the firmware takes every press for a bounce
print(get_button(1, 'pressed'))
while not get_button(1, 'pressed'):
    time.sleep(0.01)
print('BOOT')
raise SystemExit`
    let isPressed = false
    const { printed, end, states } = await run(circuit, program, {
      speed: 20,
      act: (send, message) => {
        if (message.is !== 'print' || isPressed) return
        isPressed = true
        setTimeout(() => send({ do: 'set', device: 'board/boot', change: { pressed: true } }), 60)
      },
    })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['0', 'BOOT'])
    const light = states['board/led']
    if (led === 'colour') expect(light.colours).toEqual([[32, 32, 32]])
    else expect(light.brightness).toBe(1)
  })

  test('its LED can be switched off', async () => {
    const { states } = await run(circuit, `${start}\nset_led(1)\nset_led(0)`)
    const { colours = [], brightness = 0 } = states['board/led']
    expect([colours.flat().some((n) => n > 0), brightness]).toEqual([false, 0])
  })

  test('its BOOT button is on the right pin', () => {
    expect(insideOf(MODULES[id]).find(({ path }) => path === 'boot').connect).toEqual({ A: boot, B: 'gnd' })
  })
})

test('the board setting of the ESP32 DevKit says which of its LEDs lights', async () => {
  const lit = async (settings) => {
    const { end, states } = await run(
      buildCircuit('esp32-wroom-32e', null, settings),
      'import makerblocks as m\nm.set_led(1)',
    )
    expect(end.error).toBe(null)
    return [
      states['board/led']?.colours?.flat().some((n) => n > 0) ?? false,
      (states['board/io2']?.brightness ?? 0) > 0,
    ]
  }
  expect(await lit({})).toEqual([true, false])
  expect(await lit({ 'led-pin': '2' })).toEqual([false, true])
  expect(await lit({ 'led-pin': 'none' })).toEqual([false, false])
})

test('the 0.42" screen shows what is drawn, upright, and can be turned', async () => {
  const program = `from makerblocks import *
clear_screen(0x000000)
draw_rectangle(0, 0, 10, 6, 0xffffff)
draw_rectangle(70, 0, 2, 40, 0xffffff)
time.sleep(0.2)`
  const corners = async (settings) => {
    const { end, states } = await run(buildCircuit('esp32-c3-oled-042', null, settings), program)
    expect(end.error).toBe(null)
    const { on, pixels } = states['board/screen']
    expect(on).toBe(true)
    expect(pixels).toHaveLength((72 * 40) / 8)
    const at = (x, y) => (pixels[(y >> 3) * 72 + x] >> (y & 7)) & 1
    return [at(0, 0), at(9, 5), at(10, 6), at(71, 0), at(71, 39), at(0, 39)]
  }
  expect(await corners({})).toEqual([1, 1, 0, 1, 1, 0])
  expect(await corners({ 'oled-flip': 'on' })).toEqual([1, 0, 0, 0, 1, 1])
})
