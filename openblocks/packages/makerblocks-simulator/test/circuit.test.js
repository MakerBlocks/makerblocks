import { buildNets, bundledPartsFor, getBundledBoard, i2cAddress } from '@makerblocks/boards'
import { describe, expect, test } from 'vitest'
import { buildCircuit, MODULES } from '../src/index'

const BOARD = 'esp32-s3-devkitc-1'
const catalogue = bundledPartsFor(getBundledBoard(BOARD).manifest)

/**
 * The circuit of a diagram with the DevKitC-1 on it.
 * @param {object} parts - instance id -> its part, or `[part, settings]`
 * @param {string[]} wires - each `from to`
 * @returns {object} for the simulator to run on
 */
const circuitOf = (parts, wires) => {
  const diagram = {
    version: 1,
    parts: Object.entries({ board: BOARD, ...parts }).map(([id, of]) => {
      const [part, config] = [of].flat()
      return { id, part, config, name: id.toUpperCase(), x: 0, y: 0 }
    }),
    wires: wires.map((wire, i) => {
      const [from, to] = wire.split(' ')
      return { id: `w${i}`, from, to }
    }),
  }
  return buildCircuit(BOARD, {
    parts: diagram.parts,
    nets: buildNets(diagram, catalogue),
    addressOf: (part) => i2cAddress(catalogue[part.part], part.config),
  })
}
const deviceOf = (circuit, id) => circuit.devices.find((device) => device.id === id)
const pads = Object.entries(catalogue[BOARD].pins)
const padOf = (test) => `board:${pads.find(([, pin]) => test(pin))[0]}`
const io = (gpio) => padOf((pin) => pin.gpio === gpio)
const GND = padOf((pin) => pin.type === 'ground')
const V3 = padOf((pin) => pin.type === 'power-out' && pin.volts === 3.3)
const padsOf = (part, type) => Object.entries(catalogue[part].pins).find(([, pin]) => pin.type === type)[0]
const V5 = padOf((pin) => pin.type === 'power-out' && pin.volts === 5)

describe('buildCircuit', () => {
  test('without a diagram: what sits on the board, its light on the pin the setting names', () => {
    expect(buildCircuit(BOARD, null).devices.map(({ id, pins }) => [id, pins])).toEqual([
      ['board/led', { DIN: { gpio: 48, ohms: 0 } }],
      ['board/boot', { A: { gpio: 0, ohms: 0 }, B: { volts: 0, ohms: 0 } }],
    ])
    const moved = buildCircuit(BOARD, null, { 'led-pin': 38 })
    expect(deviceOf(moved, 'board/led').pins.DIN).toEqual({ gpio: 38, ohms: 0 })
    expect(moved.settings).toEqual({ 'led-pin': '38' })
  })

  test('a servo on a supply of its own, with the ground joined to the board', () => {
    const wires = [`servo:SIG ${io(5)}`, 'servo:V+ supply:V+', 'servo:GND supply:GND']
    const circuit = circuitOf({ servo: 'servo', supply: ['power-supply', { voltage: 5 }] }, [
      ...wires,
      `supply:GND ${GND}`,
    ])
    expect(deviceOf(circuit, 'servo').pins['V+']).toEqual({ volts: 5, ohms: 0 })
    expect(circuit.notSimulated).toEqual([])
  })

  test('a servo, a knob and a screen reach their pins and supplies', () => {
    const circuit = circuitOf({ servo: 'servo', knob: 'potentiometer', oled: ['ssd1306', { address: 0x3d }] }, [
      `servo:SIG ${io(5)}`,
      `servo:V+ ${V5}`,
      `servo:GND ${GND}`,
      `knob:A ${V3}`,
      `knob:W ${io(4)}`,
      `knob:B ${GND}`,
      `oled:SDA ${io(8)}`,
      `oled:SCL ${io(9)}`,
      `oled:VCC ${V3}`,
    ])
    expect(deviceOf(circuit, 'servo')).toMatchObject({
      name: 'SERVO',
      pins: { SIG: { gpio: 5, ohms: 0 }, 'V+': { volts: 5, ohms: 0 }, GND: { volts: 0, ohms: 0 } },
    })
    expect(deviceOf(circuit, 'knob').pins).toMatchObject({ A: { volts: 3.3 }, W: { gpio: 4 }, B: { volts: 0 } })
    expect(deviceOf(circuit, 'oled')).toMatchObject({
      settings: { address: 0x3d, width: 128 },
      pins: { SCL: { gpio: 9 }, SDA: { gpio: 8 }, 'V+': { volts: 3.3 }, GND: null },
    })
    expect(circuit.notSimulated).toEqual([])
  })

  test('an LED is followed through the resistor in its line', () => {
    const circuit = circuitOf({ led: 'led', r: ['resistor', { resistance: 330 }] }, [
      `${io(6)} r:${Object.keys(catalogue.resistor.pins)[0]}`,
      `r:${Object.keys(catalogue.resistor.pins)[1]} led:A`,
      `led:K ${GND}`,
    ])
    expect(deviceOf(circuit, 'led').pins).toEqual({ A: { gpio: 6, ohms: 330 }, K: { volts: 0, ohms: 0 } })
    expect(circuit.pulls).toEqual({})
  })

  test('a resistor to a supply pulls a pin, a part without a behaviour is named', () => {
    const [one, two] = Object.keys(catalogue.resistor.pins)
    const circuit = circuitOf({ r: ['resistor', { resistance: 10000 }], relay: 'relay' }, [
      `${io(7)} r:${one}`,
      `r:${two} ${V3}`,
    ])
    expect(circuit.pulls).toEqual({ 7: 3.3 })
    expect(circuit.notSimulated).toEqual(['RELAY'])
  })
  test('a motor hangs on the outputs of its driver', () => {
    const circuit = circuitOf({ d: 'drv8833', m: 'dc-motor', b: 'battery-4aa' }, [
      `${io(4)} d:AIN1`,
      `${io(5)} d:AIN2`,
      `d:AOUT1 m:M1`,
      `d:AOUT2 m:M2`,
      `b:${padsOf('battery-4aa', 'power-out')} d:VM`,
      `b:${padsOf('battery-4aa', 'ground')} d:GND`,
      `d:GND ${GND}`,
    ])
    expect(deviceOf(circuit, 'd').pins).toMatchObject({
      A1: { gpio: 4 },
      A2: { gpio: 5 },
      VM: { volts: 6 },
      SLP: null,
    })
    expect(deviceOf(circuit, 'm').pins).toEqual({
      M1: { device: 'd', pin: 'AO1', ohms: 0 },
      M2: { device: 'd', pin: 'AO2', ohms: 0 },
    })
    expect(circuit.notSimulated).toEqual([])
  })

  test('the pins a module names are those of its part', () => {
    for (const [id, { behaviour }] of Object.entries(MODULES)) {
      const part = catalogue[id]
      if (!behaviour || !part) continue
      const names = [...Object.values(behaviour.pins), ...Object.values(behaviour.outs ?? {})]
      for (const pin of names) expect(part.pins, id).toHaveProperty([pin])
    }
  })
})
