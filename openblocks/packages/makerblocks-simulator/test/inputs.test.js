import fs from 'node:fs'
import { describe, expect, test } from 'vitest'
import { circuitOf, GND, io, run, V3, V5 } from './helpers'

const start = 'import time\nfrom machine import Pin, ADC, I2C, SoftI2C, PWM, SPI, UART\nfrom makerblocks import *\n'
const go = (parts, wires, program, options = {}) => run(circuitOf(parts, wires), start + program, options)
const plug = (id, plus = V3, vcc = 'VCC') => [`${id}:${vcc} ${plus}`, `${id}:GND ${GND}`]
const wait = 'print("set")\ntime.sleep_ms(300)\n'

/**
 * Runs a program; after each line that begins with `set` it makes the next of the changes.
 * @param {object} parts - as `circuitOf`
 * @param {string[]} wires - as `circuitOf`
 * @param {string} program - it waits after `set`
 * @param {object[]} changes - each part -> its change
 * @param {object} [more] - further options of `run`
 * @returns {Promise<object>} as `run`
 */
const goWith = (parts, wires, program, changes, more = {}) => {
  let made = 0
  return go(parts, wires, program, {
    speed: 2,
    ...more,
    act: (send, { is }, result) => {
      if (is !== 'print') return
      for (const lines = result.text.split('set\n').length - 1; made < lines; made++)
        for (const [device, change] of Object.entries(changes[made] ?? {})) send({ do: 'set', device, change })
    },
  })
}

describe('what a hand moves', () => {
  test('a joystick gives two voltages and joins SW to ground', async () => {
    const program = `
x, y, sw = ADC(Pin(1)), ADC(Pin(2)), Pin(4, Pin.IN, Pin.PULL_UP)
def say():
    print(round(x.read_u16() / 65535, 1), round(y.read_u16() / 65535, 1), sw.value())
say()
${wait}say()`
    const wires = [...plug('j'), `j:VRX ${io(1)}`, `j:VRY ${io(2)}`, `j:SW ${io(4)}`]
    const { printed, end } = await goWith({ j: 'joystick-module' }, wires, program, [
      { j: { x: 1, y: 0.2, pressed: true } },
    ])
    expect(end.error).toBe(null)
    expect(printed[0]).toBe('0.5 0.5 1')
    expect(printed[2]).toBe('1.0 0.2 0')
  })

  test('an encoder says which way it turns, to a program that is interrupted and to one that looks', async () => {
    const wires = [...plug('e'), `e:CLK ${io(1)}`, `e:DT ${io(2)}`, `e:SW ${io(4)}`]
    const program = `
clk, dt = Pin(1, Pin.IN), Pin(2, Pin.IN)
turns = 0
def turned(pin):
    global turns
    turns += 1 if dt.value() else -1
clk.irq(turned, Pin.IRQ_FALLING)
${wait}print(turns)
${wait}print(turns)
clk.irq(None)
seen = []
print("set")
for _ in range(300):
    now = (clk.value(), dt.value())
    if not seen or seen[-1] != now:
        seen.append(now)
    time.sleep_ms(1)
print(seen)`
    const { printed, end } = await goWith({ e: 'ky-040' }, wires, program, [
      { e: { steps: 5 } },
      { e: { steps: -2 } },
      { e: { steps: -1 } },
    ])
    expect(end.error).toBe(null)
    expect(printed.filter((line) => line !== 'set')).toEqual(['5', '-2', '[(1, 1), (0, 1), (0, 0), (1, 0), (1, 1)]'])
  })

  test('a keypad that a program scans', async () => {
    const pins = [1, 2, 4, 5, 6, 7, 15, 16]
    const names = ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4']
    const program = `
rows = [Pin(n, Pin.OUT, value=1) for n in (1, 2, 4, 5)]
columns = [Pin(n, Pin.IN, Pin.PULL_UP) for n in (6, 7, 15, 16)]
def scan():
    held = ""
    for r, row in enumerate(rows):
        row.value(0)
        for c, column in enumerate(columns):
            if not column.value():
                held += "123A456B789C*0#D"[r * 4 + c]
        row.value(1)
    print("held", held)
scan()
${wait}scan()
${wait}scan()`
    const wires = names.map((name, i) => `k:${name} ${io(pins[i])}`)
    const { printed, end } = await goWith({ k: 'matrix-keypad' }, wires, program, [
      { k: { keys: { '#': true } } },
      { k: { keys: { 5: true, D: true } } },
    ])
    expect(end.error).toBe(null)
    expect(printed.filter((line) => line !== 'set')).toEqual(['held ', 'held #', 'held 5D'])
  })

  test('a touch pad', async () => {
    const program = `p = Pin(1, Pin.IN)\nprint(p.value())\n${wait}print(p.value())`
    const { printed } = await goWith({ t: 'ttp223-touch' }, [...plug('t'), `t:IO ${io(1)}`], program, [
      { t: { pressed: true } },
    ])
    expect(printed).toEqual(['0', 'set', '1'])
  })
})

describe('parts that carry other parts on', () => {
  const bus = (id) => [`${id}:SCL ${io(9)}`, `${id}:SDA ${io(8)}`]

  test('a plain block takes everything and answers 0, but leaves other parts their address', async () => {
    const parts = { x: 'plain-block', e: 'pcf8574-module' }
    const wires = [...plug('x'), ...bus('x'), ...plug('e'), ...bus('e'), `x:S1 ${io(4)}`, `x:S2 ${io(5)}`]
    const program = `
b, a, o = i2c(1), Pin(4, Pin.IN), Pin(5, Pin.OUT)
print([hex(n) for n in b.scan()])
b.writeto_mem(0x29, 0x80, b'x')
print(b.readfrom_mem(0x29, 0x12, 3), b.readfrom(0x20, 1), a.value())
o.on()
print(o.value())`
    const { printed, end, states, floating } = await goWith(parts, wires, program, [])
    expect(end.error).toBe(null)
    expect(printed).toEqual(["['0x20']", "b'\\x00\\x00\\x00' b'\\xff' 0", '1'])
    expect(states.x).toEqual({ asked: true, why: 'plain' })
    expect(floating).toEqual([])
  })

  test('a plain block without power does not answer', async () => {
    const { end, states } = await goWith({ x: 'plain-block' }, bus('x'), 'i2c(1).readfrom(0x29, 1)', [])
    expect(end.error).toContain('ENODEV')
    expect(states.x.why).toBe('power')
  })

  test('a port expander lights an LED and reads a button', async () => {
    const parts = { x: 'pcf8574-module', r: ['resistor', { ohms: 330 }], l: 'led', b: 'push-button' }
    const wires = [
      ...plug('x'),
      ...bus('x'),
      `x:INT ${io(4)}`,
      `r:A ${V3}`,
      'r:B l:A',
      'l:K x:P3',
      'b:A x:P5',
      `b:B ${GND}`,
    ]
    const program = `
b, attention = i2c(1), Pin(4, Pin.IN)
print([hex(a) for a in b.scan()])
b.writeto(0x20, bytes([0b11110111]))
print(hex(b.readfrom(0x20, 1)[0]), attention.value())
${wait}print(attention.value(), hex(b.readfrom(0x20, 1)[0]), attention.value())`
    const { printed, end, states } = await goWith(parts, wires, program, [{ b: { pressed: true } }])
    expect(end.error).toBe(null)
    expect(printed).toEqual(["['0x20']", '0xf7 1', 'set', '0 0xd7 1'])
    expect(states.l.milliamps).toBeGreaterThan(2)
    expect(states.x.high).toBe('P0 P1 P2 P4 P6 P7')
  })

  test('two sensors of one address behind a bus switch', async () => {
    const parts = { m: 'tca9548a', one: 'sht3x', two: 'sht3x' }
    const wires = [
      ...plug('m', V3, 'VIN'),
      ...bus('m'),
      ...plug('one', V3, 'VIN'),
      ...plug('two', V3, 'VIN'),
      'one:SCL m:SC0',
      'one:SDA m:SD0',
      'two:SCL m:SC6',
      'two:SDA m:SD6',
    ]
    const program = `
b = i2c(1)
def measure():
    b.writeto(0x44, bytes([0x24, 0]))
    time.sleep_ms(20)
    d = b.readfrom(0x44, 6)
    return round(-45 + 175 * (d[0] << 8 | d[1]) / 65535)
${wait}print([hex(a) for a in b.scan()])
for channel in (0, 6):
    b.writeto(0x70, bytes([1 << channel]))
    print([hex(a) for a in b.scan()], measure())`
    const { printed, end, states } = await goWith(parts, wires, program, [
      { one: { readings: { temperature: 10 } }, two: { readings: { temperature: 30 } } },
    ])
    expect(end.error).toBe(null)
    expect(printed.slice(1)).toEqual(["['0x70']", "['0x44', '0x70'] 10", "['0x44', '0x70'] 30"])
    expect(states.m.joined).toBe('6')
  })

  test('a level shifter carries a level both ways, and a bus', async () => {
    const parts = { s: 'level-shifter', d: 'ds3231' }
    const wires = [
      `s:LV ${V3}`,
      `s:HV ${V5}`,
      `s:GND ${GND}`,
      `s:LV1 ${io(9)}`,
      `s:LV2 ${io(8)}`,
      's:HV1 d:SCL',
      's:HV2 d:SDA',
      ...plug('d', V5),
      `s:LV3 ${io(4)}`,
      `s:HV3 ${io(5)}`,
    ]
    const program = `
print([hex(a) for a in i2c(1).scan()])
a, b = Pin(4, Pin.OUT), Pin(5, Pin.IN)
for v in (0, 1): a.value(v); print(b.value())
a, b = Pin(4, Pin.IN), Pin(5, Pin.OUT)
for v in (0, 1): b.value(v); print(a.value())`
    const { printed, end } = await go(parts, wires, program)
    expect(end.error).toBe(null)
    expect(printed).toEqual(["['0x57', '0x68']", '0', '1', '0', '1'])
  })
})

describe('infrared', () => {
  const receive = `
from machine import time_pulse_us
s = Pin(4, Pin.IN)
def frame():
    if time_pulse_us(s, 0, 2000000) < 8000:
        return None
    space = time_pulse_us(s, 1, 10000)
    if space < 3000:
        return "again"
    bits = 0
    for i in range(32):
        if time_pulse_us(s, 1, 5000) > 1000:
            bits |= 1 << i
    return hex(bits)
`
  // these measure pulses by the real clock: a busy computer may need a second try
  test('a button of the remote control, held and let go', { retry: 2 }, async () => {
    const program = `${receive}
print("set")
print(frame())
time_pulse_us(s, 0, 200000)
print(frame())`
    const { printed, end } = await goWith({ r: 'ir-receiver' }, [...plug('r'), `r:S ${io(4)}`], program, [
      { r: { button: 0x45 } },
    ])
    expect(end.error).toBe(null)
    expect(printed).toEqual(['set', '0xba45ff00', 'again'])
  })

  test('an interrupt at each change has the time of the change, also at the speed 1', { retry: 2 }, async () => {
    const program = `
s, times = Pin(4, Pin.IN), []
s.irq(lambda p: times.append(time.ticks_us()), Pin.IRQ_FALLING | Pin.IRQ_RISING)
print("set")
time.sleep_ms(95)
s.irq(None)
gaps = [b - a for a, b in zip(times, times[1:])]
print(len(gaps), gaps[:2], max(abs(g - round(g / 562.5) * 562.5) for g in gaps) < 60)`
    const { printed, end } = await goWith(
      { r: 'ir-receiver' },
      [...plug('r'), `r:S ${io(4)}`],
      program,
      [{ r: { button: 0x16 } }],
      { speed: 1 },
    )
    expect(end.error).toBe(null)
    expect(printed[1]).toMatch(/^67 \[90\d\d, 45\d\d\] True$/)
  })

  test('an infrared LED at 38 kHz reaches the receiver, one at 1 kHz does not', async () => {
    const program = `
s, p = Pin(4, Pin.IN), PWM(Pin(5), freq=38000, duty_u16=0)
print(s.value())
p.duty_u16(22000); time.sleep_ms(1); print(s.value())
p.duty_u16(0); time.sleep_ms(1); print(s.value())
p.freq(1000); p.duty_u16(22000); time.sleep_ms(1); print(s.value())`
    const { printed, end } = await go(
      { r: 'ir-receiver', t: 'ir-transmitter', o: ['resistor', { ohms: 100 }] },
      [...plug('r'), `r:S ${io(4)}`, `o:A ${io(5)}`, 'o:B t:S', `t:GND ${GND}`],
      program,
    )
    expect(end.error).toBe(null)
    expect(printed).toEqual(['1', '0', '1', '1'])
  })
})

describe('serial lines', () => {
  const wires = [...plug('h', V5), `h:TXD ${io(5)}`, `h:RXD ${io(4)}`]

  test('a phone behind an HC-05', async () => {
    const program = `
u = UART(1, baudrate=9600, tx=Pin(4), rx=Pin(5))
u.write("hello\\n")
print(u.any(), u.read())
${wait}print(u.any(), u.readline(), u.read(2), u.read())`
    const { printed, end, states } = await goWith({ h: 'hc-05-bluetooth' }, wires, program, [
      { h: { say: 'on\nled 1' } },
    ])
    expect(end.error).toBe(null)
    expect(printed).toEqual(['0 None', 'set', "8 b'on\\n' b'le' b'd 1'"])
    expect(states.h).toMatchObject({ heard: 'hello\n', why: null })
  })

  test('the wrong speed gives other letters', async () => {
    const program = 'UART(1, baudrate=115200, tx=Pin(4), rx=Pin(5)).write("hello")'
    const { states } = await go({ h: 'hc-05-bluetooth' }, wires, program)
    expect(states.h.why).toBe('baud')
    expect(states.h.heard).not.toContain('hello')
  })

  test('a pin of the board wired to another one', async () => {
    const program = `
u = UART(1, baudrate=115200, tx=Pin(4), rx=Pin(5))
u.write(b"\\x01\\x02")
print(u.read())`
    const { printed } = await go({}, [`${io(4)} ${io(5)}`], program)
    expect(printed).toEqual(["b'\\x01\\x02'"])
  })
})

describe('a stepper motor', () => {
  const wires = [...plug('m', V5), ...[1, 2, 3, 4].map((n) => `m:IN${n} ${io([4, 5, 6, 7][n - 1])}`)]
  const program = (ms, count) => `
pins = [Pin(n, Pin.OUT) for n in (4, 5, 6, 7)]
half = (1, 3, 2, 6, 4, 12, 8, 9)
for i in range(${count}):
    for n, pin in enumerate(pins):
        pin.value(half[i % 8] >> n & 1)
    time.sleep_us(${ms * 1000})`

  test('turns half a step at a time', async () => {
    const { states, end } = await go({ m: '28byj-48' }, wires, program(1, 1025))
    expect(end.error).toBe(null)
    expect(states.m.to).toBeCloseTo(180, 0)
    expect(states.m).toMatchObject({ held: true, why: null, colours: [[255, 60, 40], ...Array(3).fill([0, 0, 0])] })
  })

  test('takes what is on its shaft with it, further than a whole turn', async () => {
    const world = {
      assembly: {
        version: 1,
        items: [
          { id: 'base+1', use: 'base.160x6x160', place: { at: [0, 0, 0], turn: [0, 0, 0, 1] } },
          { id: 'm', use: '28byj-48', place: { to: 'base+1', spot: 'top10.10', by: 'bottom', roll: 0 } },
          { id: 'beam-9+1', use: 'beam-9', place: { to: 'm', spot: 'spindle', by: 'bottom.1', roll: 0 } },
        ],
      },
      modules: {},
    }
    const { world: seen, states } = await go({ m: '28byj-48' }, wires, program(2, 4608), { world, speed: 10 })
    expect(states.m.to).toBeCloseTo(90 + 405, -1)
    expect(seen.turnings.m.angle).toBeCloseTo(states.m.to, -1)
  })

  test('stays behind when it is driven too fast', async () => {
    const { states } = await go({ m: '28byj-48' }, wires, program(0.2, 1025))
    expect(states.m.to).toBeLessThan(120)
    expect(states.m.why).toBe('fast')
  })
})

describe('a microSD card', () => {
  const driver = new URL('../../makerblocks-boards/test/fixtures/sdcard/sdcard.py', import.meta.url)
  const wires = [...plug('c', V5), `c:SCK ${io(12)}`, `c:MOSI ${io(11)}`, `c:MISO ${io(13)}`, `c:CS ${io(10)}`]

  test('with the driver of micropython-lib', async () => {
    const program = `
import sdcard
c = sdcard.SDCard(SPI(2, sck=Pin(12), mosi=Pin(11), miso=Pin(13)), Pin(10, Pin.OUT))
print(c.ioctl(4, 0))
a, b = bytearray(1024), bytearray(512)
c.readblocks(0, b)
print(b[510:512], bytes(b[54:59]))
c.writeblocks(700, bytes(range(256)) * 4)
c.writeblocks(702, b"x" * 512)
c.readblocks(701, a)
print(a[:512] == bytes(range(256)) * 2, a[512:] == b"x" * 512)`
    const files = { 'sdcard.py': fs.readFileSync(driver, 'utf8') }
    const { printed, end, states } = await go({ c: 'sdcard' }, wires, program, { files })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['65536', "bytearray(b'U\\xaa') b'FAT16'", 'True True'])
    expect(states.c.blocks).toBe(3)
  })
})
