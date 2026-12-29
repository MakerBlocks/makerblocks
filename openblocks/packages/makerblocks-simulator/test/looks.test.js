import { describe, expect, test } from 'vitest'
import { FINISHES, LOOK_IDS, MODULES, parseModule } from '../src/index'

const lookIn = (list) => parseModule('x', `module: 1\nsize: [1, 1, 1]\nlook:\n${list}`).look
const near = (vector) => vector.map((n) => expect.closeTo(n, 5))

describe('looks', () => {
  test('a look of its own is drawn instead of the shape, which stays what is touched', () => {
    const { look, shape } = MODULES['push-button']
    expect(shape).toHaveLength(1)
    expect(look.length).toBeGreaterThan(5)
    expect(MODULES.led.look).toBeUndefined()
  })

  test('every part of a bundled look has a place, a colour and a finish', () => {
    expect(LOOK_IDS).toContain('button-6mm')
    for (const { look = [] } of Object.values(MODULES)) {
      for (const { at, turn, color, finish } of look) {
        expect([...at, ...turn].every(Number.isFinite)).toBe(true)
        expect(color).toMatch(/^#[0-9a-f]{6}$/)
        expect(FINISHES).toContain(finish)
      }
    }
  })

  test('a row of parts, and a look that is used, are parts in their places', () => {
    const row = lookIn("  - { box: [1, 1, 1], at: [1, 2, 3], color: '#000000', count: 3, step: [2.54, 0, 0] }")
    expect(row.map(({ at }) => at[0])).toEqual([1, 3.54, 6.08])
    expect(row[0]).toMatchObject({ box: [1, 1, 1], finish: 'matt' })

    // the grille of a sonar's can is 10.1 mm above its board: here the board faces down, or to the front
    const grille = (more) => lookIn(`  - { use: sonar-can, at: [5, 20, 0], ${more} }`).find((part) => part.grille)
    expect(grille('axis: [0, -1, 0]').at).toEqual(near([5, 9.9, 0]))
    expect(grille('axis: [0, 0, 1]').at).toEqual(near([5, 20, 10.1]))
  })

  test('what lies on an underside is as it is seen from below', () => {
    const boot = MODULES['spotpear-c3-minitv-144'].look.find(({ print }) => print === 'BOOT')
    // right of the middle from above, below the board, near the USB socket
    expect(boot.at).toEqual(near([10.8, 9.98, 13.2]))
  })

  test('a mistake is named', () => {
    expect(() => lookIn('  - { use: nothing, at: [0, 0, 0] }')).toThrow('module x: no look "nothing"')
    expect(() => lookIn("  - { box: [1, 1, 1], color: '#000000' }")).toThrow('a part of a look needs "at"')
    expect(() => lookIn("  - { cube: 1, at: [0, 0, 0], color: '#000000' }")).toThrow('needs "use" or one of box')
    expect(() => lookIn('  - { box: [1, 1, 1], at: [0, 0, 0] }')).toThrow('a box needs "color"')
    expect(() => lookIn("  - { sphere: 1, at: [0, 0, 0], color: '#000000', finish: gold }")).toThrow(
      'no finish "gold"',
    )
    expect(() => lookIn("  - { plate: [1, 1, 1], at: [0, 0, 0], color: '#000000', holes: [[1, 2]] }")).toThrow(
      'a hole is three to five numbers',
    )
    expect(() =>
      parseModule('x', 'module: 1\nsize: [1, 1, 1]\nmaterial: wood\nlook: [{ use: button-6mm, at: [0, 0, 0] }]'),
    ).toThrow('has no "look"')
  })
})
