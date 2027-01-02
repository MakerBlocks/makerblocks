import fs from 'node:fs'
import { describe, expect, test } from 'vitest'
import { paperPanel } from '../src/epaper-panels'
import { stateAtRest } from '../src/index'
import { catalogue, circuitOf, GND, io, run, SHARED, V3, V5 } from './helpers'

const start = 'import time\nfrom machine import Pin, I2C, SPI\nfrom makerblocks import *\n'
const go = (parts, wires, program, options = {}) => run(circuitOf(parts, wires), start + program, options)
const plug = (id, plus = V3) => [`${id}:VCC ${plus}`, `${id}:GND ${GND}`]
const pixel = ({ width, picture }, x, y) => picture[y * width + x]

describe('displays of lamps', () => {
  const clock = `
clk, dio = Pin(1, Pin.OPEN_DRAIN, value=1), Pin(2, Pin.OPEN_DRAIN, value=1)
def send(*data):
    heard = []
    dio(0); clk(0)
    for byte in data:
        for i in range(8):
            dio((byte >> i) & 1); clk(1); clk(0)
        dio(1); clk(1)
        heard.append(dio())
        clk(0)
    dio(0); clk(1); dio(1)
    return heard
`
  const wires = [...plug('d'), `d:CLK ${io(1)}`, `d:DIO ${io(2)}`]

  test('a TM1637 shows digits and a colon, and answers each byte', async () => {
    const { printed, end, states } = await go(
      { d: 'tm1637' },
      wires,
      `${clock}print(send(0x40), send(0xC0, 0x06, 0xDB, 0x4F, 0x66), send(0x8F))`,
    )
    expect(end.error).toBe(null)
    expect(printed).toEqual(['[0] [0, 0, 0, 0, 0] [0]'])
    expect(states.d).toMatchObject({ on: true, lit: [0x06, 0xdb, 0x4f, 0x66, 1], why: null })
  })

  test('one digit of a TM1637 by its address, and off', async () => {
    const { states } = await go({ d: 'tm1637' }, wires, `${clock}send(0x44); send(0xC2, 0x7F); send(0x88)`)
    expect(states.d.lit).toEqual([0, 0, 0x7f, 0, 0])
    const off = await go({ d: 'tm1637' }, wires, `${clock}send(0x44); send(0xC2, 0x7F); send(0x80)`)
    expect(off.states.d.lit).toEqual([0, 0, 0, 0, 0])
  })

  test('a TM1637 without power says so', async () => {
    const { states } = await go({ d: 'tm1637' }, wires.slice(1), `${clock}send(0x40)`)
    expect(states.d.why).toBe('power')
  })

  const matrix = `
cs = Pin(10, Pin.OUT, value=1)
bus = SPI(2, sck=Pin(12), mosi=Pin(11))
def send(*data):
    cs(0); bus.write(bytes(data)); cs(1)
`
  const spi = (id) => [`${id}:DIN ${io(11)}`, `${id}:CLK ${io(12)}`, `${id}:CS ${io(10)}`]

  test('two MAX7219 in a chain show a picture each', async () => {
    const chain = [...plug('a', V5), ...plug('b', V5), ...spi('a').slice(0, 3), 'a:DOUT b:DIN']
    chain.push(`b:CLK ${io(12)}`, `b:CS ${io(10)}`)
    const program = `${matrix}
for register, value in ((12, 1), (11, 7), (10, 15), (9, 0), (15, 0)):
    send(register, value, register, value)
for row in range(8):
    send(row + 1, 1 << row, row + 1, 0xF0 | row)`
    const { end, states } = await go({ a: 'max7219', b: 'max7219' }, chain, program)
    expect(end.error).toBe(null)
    // what was sent first is in the last one
    expect(states.b.lit).toEqual([1, 2, 4, 8, 16, 32, 64, 128])
    expect(states.a.lit).toEqual([0xf0, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7])
    const [left, right] = [states.a.width / 16, (states.a.width * 15) / 16].map(Math.round)
    const row = Math.round(states.a.height / 16)
    expect(pixel(states.a, left, row)).not.toBe(pixel(states.a, right, row))
  })

  test('an HT16K33 shows a picture, wired as its board is', async () => {
    const program = `
i2c = I2C(0, scl=Pin(9), sda=Pin(8))
print(i2c.scan())
i2c.writeto(0x71, b"\\x21"); i2c.writeto(0x71, b"\\x81"); i2c.writeto(0x71, b"\\xEF")
i2c.writeto_mem(0x71, 0, bytes((0x80, 0, 1, 0, 0x40, 0)))`
    const { printed, end, states } = await go(
      { m: ['ht16k33', { address: 0x71 }] },
      [...plug('m', V5), `m:SCL ${io(9)}`, `m:SDA ${io(8)}`],
      program,
    )
    expect(end.error).toBe(null)
    expect(printed).toEqual(['[113]'])
    expect(states.m.lit).toEqual([0x80, 0x40, 1, 0, 0, 0, 0, 0])
  })
})

describe('e-paper', () => {
  const driver = fs.readFileSync(
    new URL('../../makerblocks-boards/packs/drv-epaper/epaper.py', import.meta.url),
    'utf8',
  )
  const lines = [...driver.matchAll(/^#panel (\S+) (\S+) (\d+) (\d+) (\S+) (\S+) /gm)]
  const { options } = catalogue['waveshare-epaper-driver-hat'].params.panel
  const wires = [
    ...plug('e'),
    ...Object.entries({ DIN: 11, CLK: 12, CS: 10, DC: 9, RST: 14, BUSY: 7, PWR: 6 }).map(
      ([pin, n]) => `e:${pin} ${io(n)}`,
    ),
  ]
  const paper = (panel, program, { without, set = panel } = {}) =>
    go(
      { e: ['waveshare-epaper-driver-hat', { panel }] },
      wires.filter((wire) => !without || !wire.startsWith(`e:${without} `)),
      `import epaper
epd = epaper.EPaper(${JSON.stringify(set)}, SPI(2, sck=Pin(12), mosi=Pin(11)), 10, 9, 14, 7, 6)
def show(mode="auto"):
    at = time.ticks_ms()
    epd.show(mode)
    print(epd.last, round((time.ticks_ms() - at) / 1000))
${program}`,
      { files: { 'epaper.py': driver, ...SHARED } },
    )

  test('the panels are those of the driver', () => {
    for (const [, name, chip, columns, rows, colours, flags] of lines) {
      if (name.endsWith('U')) continue
      const size = { columns: Number(columns), rows: Number(rows) }
      expect([name, paperPanel(name)]).toEqual([name, { chip, ...size, colours, isInverted: flags.includes('v') }])
    }
    for (const name of options.slice(1)) expect([name, paperPanel(name)?.chip]).not.toEqual([name, undefined])
    expect(stateAtRest({ is: 'paper', settings: { panel: '–' } })).toBe(null)
    const blank = stateAtRest({ is: 'paper', settings: { panel: '2.9" V2' } })
    expect(blank).toMatchObject({ on: true, width: 296, height: 128 })
    expect(blank.millimetres.map(Math.round)).toEqual([68, 29])
  })

  // each kind of controller and of colours: the picture has a corner of its own at each side
  const marks = (colour) => `
epd.rect(0, 0, 20, 10, 0)
epd.rect(epd.width - 20, epd.height - 10, 20, 10, ${colour})
show("full")`
  test.each([
    ['1.54" V2', 0],
    ['2.13" V4', 0],
    ['2.9" V2', 0],
    ['2.9" (D)', 0],
    ['2.9" (B) V4', 4],
    ['2.9" (B) V3', 4],
    ['3.7"', 0],
    ['4.2" (B) V2', 4],
    ['5.65" (F)', 5],
    ['7.5" V2', 0],
    ['7.5" (B) V2', 4],
    ['13.3" (B)', 4],
  ])('the picture of a %s', async (panel, colour) => {
    const { printed, end, states } = await paper(panel, marks(colour))
    expect(end.error).toBe(null)
    expect(printed[0]).toMatch(/^full /)
    const { e } = states
    expect(e).toMatchObject({ on: true, isBusy: false, why: null })
    const [black, white] = [pixel(e, 5, 5), pixel(e, 100, 50)]
    expect(black).not.toBe(white)
    expect(pixel(e, 19, 9)).toBe(black)
    expect(pixel(e, 20, 10)).toBe(white)
    const corner = pixel(e, e.width - 5, e.height - 5)
    expect(pixel(e, e.width - 21, e.height - 5)).toBe(white)
    if (colour === 0) expect(corner).toBe(black)
    else expect([black, white]).not.toContain(corner)
  })

  test('a partial refresh is quick and changes what differs', async () => {
    const program = `epd.rect(0, 0, 20, 10, 0)\nshow()\nepd.rect(40, 0, 20, 10, 0)\nepd.rect(0, 0, 20, 10, 1)\nshow()\nshow()`
    for (const panel of ['2.9" V2', '7.5" V2']) {
      const { printed, end, states } = await paper(panel, program)
      expect(end.error).toBe(null)
      expect(printed.map((line) => line.split(' ')[0])).toEqual(['full', 'partial', 'None'])
      expect(Number(printed[0].split(' ')[1])).toBeGreaterThan(Number(printed[1].split(' ')[1]))
      expect(pixel(states.e, 5, 5)).toBe(pixel(states.e, 100, 50))
      expect(pixel(states.e, 45, 5)).not.toBe(pixel(states.e, 100, 50))
    }
  })

  test('the driver says which wire is missing', async () => {
    const noBusy = await paper('2.9" V2', 'show()', { without: 'BUSY' })
    expect(noBusy.floating).toEqual([7])
    const noPower = await paper('2.9" V2', 'show()', { without: 'PWR' })
    expect(noPower.end.error).toMatch(/check PWR/)
    expect(noPower.states.e.why).toBe('pwr')
    const none = await paper('–', 'show()', { set: '2.9" V2' })
    expect(none.states.e).toMatchObject({ on: false, why: 'panel' })
  })
})
