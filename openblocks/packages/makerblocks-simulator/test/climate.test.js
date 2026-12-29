import fs from 'node:fs'
import { compatModules } from '@makerblocks/boards'
import { describe, expect, test } from 'vitest'
import { circuitOf, GND, io, run, V3, V5 } from './helpers'

const read = (path) => fs.readFileSync(new URL(`../../makerblocks-boards/${path}`, import.meta.url), 'utf8')
const compat = Object.fromEntries(
  ['makerblocks_time', 'makerblocks_parts', 'busio', 'digitalio'].map((name) => [
    `lib/${name}.py`,
    compatModules('plain')[name],
  ]),
)
const files = {
  ...compat,
  'lib/adafruit_bus_device/__init__.py': '',
  'lib/adafruit_bus_device/i2c_device.py': read('test/fixtures/vl53l0x/i2c_device.py'),
}
const plug = (id, plus = V3, vcc = 'VCC') => [`${id}:${vcc} ${plus}`, `${id}:GND ${GND}`]
const bus = (id) => [`${id}:SCL ${io(9)}`, `${id}:SDA ${io(8)}`]
const start = 'import time\nfrom machine import Pin, ADC, I2C\nfrom makerblocks import *\n'
const go = (parts, wires, program, options = {}) => run(circuitOf(parts, wires), start + program, options)

/**
 * Runs a program until it prints `set`, then says what there is around the sensors.
 * @param {object} parts - as `circuitOf`
 * @param {string[]} wires - as `circuitOf`
 * @param {string} program - it waits after `set`
 * @param {object} changes - part -> its change
 * @param {object} [more] - further options of `run`
 * @returns {Promise<object>} as `run`
 */
const goWith = (parts, wires, program, changes, more = {}) => {
  let isSet = false
  return go(parts, wires, program, {
    speed: 20,
    ...more,
    act: (send, { is }, result) => {
      if (is !== 'print' || isSet || !result.text.startsWith('set')) return
      isSet = true
      for (const [device, change] of Object.entries(changes)) send({ do: 'set', device, change })
    },
  })
}
const wait = 'print("set")\ntime.sleep_ms(1500)\n'

describe('sensors on I2C, with the drivers of their blocks', () => {
  test('a BME280', async () => {
    const program = `
import makerblocks_parts, adafruit_bme280.basic
b = adafruit_bme280.basic.Adafruit_BME280_I2C(makerblocks_parts.i2c(i2c(1)), makerblocks_parts.address(i2c(1), (0x77, 0x76), "BME280"))
def say():
    print("%.1f %.1f %.1f" % (b.temperature, b.relative_humidity, b.pressure))
${wait}say()`
    const driver = {
      ...files,
      'lib/adafruit_bme280/__init__.py': '',
      'lib/adafruit_bme280/basic.py': read('test/fixtures/bme280/basic.py'),
      'lib/adafruit_bme280/protocol.py': read('test/fixtures/bme280/protocol.py'),
    }
    const parts = { s: 'bme280' }
    const wires = [...plug('s'), ...bus('s')]
    for (const [temperature, humidity, pressure] of [
      [22, 45, 1013],
      [-20, 5, 350],
      [80, 98, 1080],
    ]) {
      const changes = { s: { readings: { temperature, humidity, pressure } } }
      const { printed, end } = await goWith(parts, wires, program, changes, { files: driver })
      expect(end.error).toBe(null)
      const values = printed[1].split(' ').map(Number)
      expect(values[0]).toBeCloseTo(temperature, 0)
      expect(Math.abs(values[1] - humidity)).toBeLessThan(0.3)
      expect(Math.abs(values[2] - pressure)).toBeLessThan(0.3)
    }
  })

  test('a BMP280 and an AHT20 on one board answer at two addresses', async () => {
    const program = `
from envsensor import EnvSensor
s = EnvSensor(i2c(1))
${wait}print(s.devices())
print(s.bmp_temperature(), s.aht_temperature(), s.aht_humidity(), s.bmp_pressure())`
    const changes = { s: { readings: { temperature: 31, humidity: 62, pressure: 990 } } }
    const more = { files: { 'lib/envsensor.py': read('packs/c3-header-bmp280-aht20/envsensor.py') } }
    const { printed, end } = await goWith({ s: 'bmp280-aht20' }, [...plug('s'), ...bus('s')], program, changes, more)
    expect(end.error).toBe(null)
    expect(printed[1]).toBe("['0x38', '0x76']")
    const [bmp, aht, wet, pressure] = printed[2].split(' ').map(Number)
    expect(bmp).toBeCloseTo(31, 1)
    expect(aht).toBeCloseTo(31, 1)
    expect(wet).toBeCloseTo(62, 0)
    expect(pressure).toBeCloseTo(990, 0)
  })

  test('an SHT3x, also its heater and its periodic mode', async () => {
    const program = `
import makerblocks_parts, adafruit_sht31d
s = adafruit_sht31d.SHT31D(makerblocks_parts.i2c(i2c(1)), makerblocks_parts.address(i2c(1), (0x44, 0x45), "SHT3x"))
${wait}print("%.1f %.1f" % (s.temperature, s.relative_humidity))
s.heater = True
print(s.heater)
s.heater = False
print(s.heater)
s.mode = adafruit_sht31d.MODE_PERIODIC
time.sleep(1)
print("%.1f" % s.temperature)`
    const changes = { s: { readings: { temperature: -7, humidity: 88 } } }
    const more = { files: { ...files, 'lib/adafruit_sht31d.py': read('test/fixtures/sht31d/adafruit_sht31d.py') } }
    const wires = [...plug('s', V3, 'VIN'), ...bus('s')]
    const { printed, end } = await goWith({ s: 'sht3x' }, wires, program, changes, more)
    expect(end.error).toBe(null)
    expect(printed.slice(1)).toEqual(['-7.0 88.0', 'True', 'False', '-7.0'])
  })

  test('without a supply nothing answers, and with SCL and SDA the wrong way round neither', async () => {
    const scan = 'print(I2C(1, scl=Pin(9), sda=Pin(8)).scan())'
    const { printed, states } = await go({ s: 'bme280' }, bus('s'), scan)
    expect(printed).toEqual(['[]'])
    expect(states.s.why).toBe('power')
    const swapped = [...plug('s'), `s:SCL ${io(8)}`, `s:SDA ${io(9)}`]
    expect((await go({ s: 'bme280' }, swapped, scan)).printed).toEqual(['[]'])
  })
})

describe('clocks', () => {
  test.each([
    ['ds1307', V5, 0x50],
    ['ds3231', V3, 0x57],
  ])('a %s is set and goes on; its memory chip keeps bytes', async (part, plus, memory) => {
    const program = `
i = I2C(1, scl=Pin(9), sda=Pin(8))
print(i.scan() == [${memory}, 0x68])
i.writeto_mem(0x68, 0, bytes((0x50, 0x59, 0x23, 0x04, 0x31, 0x12, 0x27)))
time.sleep(15)
print(i.readfrom_mem(0x68, 0, 7).hex())
i.writeto(${memory}, b"\\x01\\x1e" + b"abcd")
print(i.readfrom_mem(${memory}, 0x0100, 2, addrsize=16), i.readfrom_mem(${memory}, 0x011e, 2, addrsize=16))`
    const { printed, end, states } = await go({ c: part }, [...plug('c', plus), ...bus('c')], program)
    expect(end.error).toBe(null)
    expect(printed[0]).toBe('True')
    expect(printed[1]).toBe('05000007010128')
    // beyond the end of its page it goes on at the start of it
    expect(printed[2]).toBe("b'cd' b'ab'")
    expect(states.c.time).toBe('2028-01-01 00:00:05')
  })

  test('a DS3231 also tells how warm it is', async () => {
    const program = `
i = I2C(1, scl=Pin(9), sda=Pin(8))
${wait}high, low = i.readfrom_mem(0x68, 0x11, 2)
print((high - 256 if high > 127 else high) + (low >> 6) / 4)`
    const changes = { c: { readings: { temperature: -3.25 } } }
    const { printed } = await goWith({ c: 'ds3231' }, [...plug('c'), ...bus('c')], program, changes)
    expect(printed[1]).toBe('-3.25')
  })
})

describe('sensors on one wire', () => {
  test('a DHT22 and a DHT11', async () => {
    const program = `
import dht
new, old = dht.DHT22(Pin(4)), dht.DHT11(Pin(5))
${wait}for d in (new, old):
    d.measure()
    print("%.1f %.1f" % (d.temperature(), d.humidity()))
try:
    dht.DHT22(Pin(6)).measure()
except OSError as e:
    print(e.errno)`
    const parts = { n: 'dht', o: ['dht', { model: 'DHT11' }] }
    const wires = [...plug('n'), ...plug('o'), `n:DATA ${io(4)}`, `o:DATA ${io(5)}`]
    const changes = {
      n: { readings: { temperature: -12, humidity: 71 } },
      o: { readings: { temperature: -12, humidity: 71 } },
    }
    const { printed, end } = await goWith(parts, wires, program, changes)
    expect(end.error).toBe(null)
    // the blue one knows no frost
    expect(printed.slice(1)).toEqual(['-12.0 71.0', '0.0 71.0', '110'])
  })

  test('several DS18B20 share a wire; one asked too early says 85 °C', async () => {
    const program = `
import onewire, ds18x20
from ds18b20 import ds_count, ds_temperature
${wait}print(ds_count(4))
bus = ds18x20.DS18X20(onewire.OneWire(Pin(4)))
roms = bus.scan()
print(all(rom[0] == 0x28 and bus.ow.crc8(rom) == 0 for rom in roms))
bus.convert_temp()
print(bus.ow.readbit(), bus.read_temp(roms[0]))
time.sleep_ms(750)
print(sorted(bus.read_temp(rom) for rom in roms))
print(sorted(ds_temperature(4, i) for i in range(3)))
print(onewire.OneWire(Pin(5)).scan())`
    const parts = { a: 'ds18b20', b: 'ds18b20', c: 'ds18b20' }
    const wires = ['a', 'b', 'c'].flatMap((id) => [...plug(id), `${id}:DQ ${io(4)}`])
    const changes = {
      a: { readings: { temperature: 20.5 } },
      b: { readings: { temperature: -10 } },
      c: { readings: { temperature: 100 } },
    }
    const more = { files: { 'lib/ds18b20.py': read('packs/c3-header-ds18b20/ds18b20.py') } }
    const { printed, end } = await goWith(parts, wires, program, changes, more)
    expect(end.error).toBe(null)
    expect(printed.slice(1)).toEqual(['3', 'True', '0 85.0', '[-10.0, 20.5, 100.0]', '[-10.0, 20.5, 100.0]', '[]'])
  })
})

describe('sensors with a voltage', () => {
  const look = `
a, d = ADC(Pin(4)), Pin(5, Pin.IN)
def say():
    print("%.2f" % (a.read_uv() / 1000000), d.value())
say()
${wait}`
  const wires = (out = 'AO') => [...plug('s'), `s:${out} ${io(4)}`]

  test.each([
    ['soil-moisture-sensor', 'moisture', 90, [2.61, 1], [1.22, 0]],
    ['raindrop-sensor', 'rain', 80, [3.3, 1], [1.19, 0]],
    ['flame-sensor', 'flame', 90, [3.3, 0], [0.48, 1]],
  ])('a %s, and its light at the level of its screw', async (part, quantity, amount, before, after) => {
    const program = `${look.replace('print("set")', '')}`.replace('say()\n', 'print("set")\nfirst = say\nsay()\n')
    const changes = { s: { readings: { [quantity]: amount } } }
    const { printed, states } = await goWith({ s: part }, [...wires(), `s:DO ${io(5)}`], `${program}say()`, changes)
    const read = (line) => line.split(' ').map(Number)
    expect(read(printed[1])[0]).toBeCloseTo(before[0], 1)
    expect(read(printed[1])[1]).toBe(before[1])
    expect(read(printed[2])[0]).toBeCloseTo(after[0], 1)
    expect(read(printed[2])[1]).toBe(after[1])
    expect(states.s.brightness).toBe(1)
  })

  test('the screw moves the level', async () => {
    const program = `d = Pin(5, Pin.IN)\n${wait}print(d.value())`
    const at = async (position) => {
      const changes = { s: { readings: { moisture: 50 }, position } }
      const all = [...wires(), `s:DO ${io(5)}`]
      return (await goWith({ s: 'soil-moisture-sensor' }, all, program, changes)).printed[1]
    }
    expect(await at(0.8)).toBe('0')
    expect(await at(0.3)).toBe('1')
  })

  test('a gas sensor needs 5 V for its heater, and says so', async () => {
    const program = `a = ADC(Pin(4))\n${wait}print("%.1f" % (a.read_uv() / 1000000))`
    const changes = { s: { readings: { gas: 100 } } }
    const cold = await goWith({ s: 'mq-gas-sensor' }, wires(), program, changes)
    expect(cold.printed[1]).toBe('0.0')
    expect(cold.states.s.why).toBe('volts')
    const divided = [...plug('s', V5), 's:AO a:A', `a:B ${io(4)}`, `a:B b:A`, `b:B ${GND}`]
    const parts = {
      s: 'mq-gas-sensor',
      a: ['resistor', { resistance: 10000 }],
      b: ['resistor', { resistance: 20000 }],
    }
    const warm = await goWith(parts, divided, program, changes)
    expect(warm.states.s.why).toBe(null)
    expect(Number(warm.printed[1])).toBeCloseTo((4.6 * 20) / 31, 1)
  })

  test('an LM35 gives 10 mV for each degree, a capacitive soil sensor falls, water rises', async () => {
    const volts = async (part, out, plus, changes, vcc) => {
      const all = [...plug('s', plus, vcc), `s:${out} ${io(4)}`]
      const program = `a = ADC(Pin(4))\n${wait}print("%.2f" % (a.read_uv() / 1000000))`
      return Number((await goWith({ s: part }, all, program, { s: { readings: changes } })).printed[1])
    }
    expect(await volts('lm35-tmp36', 'VOUT', V5, { temperature: 35 }, 'VS')).toBeCloseTo(0.35, 1)
    expect(await volts('capacitive-soil-moisture-sensor', 'AOUT', V3, { moisture: 100 })).toBeCloseTo(1.3, 1)
    expect(await volts('water-level-sensor', 'S', V3, { water: 0 })).toBeCloseTo(0, 1)
    expect(await volts('water-level-sensor', 'S', V3, { water: 40 })).toBeCloseTo(2.07, 1)
  })

  test('an ACS712 tells the current through its terminals, and which way it goes', async () => {
    const through = (one, other) => [
      ...plug('s', V5),
      `${V5} s:${one}`,
      `s:${other} r:A`,
      `r:B ${GND}`,
      's:OUT a:A',
      `a:B ${io(4)}`,
      'a:B b:A',
      `b:B ${GND}`,
    ]
    const parts = {
      s: 'acs712',
      r: ['resistor', { resistance: 5 }],
      a: ['resistor', { resistance: 10000 }],
      b: ['resistor', { resistance: 10000 }],
    }
    const program = 'print("%.2f" % (ADC(Pin(4)).read_uv() / 1000000))'
    const there = await go(parts, through('IPP', 'IPN'), program)
    expect(there.states.s.amps).toBeCloseTo(1, 1)
    expect(Number(there.printed[0])).toBeCloseTo((2.5 + 0.185) / 2, 1)
    const back = await go(parts, through('IPN', 'IPP'), program)
    expect(back.states.s.amps).toBeCloseTo(-1, 1)
  })
})
