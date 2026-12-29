import { afterEach, describe, expect, it } from 'vitest'
import {
  addModel,
  addPiece,
  changeItem,
  EMPTY_ASSEMBLY,
  fitAssembly,
  forRun,
  modulesWith,
  OBJECTS,
  outlineOf,
  pictureOf,
  readAssembly,
  readThingUse,
  removeItem,
  roomOf,
  thingModule,
  thingUse,
} from '../src/index'
import { loadPhysics } from '../src/load-physics'
import { Physics } from '../src/physics'

const FLAT = [0, 0, 0, 1]
const free = (id, use, at, more = {}) => ({ id, use, place: { at, turn: FLAT }, ...more })

let physics = null
afterEach(() => {
  physics?.delete()
  physics = null
})
const worldOf = async (items, models) => {
  physics = new Physics(await loadPhysics(), { assembly: { version: 1, items, models }, modules: {} })
  return physics
}
const goOn = (ms) => physics.advance(physics.time + ms, Infinity, () => undefined)
const at = (id) => physics.poses()[id].at

// The triangles of a box.
const box = ([x, y, z], [w, h, d], color = [0, 0, 255]) => {
  const points = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [x + (n & 1) * w, y + ((n >> 1) & 1) * h, z + (n >> 2) * d])
  const corners = [0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6]
  return { points: points.flat(), corners, colors: Array.from({ length: 12 }, () => color).flat() }
} // prettier-ignore

const FILE = 'data:model/stl;base64,AAAA'
const model = (drawn, more = {}) => ({
  name: 'Thing',
  file: FILE,
  size: [100, 50, 60],
  scale: 1,
  shift: [0, 0, 0],
  lumps: outlineOf(drawn),
  ...more,
})
/** An arch: something fits under it. */
const ARCH = model([
  box([-50, 0, -30], [10, 40, 60]),
  box([40, 0, -30], [10, 40, 60]),
  box([-50, 40, -30], [100, 10, 60], [255, 0, 0]),
])

describe('ready-made objects', () => {
  it('are as large as their files say, and stand on the table', () => {
    for (const [kind, module] of Object.entries(OBJECTS)) {
      const { width, bodies } = pictureOf(module)
      const seen = bodies.flatMap(({ points, round = 0 }) =>
        points.flatMap(([x, y]) => [[x - round / 2, y - round / 2], [x + round / 2, y + round / 2]]),
      ) // prettier-ignore
      const [xs, ys] = [0, 1].map((i) => seen.map((point) => point[i]))
      expect([kind, Math.min(...ys)]).toEqual([kind, 0])
      expect([kind, Math.round(Math.max(...ys))]).toEqual([kind, module.size[1]])
      expect([kind, Math.round(Math.max(...xs) - Math.min(...xs))]).toEqual([kind, width])
    }
  })

  it('come in any size, the same module each time', () => {
    expect(thingUse('cup')).toBe('cup.64')
    expect(readThingUse('cup.128')).toEqual({ kind: 'cup', longest: 128 })
    expect(thingModule('cup.128').size).toEqual([112, 128, 112])
    expect(thingModule('cup.128').shape[0]).toMatchObject({ tube: [112, 100, 128], at: [0, 64, 0] })
    expect(thingModule('cup.128')).toBe(thingModule('cup.128'))
    for (const use of ['cup', 'cup.4', 'cup.99999', 'cup.x', 'toString.50', 'model-own1.50'])
      expect(thingModule(use)).toBeUndefined()
  })

  it('stay as they stand', async () => {
    const kinds = Object.keys(OBJECTS)
    await worldOf(kinds.map((kind, i) => free(`${kind}+1`, thingUse(kind), [i * 600, 0, 0])))
    goOn(1500)
    kinds.forEach((kind, i) => {
      const [x, y, z] = at(`${kind}+1`)
      expect([kind, Math.hypot(x - i * 600, y, z) < 1]).toEqual([kind, true])
    })
  })

  it('a ball falls into the cup and comes to lie on its floor', async () => {
    await worldOf([
      free('cup+1', thingUse('cup'), [0, 0, 0]),
      free('sphere+1', 'sphere.20x20x20', [5, 90, 0]),
      free('sphere+2', 'sphere.20x20x20', [60, 90, 0]),
    ])
    goOn(2000)
    expect(Math.hypot(at('sphere+1')[0] - at('cup+1')[0], at('sphere+1')[2] - at('cup+1')[2])).toBeLessThan(16)
    expect(at('sphere+1')[1]).toBeGreaterThan(2)
    expect(at('sphere+1')[1]).toBeLessThan(6)
  })
})

describe('own models', () => {
  const { assembly, use } = addModel(EMPTY_ASSEMBLY, ARCH)
  const { assembly: made, id } = addPiece(assembly, use, { at: [0, 0, 0], turn: FLAT })

  it('go with the project as long as something is made of them', () => {
    expect([use, id]).toEqual(['model-own1.100', 'model-own1+1'])
    expect(addModel(made, { ...ARCH })).toEqual({ assembly: made, use })
    expect(addModel(made, { ...ARCH, file: `${FILE}AAAA` }).use).toBe('model-own2.100')
    const moduleOf = modulesWith({}, made.models)
    expect(fitAssembly(made, [], moduleOf)).toBe(made)
    expect(changeItem(made, id, { use: 'model-own1.200' }).models).toBe(made.models)
    expect(readAssembly(JSON.parse(JSON.stringify(made)))).toEqual(made)
    expect(removeItem(made, id, moduleOf).models).toBeUndefined()
    expect(forRun(made).models.own1.file).toBeUndefined()
    expect(forRun(made).models.own1.lumps).toHaveLength(3)
  })

  it('are left out where a file is odd, with the items made of them', () => {
    const read = (change) => {
      const raw = JSON.parse(JSON.stringify(made))
      raw.models.own1 = { ...raw.models.own1, ...change }
      const found = readAssembly(raw)
      return fitAssembly(found, [], modulesWith({}, found.models)).items.length
    }
    expect(read({})).toBe(1)
    const odd = [
      { file: 'https://example.org/a.glb' },
      { file: 'data:text/html;base64,AAAA' },
      { size: [0, 0, 0] },
      { scale: 0 },
      { lumps: [] },
      { lumps: [{ points: [1, 2, 3], color: '#ffffff' }] },
      { lumps: [{ points: Array(12).fill('1'), color: '#ffffff' }] },
      { lumps: Array(65).fill(ARCH.lumps[0]) },
      { movers: [{ lumps: ARCH.lumps, path: [1, 2, 3] }] },
    ]
    for (const change of odd) expect([change, read(change)]).toEqual([change, 0])
  })

  it('are what they look like for a ball and for a sensor, in any size', async () => {
    const big = changeItem(made, id, { use: 'model-own1.200' })
    const module = modulesWith({}, big.models)('model-own1.200')
    expect(roomOf(module, { at: [0, 0, 0], turn: FLAT })).toEqual({ least: [-100, 0, -60], most: [100, 100, 60] })
    await worldOf(
      [...big.items, free('sphere+1', 'sphere.20x20x20', [0, 130, 0]), free('block+1', 'block.30x30x30', [0, 0, 0])],
      forRun(big).models,
    )
    goOn(1500)
    // on the roof, and the block still under it
    expect(at('sphere+1')[1]).toBeCloseTo(100, 0)
    expect(Math.hypot(...at('block+1'))).toBeLessThan(1)
    expect(physics.look([-90, 200, 0], [0, -1, 0], null)).toMatchObject({ item: id, color: '#ff0000' })
    expect(physics.look([-300, 40, 0], [1, 0, 0], null)).toMatchObject({ item: id, color: '#0000ff' })
    expect(physics.look([-300, 40, 0], [1, 0, 0], null).away).toBeCloseTo(200, 0)
  })

  it('an animation goes on with the simulated time and pushes what is in its way', async () => {
    // to the right and back, 100 mm in a second
    const path = Array.from({ length: 40 }, (_, i) => [i < 20 ? i * 5 : (40 - i) * 5, 0, 0, 0, 0, 0, 1]).flat()
    const lumps = outlineOf([box([-50, 0, -30], [10, 30, 60])])
    const moving = addModel(EMPTY_ASSEMBLY, { ...ARCH, lumps: [], movers: [{ lumps, path }] })
    const { assembly: all, id: slider } = addPiece(moving.assembly, moving.use, { at: [0, 0, 0], turn: FLAT })
    expect(readAssembly(JSON.parse(JSON.stringify(all)))).toEqual(all)
    await worldOf([...all.items, free('block+1', 'block.30x30x30', [0, 0, 0])], forRun(all).models)
    const near = () => physics.look([-300, 15, 0], [1, 0, 0], null).away
    goOn(20)
    expect(near()).toBeCloseTo(252, 0)
    goOn(980)
    expect(near()).toBeCloseTo(350, -1)
    expect(at('block+1')[0]).toBeGreaterThan(70)
    goOn(900)
    expect(near()).toBeCloseTo(260, 0)
    expect(at(slider)).toEqual([0, 0, 0])
    expect(physics.isAtRest).toBe(false)
  })
})
