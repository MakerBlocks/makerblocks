import { describe, expect, it } from 'vitest'
import {
  addPiece,
  drawPicture,
  EMPTY_ASSEMBLY,
  linkedTiles,
  moveRoute,
  nextTile,
  NO_TURN,
  openEnds,
  quarterTurn,
  readAssembly,
  readShapeUse,
  resizeRoute,
  shapeUse,
  snapTile,
  TILES,
} from '../src/index'
import { around, turned } from '../src/vectors'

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
      return addPiece(assembly, use, next?.place ?? { at: [0, 0, 0], turn: NO_TURN })
    },
    { assembly: EMPTY_ASSEMBLY, id: null },
  )

describe('the drawings', () => {
  const colorAt = (kind, x, z, color) => {
    const { width, data } = drawPicture(kind, 300, 300, color)
    const [across, deep] = [x, z].map((n) => Math.min(width - 1, Math.floor((n / 300 + 0.5) * width)))
    return Array.from(data.subarray((deep * width + across) * 4, (deep * width + across) * 4 + 3))
  }
  const SIDES = { front: [0, 149.7], back: [0, -149.7], left: [-149.7, 0], right: [149.7, 0] }

  it.each(Object.keys(TILES))('%s: a line at the middle of the sides it names, nowhere else at the edge', (kind) => {
    const { width, data } = drawPicture(kind, 300, 300)
    for (const [side, [x, z]] of Object.entries(SIDES)) {
      expect([side, colorAt(kind, x, z).join() === BLACK.join()]).toEqual([side, TILES[kind].ends.includes(side)])
    }
    let edge = 0
    for (let i = 0; i < width; i++) {
      for (const point of [i, (width - 1) * width + i, i * width, i * width + width - 1])
        if (data[point * 4] < 30) edge++
    }
    // each line is 19 mm wide there
    const line = (19 * width) / 300
    expect(Math.abs(edge - line * TILES[kind].ends.length)).toBeLessThanOrEqual(3 * TILES[kind].ends.length)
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
    expect(colorAt('tile-colour', 40, 0, '#2a6fdb')).toEqual([0x2a, 0x6f, 0xdb])
    expect(colorAt('tile-colour', 0, 0, '#2a6fdb')).toEqual(BLACK)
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
