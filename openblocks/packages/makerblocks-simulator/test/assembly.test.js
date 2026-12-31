import { describe, expect, test } from 'vitest'
import {
  addPiece,
  allowedRoll,
  around,
  bestJoin,
  changeItem,
  EMPTY_ASSEMBLY,
  fitAssembly,
  forRun,
  groupOf,
  isFixed,
  joinedPose,
  jointsOf,
  moveItem,
  MODULES,
  NO_TURN,
  PIECES,
  posesOf,
  raiseItem,
  readAssembly,
  removeItem,
  roomOf,
  roomOfGroup,
  scattered,
  showPicture,
  shownOn,
  standItem,
  takenJoints,
  turned,
} from '../src/index'

// prettier-ignore

const moduleOf = (use) => MODULES[use]
const close = (vector) => vector.map((n) => expect.closeTo(n, 5))
const FREE = { at: [0, 0, 0], turn: NO_TURN }
const build = (...places) =>
  places.reduce((assembly, [use, place]) => addPiece(assembly, use, place).assembly, EMPTY_ASSEMBLY)
const joint = (use, name) => jointsOf(MODULES[use]).find((j) => j.name === name)

// Where a joint of an item is and points in the world.
const inWorld = (assembly, id, name, driveOf) => {
  const pose = posesOf(assembly, moduleOf, driveOf).get(id)
  const { at, axis } = joint(assembly.items.find((item) => item.id === id).use, name)
  const place = turned(pose.turn, at)
  return { at: place.map((n, i) => n + pose.at[i]), axis: turned(pose.turn, axis) }
}

describe('joints', () => {
  test('the holes of a beam are numbered; a part without anchors has its base', () => {
    const names = jointsOf(MODULES['beam-3']).map(({ name }) => name)
    expect(names).toEqual([
      ...['top', 'bottom', 'front', 'back'].flatMap((side) => [1, 2, 3].map((n) => `${side}.${n}`)),
      'left',
      'right',
    ])
    expect(joint('beam-3', 'top.3').at).toEqual([8, 8, 0])
    expect(jointsOf(MODULES.ssd1306).map(({ name }) => name)).toEqual(['base'])
  })

  test('the pieces: each is a module, its anchors sit on its outside and point outwards', () => {
    expect(PIECES.every((id) => id in MODULES)).toBe(true)
    for (const id of [...PIECES, 'servo']) {
      const [width, height, depth] = MODULES[id].size
      for (const { name, at, axis } of jointsOf(MODULES[id])) {
        const middle = [at[0], at[1] - height / 2, at[2]]
        const where = `${id} ${name}`
        expect(Math.abs(at[0]) <= width / 2 && at[1] >= 0 && at[1] <= height, where).toBe(true)
        expect(Math.abs(at[2]) <= depth / 2, where).toBe(true)
        // the bracket's and the housing's inner sides look inwards
        if (!/bracket inside|bracket top|housing floor/.test(where))
          expect(middle[0] * axis[0] + middle[1] * axis[1] + middle[2] * axis[2], where).toBeGreaterThan(0)
      }
    }
  })
})

describe('an assembly', () => {
  test('every pair of joints meets face to face, whatever the turn', () => {
    const sides = ['top.2', 'bottom.1', 'front.3', 'back.1', 'left', 'right']
    const host = { at: [10, 20, 30], turn: around([0.6, 0, 0.8], 35) }
    for (const spot of sides) {
      for (const by of sides) {
        for (const roll of [0, 45, -90, 180]) {
          const made = build(['beam-3', host], ['beam-3', { to: 'beam-3+1', spot, by, roll }])
          const [a, b] = [inWorld(made, 'beam-3+1', spot), inWorld(made, 'beam-3+2', by)]
          expect(b.at).toEqual(close(a.at))
          expect(b.axis).toEqual(close(a.axis.map((n) => -n)))
        }
      }
    }
  })

  test('without a roll a piece keeps its own direction on top of another', () => {
    const made = build(['beam-9', FREE], ['beam-3', { to: 'beam-9+1', spot: 'top.1', by: 'bottom.2', roll: 0 }])
    const { at, turn } = posesOf(made, moduleOf).get('beam-3+1')
    expect(at).toEqual(close([-32, 8, 0]))
    expect(turned(turn, [1, 2, 3])).toEqual(close([1, 2, 3]))
  })

  test('a servo swings what sits on its spindle, and what sits on that', () => {
    const made = build(
      ['servo', FREE],
      ['beam-9', { to: 'servo+1', spot: 'spindle', by: 'bottom.1', roll: 0 }],
      ['ball', { to: 'beam-9+1', spot: 'top.9', by: 'bottom', roll: 0 }],
    )
    const ballAt = (angle) => posesOf(made, moduleOf, () => angle).get('ball+1').at
    expect(ballAt(0)).toEqual(close([69.5, 36.5, 0]))
    // counter-clockwise from above: from the right to the back
    expect(ballAt(90)).toEqual(close([5.5, 36.5, -64]))
  })

  test('a piece that snaps keeps the way it faces, with the anchor nearest to the hand', () => {
    const join = (use, turn, grab, name, isFree) =>
      bestJoin(MODULES[use], turn, grab, FREE, joint('beam-9', name), isFree)
    expect(join('beam-5', NO_TURN, [-17, 8, 0], 'top.4')).toEqual({ by: 'bottom.1', roll: 0 })
    expect(join('beam-5', NO_TURN, [-17, 8, 0], 'top.4', (anchor) => anchor !== 'bottom.1').by).toBe('bottom.2')
    expect(join('beam-5', NO_TURN, [0, 8, 0], 'left')).toEqual({ by: 'right', roll: 0 })
    const across = around([0, 1, 0], 90)
    const { by, roll } = join('beam-5', across, [0, 8, 0], 'top.4')
    const { turn } = joinedPose(FREE, joint('beam-9', 'top.4'), joint('beam-5', by), roll)
    expect(turned(turn, [1, 0, 0])).toEqual(close(turned(across, [1, 0, 0])))
    // a ball has two anchors, a screen one: it turns as it must
    expect(join('ssd1306', NO_TURN, [0, 0, 0], 'front.3').by).toBe('base')
    expect(join('ssd1306', NO_TURN, [0, 0, 0], 'front.3', () => false)).toBeNull()
  })

  test('a hinge keeps to its limits', () => {
    expect(allowedRoll(joint('hinge', 'swivel'), 170)).toBe(120)
    expect(allowedRoll(joint('beam-3', 'left'), 270)).toBe(-90)
  })

  test('nothing is joined to itself; what is joined goes along', () => {
    const made = build(['beam-5', FREE], ['beam-3', { to: 'beam-5+1', spot: 'left', by: 'right', roll: 0 }])
    expect(moveItem(made, 'beam-5+1', { to: 'beam-3+1', spot: 'left', by: 'right', roll: 0 })).toBe(made)
    const moved = moveItem(made, 'beam-5+1', { at: [0, 0, 50], turn: NO_TURN })
    expect(posesOf(moved, moduleOf).get('beam-3+1').at).toEqual(close([-32, 0, 50]))
    expect(groupOf(made, 'beam-5+1')).toEqual(['beam-5+1', 'beam-3+1'])
    expect([...takenJoints(made)]).toEqual(['beam-5+1:left', 'beam-3+1:right'])
  })

  test('what was joined to a removed piece stays where it was', () => {
    const made = build(
      ['beam-5', FREE],
      ['post', { to: 'beam-5+1', spot: 'top.1', by: 'bottom', roll: 0 }],
      ['ball', { to: 'post+1', spot: 'top', by: 'bottom', roll: 0 }],
    )
    const left = removeItem(made, 'post+1', moduleOf)
    expect(left.items.map(({ id }) => id)).toEqual(['beam-5+1', 'ball+1'])
    expect(left.items[1].place.at).toEqual(close([-16, 32, 0]))
  })

  test('the parts of the diagram get places that do not overlap, and leave with it', () => {
    const wired = [
      { id: 'board', use: 'esp32-s3-devkitc-1' },
      ...['servo', 'neopixel', 'ssd1306', 'led', 'potentiometer'].map((use) => ({ id: `${use}-1`, use })),
    ]
    const fitted = fitAssembly(EMPTY_ASSEMBLY, wired, moduleOf)
    const rooms = [...posesOf(fitted, moduleOf)].map(([, pose], i) => roomOf(MODULES[wired[i].use], pose))
    rooms.forEach((a, i) =>
      rooms.slice(i + 1).forEach((b) => {
        const apart = [0, 2].some((axis) => a.least[axis] >= b.most[axis] || b.least[axis] >= a.most[axis])
        expect(apart).toBe(true)
      }),
    )
    expect(fitAssembly(fitted, wired, moduleOf)).toBe(fitted)
    const mounted = addPiece(fitted, 'beam-3', { to: 'servo-1', spot: 'spindle', by: 'bottom.1', roll: 0 }).assembly
    const at = posesOf(mounted, moduleOf).get('beam-3+1').at
    const less = fitAssembly(
      mounted,
      wired.filter(({ use }) => use !== 'servo'),
      moduleOf,
    )
    expect(less.items.some(({ id }) => id === 'servo-1')).toBe(false)
    expect(less.items.find(({ id }) => id === 'beam-3+1').place.at).toEqual(at)
  })

  test('a construction stands on the floor with its lowest piece', () => {
    const upright = build(['beam-5', { at: [12, 0, 7], turn: around([0, 0, 1], 90) }])
    const pose = posesOf(standItem(upright, 'beam-5+1', moduleOf), moduleOf).get('beam-5+1')
    expect(roomOf(MODULES['beam-5'], pose).least[1]).toBeCloseTo(0)
    // a ball under a beam lifts the beam, whichever of them was moved
    const legged = build(['beam-5', FREE], ['ball', { to: 'beam-5+1', spot: 'bottom.1', by: 'top', roll: 0 }])
    const stood = standItem(legged, 'ball+1', moduleOf)
    expect(stood.items[0].place.at[1]).toBeCloseTo(16)
    expect(standItem(stood, 'beam-5+1', moduleOf)).toBe(stood)
  })

  test('what was lifted keeps its height until it is put down or joined', () => {
    const on = { to: 'beam-5+1', spot: 'top.5', by: 'bottom', roll: 0 }
    const built = build(['beam-5', FREE], ['ball', on])
    const least = (assembly, id = 'beam-5+1') => roomOfGroup(assembly, id, moduleOf).least[1]
    const up = raiseItem(built, 'beam-5+1', 40, moduleOf)
    expect(least(up)).toBeCloseTo(40)
    expect(standItem(up, 'ball+1', moduleOf)).toBe(up)
    // moved, turned and saved it is still up
    const moved = moveItem(up, 'beam-5+1', { at: [9, up.items[0].place.at[1], 9], turn: around([0, 1, 0], 45) })
    expect(standItem(moved, 'beam-5+1', moduleOf)).toBe(moved)
    expect(readAssembly(JSON.parse(JSON.stringify(moved)))).toEqual(moved)
    // but nothing goes through the table
    const under = moveItem(up, 'beam-5+1', { at: [0, -30, 0], turn: NO_TURN })
    expect(least(standItem(under, 'beam-5+1', moduleOf))).toBeCloseTo(0)
    expect(raiseItem(moved, 'beam-5+1', 0, moduleOf).items[0]).toEqual({
      id: 'beam-5+1',
      use: 'beam-5',
      place: { at: close([9, 0, 9]), turn: around([0, 1, 0], 45) },
    })
    // what is joined has no height of its own
    expect(raiseItem(built, 'ball+1', 40, moduleOf)).toBe(built)
    const freed = raiseItem(moveItem(built, 'ball+1', FREE), 'ball+1', 40, moduleOf)
    expect(freed.items[1].raised).toBe(true)
    expect(moveItem(freed, 'ball+1', on).items[1]).not.toHaveProperty('raised')
  })

  test('what was lifted stays there, but a loose thing falls', () => {
    const box = { isLoose: true }
    expect(isFixed({ raised: true }, MODULES['beam-5'])).toBe(true)
    expect(isFixed({ raised: true, fixed: false }, MODULES['beam-5'])).toBe(false)
    expect(isFixed({}, MODULES['beam-5'])).toBe(false)
    expect(isFixed({ raised: true }, box)).toBe(false)
    expect(isFixed({ raised: true, fixed: true }, box)).toBe(true)
  })

  test('read from a project: what is not one is refused', () => {
    const made = build(['beam-5', FREE], ['post', { to: 'beam-5+1', spot: 'top.1', by: 'bottom', roll: 0 }])
    expect(readAssembly(JSON.parse(JSON.stringify(made)))).toEqual(made)
    const post = made.items[1]
    const items = (...list) => ({ version: 1, items: list })
    for (const raw of [
      null,
      { version: 2, items: [] },
      items(null),
      items(made.items[0], made.items[0]),
      items({ ...post, id: '<b>' }),
      items({ ...made.items[0], place: { at: [0, 0, NaN], turn: NO_TURN } }),
      items({ ...made.items[0], place: { at: [0, 0, 0], turn: [0, 0, 0, 0] } }),
      items(
        { ...post, id: 'a', place: { ...post.place, to: 'b' } },
        { ...post, id: 'b', place: { ...post.place, to: 'a' } },
      ),
    ]) {
      expect(readAssembly(raw)).toBeNull()
    }
  })

  test('lamps, mats and random starts are kept in a project, and nothing else', () => {
    const { assembly, id } = addPiece({ ...EMPTY_ASSEMBLY, light: 10 }, 'mat.600x1x400', FREE)
    const picture = 'data:image/png;base64,AAAA'
    const shown = showPicture(changeItem(assembly, id, { scatter: 40 }), id, picture)
    expect(shown.items[0]).toMatchObject({ picture: 'own.picture1', scatter: 40 })
    expect(readAssembly(JSON.parse(JSON.stringify(shown)))).toEqual(shown)
    // the same picture twice is kept once, one that no mat shows is not kept
    const twice = addPiece(shown, 'mat.600x1x400', FREE)
    expect(Object.keys(showPicture(twice.assembly, twice.id, picture).pictures)).toEqual(['picture1'])
    expect(changeItem(shown, id, { picture: 'oval' }).pictures).toBeUndefined()
    const raw = { ...shown, light: 200, pictures: { a: 'https://example.com/a.png', '<b>': picture } }
    raw.items = [{ ...shown.items[0], brightness: -1, scatter: 1e6, picture: '<b>' }]
    expect(readAssembly(raw)).toEqual({
      version: 1,
      items: [{ id, use: 'mat.600x1x400', place: { ...FREE } }],
    })
  })

  test('own videos are kept while a picture shows them, and a run does without', () => {
    const { assembly, id } = addPiece(EMPTY_ASSEMBLY, 'picture.160x120x6', FREE)
    expect(shownOn(assembly.items[0])).toBe('landscape')
    const url = 'data:video/webm;base64,AAAA'
    const shown = showPicture(assembly, id, url)
    expect(shown).toMatchObject({ items: [{ picture: 'video.video1' }], videos: { video1: url } })
    expect(readAssembly(JSON.parse(JSON.stringify(shown)))).toEqual(shown)
    expect(forRun(shown)).not.toHaveProperty('videos')
    expect(changeItem(shown, id, { picture: 'face' })).not.toHaveProperty('videos')
    const other = { ...shown, videos: { video1: 'https://example.com/a.webm', video2: 'data:text/html;base64,AAAA' } }
    expect(readAssembly(other)).not.toHaveProperty('videos')
  })

  test('a random start is near the place, turned on the spot', () => {
    const { assembly, id } = addPiece(EMPTY_ASSEMBLY, 'block.30x30x30', { at: [100, 0, 50], turn: NO_TURN })
    expect(scattered(assembly)).toBe(assembly)
    const [item] = scattered(changeItem(assembly, id, { scatter: 20 }), () => 0.75).items
    expect(item.place.at).toEqual(close([110, 0, 60]))
    expect(turned(item.place.turn, [0, 1, 0])).toEqual(close([0, 1, 0]))
    expect(turned(item.place.turn, [0, 0, 1])).toEqual(close([-1, 0, 0]))
  })
})
