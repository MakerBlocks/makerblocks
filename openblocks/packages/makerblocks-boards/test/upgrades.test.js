/**
 * Upgrading saved projects version by version (docs/design-project-upgrades.md): the rule vocabulary on saved
 * project JSON, the version a file is in (stamped or not), the board chain (on a test board whose steps start
 * above 0), the stamp written on save, sprites, and the validation of a board's `upgrades.json`. The editor chain
 * with a step of its own: `upgrades-editor.test.js`.
 */
import { describe, expect, test } from 'vitest'
import {
  EDITOR_FORMAT,
  applyRules,
  assertUpgrades,
  getBundledBoard,
  loadBundledBoards,
  projectVersions,
  stampProject,
  stampSprite,
  upgradeProject,
  upgradeSprite,
} from '../src/index.ts'

const c3 = getBundledBoard('spotpear-c3-minitv-144')
const C3 = { deviceId: c3.manifest.deviceId, blocksVersion: c3.manifest.blocksVersion, upgrades: c3.upgrades }

/**
 * A test board at blocks version 3 whose saved projects go back to version 1: 1 -> 2 turns the timer menu block
 * into the TIMER field, 2 -> 3 turns the pin field into an input with its menu and the text SIZE into FONT.
 */
const BOARD = {
  deviceId: 'makerblocks',
  blocksVersion: 3,
  upgrades: assertUpgrades(
    {
      upgradesVersion: 1,
      steps: [
        {
          from: 1,
          to: 2,
          description: 'the timer menu block becomes the TIMER field',
          rules: [
            {
              rule: 'inputToField',
              opcode: 'makerblocks_timer_setTimer',
              input: 'TIMER',
              field: 'TIMER',
              map: { A: '1', B: '2', C: '3', D: '4', E: '5' },
            },
          ],
        },
        {
          from: 2,
          to: 3,
          description: 'the pin field becomes an input; the text size becomes a font',
          rules: [
            {
              rule: 'fieldToInput',
              opcode: 'makerblocks_pin_setDigitalOutput',
              field: 'PIN',
              input: 'PIN',
              shadow: { opcode: 'makerblocks_pin_menu_pins', field: 'pins' },
            },
            {
              rule: 'renameField',
              opcode: 'makerblocks_display_show',
              from: 'SIZE',
              to: 'FONT',
              map: { 16: 'Montserrat-16' },
              otherwise: 'Montserrat-14',
            },
          ],
        },
      ],
    },
    3,
    'test board',
  ),
}

/**
 * A block as the saved JSON writes it.
 * @param {string} opcode - what the block is (`makerblocks_pin_readDigitalPin`, ...)
 * @param {object} [extra] - properties to override
 * @returns {object} the saved block
 */
const block = (opcode, extra = {}) => ({
  opcode,
  next: null,
  parent: null,
  inputs: {},
  fields: {},
  shadow: false,
  topLevel: false,
  ...extra,
})
/**
 * A project with one sprite holding `blocks`.
 * @param {object} blocks - the sprite's saved blocks
 * @param {object} [extra] - top-level keys to add or override
 * @returns {object} the saved project
 */
const project = (blocks, extra = {}) => ({
  targets: [
    { isStage: true, name: 'Stage', blocks: {} },
    { isStage: false, name: 'Sprite1', blocks },
  ],
  monitors: [],
  extensions: [],
  meta: { semver: '3.0.0', vm: '15.1.1', agent: 'test' },
  ...extra,
})
const blocksOf = (p) => p.targets[1].blocks

describe('rules', () => {
  test('renameOpcode', () => {
    const p = project({ a: block('argument_reporter_number', { fields: { VALUE: ['n', null] } }) })
    expect(
      applyRules(p.targets, [
        { rule: 'renameOpcode', from: 'argument_reporter_number', to: 'argument_reporter_string_number' },
      ]),
    ).toBe(1)
    expect(blocksOf(p).a.opcode).toBe('argument_reporter_string_number')
    expect(blocksOf(p).a.fields.VALUE).toEqual(['n', null])
  })

  test('fieldToInput: the value moves into a new shadow; a block that has the input already is left alone', () => {
    const p = project({
      a: block('makerblocks_pin_readDigitalPin', { fields: { PIN: ['3', null] } }),
      b: block('makerblocks_pin_readDigitalPin', { inputs: { PIN: [1, 's'] } }),
      s: block('makerblocks_pin_menu_pins', { parent: 'b', shadow: true, fields: { pins: ['2', null] } }),
    })
    const rule = {
      rule: 'fieldToInput',
      opcode: 'makerblocks_pin_readDigitalPin',
      field: 'PIN',
      input: 'PIN',
      shadow: { opcode: 'makerblocks_pin_menu_pins', field: 'pins' },
    }
    expect(applyRules(p.targets, [rule])).toBe(1)
    const a = blocksOf(p).a
    expect(a.fields.PIN).toBeUndefined()
    expect(a.inputs.PIN[0]).toBe(1)
    const shadow = blocksOf(p)[a.inputs.PIN[1]]
    expect(shadow).toMatchObject({
      opcode: 'makerblocks_pin_menu_pins',
      parent: 'a',
      shadow: true,
      topLevel: false,
      fields: { pins: ['3', null] },
    })
    expect(applyRules(p.targets, [rule])).toBe(0)
  })

  test("inputToField: the shadow's value, mapped, becomes the field; a reporter on the input keeps it", () => {
    const p = project({
      t: block('makerblocks_timer_setTimer', { inputs: { TIMER: [1, 'm'], VALUE: [1, [5, '500']] } }),
      m: block('makerblocks_timer_menu_timer', { parent: 't', shadow: true, fields: { timer: ['B', null] } }),
      u: block('makerblocks_timer_setTimer', { inputs: { TIMER: [3, 'r', 'm2'] } }),
      r: block('data_variable', { parent: 'u' }),
      m2: block('makerblocks_timer_menu_timer', { parent: 'u', shadow: true, fields: { timer: ['A', null] } }),
    })
    const rule = {
      rule: 'inputToField',
      opcode: 'makerblocks_timer_setTimer',
      input: 'TIMER',
      field: 'TIMER',
      map: { A: '1', B: '2' },
    }
    expect(applyRules(p.targets, [rule])).toBe(1)
    expect(blocksOf(p).t.fields.TIMER).toEqual(['2', null])
    expect(blocksOf(p).t.inputs.TIMER).toBeUndefined()
    expect(blocksOf(p).t.inputs.VALUE).toEqual([1, [5, '500']])
    expect(blocksOf(p).m).toBeUndefined()
    expect(blocksOf(p).u.inputs.TIMER).toEqual([3, 'r', 'm2'])
    expect(applyRules(p.targets, [rule])).toBe(0)
  })

  test('renameField maps only the values it moves (so a file that already has the new field keeps it)', () => {
    const p = project({
      a: block('makerblocks_display_show', { fields: { SIZE: ['24', null] } }),
      b: block('makerblocks_display_show', { fields: { SIZE: ['99', null] } }),
      c: block('makerblocks_display_show', { fields: { FONT: ['Unscii-16', null] } }),
    })
    const rule = {
      rule: 'renameField',
      opcode: 'makerblocks_display_show',
      from: 'SIZE',
      to: 'FONT',
      map: { 24: 'Montserrat-24' },
      otherwise: 'Montserrat-14',
    }
    expect(applyRules(p.targets, [rule])).toBe(2)
    expect(blocksOf(p).a.fields).toEqual({ FONT: ['Montserrat-24', null] })
    expect(blocksOf(p).b.fields).toEqual({ FONT: ['Montserrat-14', null] })
    expect(blocksOf(p).c.fields).toEqual({ FONT: ['Unscii-16', null] })
    expect(applyRules(p.targets, [rule])).toBe(0)
  })

  test('mapField maps every value of a field (for stamped steps), counting real changes only', () => {
    const p = project({
      a: block('makerblocks_pin_menu_pins', { shadow: true, fields: { pins: ['1', null] } }),
      b: block('makerblocks_pin_menu_pins', { shadow: true, fields: { pins: ['7', null] } }),
    })
    expect(
      applyRules(p.targets, [
        { rule: 'mapField', opcode: 'makerblocks_pin_menu_pins', field: 'pins', map: { 1: '2', 2: '2' } },
      ]),
    ).toBe(1)
    expect(blocksOf(p).a.fields.pins).toEqual(['2', null])
    expect(blocksOf(p).b.fields.pins).toEqual(['7', null])
  })

  test('inBooleanSlot: a block in a slot without a shadow becomes `to` with a new shadow; elsewhere it stays', () => {
    const p = project({
      if: block('control_if', { inputs: { CONDITION: [2, 'a'] } }),
      a: block('makerblocks_pin_readDigitalPin', { parent: 'if', inputs: { PIN: [1, 'pa'] } }),
      pa: block('makerblocks_pin_menu_pins', { parent: 'a', shadow: true, fields: { pins: ['4', null] } }),
      say: block('looks_say', { inputs: { MESSAGE: [3, 'b', 'txt'] } }),
      b: block('makerblocks_pin_readDigitalPin', { parent: 'say', inputs: { PIN: [1, 'pb'] } }),
      pb: block('makerblocks_pin_menu_pins', { parent: 'b', shadow: true, fields: { pins: ['5', null] } }),
      txt: block('text', { parent: 'say', shadow: true, fields: { TEXT: ['', null] } }),
      c: block('makerblocks_pin_readDigitalPin', { topLevel: true }),
    })
    const rule = {
      rule: 'inBooleanSlot',
      opcode: 'makerblocks_pin_readDigitalPin',
      to: 'makerblocks_pin_digitalPinReads',
      input: 'LEVEL',
      shadow: { opcode: 'makerblocks_pin_menu_level', field: 'level', value: '1' },
    }
    expect(applyRules(p.targets, [rule])).toBe(1)
    const a = blocksOf(p).a
    expect(a.opcode).toBe('makerblocks_pin_digitalPinReads')
    expect(a.inputs.PIN).toEqual([1, 'pa'])
    expect(a.inputs.LEVEL[0]).toBe(1)
    expect(blocksOf(p)[a.inputs.LEVEL[1]]).toMatchObject({
      opcode: 'makerblocks_pin_menu_level',
      parent: 'a',
      shadow: true,
      topLevel: false,
      fields: { level: ['1', null] },
    })
    expect(blocksOf(p).if.inputs.CONDITION).toEqual([2, 'a'])
    expect(blocksOf(p).b.opcode).toBe('makerblocks_pin_readDigitalPin')
    expect(blocksOf(p).c.opcode).toBe('makerblocks_pin_readDigitalPin')
    expect(applyRules(p.targets, [rule])).toBe(0)
  })

  test('primitive entries of a blocks map (top-level variables) are skipped', () => {
    const p = project({ v: [12, 'score', 'id', 10, 10] })
    expect(applyRules(p.targets, [{ rule: 'renameOpcode', from: 'x', to: 'y' }])).toBe(0)
    expect(blocksOf(p).v).toEqual([12, 'score', 'id', 10, 10])
  })
})

describe('the version a file is in', () => {
  test('stamped', () => {
    const p = project(
      {},
      { device: { deviceId: 'makerblocks', type: 'makerblocks', blocksVersion: 2 }, makerblocks: { format: 1 } },
    )
    expect(projectVersions(p)).toEqual({ format: 1, blocksVersion: 2, stamped: true })
  })
  test('unstamped with a device: format 0 and blocks version 0', () => {
    const p = project({}, { device: { deviceId: 'makerblocks', type: 'makerblocks' }, programMode: 'upload' })
    expect(projectVersions(p)).toEqual({ format: 0, blocksVersion: 0, stamped: false })
  })
  test('a plain Scratch project: no device, no blocks version', () => {
    expect(projectVersions(project({}))).toEqual({ format: 0, blocksVersion: null, stamped: false })
  })
})

describe('the chains', () => {
  const old = (blocksVersion) =>
    project(
      {
        t: block('makerblocks_timer_setTimer', {
          inputs: { TIMER: [1, 'm'], VALUE: [1, [5, '500']] },
          topLevel: true,
        }),
        m: block('makerblocks_timer_menu_timer', { parent: 't', shadow: true, fields: { timer: ['E', null] } }),
        p: block('makerblocks_pin_setDigitalOutput', { fields: { PIN: ['0', null] }, inputs: { LEVEL: [1, 'l'] } }),
        l: block('makerblocks_pin_menu_level', { parent: 'p', shadow: true, fields: { level: ['1', null] } }),
        s: block('makerblocks_display_show', { fields: { SIZE: ['16', null] } }),
      },
      {
        device: { deviceId: 'makerblocks', type: 'makerblocks', blocksVersion },
        makerblocks: { format: EDITOR_FORMAT },
        programMode: 'upload',
      },
    )

  test('a project at the oldest version runs every board step to the latest and is stamped', () => {
    const before = old(1)
    const report = upgradeProject(before, BOARD)
    const p = report.project
    expect(report.from).toEqual({ format: EDITOR_FORMAT, blocksVersion: 1 })
    expect(report.to).toEqual({ format: EDITOR_FORMAT, blocksVersion: 3 })
    expect(report.applied.map((a) => `${a.scope} ${a.from}->${a.to}`)).toEqual(['board 1->2', 'board 2->3'])
    expect(report.newer).toBe(false)
    const b = blocksOf(p)
    expect(b.t.fields.TIMER).toEqual(['5', null])
    expect(b[b.p.inputs.PIN[1]].fields.pins).toEqual(['0', null]) // a pin the board lacks is kept (decision 9)
    expect(b.s.fields).toEqual({ FONT: ['Montserrat-16', null] })
    expect(p.makerblocks.format).toBe(EDITOR_FORMAT)
    expect(p.device.blocksVersion).toBe(3)
    expect(blocksOf(before).t.inputs.TIMER, 'the input project is not modified').toBeDefined()
  })

  test('an upgraded project upgrades no further', () => {
    const once = upgradeProject(old(1), BOARD).project
    const again = upgradeProject(once, BOARD)
    expect(again.applied).toEqual([])
    expect(again.project).toEqual(once)
  })

  test('a project stamped at a later version runs only the steps from there', () => {
    const report = upgradeProject(old(2), BOARD)
    expect(report.applied.map((a) => `${a.scope} ${a.from}->${a.to}`)).toEqual(['board 2->3'])
    expect(blocksOf(report.project).t.inputs.TIMER, 'the 1 -> 2 rule did not run').toBeDefined()
  })

  test('an unstamped project with a device runs every board step', () => {
    const p = old(1)
    delete p.makerblocks
    delete p.device.blocksVersion
    const report = upgradeProject(p, BOARD)
    expect(report.from).toEqual({ format: 0, blocksVersion: 0 })
    expect(report.applied.map((a) => `${a.scope} ${a.from}->${a.to}`)).toEqual(['board 1->2', 'board 2->3'])
    expect(report.project.makerblocks.format).toBe(EDITOR_FORMAT)
  })

  test("a project at the board's blocks version: nothing runs, and the project is stamped with it", () => {
    const report = upgradeProject(old(c3.manifest.blocksVersion), C3)
    expect(report.applied).toEqual([])
    expect(report.project.device.blocksVersion).toBe(c3.manifest.blocksVersion)
  })

  test('a C3 project of blocks version 2: "read digital pin" in an if becomes "digital pin reads high"', () => {
    const p = project(
      {
        if: block('control_if', { inputs: { CONDITION: [2, 'r'] }, topLevel: true }),
        r: block('makerblocks_pin_readDigitalPin', { parent: 'if', inputs: { PIN: [1, 'pm'] } }),
        pm: block('makerblocks_pin_menu_pins', { parent: 'r', shadow: true, fields: { pins: ['9', null] } }),
      },
      { device: { deviceId: 'makerblocks', type: 'makerblocks', blocksVersion: 2 }, makerblocks: { format: 1 } },
    )
    const report = upgradeProject(p, C3)
    expect(report.applied).toMatchObject([{ scope: 'board', from: 2, to: 3, changes: 1 }])
    const blocks = blocksOf(report.project)
    expect(blocks.r.opcode).toBe('makerblocks_pin_digitalPinReads')
    expect(blocks[blocks.r.inputs.LEVEL[1]].fields.level).toEqual(['1', null])
    expect(report.project.device.blocksVersion).toBe(3)
  })

  test('a plain Scratch project gets no board steps and no stamp', () => {
    const report = upgradeProject(project({ a: block('motion_movesteps') }))
    expect(report.applied.filter((a) => a.scope === 'board')).toEqual([])
    expect(report.project.makerblocks).toBeUndefined()
    expect(report.project.device).toBeUndefined()
  })

  test('a project newer than this editor or this board is reported and left as it is', () => {
    const p = project(
      {},
      { device: { deviceId: 'makerblocks', type: 'makerblocks', blocksVersion: 99 }, makerblocks: { format: 99 } },
    )
    const report = upgradeProject(p, C3)
    expect(report.newer).toBe(true)
    expect(report.applied).toEqual([])
    expect(report.project.makerblocks.format).toBe(99)
  })

  test('stampProject marks a project with a device, never a plain one', () => {
    const p = stampProject(project({}, { device: { deviceId: 'makerblocks', type: 'makerblocks' } }), C3)
    expect(p.makerblocks.format).toBe(EDITOR_FORMAT)
    expect(p.device.blocksVersion).toBe(c3.manifest.blocksVersion)
    expect(stampProject(project({}), C3).makerblocks).toBeUndefined()
  })

  test('sprites: unstamped run the chain from 0 for the editor and the board, stamped ones from their stamp', () => {
    const sprite = {
      name: 'Sprite2',
      blocks: {
        t: block('makerblocks_timer_setTimer', { inputs: { TIMER: [1, 'm'] } }),
        m: block('makerblocks_timer_menu_timer', { parent: 't', shadow: true, fields: { timer: ['A', null] } }),
      },
    }
    const report = upgradeSprite(sprite, BOARD)
    expect(report.project.blocks.t.fields.TIMER).toEqual(['1', null])
    const stamped = stampSprite(report.project, 'makerblocks', BOARD)
    expect(stamped.makerblocks).toEqual({
      format: EDITOR_FORMAT,
      deviceId: 'makerblocks',
      blocksVersion: 3,
    })
    expect(upgradeSprite(stamped, BOARD).applied).toEqual([])
  })
})

describe('upgrades.json', () => {
  const step = (from, to) => ({ from, to, description: 'd', rules: [] })
  test("steps run without gaps up to the manifest's blocksVersion", () => {
    expect(assertUpgrades({ upgradesVersion: 1, steps: [step(0, 1), step(1, 2)] }, 2, 'x').steps).toHaveLength(2)
    expect(() => assertUpgrades({ upgradesVersion: 1, steps: [step(0, 1), step(2, 3)] }, 3, 'x')).toThrow(/gap|1 → 2/)
    expect(() => assertUpgrades({ upgradesVersion: 1, steps: [step(0, 1)] }, 2, 'x')).toThrow(/blocksVersion/)
    expect(() => assertUpgrades({ upgradesVersion: 1, steps: [step(0, 2)] }, 2, 'x')).toThrow(/one version/)
  })
  test('unknown rules and missing rule fields are refused', () => {
    expect(() =>
      assertUpgrades({ upgradesVersion: 1, steps: [{ ...step(0, 1), rules: [{ rule: 'runCode' }] }] }, 1, 'x'),
    ).toThrow(/runCode/)
    expect(() =>
      assertUpgrades(
        { upgradesVersion: 1, steps: [{ ...step(0, 1), rules: [{ rule: 'renameOpcode', from: 'a' }] }] },
        1,
        'x',
      ),
    ).toThrow(/to/)
  })
  test('steps may start above 0, at the oldest version a board upgrades from', () => {
    expect(assertUpgrades({ upgradesVersion: 1, steps: [step(2, 3)] }, 3, 'x').steps).toHaveLength(1)
    expect(assertUpgrades({ upgradesVersion: 1, steps: [] }, 2, 'x').steps).toEqual([])
  })
  test('the boards with the pin blocks have the step that made "read digital pin" a reporter; the others none', () => {
    const versions = {}
    for (const board of loadBundledBoards()) {
      const steps = board.upgrades?.steps ?? []
      versions[board.id] = [board.manifest.blocksVersion ?? 1, steps.map((s) => `${s.from}→${s.to}`).join(' ')]
      const reads = steps.flatMap((s) => s.rules).filter((r) => r.rule === 'inBooleanSlot')
      for (const rule of reads) {
        const prefix = `${board.manifest.deviceId}_pin_`
        expect(rule, board.id).toMatchObject({
          opcode: `${prefix}readDigitalPin`,
          to: `${prefix}digitalPinReads`,
          input: 'LEVEL',
          shadow: { opcode: `${prefix}menu_level`, field: 'level', value: '1' },
        })
      }
    }
    expect(versions).toMatchObject({
      'spotpear-c3-minitv-144': [3, '2→3'],
      'makergo-esp32c3-supermini': [2, '1→2'],
      'spotpear-s3-lcd-128-box': [2, '1→2'],
      'bbc-microbit': [2, '1→2'],
      'spotpear-s3-amoled-143': [1, ''],
    })
  })
})
