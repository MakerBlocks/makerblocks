import { describe, expect, test } from 'vitest'
import { Electric } from '../src/electric'

/**
 * A circuit to ask for its voltages. Pins are named `device.pin`.
 * @param {object} parts - device -> `(at) => links`
 * @param {string[]} wires - each `from to`, where an end is a device's pin, `5V`, `3V3`, `GND` or `io4`
 * @param {object} [pins] - GPIO -> what the program does with it
 * @param {Array<Array>} [resistors] - `[end, end, ohms]`
 * @returns {Electric} its solver
 */
const circuit = (parts, wires, pins = {}, resistors = []) => {
  const root = new Map()
  const find = (end) => (root.has(end) ? find(root.get(end)) : end)
  const RAILS = ['5V', '3V3', 'GND']
  const join = (a, b) => {
    const [one, two] = [find(a), find(b)]
    if (one !== two) root.set(...(RAILS.includes(one) ? [two, one] : [one, two]))
  }
  for (const wire of wires) join(...wire.split(' '))
  const ends = [...wires.flatMap((wire) => wire.split(' ')), ...resistors.flatMap(([a, b]) => [a, b])]
  const netlist = { rails: { '5V': 5, '3V3': 3.3, GND: 0 }, gpios: {}, pins: {}, outs: [] }
  for (const id of Object.keys(parts)) netlist.pins[id] = {}
  for (const end of ends) {
    if (end.startsWith('io')) netlist.gpios[end.slice(2)] = find(end)
    const [device, pin] = end.split('.')
    if (pin) netlist.pins[device][pin] = find(end)
  }
  netlist.resistors = resistors.map(([a, b, ohms]) => ({ a: find(a), b: find(b), ohms }))
  const members = Object.entries(parts).map(([id, links]) => ({ id, links }))
  const free = { output: false, level: 0, pull: 0, pwm: null }
  return new Electric(netlist, members, {
    pinOf: (gpio) => (pins[gpio] ? { ...free, ...pins[gpio] } : undefined),
    outOf: () => null,
    now: () => 0,
  })
}
const high = { output: true, level: 1 }
const low = { output: true, level: 0 }
const led = () => [{ a: 'A', b: 'K', ohms: 1, drop: 2 }]
const npn = (at) => {
  const isOn = (at('B') ?? 0) - (at('E') ?? 0) > 0.65
  return [{ a: 'B', b: 'E', ohms: 1, drop: 0.7 }, ...(isOn ? [{ a: 'C', b: 'E', ohms: 0.5 }] : [])]
}
const mosfet = (at) => ((at('G') ?? 0) - (at('S') ?? 0) > 2 ? [{ a: 'D', b: 'S', ohms: 0.1 }] : [])
const ohms = (value) => () => [{ a: 'A', b: 'B', ohms: value }]

describe('the voltages of a circuit at rest', () => {
  test('two resistors share a voltage, and a pull resistor in the chip counts among them', () => {
    const parts = { a: ohms(10000), b: ohms(20000) }
    const wires = ['a.A 3V3', 'a.B io4', 'b.A io4', 'b.B GND']
    expect(circuit(parts, wires).input(4)).toBeCloseTo(2.2, 5)
    expect(circuit(parts, wires, { 4: { pull: 1 } }).input(4)).toBeCloseTo(1.9157, 3)
  })

  test('a pin on nothing has no voltage, also behind an open diode or a switch', () => {
    expect(circuit({}, []).input(4)).toBe(null)
    expect(circuit({}, [], { 4: { pull: 2 } }).input(4)).toBe(3.3)
    expect(circuit({ l: led }, ['l.K 3V3', 'l.A io4']).input(4)).toBe(null)
    expect(circuit({ s: () => [] }, ['s.A 3V3', 's.B io4']).input(4)).toBe(null)
  })

  test('two LEDs in a row share the supply; three need more than it has', () => {
    const row = (count) => {
      const names = Array.from({ length: count }, (_, i) => `l${i}`)
      const parts = Object.fromEntries(names.map((name) => [name, led]))
      const wires = names.slice(1).map((name, i) => `${names[i]}.K ${name}.A`)
      const line = circuit(parts, [...wires, `${names[count - 1]}.K GND`], {}, [['5V', 'l0.A', 100]])
      const [{ at }] = line.phases('l0')
      return (at('A') - (at('K') ?? at('A')) - 2) * 1000
    }
    expect(row(1)).toBeCloseTo(29.7, 1)
    expect(row(2)).toBeCloseTo(9.8, 1)
    expect(row(3)).toBeLessThan(0)
  })

  test('a transistor switches what a pin alone could not, and only with a resistor before its base', () => {
    const wires = ['m.A 5V', 'm.B t.C', 't.E GND']
    const [parts, base] = [{ t: npn, m: ohms(50) }, [['io4', 't.B', 1000]]]
    expect(circuit(parts, wires, { 4: high }, base).at('m', 'B')).toBeLessThan(0.1)
    expect(circuit(parts, wires, { 4: low }, base).at('m', 'B')).toBe(5)
    expect(circuit(parts, wires, {}, base).at('m', 'B')).toBe(5)
  })

  test('a pulse train at a gate: both halves, how long each is, and the average', () => {
    const wires = ['m.A 5V', 'm.B t.D', 't.S GND', 't.G io4']
    const pwm = { output: true, pwm: { duty: 0.25, frequency: 1000 } }
    const half = circuit({ t: mosfet, m: ohms(50) }, wires, { 4: pwm })
    const phases = half.phases('m').map(({ share, at }) => [share, Math.round(at('A') - at('B'))])
    expect(phases).toEqual([[0.75, 0], [0.25, 5]]) // prettier-ignore
    expect(half.at('m', 'B')).toBeCloseTo(3.75, 1)
    expect(half.frequency('m')).toBe(1000)
  })

  test('two gates that hold each other remember which button was pressed last', () => {
    const levels = { 4: { ...high }, 5: { ...high } }
    const nand = (at) => {
      const isBoth = [at('A'), at('B')].every((volts) => (volts ?? 0) > 2)
      return [{ a: 'Y', volts: isBoth ? 0 : 5, ohms: 50 }]
    }
    const wires = ['a.A io4', 'a.B b.Y', 'b.A io5', 'b.B a.Y']
    const latch = circuit({ a: nand, b: nand }, wires, levels)
    const press = (gpio) => {
      for (const level of [0, 1]) {
        Object.assign(levels[gpio], { level })
        latch.pinChanged(gpio)
        latch.at('a', 'Y')
      }
      return [latch.at('a', 'Y'), latch.at('b', 'Y')]
    }
    expect(press(4)).toEqual([5, 0])
    expect(press(5)).toEqual([0, 5])
    expect(press(4)).toEqual([5, 0])
  })
})
