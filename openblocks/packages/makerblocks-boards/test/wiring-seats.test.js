/**
 * Parts with their legs in a breadboard's holes (docs/design-wiring.md "Breadboards"): the diagram's `seats`, the nets
 * they make, and where the parts are drawn.
 */
import { readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, test } from 'vitest'
import {
  buildNets,
  bundledPartsFor,
  bundledRules,
  checkConnection,
  fitBoardWires,
  getBundledBoard,
  layoutPart,
  placePlugged,
  routeDiagram,
  seatFor,
  seatParts,
  validateDiagram,
} from '../src/index.ts'

const CATALOGUE = bundledPartsFor(getBundledBoard('makergo-esp32c3-supermini').manifest)
const BOARD = { id: 'board', part: 'makergo-esp32c3-supermini', name: 'SuperMini', x: 60, y: 0 }
const HALF = { id: 'bb', part: 'breadboard-half', name: 'Breadboard', x: 10, y: 4 }
const place = (id, part, x, y, more = {}) => ({ id, part, name: id, x, y, ...more })
const diagramOf = (...parts) => ({ version: 1, parts: [BOARD, HALF, ...parts], wires: [] })
const seated = (...parts) =>
  seatParts(
    diagramOf(...parts),
    CATALOGUE,
    parts.map(({ id }) => id),
  )
const netOf = (diagram, ref) => buildNets(diagram, CATALOGUE).netOf.get(ref).pins

const schema = JSON.parse(readFileSync(new URL('../schema/wiring-diagram.schema.json', import.meta.url), 'utf8'))
const bySchema = new Ajv2020({ strict: true, allErrors: true }).compile(schema)

describe('the breadboards', () => {
  test.each([
    ['breadboard', 170, 34],
    ['breadboard-half', 400, 64],
  ])('%s has %i holes in %i strips, each hole in one of them and on the grid', (id, holes, strips) => {
    const part = CATALOGUE[id]
    expect(Object.keys(part.pins)).toHaveLength(holes)
    expect(part.internal).toHaveLength(strips)
    expect(new Set(part.internal.flat()).size).toBe(holes)
    const pins = Object.values(layoutPart(part).pins)
    expect(new Set(pins.map(({ x, y }) => `${x},${y}`)).size).toBe(holes)
    expect(pins.every(({ x, y }) => Number.isInteger(x) && Number.isInteger(y))).toBe(true)
  })
})

describe('a part in the holes', () => {
  // a resistor is 6 wide with its legs at (0, 1) and (6, 1); hole a1 is at (2, 5) of the breadboard
  const inA1 = [12, 8]

  test('is joined to the holes its legs are in, and to what else is in their columns', () => {
    const d = seated(place('r1', 'resistor', ...inA1), place('led', 'led', 18, 10))
    expect(d.seats).toEqual([
      { part: 'r1', into: 'bb', hole: 'a1' },
      { part: 'led', into: 'bb', hole: 'c7' },
    ])
    expect(netOf(d, 'r1:B')).toContain('led:A')
    expect(netOf(d, 'r1:B')).toEqual(expect.arrayContaining(['bb:a7', 'bb:e7']))
    expect(netOf(d, 'r1:A')).not.toContain('r1:B')
  })

  test('sits only where every leg has a hole of its own', () => {
    expect(seated(place('r1', 'resistor', 12, 6)).seats).toBeUndefined()
    expect(seated(place('r1', 'resistor', 40, 8)).seats).toBeUndefined()
    const twice = seated(place('r1', 'resistor', ...inA1), place('r2', 'resistor', ...inA1))
    expect(twice.seats).toHaveLength(1)
  })

  test('a chip stands over the groove when it is turned', () => {
    const d = seated(place('timer', 'ne555', 13, 11, { rotation: 90 }))
    const holes = seatFor(d, CATALOGUE, 'timer').holes
    expect(holes).toHaveLength(8)
    expect(new Set(holes.map((hole) => 'abcde'.includes(hole.split(':')[1][0])))).toEqual(new Set([true, false]))
  })

  test('goes where the breadboard goes, and loses its seat when it is put elsewhere', () => {
    const d = seated(place('r1', 'resistor', ...inA1))
    const moved = { ...d, parts: d.parts.map((p) => (p.id === 'bb' ? { ...p, x: 15, y: 1 } : p)) }
    expect(placePlugged(moved, CATALOGUE).parts.find(({ id }) => id === 'r1')).toMatchObject({ x: 17, y: 5 })
    expect(placePlugged(d, CATALOGUE)).toBe(d)
    const out = { ...d, parts: d.parts.map((p) => (p.id === 'r1' ? { ...p, x: 0, y: 40 } : p)) }
    expect(seatParts(out, CATALOGUE, ['r1']).seats).toBeUndefined()
  })

  test('is checked like a part with wires', () => {
    const d = seated(place('r1', 'resistor', ...inA1))
    d.wires.push({ id: 'w1', from: 'board:3V3', to: 'bb:b1' })
    expect(checkConnection(d, CATALOGUE, bundledRules(), { from: 'r1:A', to: 'board:GND' }).allowed).toBe(false)
    expect(checkConnection(d, CATALOGUE, bundledRules(), { from: 'r1:B', to: 'board:GND' }).allowed).toBe(true)
  })

  test('is read from a project, and refused when it is malformed', () => {
    const d = seated(place('r1', 'resistor', ...inA1))
    expect(validateDiagram(d).value.seats).toEqual(d.seats)
    expect(bySchema(d)).toBe(true)
    for (const seats of [
      [{ part: 'r1', into: 'r1', hole: 'a1' }],
      [{ part: 'r1', into: 'bb' }],
      [d.seats[0], d.seats[0]],
      [{ part: 'r1', into: 'bb', hole: 'a1', turn: 1 }],
    ])
      expect(validateDiagram({ ...d, seats }).ok).toBe(false)
  })

  test('a board leaves its holes when another board that does not fit takes its place', () => {
    const board = { ...BOARD, x: 11, y: 11, rotation: 90 }
    const d = seatParts({ version: 1, parts: [HALF, board], wires: [] }, CATALOGUE, ['board'])
    expect(d.seats).toHaveLength(1)
    const wide = bundledPartsFor(getBundledBoard('esp32-s3-devkitc-1').manifest)
    const next = fitBoardWires(d, { ...CATALOGUE, ...wide }, bundledRules(), 'esp32-s3-devkitc-1').diagram
    expect(next.seats).toBeUndefined()
  })
})

test('wires run over a breadboard between its holes', () => {
  const d = diagramOf()
  d.wires.push({ id: 'w1', from: 'bb:a1', to: 'bb:j20' })
  const { points } = routeDiagram(d, CATALOGUE).w1
  expect(points.every(([x, y]) => x >= 10 && x <= 43 && y >= 4 && y <= 25)).toBe(true)
  expect(points.some(([x, y]) => !Number.isInteger(x) || !Number.isInteger(y))).toBe(true)
})
