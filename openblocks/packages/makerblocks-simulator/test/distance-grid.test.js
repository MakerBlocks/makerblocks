import fs from 'node:fs'
import { bundledPartsFor, getBundledBoard, getBundledPack } from '@makerblocks/boards'
import { describe, expect, it } from 'vitest'
import { shapeUse } from '../src/shapes'
import { circuitOf, GND, io, run, V3 } from './helpers'

const PACK = new URL('../../makerblocks-boards/packs/drv-vl53l5cx/', import.meta.url)
const files = { 'lib/distance_grid.py': fs.readFileSync(new URL('distance_grid.py', PACK), 'utf8') }
const CHIPS = ['VL53L5CX', 'VL53L7CX', 'VL53L8CX']
for (const chip of CHIPS) {
  const name = `${chip.toLowerCase()}.bin`
  files[`lib/${name}`] = new Uint8Array(fs.readFileSync(new URL(name, PACK)))
}
const FLAT = [0, 0, 0, 1]
const free = (id, use, at, more = {}) => ({ id, use, place: { at, turn: FLAT }, ...more })
const block = (size, at, more) => free(`block+${at.join('.')}`, shapeUse('block', size), at, { fixed: true, ...more })
// so high that it does not see the floor; the sensor is 8.2 mm above the bottom of its board and 1.1 mm before its middle
const grid = (turn = FLAT) => ({ id: 'grid', use: 'vl53l5cx', fixed: true, place: { at: [0, 2000, 0], turn } })
const wires = [`grid:VIN ${V3}`, `grid:GND ${GND}`, `grid:SCL ${io(9)}`, `grid:SDA ${io(8)}`]
const start = (chip = 'VL53L5CX', side = 8) => `from makerblocks import *
import distance_grid as g, time
g.setup(1, "${chip}", ${side})
`
const look = (program, items, { part = {}, turn, ...options } = {}) =>
  run(circuitOf({ grid: ['vl53l5cx', part] }, wires), program, {
    files,
    world: { assembly: { version: 1, items: [grid(turn), ...items] }, modules: {} },
    ...options,
  })
const ALL = 'print([[round(g.distance(1, c, r)) for c in range(1, side + 1)] for r in range(1, side + 1)])'

describe('a distance grid, with the driver of its blocks', () => {
  it('has the chips of the block and the part', () => {
    const { chips } = getBundledPack('drv-vl53l5cx').blocks.categories[0].menus
    expect(chips.items.map(({ value }) => value)).toEqual(CHIPS)
    expect(bundledPartsFor(getBundledBoard('esp32-s3-devkitc-1').manifest).vl53l5cx.params.chip.options).toEqual(
      CHIPS,
    )
  })

  it('has the same distance to a wall everywhere, with every chip and both sizes', async () => {
    const wall = block([400, 400, 20], [0, 1808, 161])
    for (const chip of CHIPS) {
      for (const side of [4, 8]) {
        const { printed, end } = await look(`${start(chip, side)}side = ${side}\n${ALL}`, [wall], { part: { chip } })
        expect(end.error, chip).toBe(null)
        const rows = JSON.parse(printed[0])
        expect(rows).toHaveLength(side)
        expect(
          rows.flat().every((cm) => cm === 15),
          `${chip} ${side}: ${printed[0]}`,
        ).toBe(true)
      }
    }
  })

  it('tells where something is, as the sensor sees it', async () => {
    const where = async (at, turn) => {
      const program = `${start()}print(g.where(1, "column"), g.where(1, "row"), g.nearest(1), g.is_nearer(1, 30, "left"), g.is_nearer(1, 30, "top"))`
      const { printed, end, states } = await look(program, [block([40, 40, 20], at)], { turn })
      expect(end.error).toBe(null)
      expect(states.grid.cells).toHaveLength(64)
      return printed[0].split(' ')
    }
    // it looks to the front: its left is at the right of who stands before it
    expect(await where([70, 2060, 211])).toEqual(['1', '1', '20.0', 'True', 'True'])
    const [column, row, , isLeft, isTop] = await where([-70, 1930, 211])
    expect([Number(column) > 6, Number(row) > 6, isLeft, isTop]).toEqual([true, true, 'False', 'False'])
  })

  it('sees nothing where nothing is, black things only when they are near, and through glass', async () => {
    const nearest = async (...items) => (await look(`${start()}print(g.nearest(1))`, items)).printed[0]
    expect(await nearest()).toBe('400.0')
    expect(await nearest(block([400, 400, 20], [0, 1808, 2011]))).toBe('200.0')
    expect(await nearest(block([400, 400, 20], [0, 1808, 2011], { color: '#000000' }))).toBe('400.0')
    expect(await nearest(block([300, 300, 20], [0, 1858, 111], { material: 'glass' }))).toBe('400.0')
  })

  it('measures again and again, so many times a second as its driver asks', async () => {
    const program = `${start()}n = 0
t = time.ticks_ms()
while time.ticks_diff(time.ticks_ms(), t) < 1000:
    n += g._grids["1"].read()
    time.sleep_ms(2)
print(13 <= n <= 16)`
    expect((await look(program, [])).printed).toEqual(['True'])
  })

  it('takes a distance by hand for every direction', async () => {
    const { printed, states } = await look(`${start()}time.sleep_ms(400)\nside = 8\n${ALL}`, [], {
      speed: 1,
      act: (send, { is }, result) => {
        if (is !== 'states' || result.sent) return
        result.sent = true
        send({ do: 'set', device: 'grid', change: { source: 'hand', reading: 700 } })
      },
    })
    expect(JSON.parse(printed[0]).flat()).toEqual(Array(64).fill(70))
    expect(states.grid).toMatchObject({ source: 'hand', reading: 700, cells: null })
  })

  it('says it when the block names another chip than the part', async () => {
    const { end } = await look(start('VL53L8CX'), [])
    expect(end.error).toContain('is not a VL53L8CX, but a VL53L5CX or VL53L7CX')
  })
})
