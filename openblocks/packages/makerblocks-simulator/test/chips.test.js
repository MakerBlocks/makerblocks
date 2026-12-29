import { describe, expect, test } from 'vitest'
import { circuitOf, GND, io, run, V3, V5 } from './helpers'

const start = 'import time\nfrom machine import Pin, PWM, ADC, SPI\n'
const R = (ohms) => ['resistor', { resistance: ohms }]
const go = (parts, wires, program, options = {}) =>
  run(circuitOf(parts, wires), start + program, { speed: 20, ...options })
const supply = (id, plus = 'VCC', minus = 'GND', from = V3) => [`${id}:${plus} ${from}`, `${id}:${minus} ${GND}`]
/** Shifts a byte out, the highest bit first. */
const shiftOut = `
def out(byte, data, clock):
    for i in range(7, -1, -1):
        data.value(byte >> i & 1)
        clock.value(1)
        clock.value(0)
`

describe('chips that follow their inputs', () => {
  test('gates do what the name chosen for them says', async () => {
    const wires = [...supply('g'), `${io(4)} g:1A`, `${io(5)} g:1B`, `g:1Y ${io(6)}`]
    const table = `
a, b, y = Pin(4, Pin.OUT), Pin(5, Pin.OUT), Pin(6, Pin.IN)
def ask(x, z):
    a.value(x); b.value(z)
    return y.value()
print(ask(0, 0), ask(0, 1), ask(1, 0), ask(1, 1))`
    const answers = async (part) => (await go({ g: part }, wires, table)).printed
    expect(await answers(['quad-gate', { type: '74HC00' }])).toEqual(['1 1 1 0'])
    expect(await answers('quad-gate')).toEqual(['0 0 0 1'])
    expect(await answers(['quad-gate', { type: '74HC32' }])).toEqual(['0 1 1 1'])
    expect(await answers(['quad-gate', { type: '74HC86' }])).toEqual(['0 1 1 0'])
    expect(await answers('74hc02')).toEqual(['1 0 0 0'])
  })

  test('two NOR gates in a ring remember which input was high last', async () => {
    const wires = [...supply('g'), `${io(4)} g:1A`, `${io(5)} g:2B`, 'g:1Y g:2A', 'g:2Y g:1B', `g:1Y ${io(6)}`]
    const program = `
r, s, q = Pin(4, Pin.OUT, value=0), Pin(5, Pin.OUT, value=0), Pin(6, Pin.IN)
for pin in (s, r, s):
    pin.value(1); pin.value(0)
    print(q.value())`
    expect((await go({ g: '74hc02' }, wires, program)).printed).toEqual(['1', '0', '1'])
  })

  test('without a supply a chip gives nothing, and says so', async () => {
    const wires = [`g:GND ${GND}`, `${io(4)} g:1A`, `g:1Y l:A`, `l:K ${GND}`]
    const { states } = await go({ g: 'hex-inverter', l: 'led' }, wires, 'Pin(4, Pin.OUT, value=0)')
    expect(states.g).toEqual({ high: '', why: 'power' })
    expect(states.l.milliamps).toBe(0)
  })

  test('a 74AHCT125 makes 5 V of 3.3 V, and lets go while its enable pin is high', async () => {
    const wires = [
      ...supply('b', 'VCC', 'GND', V5),
      `b:1OE ${io(5)}`,
      `${io(4)} b:1A`,
      'b:1Y a:A',
      'a:B c:A',
      `c:B ${GND}`,
      `a:B ${io(6)}`,
    ]
    const program = `
Pin(4, Pin.OUT, value=1); e = Pin(5, Pin.OUT, value=0)
print(ADC(Pin(6)).read_uv() // 10000)
e.value(1)
print(ADC(Pin(6)).read_uv() // 10000)`
    const { printed } = await go({ b: '74ahct125', a: R(10000), c: R(10000) }, wires, program)
    expect(Number(printed[0])).toBeCloseTo(249, -1)
    expect(printed[1]).toBe('0')
  })

  test('a decoder pulls one output low', async () => {
    const wires = [...supply('d'), `d:G1 ${V3}`, `d:G2A ${GND}`, `d:G2B ${GND}`, `${io(4)} d:A`, `${io(5)} d:B`]
    const program = 'Pin(4, Pin.OUT, value=0); Pin(5, Pin.OUT, value=1)'
    const { states } = await go({ d: '74hc138' }, [...wires, `d:C ${GND}`], program)
    expect(states.d.high).toBe('Y0 Y1 Y3 Y4 Y5 Y6 Y7')
  })
})

test('a multiplexer joins the channel that is chosen, also to an analog pin', async () => {
  for (const [part, common, letter, enable] of [
    ['74hc4051', 'COM', 'A', 'E'],
    ['cd74hc4067', 'SIG', 'C', 'EN'],
  ]) {
    const wires = [
      ...supply('m'),
      `m:${enable} ${GND}`,
      `${io(4)} m:S0`,
      `${io(5)} m:S1`,
      `m:S2 ${GND}`,
      `m:${common} ${io(6)}`,
      `m:${letter}1 ${V3}`,
      `m:${letter}2 a:A`,
      `a:B b:A`,
      `a:B ${GND}`,
      `b:B ${GND}`,
    ]
    const program = `
s0, s1, adc = Pin(4, Pin.OUT), Pin(5, Pin.OUT), ADC(Pin(6))
s0.value(1); s1.value(0); print(adc.read_u16() > 60000)
s0.value(0); s1.value(1); print(adc.read_u16() < 1000)`
    const { printed, states } = await go({ m: part, a: R(1000), b: R(1000) }, wires, program)
    expect(printed).toEqual(['True', 'True'])
    expect(states.m).toEqual({ joined: `${letter}2`, common, why: null })
  }
})

describe('chips with a memory', () => {
  const register = (id) => [...supply(id), `${id}:OE ${GND}`, `${id}:SRCLR ${V3}`]
  const bus = (id) => [`${io(5)} ${id}:SRCLK`, `${io(6)} ${id}:RCLK`]

  test('a 74HC595 shows a byte at the latch, two in a row take two bytes, and SPI does the same', async () => {
    const wires = [...register('a'), ...register('b'), ...bus('a'), ...bus('b'), `${io(4)} a:SER`, 'a:QHS b:SER']
    const parts = { a: '74hc595', b: '74hc595' }
    const pins = 'data, clock, latch = Pin(4, Pin.OUT), Pin(5, Pin.OUT), Pin(6, Pin.OUT, value=0)'
    const bits = `${shiftOut}${pins}
out(0b10000001, data, clock)
out(0b00000110, data, clock)`
    const before = await go(parts, wires, bits)
    expect(before.states.a.high).toBe('')
    const { states } = await go(parts, wires, `${bits}\nlatch.value(1)`)
    expect(states.a.high).toBe('QB QC')
    expect(states.b.high).toBe('QA QH QHS')
    const spi = `${pins}
SPI(1, sck=clock, mosi=data).write(bytes((0b10000001, 0b00000110)))
latch.value(1)`
    const over = await go(parts, wires, spi)
    expect(over.states.a.high).toBe('QB QC')
    expect(over.states.b.high).toBe('QA QH QHS')
  })

  test('a 74HC595 clears its register while SRCLR is low, and lights nothing while OE is high', async () => {
    const wires = [...supply('a'), `a:OE ${io(8)}`, `a:SRCLR ${io(7)}`, ...bus('a'), `${io(4)} a:SER`]
    const program = `${shiftOut}
data, clock, latch = Pin(4, Pin.OUT), Pin(5, Pin.OUT), Pin(6, Pin.OUT, value=0)
clear, off = Pin(7, Pin.OUT, value=1), Pin(8, Pin.OUT, value=0)
out(255, data, clock)
clear.value(0)
clear.value(1)
out(1, data, clock)
latch.value(1)`
    const { states } = await go({ a: '74hc595' }, wires, program)
    expect(states.a.high).toBe('QA')
    const dark = await go({ a: '74hc595' }, wires, `${program}\noff.value(1)`)
    expect(dark.states.a.high).toBe('')
  })

  test('a 74HC165 is read bit by bit, and over SPI', async () => {
    const high = ['A', 'C', 'H']
    const inputs = 'ABCDEFGH'.split('').map((pin) => `r:${pin} ${high.includes(pin) ? V3 : GND}`)
    const wires = [
      ...supply('r'),
      ...inputs,
      `r:CLKINH ${GND}`,
      `r:SER ${GND}`,
      `${io(4)} r:SHLD`,
      `${io(5)} r:CLK`,
      `r:QH ${io(6)}`,
    ]
    const load = 'load = Pin(4, Pin.OUT, value=0)\nload.value(1)\n'
    const bits = `${load}
clock, data = Pin(5, Pin.OUT, value=0), Pin(6, Pin.IN)
byte = 0
for _ in range(8):
    byte = byte << 1 | data.value()
    clock.value(1); clock.value(0)
print(bin(byte))`
    expect((await go({ r: '74hc165' }, wires, bits)).printed).toEqual(['0b10000101'])
    const spi = `${load}
clock = Pin(5, Pin.OUT, value=0)
print(bin(SPI(1, sck=clock, mosi=Pin(9), miso=Pin(6)).read(1)[0]))`
    expect((await go({ r: '74hc165' }, wires, spi)).printed).toEqual(['0b10000101'])
  })

  test('a CD4017 counts the pulses of a 555', async () => {
    const parts = { t: 'ne555', a: R(4700), b: R(10000), c: ['capacitor', { capacitance: 10e6 }], n: 'cd4017' }
    const wires = [
      ...supply('t'),
      ...supply('n', 'VDD', 'VSS'),
      `t:RESET ${V3}`,
      `a:A ${V3}`,
      'a:B t:DISCH',
      'b:A t:DISCH',
      'b:B t:THRES',
      't:TRIG t:THRES',
      't:THRES c:P',
      `c:N ${GND}`,
      't:OUT n:CLK',
      `n:CLKINH ${GND}`,
      `n:RST ${GND}`,
    ]
    // 1.44 / ((4700 + 2 * 10000) * 10 uF) = 5.8 Hz
    const { log, states } = await go(parts, wires, 'time.sleep_ms(1500)\nraise SystemExit', { speed: 5 })
    expect(states.t.frequency).toBeCloseTo(5.83, 1)
    const seen = log.flatMap((message) => message.states.n?.high ?? []).map((high) => high.split(' ')[0])
    expect(seen.slice(0, 8)).toEqual(['Q0', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7'])
  })
})

describe('a 555', () => {
  const timing = (ohms, picofarads) => ({
    parts: { t: 'ne555', a: R(1000), b: R(ohms), c: ['capacitor', { capacitance: picofarads }] },
    wires: [
      ...supply('t', 'VCC', 'GND', V5),
      `t:RESET ${V5}`,
      `a:A ${V5}`,
      'a:B t:DISCH',
      'b:A t:DISCH',
      'b:B t:THRES',
      't:TRIG t:THRES',
      't:THRES c:P',
      `c:N ${GND}`,
    ],
  })

  test('blinks an LED while the program sleeps', async () => {
    const { parts, wires } = timing(6800, 100e6)
    const { log } = await go(
      { ...parts, r: R(330), l: 'led' },
      [...wires, 't:OUT r:A', 'r:B l:A', `l:K ${GND}`],
      'time.sleep_ms(4500)\nraise SystemExit',
      { speed: 5 },
    )
    const lit = log.flatMap(({ states }) => (states.l ? [states.l.milliamps > 1] : []))
    expect(lit.slice(0, 7)).toEqual([true, false, true, false, true, false, true])
  })

  test('makes a tone for a buzzer, and a pulse train whose edges a program counts', async () => {
    const { parts, wires } = timing(6800, 100000)
    const loud = await go(
      { ...parts, b2: 'buzzer' },
      [...wires, 't:OUT b2:SIG', `b2:GND ${GND}`],
      'time.sleep_ms(60)\nraise SystemExit',
    )
    // 1.44 / ((1000 + 2 * 6800) * 100 nF) = 986 Hz, without what the chip itself has
    expect(Math.abs(loud.states.b2.frequency - 980)).toBeLessThan(10)
    const count = `
n = 0
def up(pin):
    global n
    n += 1
p = Pin(4, Pin.IN)
p.irq(up, Pin.IRQ_RISING)
time.sleep_ms(100)
p.irq(None)
print(95 <= n <= 102)
raise SystemExit`
    expect((await go(parts, [...wires, `t:OUT ${io(4)}`], count, { speed: Infinity })).printed).toEqual(['True'])
  })

  test('gives one pulse each time its trigger goes low', async () => {
    const parts = { t: 'ne555', r: R(9100), c: ['capacitor', { capacitance: 10e6 }], p: R(10000) }
    const wires = [
      ...supply('t'),
      `t:RESET ${V3}`,
      `r:A ${V3}`,
      'r:B t:THRES',
      't:DISCH t:THRES',
      't:THRES c:P',
      `c:N ${GND}`,
      `${io(4)} t:TRIG`,
      `t:OUT ${io(5)}`,
    ]
    const program = `
trigger, out = Pin(4, Pin.OUT, value=1), Pin(5, Pin.IN)
print(out.value())
trigger.value(0); trigger.value(1)
t = time.ticks_ms()
while out.value(): time.sleep_ms(1)
print(time.ticks_diff(time.ticks_ms(), t))
time.sleep_ms(200)
print(out.value())`
    const { printed } = await go(parts, wires, program, { speed: Infinity })
    expect(printed[0]).toBe('0')
    // 1.1 R C
    expect(Math.abs(Number(printed[1]) - 100)).toBeLessThan(6)
    expect(printed[2]).toBe('0')
  })
})

test('an LM358 compares two voltages, and says that it is no amplifier here', async () => {
  const parts = { o: 'lm358', a: R(10000), b: R(10000) }
  const wires = [
    ...supply('o', 'VP', 'VM', V5),
    `a:A ${V3}`,
    'a:B b:A',
    `b:B ${GND}`,
    'a:B o:IN1N',
    `${io(4)} o:IN1P`,
    `o:OUT1 ${io(5)}`,
  ]
  const { printed, states } = await go(
    parts,
    wires,
    'a, y = Pin(4, Pin.OUT, value=1), Pin(5, Pin.IN)\nprint(y.value())\na.value(0)\nprint(y.value())',
  )
  expect(printed).toEqual(['1', '0'])
  expect(states.o).toEqual({ high: '', why: null })
  const follower = await go({ o: 'lm358' }, [...supply('o', 'VP', 'VM', V5), 'o:OUT1 o:IN1N', `o:IN1P ${V3}`], '')
  expect(follower.states.o.why).toBe('feedback')
})
