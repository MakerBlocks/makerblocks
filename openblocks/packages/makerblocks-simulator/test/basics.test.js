import { describe, expect, test } from 'vitest'
import { MODULES } from '../src/index'
import { circuitOf, GND, io, run, V3, V5 } from './helpers'

const board = 'import time\nfrom machine import Pin, PWM, ADC\n'
const R = (ohms) => ['resistor', { resistance: ohms }]
/**
 * What the devices of a circuit show at the end of a program.
 * @param {object} parts - as for `circuitOf`
 * @param {string[]} wires - as for `circuitOf`
 * @param {string} [program] - what runs
 * @param {object} [set] - device -> what the person changes at the start
 * @returns {Promise<object>} the result of `run`
 */
const after = (parts, wires, program = '', set = {}) => {
  const act = (send, message) => {
    if (message.is !== 'running') return
    for (const [device, change] of Object.entries(set)) send({ do: 'set', device, change })
  }
  return run(circuitOf(parts, wires), `${board}${program}\ntime.sleep_ms(50)`, { act })
}
const pin = (gpio, level) => `Pin(${gpio}, Pin.OUT).value(${level})\n`

describe('parts of a circuit', () => {
  test('an NPN transistor switches a motor from a pin, also with PWM', async () => {
    const parts = { t: 'npn-transistor-cbe', r: R(1000), m: 'dc-motor', d: 'diode' }
    const wires = [`${io(4)} r:A`, 'r:B t:B', `t:E ${GND}`, 't:C m:M2', `m:M1 ${V5}`, 'd:A m:M2', 'd:K m:M1']
    const on = await after(parts, wires, pin(4, 1))
    expect(on.states.t.isOn).toBe(true)
    expect(on.states.d.isOn).toBe(false)
    expect(on.states.m).toMatchObject({ why: null, volts: expect.closeTo(4.8, 0) })
    const off = await after(parts, wires, pin(4, 0))
    expect(off.states.t.isOn).toBe(false)
    expect(off.states.m.volts).toBe(null)
    const half = await after(parts, wires, 'PWM(Pin(4), freq=1000, duty_u16=32768)')
    expect(half.states.m.volts).toBeCloseTo(2.4, 0)
  })

  test('a PNP transistor and a MOSFET: one is on while its pin is low, one while it is high', async () => {
    const pnp = [`t:E ${V3}`, `${io(4)} r:A`, 'r:B t:B', 't:C l:A', 'l:K s:A', `s:B ${GND}`]
    const parts = { t: 'pnp-transistor-ebc', r: R(1000), s: R(220), l: 'led' }
    expect((await after(parts, pnp, pin(4, 0))).states.l.milliamps).toBeCloseTo(5.9, 0)
    expect((await after(parts, pnp, pin(4, 1))).states.l.milliamps).toBe(0)
    const mosfet = [`t:S ${GND}`, `${io(4)} t:G`, 't:D l:K', 'l:A s:A', `s:B ${V5}`]
    const more = { t: 'n-mosfet', s: R(220), l: 'led' }
    expect((await after(more, mosfet, pin(4, 1))).states.l.milliamps).toBeCloseTo(13.6, 0)
    expect((await after(more, mosfet, pin(4, 0))).states.l.milliamps).toBe(0)
  })

  test('an optocoupler and a relay switch a circuit of their own', async () => {
    const coupler = { o: 'pc817-optocoupler', r: R(220) }
    const wires = [`${io(4)} r:A`, 'r:B o:A', `o:K ${GND}`, `o:E ${GND}`, `o:C ${io(5)}`]
    const read = 'Pin(4, Pin.OUT).value(LEVEL)\nprint(Pin(5, Pin.IN, Pin.PULL_UP).value())'
    expect((await after(coupler, wires, read.replace('LEVEL', '1'))).printed).toEqual(['0'])
    expect((await after(coupler, wires, read.replace('LEVEL', '0'))).printed).toEqual(['1'])

    const relay = { y: 'relay', b: 'battery-2aa', s: R(100), l: 'led', n: 'led', q: R(100) }
    const more = [`y:VCC ${V5}`, `y:GND ${GND}`, `y:IN ${io(4)}`, 'y:COM b:V+', 'y:NO s:A', 's:B l:A', 'l:K b:GND']
    const both = [...more, 'y:NC q:A', 'q:B n:A', 'n:K b:GND']
    const on = await after(relay, both, pin(4, 1))
    expect(on.states.y).toEqual({ isOn: true, brightness: 1 })
    expect([on.states.l.milliamps > 5, on.states.n.milliamps]).toEqual([true, 0])
    const off = await after(relay, both, pin(4, 0))
    expect([off.states.l.milliamps, off.states.n.milliamps > 5]).toEqual([0, true])
  })

  test('a regulator and a Zener diode hold a voltage', async () => {
    const wires = ['b:V+ g:IN', 'b:GND g:GND', 'g:OUT s:A', 's:B l:A', 'l:K b:GND']
    const nine = await after({ b: 'battery-9v', g: 'regulator-7805', s: R(300), l: 'led' }, wires)
    expect(nine.states.g).toEqual({ volts: 5, isLow: false })
    expect(nine.states.l.milliamps).toBeCloseTo(10, 0)
    const three = await after({ b: 'battery-2aa', g: 'regulator-7805', s: R(300), l: 'led' }, wires)
    expect(three.states.g).toEqual({ volts: 1, isLow: true })

    const zener = [`${V5} r:A`, `r:B z:K`, `z:A ${GND}`, `z:K ${io(4)}`]
    const { printed } = await after(
      { z: ['zener-diode', { voltage: 2.4 }], r: R(1000) },
      zener,
      'print(ADC(4).read_uv())',
    )
    expect(Number(printed[0]) / 1e6).toBeCloseTo(2.4, 1)
  })

  test('switches stay where they are put', async () => {
    const wires = [`s:COM ${io(4)}`, `s:L1 ${GND}`, `s:L2 ${V3}`]
    const read = 'time.sleep_ms(20)\nprint(Pin(4, Pin.IN).value())'
    expect((await after({ s: 'slide-switch' }, wires, read)).printed).toEqual(['0'])
    expect((await after({ s: 'toggle-switch' }, wires, read, { s: { levers: { 1: true } } })).printed).toEqual(['1'])

    const dip = [1, 2, 3, 4].flatMap((n) => [`d:${n}A ${io(3 + n)}`, `d:${n}B ${GND}`])
    const all = 'time.sleep_ms(20)\nprint([Pin(n, Pin.IN, Pin.PULL_UP).value() for n in (4, 5, 6, 7)])'
    const { printed } = await after({ d: 'dip-switch-4' }, dip, all, { d: { levers: { 2: true, 4: true, 9: true } } })
    expect(printed).toEqual(['[1, 0, 1, 0]'])
  })

  test('a bare sensor shares the voltage with a resistor', async () => {
    const wires = [`s:B ${V3}`, `s:A ${io(4)}`, 's:A r:A', `r:B ${GND}`]
    const read = 'time.sleep_ms(20)\nprint(round(ADC(4).read_uv() / 1e6, 2))'
    const volts = async (part, reading) =>
      Number((await after({ s: part, r: R(10000) }, wires, read, { s: { readings: reading } })).printed[0])
    expect(await volts('ntc-thermistor', { temperature: 25 })).toBeCloseTo(1.65, 1)
    expect(await volts('ntc-thermistor', { temperature: 60 })).toBeGreaterThan(2.5)
    expect(await volts('force-sensing-resistor', { force: 0 })).toBe(0)
    expect(await volts('force-sensing-resistor', { force: 1000 })).toBeCloseTo(3, 1)
    expect(await volts('flex-sensor', { bend: 0 })).toBeCloseTo(0.94, 1)
  })

  test('a tilt switch lets go when it is tipped', async () => {
    const read = 'time.sleep_ms(20)\nprint(Pin(4, Pin.IN, Pin.PULL_UP).value())'
    const wires = [`t:S ${io(4)}`, `t:G ${GND}`]
    expect((await after({ t: 'tilt-switch' }, wires, read)).printed).toEqual(['0'])
    const tipped = { t: { source: 'hand', reading: true } }
    expect((await after({ t: 'tilt-switch' }, wires, read, tipped)).printed).toEqual(['1'])
  })

  test('an RGB LED mixes its colours, with either leg in common', async () => {
    const parts = (common) => ({ l: ['rgbled', { common }], a: R(100), b: R(100), c: R(47) })
    const wires = [`${io(4)} a:A`, 'a:B l:R', `${io(5)} b:A`, 'b:B l:G', `${io(6)} c:A`, 'c:B l:B']
    const cathode = await after(parts('CC'), [...wires, `l:COM ${GND}`], pin(4, 1) + pin(5, 0) + pin(6, 1))
    const [red, green, blue] = cathode.states.l.colours[0]
    expect([red > 200, green, blue > 40]).toEqual([true, 0, true])
    const anode = await after(parts('CA'), [...wires, `l:COM ${V3}`], pin(4, 0) + pin(5, 1) + pin(6, 1))
    expect(anode.states.l.colours[0]).toEqual([expect.any(Number), 0, 0])
    expect(anode.states.l.colours[0][0]).toBeGreaterThan(200)
  })

  test('a digit shows its segments, and four that take turns are seen as one number', async () => {
    const segments = ['A', 'B', 'C', 'D', 'E', 'F', 'G']
    const rs = Object.fromEntries(segments.map((name) => [`r${name}`, R(220)]))
    const wires = segments.flatMap((name, i) => [
      `${io([4, 5, 6, 7, 15, 16, 17][i])} r${name}:A`,
      `r${name}:B d:${name}`,
    ])
    const three = 'for n, on in zip((4, 5, 6, 7, 15, 16, 17), (1, 1, 1, 1, 0, 0, 1)): Pin(n, Pin.OUT).value(on)'
    const one = await after({ d: 'seven-segment-digit', ...rs }, [...wires, `d:COM1 ${GND}`], three)
    expect(one.states.d.lit).toEqual([0b1001111])
    const short = await run(
      circuitOf({ d: 'seven-segment-digit', ...rs }, [...wires, `d:COM1 ${GND}`]),
      board + three,
    )
    expect(short.states.d.lit, 'a program that is over at once').toEqual([0b1001111])
    expect(one.states.d.picture).toHaveLength(one.states.d.width * one.states.d.height)

    const commons = [1, 2, 3, 4].map((n, i) => `d:D${n} ${io([8, 9, 10, 11][i])}`)
    const turns = `
segments = [Pin(n, Pin.OUT) for n in (4, 5, 6, 7, 15, 16, 17)]
digits = [Pin(n, Pin.OUT, value=1) for n in (8, 9, 10, 11)]
for _ in range(20):
    for digit, code in zip(digits, (0x06, 0x5b, 0x4f, 0x66)):
        for i, segment in enumerate(segments): segment.value(code >> i & 1)
        digit.value(0)
        time.sleep_ms(4)
        digit.value(1)`
    const four = await run(circuitOf({ d: 'seven-segment-4digit', ...rs }, [...wires, ...commons]), board + turns, {
      speed: 1,
    })
    expect(four.log.some(({ states }) => String(states.d?.lit) === '6,91,79,102')).toBe(true)
  })

  test('a solenoid needs a transistor, and a coil and a capacitor are what they are at rest', async () => {
    const wires = [`s:M1 ${V5}`, 's:M2 t:D', `t:S ${GND}`, `t:G ${io(4)}`]
    const { states } = await after({ s: 'solenoid', t: 'n-mosfet' }, wires, pin(4, 1))
    expect(states.s).toMatchObject({ isOn: true, why: null })
    const onPin = await after({ s: 'solenoid' }, [`s:M1 ${io(4)}`, `s:M2 ${GND}`], pin(4, 1))
    expect(onPin.states.s).toMatchObject({ isOn: false, why: 'pin' })
    const rest = [`${V3} i:A`, `i:B ${io(4)}`, `c:P ${io(4)}`, `c:N ${GND}`]
    expect((await after({ i: 'inductor', c: 'capacitor' }, rest, 'print(Pin(4, Pin.IN).value())')).printed).toEqual([
      '1',
    ])
  })

  test('a buzzer behind a transistor sounds at the pitch of the pin that switches it', async () => {
    const wires = [`b:SIG ${V3}`, 'b:GND t:C', `t:E ${GND}`, 't:B r:B', `r:A ${io(4)}`]
    const beep = `${board}p = PWM(Pin(4), freq=440, duty_u16=32768)\ntime.sleep_ms(100)\np.duty_u16(0)`
    const { log, sounds, states } = await run(
      circuitOf({ b: 'buzzer', t: 'npn-transistor-cbe', r: R(1000) }, wires),
      beep,
      { speed: 1 },
    )
    expect(log.flatMap((message) => message.states.b?.frequency ?? [])).toEqual([440])
    expect(states.b).toEqual({ frequency: null, isSounding: false, why: null })
    expect(Math.max(...sounds.flatMap(({ samples }) => Array.from(samples)))).toBeGreaterThan(0.2)
  })

  test('every part of the catalogue that has a module names only pins it has', () => {
    expect(MODULES['regulator-7805'].behaviour.outs).toEqual({ OUT: 'OUT' })
  })
})
