import fs from 'node:fs'
import { compatModules } from '@makerblocks/boards'
import { describe, expect, it } from 'vitest'
import { shapeUse } from '../src/shapes'
import { circuitWith, gpio, run, volts } from './helpers'

const read = (path) => fs.readFileSync(new URL(`../../makerblocks-boards/${path}`, import.meta.url), 'utf8')
const compat = compatModules('plain')
const FLAT = [0, 0, 0, 1]
const free = (id, use, at, more = {}) => ({ id, use, place: { at, turn: FLAT }, ...more })
const worldOf = (items, more = {}) => ({ assembly: { version: 1, items, ...more }, modules: {} })
const power = { 'V+': volts(5), GND: volts(0) }
const bus = { SCL: gpio(9), SDA: gpio(8) }

const MEASURE = `import machine, time
t, e = machine.Pin(5, machine.Pin.OUT), machine.Pin(6, machine.Pin.IN)
def cm():
    t.on(); time.sleep_us(10); t.off()
    return machine.time_pulse_us(e, 1, 30000) / 58.3
`
const sonar = { id: 'eyes', is: 'sonar', module: 'hc-sr04', pins: { ...power, TRIG: gpio(5), ECHO: gpio(6) } }

describe('an ultrasonic sensor', () => {
  const measure = async (...items) => {
    const world = worldOf([free('eyes', 'hc-sr04', [0, 0, 0]), ...items])
    const { printed, end } = await run(circuitWith([sonar]), `${MEASURE}print(cm())`, { world })
    expect(end.error).toBe(null)
    return Number(printed[0])
  }

  it('measures how far a wall is', async () => {
    expect(await measure(free('wall+1', shapeUse('wall'), [0, 0, 213.5]))).toBeCloseTo(20, 0)
  })

  it('hears nothing from foam, from a slanted wall and from far away', async () => {
    const turned = [0, Math.sin(Math.PI / 6), 0, Math.cos(Math.PI / 6)]
    expect(
      await measure(free('block+1', shapeUse('block', [100, 60, 30]), [0, 0, 200], { material: 'foam' })),
    ).toBeLessThan(0)
    expect(
      await measure({ id: 'wall+1', use: shapeUse('wall'), place: { at: [0, 0, 300], turn: turned } }),
    ).toBeLessThan(0)
    expect(await measure()).toBeLessThan(0)
  })

  it('follows what falls in front of it, and an interrupt sees the echo', async () => {
    const program = `${MEASURE}n = []
print(cm() < 0)
time.sleep(1)
e.irq(lambda p: n.append(1))
print(cm())
time.sleep_ms(50)
e.irq(None)
print(n)`
    const world = worldOf([
      free('eyes', 'hc-sr04', [0, 0, 0]),
      free('block+1', shapeUse('block', [60, 60, 30]), [0, 300, 123.5]),
    ])
    const { printed } = await run(circuitWith([sonar]), program, { world })
    expect(printed[0]).toBe('True')
    expect(Number(printed[1])).toBeCloseTo(10, 0)
    expect(printed[2]).toBe('[1, 1]')
  })

  it('takes a distance by hand', async () => {
    const { printed, states } = await run(circuitWith([sonar]), `${MEASURE}time.sleep_ms(300)\nprint(cm())`, {
      speed: 1,
      world: worldOf([free('eyes', 'hc-sr04', [0, 0, 0])]),
      act: (send, { is }, result) => {
        if (is === 'states' && !result.sent) {
          result.sent = true
          send({ do: 'set', device: 'eyes', change: { source: 'hand', reading: 700 } })
        }
      },
    })
    expect(Number(printed[0])).toBeCloseTo(70, 0)
    expect(states.eyes).toMatchObject({ source: 'hand', reading: 700 })
  })
})

describe('a laser distance sensor, with the driver its blocks fetch', () => {
  const files = {
    'lib/adafruit_vl53l0x.py': read('test/fixtures/vl53l0x/adafruit_vl53l0x.py'),
    'lib/adafruit_bus_device/__init__.py': '',
    'lib/adafruit_bus_device/i2c_device.py': read('test/fixtures/vl53l0x/i2c_device.py'),
    ...Object.fromEntries(
      ['makerblocks_time', 'makerblocks_parts', 'busio'].map((name) => [`lib/${name}.py`, compat[name]]),
    ),
  }
  const program = `from makerblocks import *
import makerblocks_parts, adafruit_vl53l0x
v = adafruit_vl53l0x.VL53L0X(makerblocks_parts.i2c(i2c(1)), makerblocks_parts.address(i2c(1), (0x29,), "VL53L0X"))
print(v.range, v.distance)`
  const measure = async (...items) => {
    const laser = { id: 'laser', is: 'laser', module: 'vl53l0x', pins: { ...power, ...bus } }
    const world = worldOf([free('laser', 'vl53l0x', [0, 0, 0]), ...items])
    const { printed, end } = await run(circuitWith([laser]), program, { world, files })
    expect(end.error).toBe(null)
    return Number(printed[0].split(' ')[0])
  }
  const wall = (z, more) => free('wall+1', shapeUse('wall'), [0, 0, z + 5.6], more)

  it('measures millimetres, through glass, and white from farther away than black', async () => {
    expect(await measure(wall(150))).toBe(150)
    expect(await measure(free('block+1', shapeUse('block'), [0, 0, 80], { material: 'glass' }), wall(300))).toBe(300)
    expect(await measure(wall(1200))).toBe(1200)
    expect(await measure(wall(1200, { color: '#101010' }))).toBe(8190)
    expect(await measure()).toBe(8190)
  })
})

describe('a line sensor', () => {
  const sensor = {
    id: 'line',
    is: 'line-sensor',
    module: 'tcrt5000',
    pins: { ...power, 'V+': volts(3.3), AO: gpio(4), DO: gpio(5) },
  }
  const program = `from machine import ADC, Pin
print(ADC(Pin(4)).read_u16(), Pin(5, Pin.IN).value())`
  const look = async (y, ...items) => {
    const world = worldOf([
      { id: 'line', use: 'tcrt5000', fixed: true, place: { at: [0, y, 0], turn: FLAT } },
      ...items,
    ])
    const { printed } = await run(circuitWith([sensor]), program, { world })
    return printed[0].split(' ').map(Number)
  }
  const mat = (at, more) => free('mat+1', shapeUse('mat'), at, more)

  it('tells the line of a mat from the paper beside it', async () => {
    // the cross has its lines through the middle; the eye is at z = 12
    const [onLine, isDark] = await look(5, mat([0, 0, 0], { picture: 'cross' }))
    const [beside, isStillDark] = await look(5, mat([60, 0, 60], { picture: 'cross' }))
    expect(onLine).toBeGreaterThan(55000)
    expect(beside).toBeLessThan(12000)
    expect([isDark, isStillDark]).toEqual([1, 0])
  })

  it('sees nothing any more from high above', async () => {
    expect((await look(40, mat([0, 0, 0], { picture: 'plain' })))[1]).toBe(1)
  })
})

describe('a light sensor', () => {
  const sensor = {
    id: 'ldr',
    is: 'light-sensor',
    module: 'photoresistor',
    pins: { ...power, 'V+': volts(3.3), S: gpio(4) },
  }
  const measure = async (items, more) => {
    const world = worldOf([free('ldr', 'photoresistor', [0, 0, 0]), ...items], more)
    const program = 'from machine import ADC, Pin\nprint(ADC(Pin(4)).read_u16())'
    const { printed, states } = await run(circuitWith([sensor]), program, { world })
    return { value: Number(printed[0]), lux: states.ldr.reading }
  }

  it('reads less the lighter it is: in a dark room, and beside a lamp', async () => {
    const [bright, dark] = [await measure([], { light: 100 }), await measure([], { light: 0 })]
    expect(bright).toMatchObject({ lux: 600 })
    expect(dark).toMatchObject({ lux: 0 })
    expect(dark.value).toBeGreaterThan(64000)
    expect(bright.value).toBeLessThan(6000)
    const lit = await measure([free('bulb+1', shapeUse('bulb'), [60, 0, 0], { brightness: 100 })], { light: 0 })
    expect(lit.lux).toBeGreaterThan(1000)
  })

  it('is in the shadow of what stands before the lamp', async () => {
    const lamp = free('bulb+1', shapeUse('bulb'), [150, 0, 0], { brightness: 100 })
    const open = await measure([lamp], { light: 0 })
    const shaded = await measure([lamp, free('block+1', shapeUse('block', [20, 60, 60]), [70, 0, 0])], { light: 0 })
    expect(open.lux).toBeGreaterThan(100)
    expect(shaded.lux).toBe(0)
  })
})

describe('a push button', () => {
  it('is pressed by what falls on it', async () => {
    const button = { id: 'key', is: 'switch', module: 'push-button', pins: { A: gpio(4), B: volts(0) } }
    const world = worldOf([
      free('key', 'push-button', [0, 0, 0]),
      free('block+1', shapeUse('block'), [0, 60, 0], { material: 'steel' }),
    ])
    const program = `from machine import Pin
import time
p = Pin(4, Pin.IN, Pin.PULL_UP)
print(p.value())
time.sleep(1)
print(p.value())`
    const { printed, states } = await run(circuitWith([button]), program, { world })
    expect(printed).toEqual(['1', '0'])
    expect(states.key).toEqual({ pressed: true })
  })
})

describe('magnets', () => {
  it('a reed switch closes near a magnet, not near steel', async () => {
    const reed = {
      id: 'reed',
      is: 'magnet-switch',
      module: 'reed-switch',
      settings: { strength: 0.1 },
      pins: { A: gpio(4), B: volts(0) },
    }
    const program = 'from machine import Pin\nprint(Pin(4, Pin.IN, Pin.PULL_UP).value())'
    const near = async (material, x) => {
      const world = worldOf([
        free('reed', 'reed-switch', [0, 0, 0], { fixed: true }),
        free('block+1', shapeUse('block', [10, 10, 10]), [x, 0, -4], { material, fixed: true }),
      ])
      return (await run(circuitWith([reed]), program, { world })).printed[0]
    }
    expect(await near('magnet', 15)).toBe('0')
    expect(await near('magnet', 60)).toBe('1')
    expect(await near('steel', 15)).toBe('1')
  })
})

describe('a motion sensor', () => {
  it('sees what falls before it, and forgets it after three seconds', async () => {
    const sensor = { id: 'pir', is: 'motion-sensor', module: 'pir-motion-sensor', pins: { ...power, OUT: gpio(4) } }
    const world = worldOf([
      free('pir', 'pir-motion-sensor', [0, 0, 0], { fixed: true }),
      free('sphere+1', shapeUse('sphere'), [0, 200, 300], { material: 'foam' }),
    ])
    const program = `from machine import Pin
import time
p = Pin(4, Pin.IN)
time.sleep_ms(200)
print(p.value())
time.sleep(20)
print(p.value())`
    const { printed } = await run(circuitWith([sensor]), program, { world })
    expect(printed).toEqual(['1', '0'])
  })
})

describe('a colour sensor, with the driver of its blocks', () => {
  const sensor = { id: 'eye', is: 'colour-sensor', module: 'tcs34725', pins: { ...power, ...bus, LED: null } }
  const program = `from makerblocks import *
import tcs34725
s = tcs34725.TCS34725(i2c(1))
print(s.name(), s.value("red"), s.value("green"), s.value("blue"), s.value("brightness"))`
  const files = { 'lib/tcs34725.py': read('packs/drv-tcs34725/tcs34725.py') }
  const see = async (items, more) => {
    const world = worldOf([free('eye', 'tcs34725', [0, 0, 0]), ...items], more)
    const { printed, end } = await run(circuitWith([sensor]), program, { world, files })
    expect(end.error).toBe(null)
    return printed[0].split(' ')
  }

  it.each([
    ['red', '#e0443a'],
    ['orange', '#f08a24'],
    ['yellow', '#f6d32d'],
    ['green', '#2fa84f'],
    ['blue', '#2a6fdb'],
    ['purple', '#8a63d2'],
    ['white', '#ffffff'],
    ['black', '#16181d'],
  ])('names %s', async (name, color) => {
    const [seen] = await see([free('block+1', shapeUse('block', [40, 40, 10]), [0, 0, 17], { color })])
    expect(seen).toBe(name)
  })

  it('sees the colour of a lamp on white when its own light is far', async () => {
    const lamp = free('bulb+1', shapeUse('bulb'), [40, 0, 30], { color: '#2a6fdb', brightness: 100 })
    const wall = free('wall+1', shapeUse('wall'), [0, 0, 85], { color: '#ffffff' })
    expect((await see([lamp, wall], { light: 0 }))[0]).toBe('blue')
    expect((await see([wall], { light: 0 }))[0]).not.toBe('blue')
  })
})
