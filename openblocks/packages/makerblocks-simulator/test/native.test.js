import { readFileSync } from 'node:fs'
import { buildNets, bundledPartsFor, getBundledBoard, i2cAddress } from '@makerblocks/boards'
import { describe, expect, test } from 'vitest'
import { buildCircuit, doubtsOf } from '../src/index'
import { circuitOf, GND, io, run, V3 } from './helpers'

const fixture = (name, form) => readFileSync(new URL(`fixtures/native/${name}`, import.meta.url), form)
const moduleOf = (name) => ({
  [name]: { wasm: new Uint8Array(fixture(`${name}.wasm`)), functions: JSON.parse(fixture(`${name}.json`, 'utf8')) },
})
const natives = moduleOf('probe')
const START = 'import time\nimport probe\nP = 100  # P0, as MakeCode counts\n'
const go = (program, { parts = {}, wires = [], ...options } = {}) =>
  run(circuitOf(parts, wires), START + program, { natives, ...options })
const plug = (id) => [`${id}:VCC ${V3}`, `${id}:GND ${GND}`]

describe('values', () => {
  test('numbers, truth values and arguments left out', async () => {
    const { printed, end } = await go(
      'print(probe.started(), probe.half(5), probe.is_both(True), probe.is_both(True, False))',
    )
    expect(end.error).toBe(null)
    expect(printed).toEqual(['42 2.5 True False'])
  })

  test('strings, bytes and lists; what the C++ changes in them comes back', async () => {
    const { printed, end } = await go(`
print(probe.greet("wörld"))
data = bytearray(b"\\x01\\x02")
print(probe.twice(data), data)
some = [1, 2, 1000000000]
print(probe.sum(some), some)`)
    expect(end.error).toBe(null)
    expect(printed).toEqual([
      'hello wörld',
      "bytearray(b'\\x01\\x01\\x02\\x02') bytearray(b'c\\x02')",
      '1000000003 [1000000003, 2, 1000000000]',
    ])
  })

  test('the wrong ones', async () => {
    const { printed } = await go(`
for call in (lambda: probe.level(), lambda: probe.greet(1), lambda: probe.on_news(3), lambda: probe.say(1.5)):
    try:
        call()
    except TypeError as e:
        print(e)`)
    expect(printed).toEqual([
      'probe.level: takes 1 arguments but 0 were given',
      'probe.greet: expected a string',
      'probe.on_news: expected a function',
      'probe.say: expected a whole number',
    ])
  })
})

describe('the board', () => {
  test('pins: a level, a pulse as long as asked, a brightness, a servo', async () => {
    const { printed, end, states } = await go(
      `
print(probe.level(P + 4), probe.blink(P + 5, 300) // 10)
probe.dim(P + 5, 512)
probe.turn(P + 6, 90)
time.sleep_ms(500)`,
      {
        parts: { l: ['resistor', { ohms: 220 }], d: 'led', s: 'servo-sg90' },
        wires: [`d:A ${io(5)}`, 'd:K l:A', `l:B ${GND}`, `${io(4)} ${V3}`, `s:S ${io(6)}`, `s:GND ${GND}`],
      },
    )
    expect(end.error).toBe(null)
    expect(printed).toEqual(['1 30'])
    expect(states.d.brightness).toBeCloseTo(0.13, 2)
  })

  test("the pins' registers", async () => {
    const { printed, end } = await go('print(probe.registers(4))')
    expect(end.error).toBe(null)
    expect(printed).toEqual(['2'])
  })

  test('the I2C bus the program has made, and an address where nobody answers', async () => {
    const { printed, end } = await go(
      'import makerblocks\nfrom makerblocks_engines import enable_i2c\nenable_i2c(1, 4, 5)\nprint(probe.ask(0x76, 0xd0), probe.ask(0x11, 0))',
      { parts: { m: 'bme280' }, wires: [...plug('m'), `m:SDA ${io(4)}`, `m:SCL ${io(5)}`] },
    )
    expect(end.error).toBe(null)
    expect(printed).toEqual(['96 -1'])
  })

  test('the serial line is the console', async () => {
    const { text } = await go('probe.say(7)\nprobe.write(3)')
    expect(text).toBe('n=7\r\n3 times\r\ndone\r\n')
  })
})

describe('events', () => {
  test('functions of the program for an event and as an argument', async () => {
    const { printed, end } = await go(`
probe.on_news(lambda: print("news"))
probe.news()
print("after")
getattr(probe, "with")(lambda n: print("got", n), 5)`)
    expect(end.error).toBe(null)
    expect(printed).toEqual(['news', 'after', 'got 5'])
  })

  test('the length of a pulse on a pin', async () => {
    const program = `
from machine import Pin
p = Pin(5, Pin.OUT, value=0)
probe.watch(P + 4)
p.on(); probe.wait_for_ticks(0); time.sleep_ms(20); p.off()
time.sleep_ms(1)
print(probe.last_pulse() // 1000)
raise SystemExit`
    const { printed, end } = await go(program, { wires: [`${io(4)} ${io(5)}`] })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['20'])
  })

  test('a timer goes on while the program sleeps and while the C++ does', async () => {
    const { printed, end } = await go(`
probe.every(10)
time.sleep_ms(105)
print(probe.ticked())
start = time.ticks_ms()
probe.wait_for_ticks(5)
print(40 <= time.ticks_diff(time.ticks_ms(), start) <= 52)
raise SystemExit`)
    expect(end.error).toBe(null)
    expect(printed).toEqual(['10', 'True'])
  })
})

describe('what the simulator does not have', () => {
  test('stops the program where it is called, and nothing else', async () => {
    const { printed, end } = await go(`
print(probe.started())
try:
    probe.background()
except RuntimeError as e:
    print(e)
try:
    probe.typed()
except RuntimeError as e:
    print(e)
probe.show()`)
    expect(printed).toEqual([
      '42',
      'probe.background: calls create_fiber, which the simulator does not have',
      'probe.typed: uses serial events, which the simulator does not have',
    ])
    expect(end.error).toContain('RuntimeError: probe.show: calls uBit.display, which the simulator does not have')
  })

  test('is known before the program runs', () => {
    const doubts = (...names) =>
      doubtsOf(names.map((name) => natives.probe.functions.find((fn) => fn.python === name)))
    const none = { lacks: [], isUnbuilt: false, usesRegisters: false, callsBack: false }
    expect(doubts('started', 'blink', 'say', 'on_news', 'watch', 'wait_for_ticks')).toEqual(none)
    expect(doubts('background', 'show', 'typed')).toEqual({
      ...none,
      lacks: ['create_fiber', 'serial events', 'uBit.display'],
    })
    expect(doubts('registers')).toEqual({ ...none, usesRegisters: true })
    expect(doubts('with')).toEqual({ ...none, callsBack: true })
    expect(doubts('started', 'no_such')).toEqual({ ...none, isUnbuilt: true })
  })

  test('a function of a file that did not compile', async () => {
    const { probe } = natives
    const functions = probe.functions.map((fn) => (fn.python === 'half' ? { ...fn, symbol: null } : fn))
    const { printed, end } = await go('print(probe.started())\nprobe.half(1)', {
      natives: { probe: { ...probe, functions } },
    })
    expect(printed).toEqual(['42'])
    expect(end.error).toContain('RuntimeError: probe.half: its C++ does not compile for the simulator')
  })
})

describe("the Pybit's infrared receiver", () => {
  const BOARD = 'bbc-microbit'
  const catalogue = bundledPartsFor(getBundledBoard(BOARD).manifest)
  const parts = [
    { id: 'board', part: BOARD, name: 'micro:bit', x: 0, y: 0 },
    { id: 'pybit', part: 'siyeenove-pybit', name: 'Pybit', x: 0, y: 0 },
  ]
  const plugs = [{ part: 'board', header: 'edge', into: { part: 'pybit', header: 'socket' } }]
  const circuit = buildCircuit(BOARD, {
    parts,
    nets: buildNets({ version: 1, parts, wires: [], plugs }, catalogue),
    addressOf: (part) => i2cAddress(catalogue[part.part], part.config),
  })
  const program = `
from microbit import *
import pybit_infrared
print("ready")
for i in range(40):
    code = pybit_infrared.ir_code()
    if code:
        break
    sleep(1)
print(hex(code))`

  test.each([1, Infinity])('a button of the remote control, at the speed %s', async (speed) => {
    const { printed, end } = await run(circuit, program, {
      speed,
      natives: moduleOf('pybit_infrared'),
      act: (send, { is }) => {
        if (is === 'print') send({ do: 'set', device: 'pybit/infrared', change: { button: 0x45 } })
      },
    })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['ready', '0xba45'])
  })
})

test('the time goes on by what the C++ asks for, at the speed of the run', async () => {
  const wait =
    'probe.started()\nstart = time.ticks_us()\nprobe.blink(P + 5, 200000)\nprint(time.ticks_diff(time.ticks_us(), start) // 10000)'
  const from = performance.now()
  expect((await go(wait, { speed: 2 })).printed).toEqual(['20'])
  expect(performance.now() - from).toBeGreaterThan(95)
})
