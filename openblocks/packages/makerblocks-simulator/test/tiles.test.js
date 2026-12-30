import { describe, expect, it } from 'vitest'
import {
  addPiece,
  addTile,
  cellsOf,
  changeTile,
  COURSES,
  dressTiles,
  drawTile,
  EMPTY_ASSEMBLY,
  linkedTiles,
  makeCourse,
  moveRoute,
  nextTile,
  NO_TURN,
  openEnds,
  quarterTurn,
  readAssembly,
  readShapeUse,
  resizeRoute,
  shapeModule,
  shapeUse,
  snapTile,
  TILES,
} from '../src/index'
import { around, turned } from '../src/vectors'

const RIM = [0x9a, 0xa9, 0xbd]
const BLACK = [22, 24, 29]
const at = (assembly, id) => assembly.items.find((item) => item.id === id).place
const spot = (assembly, id) => at(assembly, id).at.map((n) => Math.round(n) + 0)
const wayOf = (assembly, id) => turned(at(assembly, id).turn, [0, 0, -1]).map((n) => Math.round(n) + 0)

// Tiles added by clicks, one after the other, each selected when it is there.
const route = (...kinds) =>
  kinds.reduce(
    ({ assembly, id }, kind) => {
      const next = nextTile(assembly, shapeUse(`tile-${kind}`), id)
      const use = next?.use ?? shapeUse(`tile-${kind}`)
      return addTile(assembly, use, next?.place ?? { at: [0, 0, 0], turn: NO_TURN }, next?.style)
    },
    { assembly: EMPTY_ASSEMBLY, id: null },
  )

describe('the drawings', () => {
  const colorAt = (kind, x, z, paint, isBelow) => {
    const side = 300 * cellsOf(kind)
    const { width, data } = drawTile(kind, side, paint, isBelow)
    const [across, deep] = [x, z].map((n) => Math.min(width - 1, Math.floor((n / side + 0.5) * width)))
    return Array.from(data.subarray((deep * width + across) * 4, (deep * width + across) * 4 + 3))
  }
  const EDGES = { front: [0, 1], back: [0, -1], left: [-1, 0], right: [1, 0] }

  it.each(Object.keys(TILES))('%s: a line at the sides it names, nowhere else at the edge', (kind) => {
    const { below, ends, high = [], shifts = {} } = TILES[kind]
    const cells = cellsOf(kind)
    for (const isBelow of below ? [false, true] : [false]) {
      const mine = ends.filter((side) => !below || high.includes(side) !== isBelow)
      const { width, data } = drawTile(kind, 300 * cells, {}, isBelow)
      for (const [side, [x, z]] of Object.entries(EDGES)) {
        const [far, shift] = [150 * cells - 0.3, 300 * (shifts[side] ?? 0)]
        const at = x === 0 ? [shift, z * far] : [x * far, shift]
        expect([side, colorAt(kind, ...at, {}, isBelow).join() === BLACK.join()]).toEqual([side, mine.includes(side)])
      }
      let edge = 0
      for (let i = 0; i < width; i++) {
        for (const point of [i, (width - 1) * width + i, i * width, i * width + width - 1])
          if (data[point * 4] < 30) edge++
      }
      // each line is 19 mm wide there
      const line = (19 * width) / (300 * cells)
      expect(Math.abs(edge - line * mine.length)).toBeLessThanOrEqual(3 * mine.length)
    }
  })

  it('left and right are the same tile in a mirror', () => {
    for (const [one, other] of [['curve-left', 'curve-right'], ['corner-left', 'corner-right'], ['branch-left', 'branch-right']]) {
      for (const [x, z] of [[-150 + 150 * Math.SQRT1_2 - 0, 150 - 150 * Math.SQRT1_2], [-60, 0], [0, 60], [40, -40]]) {
        expect(colorAt(`tile-${one}`, x, z)).toEqual(colorAt(`tile-${other}`, -x, z))
      }
    }
  }) // prettier-ignore

  it('a corner is sharp outside too', () => {
    expect(colorAt('tile-corner-left', 8, -8)).toEqual(BLACK)
    expect(colorAt('tile-corner-left', 12, -12)).toEqual([255, 255, 255])
  })

  it('the colour field has the colour of its tile', () => {
    expect(colorAt('tile-colour', 40, 0, { color: '#2a6fdb' })).toEqual([0x2a, 0x6f, 0xdb])
    expect(colorAt('tile-colour', 0, 0, { color: '#2a6fdb' })).toEqual(BLACK)
  })

  it('a line and the ground have the colours that were chosen; a road has its own', () => {
    const colors = { line: '#ffffff', ground: '#101010' }
    expect(colorAt('tile-straight', 0, 0, { colors })).toEqual([255, 255, 255])
    expect(colorAt('tile-straight', 40, 0, { colors })).toEqual([16, 16, 16])
    expect(colorAt('tile-straight', 40, 0, { look: 'road' })).toEqual([0x3f, 0x44, 0x4c])
    expect(colorAt('tile-straight', 140, 0, { look: 'road' })).toEqual([0x6f, 0xae, 0x5c])
    // neither: what a maze has
    expect(colorAt('tile-straight', 0, 0, { look: 'bare' })).toEqual([255, 255, 255])
  })

  it.each(Object.keys(TILES))('%s: its road leaves in the same places, and stays on the tile', (kind) => {
    const { ends, shifts = {} } = TILES[kind]
    const far = 150 * cellsOf(kind)
    // the grass, and the rim of a ramp
    const beside = [[0x6f, 0xae, 0x5c], RIM].map(String)
    const isRoad = (x, z) => !beside.includes(String(colorAt(kind, x, z, { look: 'road' })))
    for (const [side, [x, z]] of Object.entries(EDGES)) {
      for (let along = -far + 3; along < far; along += 6) {
        const isIn = ends.includes(side) && Math.abs(along - 300 * (shifts[side] ?? 0)) < 96
        const at = x === 0 ? [along, z * (far - 0.3)] : [x * (far - 0.3), along]
        if (kind !== 'tile-bridge') expect([side, along, isRoad(...at)]).toEqual([side, along, isIn])
      }
    }
  })

  it('a ramp and a bridge show where they end at their sides', () => {
    for (const kind of ['tile-ramp', 'tile-bridge']) {
      for (const x of [-148, 148]) expect(colorAt(kind, x, 40)).toEqual(RIM)
      expect(colorAt(kind, 143, 40)).toEqual([255, 255, 255])
    }
    expect(colorAt('tile-straight', 148, 40)).toEqual([255, 255, 255])
  })

  it('a green square stands before a crossing, on the side where the robot is to turn', () => {
    const GREEN = [0x2f, 0xa8, 0x4f]
    const marked = (marker) =>
      [-20, 20].map((x) => colorAt('tile-crossing', x, 20, { marker }).join() === GREEN.join())
    expect(marked(undefined)).toEqual([false, false])
    expect(marked('left')).toEqual([true, false])
    expect(marked('right')).toEqual([false, true])
    expect(marked('both')).toEqual([true, true])
    // and nowhere behind it
    expect(colorAt('tile-crossing', -20, -20, { marker: 'both' })).toEqual([255, 255, 255])
    expect(colorAt('tile-straight', -20, 20, { marker: 'both' })).toEqual([255, 255, 255])
  })
})

describe('a route made by clicks', () => {
  it('goes on from the end of the selected tile; left is left for the robot', () => {
    const { assembly } = route('start', 'straight', 'curve-left', 'straight', 'corner-right', 'finish')
    expect(assembly.items.map(({ id }) => spot(assembly, id))).toEqual([
      [0, 0, 0],
      [0, 0, -300],
      [0, 0, -600],
      [-300, 0, -600],
      [-600, 0, -600],
      [-600, 0, -900],
    ])
    expect(wayOf(assembly, 'tile+4')).toEqual([-1, 0, 0])
    expect(wayOf(assembly, 'tile+6')).toEqual([0, 0, -1])
    expect(openEnds(assembly)).toEqual([])
  })

  it('four curves close a ring', () => {
    const { assembly } = route('curve-left', 'curve-left', 'curve-left', 'curve-left')
    expect(openEnds(assembly)).toEqual([])
    expect(new Set(assembly.items.map(({ id }) => spot(assembly, id).join())).size).toBe(4)
  })

  it('after a dead end it goes on at the nearest open branch', () => {
    const { assembly, id } = route('straight', 'branch-left', 'end')
    expect(spot(assembly, id)).toEqual([0, 0, -600])
    // straight on is taken; so the left arm of the branch is next
    expect(nextTile(assembly, shapeUse('tile-straight'), id).place.at.map((n) => Math.round(n) + 0)).toEqual([
      -300, 0, -300,
    ])
  })

  it('takes the size of the tile it follows, and has no place without a tile', () => {
    const first = addPiece(EMPTY_ASSEMBLY, shapeUse('tile-straight', [200, 1, 200]), { at: [0, 0, 0], turn: NO_TURN })
    expect(nextTile(first.assembly, shapeUse('tile-wave'), null)).toMatchObject({
      use: 'tile-wave.200x1x200',
      place: { at: [0, 0, -200] },
    })
    expect(nextTile(EMPTY_ASSEMBLY, shapeUse('tile-wave'), null)).toBeNull()
    expect(nextTile(first.assembly, 'mat.600x1x400', null)).toBeNull()
  })

  it('follows a route that lies askew', () => {
    const first = addPiece(EMPTY_ASSEMBLY, shapeUse('tile-straight'), { at: [0, 0, 0], turn: around([0, 1, 0], 30) })
    const { place } = nextTile(first.assembly, shapeUse('tile-straight'), first.id)
    expect(place.at).toEqual([-150, 0, -259.808])
    expect(quarterTurn(place.turn, first.assembly.items[0].place.turn).map((n) => Math.abs(n).toFixed(6))).toEqual(
      place.turn.map((n) => Math.abs(n).toFixed(6)),
    )
  })
})

describe('a tile that is dragged', () => {
  const held = (kind, place, turn = 0) => {
    const { assembly } = route('straight')
    return addPiece(assembly, shapeUse(`tile-${kind}`), { at: place, turn: around([0, 1, 0], turn) })
  }

  it('snaps to the side of the nearest one, and not from far away', () => {
    const { assembly, id } = held('straight', [40, 0, -370])
    const { place, meets } = snapTile(assembly, id)
    expect(place.at).toEqual([0, 0, -300])
    expect(meets).toHaveLength(1)
    const away = held('straight', [200, 0, -500])
    expect(snapTile(away.assembly, away.id)).toBeNull()
  })

  it('keeps the way a person turned it; a new one turns so that the lines meet', () => {
    const { assembly, id } = held('straight', [0, 0, -310], 80)
    const kept = snapTile(assembly, id)
    expect(turned(kept.place.turn, [0, 0, -1]).map(Math.round).map(Math.abs)).toEqual([1, 0, 0])
    expect(kept.meets).toEqual([])
    expect(snapTile(assembly, id, true).meets).toHaveLength(1)
    // over its front side, so that it turns the robot to the left
    const curve = held('curve-left', [0, 0, -310], 80)
    expect(snapTile(curve.assembly, curve.id, true).meets[0].side).toBe('front')
  })

  it('goes on no place that has a tile', () => {
    const { assembly } = route('straight', 'straight', 'straight')
    const { assembly: more, id } = addPiece(assembly, shapeUse('tile-blank'), { at: [30, 0, -300], turn: NO_TURN })
    expect(snapTile(more, id)).toBeNull()
  })
})

describe('a whole route', () => {
  const { assembly } = route('straight', 'curve-left', 'straight')

  it('is what lies side by side', () => {
    const more = addPiece(assembly, shapeUse('tile-blank'), { at: [900, 0, 900], turn: NO_TURN }).assembly
    expect(linkedTiles(more, 'tile+3')).toEqual(['tile+3', 'tile+2', 'tile+1'])
    expect(linkedTiles(more, 'tile+4')).toEqual(['tile+4'])
  })

  it('moves and turns as one', () => {
    const moved = moveRoute(assembly, 'tile+1', { at: [100, 0, 50], turn: around([0, 1, 0], -90) })
    expect(['tile+1', 'tile+2', 'tile+3'].map((id) => spot(moved, id))).toEqual([[100, 0, 50], [400, 0, 50], [400, 0, -250]])
    expect(linkedTiles(moved, 'tile+1')).toHaveLength(3)
    expect(openEnds(moved)).toHaveLength(openEnds(assembly).length)
  }) // prettier-ignore

  it('changes its size as one, within the limits', () => {
    const small = resizeRoute(assembly, 'tile+1', 200)
    expect(['tile+1', 'tile+2', 'tile+3'].map((id) => spot(small, id))).toEqual([[0, 0, 0], [0, 0, -200], [-200, 0, -200]])
    expect(new Set(small.items.map(({ use }) => readShapeUse(use).size[0]))).toEqual(new Set([200]))
    expect(readShapeUse(resizeRoute(assembly, 'tile+1', 20).items[2].use).size).toEqual([100, 1, 100])
  }) // prettier-ignore

  it('is read back from a project', () => {
    const saved = JSON.stringify(assembly)
    expect(JSON.stringify(readAssembly(JSON.parse(saved)))).toBe(saved)
  })
})

describe('ramps, bridges and wide curves', () => {
  it('a ramp goes up, the next one down; a tile between them lies as high', () => {
    const { assembly } = route('straight', 'ramp', 'straight', 'bridge', 'ramp', 'straight')
    expect(assembly.items.map(({ id }) => spot(assembly, id))).toEqual([
      [0, 0, 0],
      [0, 0, -300],
      [0, 75, -600],
      [0, 0, -900],
      [0, 0, -1200],
      [0, 0, -1500],
    ])
    expect(wayOf(assembly, 'tile+2')).toEqual([0, 0, -1])
    // it is the same tile, turned around
    expect(wayOf(assembly, 'tile+5')).toEqual([0, 0, 1])
    expect(assembly.items.map(({ raised }) => raised === true)).toEqual([false, false, true, false, false, false])
    expect(linkedTiles(assembly, 'tile+1')).toHaveLength(6)
    // a new width: as many ramps high as before
    const small = resizeRoute(assembly, 'tile+3', 150)
    expect(small.items.map(({ place }) => place.at[1])).toEqual([0, 0, 38, 0, 0, 0])
    expect(linkedTiles(small, 'tile+1')).toHaveLength(6)
  })

  it('a route goes over a bridge, and another one under it', () => {
    const { assembly } = route('ramp', 'bridge', 'ramp')
    const low = openEnds(assembly, 'tile+2')
    expect(low.map(({ side, at: [, height] }) => [side, height])).toEqual([
      ['left', 0],
      ['right', 0],
    ])
    // on the floor a robot comes to a bridge from the side: it goes under it
    const under = route('straight', 'bridge')
    expect(spot(under.assembly, 'tile+2')).toEqual([0, 0, -300])
    expect(wayOf(under.assembly, 'tile+2')[2]).toBe(0)
  })

  it('a wide curve lies beside four tiles, and its line meets theirs', () => {
    const { assembly } = route('straight', 'wide-left', 'straight', 'wide-right', 'finish')
    expect(readShapeUse(assembly.items[1].use).size[0]).toBe(600)
    expect(assembly.items.map(({ id }) => spot(assembly, id))).toEqual([
      [0, 0, 0],
      [-150, 0, -450],
      [-600, 0, -600],
      [-1050, 0, -750],
      [-1200, 0, -1200],
    ])
    expect(linkedTiles(assembly, 'tile+5')).toHaveLength(5)
    // a curve of one tile becomes one: it still begins where the line before it ends
    const { assembly: small } = route('straight', 'curve-left')
    const wide = changeTile(small, 'tile+2', 'tile-wide-left')
    expect(spot(wide, 'tile+2')).toEqual([-150, 0, -450])
    expect(changeTile(wide, 'tile+2', 'tile-curve-left')).toEqual(small)
  })
})

describe('how tiles look', () => {
  it('the next tile takes over the look, not the marker and the square’s colour', () => {
    const { assembly, id } = route('straight', 'crossing')
    const dressed = dressTiles(assembly, [id], { look: 'road', colors: { ground: '#112233' }, high: 80 })
    const items = dressed.items.map((item) => (item.id === id ? { ...item, marker: 'left', color: '#ff0000' } : item))
    const next = nextTile({ ...dressed, items }, shapeUse('tile-straight'), id)
    expect(next.use).toBe('tile-straight.300x80x300')
    expect(next.style).toEqual({ look: 'road', colors: { ground: '#112233' }, high: 80 })
    // another look has its own colours; those of the walls stay
    const walled = dressTiles(dressed, [id], { colors: { wall: '#445566' } })
    expect(dressTiles(walled, [id], { look: 'line' }).items[1].colors).toEqual({ wall: '#445566' })
  })

  it('walls stand where no line leaves the tile', () => {
    const wallsAt = (kind) => {
      const { isZone, shape } = shapeModule(`${kind}.300x80x300`)
      const isIn = (x, z) =>
        shape.some(({ at, box, yaw = 0 }) => {
          if (!box) return false
          const [across, , deep] = turned(around([0, 1, 0], -yaw), [x - at[0], 0, z - at[2]])
          return Math.abs(across) <= box[0] / 2 && Math.abs(deep) <= box[2] / 2
        })
      const sides = { front: [0, 145], back: [0, -145], left: [-145, 0], right: [145, 0] }
      return { isZone, closed: Object.keys(sides).filter((side) => isIn(...sides[side])) }
    }
    expect(wallsAt('tile-corner-left')).toEqual({ closed: ['back', 'right'] })
    expect(wallsAt('tile-end').closed).toEqual(['back', 'left', 'right'])
    expect(wallsAt('tile-crossing').closed).toEqual([])
    // nothing to touch: an open place, and tiles whose use has no walls
    expect(shapeModule('tile-blank.300x80x300').isZone).toBe(true)
    expect(shapeModule('tile-end.300x1x300').isZone).toBe(true)
    // a ramp never has any
    expect(readShapeUse('tile-ramp.300x80x300').size).toEqual([300, 1, 300])
  })

  it('a project keeps it, without what is none', () => {
    const { assembly } = route('crossing')
    const own = { look: 'road', marker: 'both', colors: { line: '#ff0000', wall: '#00ff00' } }
    const dressed = { ...assembly, items: [{ ...assembly.items[0], ...own }] }
    expect(readAssembly(JSON.parse(JSON.stringify(dressed)))).toEqual(dressed)
    const broken = { look: 'river', marker: 'up', colors: { line: 'red', sky: '#0000ff' } }
    expect(readAssembly({ ...assembly, items: [{ ...assembly.items[0], ...broken }] })).toEqual(assembly)
  })
})

describe('courses', () => {
  const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const kinds = ({ items }) => items.map(({ use }) => use.split('.')[0].slice(5))

  it.each(['ring', 'eight'])('%s: goes round, without an end', (name) => {
    const course = makeCourse(name)
    expect(openEnds(course)).toEqual([])
    expect(linkedTiles(course, 'tile+1')).toHaveLength(course.items.length)
    expect(kinds(course)).not.toContain('finish')
  })

  it.each(COURSES.slice(2))('%s: one start, one finish, no line that ends in nothing', (name) => {
    for (let seed = 1; seed <= 12; seed++) {
      for (const style of [{}, { look: 'bare', high: 80 }]) {
        const course = makeCourse(name, { random: seeded(seed * 7919), style, cell: 200 })
        const all = kinds(course)
        expect(all[0]).toBe('start')
        expect(all.filter((kind) => kind === 'finish')).toHaveLength(1)
        expect(openEnds(course)).toEqual([])
        expect(linkedTiles(course, 'tile+1')).toHaveLength(course.items.length)
        // as long as the level says
        expect(course.items.length).toBeGreaterThanOrEqual({ easy: 9, medium: 12, hard: 14, maze: 25 }[name] ?? 13)
        if (name === 'maze') expect(all).toHaveLength(25)
      }
    }
  })

  it('a crossing on the way says where to turn', () => {
    const { items } = makeCourse('challenge')
    expect(items.flatMap(({ use, marker }) => (marker ? [`${use.split('.')[0]} ${marker}`] : []))).toEqual([
      'tile-branch-left left',
      'tile-crossing right',
      'tile-fork right',
    ])
  })
})
