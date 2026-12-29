import fs from 'node:fs'
import { compatModules } from '@makerblocks/boards'
import { describe, expect, test } from 'vitest'
import { circuitWith, gpio, run, volts } from './helpers.js'

const DRIVER = '../../makerblocks-boards/test/fixtures/ssd1306/ssd1306.py'
const compat = compatModules('plain')
const files = {
  'lib/ssd1306.py': fs.readFileSync(new URL(DRIVER, import.meta.url), 'utf8'),
  ...Object.fromEntries(
    ['makerblocks_time', 'makerblocks_parts', 'busio', 'makerblocks_screens'].map((name) => [
      `lib/${name}.py`,
      compat[name],
    ]),
  ),
}

const oled = (pins = {}, address = 0x3c) => ({
  id: 'o',
  is: 'ssd1306',
  settings: { width: 128, height: 64, address },
  pins: { SCL: gpio(9), SDA: gpio(8), 'V+': volts(3.3), GND: volts(0), ...pins },
})

// as the OLED blocks write it
const SETUP = `from makerblocks import *
import makerblocks_parts, ssd1306, makerblocks_screens
oled = makerblocks_screens.Screen(ssd1306.SSD1306_I2C(
    128, 64, i2c(1), makerblocks_parts.address(i2c(1), (0x3C, 0x3D), "OLED")))
`
const pixel = ({ pixels }, x, y) => (pixels[(y >> 3) * 128 + x] >> (y & 7)) & 1

describe('an OLED with the driver and the screen module that its blocks bring', () => {
  test('shows what the blocks draw', async () => {
    const program = `${SETUP}
oled.rect(10, 20, 30, 10, 16777215)
oled.text('Hi', 0, 40)
oled.rect(12, 22, 1, 1, 0)
oled.brightness(50)
time.sleep(0.1)
print('done')`
    const { printed, end, states } = await run(circuitWith([oled({}, 0x3d)]), program, { files })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['done'])
    expect(states.o).toMatchObject({ on: true, why: null, contrast: 127 })
    const { o } = states
    expect([pixel(o, 10, 20), pixel(o, 39, 29), pixel(o, 40, 29), pixel(o, 12, 22)]).toEqual([1, 1, 0, 0])
    const letter = Array.from({ length: 64 }, (_, i) => pixel(o, i % 8, 40 + (i >> 3)))
    expect(letter.reduce((a, b) => a + b)).toBeGreaterThan(10)
  })

  test('a drawing at the end of the program arrives', async () => {
    const { states } = await run(circuitWith([oled()]), `${SETUP}oled.clear(0xffffff)`, { files })
    expect(states.o.pixels.every((byte) => byte === 0xff)).toBe(true)
  })

  test('says why it stays dark', async () => {
    const why = async (pins, program = SETUP) =>
      (await run(circuitWith([oled(pins)]), program, { files })).states.o.why
    expect(await why({}, 'pass')).toBe('idle')
    expect(await why({ 'V+': null })).toBe('power')
    expect(await why({ GND: null })).toBe('power')
    expect(await why({ SDA: null })).toBe('unwired')
    expect(await why({ SCL: gpio(8), SDA: gpio(9) })).toBe('swapped')
    expect(await why({ SCL: gpio(4), SDA: gpio(5) })).toBe('pins')
    const asks = "from makerblocks import *\ntry:\n  i2c(1).writeto(0x3d, b'')\nexcept OSError:\n  pass\n"
    expect(await why({}, asks)).toBe('address')
    expect(await why({}, `${asks}${SETUP}`)).toBe(null)
  })
})
