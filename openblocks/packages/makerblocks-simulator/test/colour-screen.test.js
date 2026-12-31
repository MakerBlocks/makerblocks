import { getBundledBoard } from '@makerblocks/boards'
import { describe, expect, test } from 'vitest'
import { buildCircuit, insideOf, MODULES } from '../src/index'
import { gpio, run } from './helpers.js'

const BOARD = 'spotpear-c3-minitv-144'
const RED = 0xf800
const GREEN = 0x07e0
const BLUE = 0x001f
const at = ({ picture, width }, x, y) => picture[y * width + x]

describe('the C3 MiniTV with its firmware', () => {
  test('its screen shows what is drawn, the right way up and in the right colours', async () => {
    const program = `from makerblocks import *
clear_screen(0x000000)
draw_rectangle(0, 0, 20, 10, 0xff0000)
draw_rectangle(108, 0, 20, 10, 0x00ff00)
draw_rectangle(0, 118, 20, 10, 0x0000ff)
time.sleep(0.2)
print('done')`
    const { printed, end, states } = await run(buildCircuit(BOARD, null), program)
    expect(end.error).toBe(null)
    expect(printed).toEqual(['done'])
    const screen = states['board/screen']
    expect(screen).toMatchObject({ on: true, width: 128, height: 128, light: 1 })
    expect([at(screen, 0, 0), at(screen, 19, 9), at(screen, 20, 10)]).toEqual([RED, RED, 0])
    expect([at(screen, 127, 0), at(screen, 0, 127), at(screen, 127, 127)]).toEqual([GREEN, BLUE, 0])
  })

  test('its buttons and its LED', async () => {
    const program = `from makerblocks import *
set_led(1)
while not get_button(1, 'pressed'):
    time.sleep(0.01)
print('K1')
while not get_button(2, 'pressed'):
    time.sleep(0.01)
print('K2')
raise SystemExit`
    let pressed = 0
    const { printed, end, states } = await run(buildCircuit(BOARD, null), program, {
      speed: 20,
      act: (send, message) => {
        if (message.is === 'running' || (message.is === 'print' && pressed < 2)) {
          pressed += 1
          const device = `board/k${pressed}`
          setTimeout(() => send({ do: 'set', device, change: { pressed: true } }), 60)
        }
      },
    })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['K1', 'K2'])
    expect(states['board/led'].brightness).toBeGreaterThan(0.9)
  })

  test('the hats of K1, K2 and K1+K2 in one program: each sees every press', async () => {
    const { hats } = getBundledBoard(BOARD).blocks
    const { arguments: args, python } = hats.find(({ opcode }) => opcode.endsWith('buttonpressed'))
    const program = `from makerblocks import *
${python.definitions.both_buttons}
get_button(0)
print('ready')
begun = time.ticks_ms()
while time.ticks_diff(time.ticks_ms(), begun) < 2200:
${args.KEY_OPTION.options.map((option) => `  if ${option.python}: print('${option.text}')`).join('\n')}
raise SystemExit`
    let isReady = false
    const { printed } = await run(buildCircuit(BOARD, null), program, {
      speed: 1,
      act: (send, message) => {
        if (isReady || message.is !== 'print' || !message.text.includes('ready')) return
        isReady = true
        const press = (key, pressed) => send({ do: 'set', device: `board/${key}`, change: { pressed } })
        // K1 stays down while K2 goes down; the second time K2 is the first of the two
        const steps = [
          ['k1', true],
          ['k1', false],
          ['k2', true],
          ['k2', false],
          ['k1', true],
          ['k1', false],
          ['k1', true],
          ['k2', true],
          ['k2', false],
          ['k1', false],
          ['k2', true],
          ['k1', true],
          ['k1', false],
          ['k2', false],
        ]
        steps.forEach(([key, pressed], i) => setTimeout(press, 100 + i * 120, key, pressed))
      },
    })
    // the hat of the second button and that of both come within milliseconds, in either order
    const times = (text) => printed.filter((line) => line === text).length
    expect([times('K1'), times('K2'), times('K1+K2')]).toEqual([4, 3, 2])
  })
})

describe('a colour screen', () => {
  // a glass of 4x2 in a memory of 6x5, from column 1 and row 2
  const screen = (settings = {}, pins = {}) => ({
    board: 'esp32-s3-devkitc-1',
    devices: [
      {
        id: 's',
        module: 'x',
        name: 's',
        is: 'colour-screen',
        settings: { width: 4, height: 2, memory: [6, 5], first: [1, 2], ...settings },
        pins: { SCK: gpio(12), MOSI: gpio(11), CS: gpio(10), DC: gpio(9), RST: gpio(8), ...pins },
      },
    ],
    pulls: {},
    settings: {},
    notSimulated: [],
  })
  const START = `from machine import Pin, SPI, PWM
import time
spi = SPI(1, 40000000, sck=Pin(12), mosi=Pin(11))
cs, dc, rst = (Pin(n, Pin.OUT, value=1) for n in (10, 9, 8))
def send(command, data=b''):
    cs(0); dc(0); spi.write(bytes((command,))); dc(1); spi.write(data); cs(1)
def area(x, y, right, bottom):
    send(0x2a, bytes((0, x, 0, right)))
    send(0x2b, bytes((0, y, 0, bottom)))
send(0x11)
send(0x29)
`
  const shown = async (program, settings, pins) => (await run(screen(settings, pins), START + program)).states.s

  test('fills the area row by row, also in pieces, and shows its part of the memory', async () => {
    const { picture } = await shown(`area(1, 2, 2, 3)
send(0x2c, b'\\x00\\x01')
send(0x3c, b'\\x00\\x02\\x00\\x03\\x00\\x04')`)
    expect(Array.from(picture)).toEqual([1, 2, 0, 0, 3, 4, 0, 0])
  })

  test('its order: from the right, from below, and rows and columns exchanged', async () => {
    const corner = async (order) =>
      Array.from(
        (
          await shown(`send(0x36, bytes((${order},)))\narea(0, 0, 5, 5)\nsend(0x2c, b'\\x00\\x01' * 1)
area(1, 2, 1, 2)\nsend(0x2c, b'\\x00\\x07')`)
        ).picture,
      ).indexOf(7)
    expect(await corner(0)).toBe(0)
    // column 1 from the right is column 4, row 2 from below is row 2
    expect(await corner(0x40)).toBe(3)
    expect(await corner(0x80)).toBe(0)
    // column 1, row 2 is column 2, row 1 now, which the glass does not show
    expect(await corner(0x20)).toBe(-1)
  })

  test('blue first and inverted colours', async () => {
    const colour = async (program, settings) =>
      (await shown(`${program}\narea(1, 2, 1, 2)\nsend(0x2c, b'\\xf8\\x00')`, settings)).picture[0]
    expect(await colour('')).toBe(RED)
    expect(await colour('', { bgr: true })).toBe(BLUE)
    expect(await colour("send(0x36, b'\\x08')", { bgr: true })).toBe(RED)
    expect(await colour('', { inverted: true })).toBe(0xffff ^ RED)
    expect(await colour('send(0x21)', { inverted: true })).toBe(RED)
  })

  test('is dark while it sleeps, is reset or its backlight is off, and hears nothing that is not for it', async () => {
    expect(await shown('')).toMatchObject({ on: true })
    expect(await shown('send(0x10)')).toMatchObject({ on: false, picture: null })
    expect(await shown('send(0x28)')).toMatchObject({ on: false })
    expect(await shown('rst(0); rst(1)')).toMatchObject({ on: false })
    expect(await shown('cs(1); dc(0); spi.write(bytes((0x28,)))')).toMatchObject({ on: true })
    expect(await shown('', {}, { BL: gpio(7) })).toMatchObject({ on: false })
    const dimmed = 'bl = PWM(Pin(7), freq=1000, duty_u16=16384)'
    expect((await shown(dimmed, {}, { BL: gpio(7) })).light).toBeCloseTo(0.25)
    expect((await shown(dimmed, { litBy: 'low' }, { BL: gpio(7) })).light).toBeCloseTo(0.75)
  })
})

describe('modules inside others', () => {
  test('the MiniTV is made of a screen, side buttons and an LED that other boards can use too', () => {
    const inside = insideOf(MODULES[BOARD])
    expect(inside.map(({ use }) => use)).toEqual([
      'lcd-1.44',
      'side-button',
      'side-button',
      'side-button',
      'led-0603',
    ])
    // what is pressed looks out over the edge of the board
    for (const { module, pose } of inside.slice(1, 4)) {
      const { at: face } = module.spots.cap
      expect(Math.abs(pose.at[2]) + face[2]).toBeGreaterThan(18)
    }
  })
})
