import { describe, expect, test } from 'vitest'
import { makeBattery } from '../src/battery'
import { makeSh1106 } from '../src/sh1106'
import { gpio } from './helpers'

const wires = {}
const spec = (settings) => ({
  id: 's',
  is: 'sh1106',
  module: '',
  name: '',
  settings,
  pins: { SDA: gpio(41), SCL: gpio(42) },
})
// where the lit pixels are, as [x, y]
const lit = ({ state: { pixels } }) =>
  Array.from({ length: 128 * 64 }, (_, i) => [i % 128, i >> 7]).filter(
    ([x, y]) => pixels[(y >> 3) * 128 + x] & (1 << (y & 7)),
  )
// set a page and a column, then send bytes to the memory
const put = ({ i2c }, page, column, ...bytes) => {
  i2c.write(new Uint8Array([0x00, 0xb0 | page, column & 15, 0x10 | (column >> 4)]))
  i2c.write(new Uint8Array([0x40, ...bytes]))
}

describe('the SH1106', () => {
  test('the glass shows the middle 128 of 132 columns', () => {
    const screen = makeSh1106(spec({}), wires)
    screen.i2c.write(new Uint8Array([0x00, 0xa1, 0xc8]))
    put(screen, 0, 0, 1, 1, 1)
    expect(lit(screen)).toEqual([[0, 0]])
    put(screen, 7, 129, 0x80, 0x80, 0x80)
    expect(lit(screen)).toEqual([
      [0, 0],
      [127, 63],
    ])
  })

  test('mounted the other way up, its own order is upright', () => {
    const screen = makeSh1106(spec({ turned: true }), wires)
    screen.i2c.write(new Uint8Array([0x00, 0xa0, 0xc0]))
    put(screen, 1, 7, 0b100)
    expect(lit(screen)).toEqual([[5, 10]])
    screen.i2c.write(new Uint8Array([0x00, 0xa1, 0xc8]))
    expect(lit(screen)).toEqual([[122, 53]])
  })

  test('its status, contrast and inversion; a parameter is no command', () => {
    const screen = makeSh1106(spec({}), wires)
    expect(screen.i2c.read(1)).toEqual(new Uint8Array([0x48]))
    // one control byte per command, as MicroPython's drivers send them
    screen.i2c.write(new Uint8Array([0x80, 0x81, 0x80, 0xae, 0x80, 0xa7, 0x80, 0xaf]))
    expect(screen.state).toMatchObject({ on: true, inverted: true, contrast: 0xae })
    expect(screen.i2c.read(1)).toEqual(new Uint8Array([0x08]))
  })
})

describe('the battery', () => {
  test('its pin gets a part of its voltage, which stays between two', () => {
    const settings = { volts: 3.9, between: [3, 4.2], divider: 2 }
    const battery = makeBattery(
      { id: 'b', is: 'battery', module: '', name: '', settings, pins: { OUT: gpio(2) } },
      wires,
    )
    expect(battery.volts('OUT')).toBe(1.95)
    expect(battery.volts('STAT')).toBe(null)
    battery.set({ volts: 9 })
    expect(battery.volts('OUT')).toBe(2.1)
  })
})
