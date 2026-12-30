import { describe, expect, test } from 'vitest'
import {
  addPiece,
  allowedSize,
  changeItem,
  EMPTY_ASSEMBLY,
  fitAssembly,
  jointsOf,
  modulesWith,
  NO_TURN,
  readAssembly,
  readShapeUse,
  shapeModule,
  SHAPES,
  shapeUse,
  weightOf,
} from '../src/index'

const moduleOf = modulesWith({})
const FREE = { at: [0, 0, 0], turn: NO_TURN }

describe('objects of the world', () => {
  test('each kind is a module as large as its use says', () => {
    for (const kind of Object.keys(SHAPES)) {
      const use = shapeUse(kind)
      expect(readShapeUse(use)).toEqual({ kind, size: SHAPES[kind].size })
      // but for a ramp and a bridge, which rise
      const [wide, high, deep] = SHAPES[kind].size
      const isHigh = kind === 'tile-ramp' || kind === 'tile-bridge'
      expect(shapeModule(use).size).toEqual([wide, isHigh ? 75 : high, deep])
      expect(shapeModule(use)).toBe(shapeModule(use))
    }
    for (const use of ['beam-5', 'block', 'block.1x2', 'toString.1x2x3', 'block.99999x1x1']) {
      expect(readShapeUse(use)).toBeNull()
    }
  })

  test('a size is one the kind can have', () => {
    expect(allowedSize('sphere', [40, 10, 10])).toEqual([40, 40, 40])
    expect(allowedSize('pole', [12.4, 9999, 3])).toEqual([12, 600, 12])
    expect(allowedSize('base', [100, 6, 70])).toEqual([104, 6, 72])
    expect(allowedSize('picture', [90, 10, 90])).toEqual([90, 30, 6])
    expect(readShapeUse('block.0001x30x30').size).toEqual([5, 30, 30])
  })

  test('only what stands or is fixed snaps; a plate is full of places', () => {
    const joints = (kind, size) => jointsOf(shapeModule(shapeUse(kind, size)))
    expect(joints('block')).toEqual([])
    expect(joints('wall')).toHaveLength(1)
    expect(joints('picture')).toHaveLength(1)
    expect(joints('base', [16, 6, 24]).map(({ at }) => at)).toEqual([
      [-4, 6, -8],
      [4, 6, -8],
      [-4, 6, 0],
      [4, 6, 0],
      [-4, 6, 8],
      [4, 6, 8],
    ])
  })

  test('its weight comes from its size and material', () => {
    expect(weightOf(moduleOf('block.100x100x100'))).toBeCloseTo(600)
    expect(weightOf(moduleOf('block.100x100x100'), 'steel')).toBeCloseTo(7800)
    expect(weightOf(moduleOf('sphere.20x20x20'), 'rubber')).toBeCloseTo(4.6, 1)
    expect(weightOf(moduleOf('goal.80x40x80'))).toBe(0)
    expect(weightOf(moduleOf('cup.64'))).toBeCloseTo(28.8 + 5.7, 0)
  })

  test('it keeps its id when it changes, and stays with the project', () => {
    const { assembly, id } = addPiece(EMPTY_ASSEMBLY, shapeUse('block'), FREE)
    expect(id).toBe('block+1')
    const made = changeItem(assembly, id, { use: shapeUse('block', [50, 5, 5]), material: 'ice', fixed: true })
    expect(addPiece(made, shapeUse('block'), FREE).id).toBe('block+2')
    expect(fitAssembly(made, [], moduleOf)).toBe(made)
    expect(readAssembly(JSON.parse(JSON.stringify(made)))).toEqual(made)
    const [item] = made.items
    const odd = readAssembly({ version: 1, items: [{ ...item, material: 'toString', fixed: 'yes' }] })
    expect(odd.items[0]).toEqual({ id: 'block+1', use: 'block.50x5x5', place: FREE })
  })
})
