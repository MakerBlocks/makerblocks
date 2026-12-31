import { describe, expect, test } from 'vitest'
import { MODULES, parseModule } from '../src/index'

describe('modules', () => {
  test('every inner module of a bundled one is there', () => {
    for (const module of Object.values(MODULES)) {
      for (const inner of Object.values(module.modules)) expect(MODULES).toHaveProperty(inner.use)
    }
    expect(MODULES['esp32-s3-devkitc-1'].modules.boot.name).toBe('BOOT')
  })

  test('the size of a spot is a width and a height, also where the file gives one number', () => {
    for (const { spots } of Object.values(MODULES)) {
      for (const { size } of Object.values(spots)) {
        if (size !== undefined) expect(size).toEqual([expect.any(Number), expect.any(Number)])
      }
    }
    expect(MODULES.relay.spots.light.size).toEqual([3.2, 3.2])
  })

  test('a mistake in a file is named', () => {
    expect(() => parseModule('x', 'size: [1, 1, 1]')).toThrow('module x: "module: 1" is missing')
    expect(() => parseModule('x', 'module: 1\nsize: [1, 1]')).toThrow('"size" must be three numbers')
    expect(() => parseModule('x', 'module: 1\nsize: [1, 1, 1]\nbehaviour: { is: magic }')).toThrow(
      'no behaviour "magic"',
    )
    expect(() => parseModule('x', 'module: 1\nsize: [1, 1, 1]\ncode: x')).toThrow('unknown key "code"')
    expect(() => parseModule('x', 'module: 1\nsize: [1, 1, 1]\nseen: behind')).toThrow('cannot be seen from "behind"')
    expect(() =>
      parseModule(
        'x',
        'module: 1\nsize: [1, 1, 1]\nspots: { a: { kind: spindle, at: [0, 0, 0], arm: [{ box: [1, 1, 1] }] } }',
      ),
    ).toThrow('a body needs "at"')
  })
})
