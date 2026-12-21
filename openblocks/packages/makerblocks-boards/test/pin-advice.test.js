/**
 * What the editor says about a pin a block uses: the manifest's notes (as warnings, or errors when a note says
 * so), a pin that cannot do what the block's menu asks, a pin a part on the wiring diagram is wired to; and the
 * ⚠ badge that shows them on a block.
 */
import { describe, expect, test } from 'vitest'
import {
  adviceLevel,
  BADGE_STATES,
  badgeDataUrl,
  badgeStateOf,
  badgeSvg,
  bundledRules,
  codeWiring,
  computePinPlan,
  computeWiredPinPlan,
  getBundledBoard,
  getBundledPack,
  loadBundledParts,
  pinAdvice,
  pinNote,
  planMeta,
  planWarningText,
  validateManifest,
  withVariant,
} from '../src/index.ts'

const supermini = getBundledBoard('makergo-esp32c3-supermini')
const box = getBundledBoard('spotpear-s3-lcd-128-box')
const microbit = getBundledBoard('bbc-microbit')
const c3 = getBundledBoard('spotpear-c3-minitv-144')
const block = (id, type, fields = {}) => ({ id, type, fields })
const op = (board, category, opcode) => `${board.manifest.deviceId}_${category}_${opcode}`

describe('pinAdvice', () => {
  test("a pin's note is a warning that names the pin", () => {
    expect(pinAdvice(supermini.manifest, '9')).toEqual([
      {
        level: 'warning',
        text: 'IO9 ⚠ The BOOT button: held while the board starts, it selects firmware download mode',
      },
    ])
    expect(pinAdvice(supermini.manifest, '7')).toEqual([])
    // a value that is no pin of the board has nothing to say (the plan marks it on its own)
    expect(pinAdvice(supermini.manifest, '99')).toEqual([])
  })

  test("the LCD BOX's P9 warns that it holds the battery power", () => {
    const [advice] = pinAdvice(box.manifest, '2')
    expect(advice.level).toBe('warning')
    expect(advice.text).toMatch(/^P9 ⚠ .*power-hold line/)
  })

  test('a pin the board uses itself says how to free it (the micro:bit LED columns and buttons)', () => {
    const v2 = withVariant(microbit.manifest, 'v2')
    expect(pinAdvice(v2, '3')).toEqual([
      { level: 'warning', text: 'P3 ⚠ Turn the LED display off with display.off() to use this pin.' },
    ])
    expect(pinAdvice(v2, '5')[0].text).toBe('P5 ⚠ Button A pulls this pin low while it is pressed.')
    expect(pinAdvice(v2, '9')).toEqual([]) // an LED column on the V1 only
    expect(pinAdvice(withVariant(microbit.manifest, 'v1'), '9')).toHaveLength(1)
  })

  test("a note does not apply to the use it names: the micro:bit's own I2C bus is fine for I2C", () => {
    const v2 = withVariant(microbit.manifest, 'v2')
    expect(pinAdvice(v2, '19', 'i2c')).toEqual([])
    expect(pinAdvice(v2, '19')[0].text).toMatch(/^P19 ⚠ The micro:bit's own I2C bus/)
    expect(
      pinNote(
        v2.pins.find((p) => p.name === 'P20'),
        'i2c',
      ),
    ).toBeNull()
  })

  test('a pin that cannot do what the menu asks is an error; a note can be an error too', () => {
    expect(pinAdvice(c3.manifest, '2', 'adc')).toEqual([
      { level: 'error', text: 'IO6 cannot do ADC: choose another pin' },
    ])
    const manifest = structuredClone(supermini.manifest)
    manifest.pins.find((p) => p.name === 'IO9').noteLevel = 'error'
    expect(adviceLevel(pinAdvice(manifest, '9'))).toBe('error')
    expect(adviceLevel(pinAdvice(supermini.manifest, '9'))).toBe('warning')
    expect(adviceLevel([])).toBeNull()
  })

  test('noteLevel and noteUnless are checked in a manifest', () => {
    const bad = structuredClone(supermini.manifest)
    bad.pins[0].noteLevel = 'loud'
    bad.pins[1].noteUnless = 3
    expect(validateManifest(bad).errors.map((e) => `${e.path}: ${e.message}`)).toEqual([
      'manifest.pins[0].noteLevel: must be "warning" or "error"',
      'manifest.pins[1].noteUnless: expected a string',
    ])
  })
})

describe('the pin plan warns about the pins a block uses', () => {
  const meta = planMeta(supermini.blocks, supermini.manifest.deviceId)
  const write = op(supermini, 'pin', 'setDigitalOutput')

  test('a block on a pin with a note gets a warning, not a problem', () => {
    const plan = computePinPlan(
      [block('a', write, { PIN: '9', LEVEL: '1' }), block('b', write, { PIN: '7', LEVEL: '1' })],
      meta,
      supermini.manifest,
    )
    expect(plan.issues).toEqual({ a: [], b: [] })
    expect(plan.warnings.a).toEqual([
      'IO9 ⚠ The BOOT button: held while the board starts, it selects firmware download mode',
    ])
    expect(plan.warnings.b).toEqual([])
    expect(planWarningText(plan, 'a')).toMatch(/^IO9 ⚠/)
    expect(planWarningText(plan, 'b')).toBeNull()
  })

  test('the same pin twice in one block warns once', () => {
    const enable = op(supermini, 'engines', 'enableI2c')
    const plan = computePinPlan([block('i', enable, { N: '1', SDA: '20', SCL: '21' })], meta, supermini.manifest)
    expect(plan.warnings.i).toHaveLength(2)
    expect(plan.warnings.i[0]).toMatch(/^IO20 ⚠ UART0 RX/)
  })

  test('an error-level note stops the upload', () => {
    const manifest = structuredClone(supermini.manifest)
    manifest.pins.find((p) => p.name === 'IO9').noteLevel = 'error'
    const plan = computePinPlan([block('a', write, { PIN: '9', LEVEL: '1' })], meta, manifest)
    expect(plan.issues.a).toEqual([
      'IO9 ⚠ The BOOT button: held while the board starts, it selects firmware download mode',
    ])
    expect(plan.warnings.a).toEqual([])
  })

  test('a pin that cannot do what the block needs is a problem', () => {
    // a project from another board, or a pin a reporter can no longer offer, holds a pin without ADC
    const analog = { read: { pins: { PIN: 'adc' }, engines: {}, provides: null, needs: null } }
    const plan = computePinPlan([block('r', 'read', { PIN: '2' })], analog, c3.manifest)
    expect(plan.issues.r).toEqual(['IO6 cannot do ADC: choose another pin'])
  })
})

describe('the wired plan warns about a pin a part is wired to', () => {
  const parts = loadBundledParts()
  const rules = bundledRules()
  const { manifest } = c3
  const meta = {
    ...planMeta(c3.blocks, manifest.deviceId),
    ...planMeta(getBundledPack('c3-header-servo').blocks, manifest.deviceId),
  }
  const diagram = {
    version: 1,
    parts: [
      { id: 'board', part: 'spotpear-c3-minitv-144', name: 'SpotPear C3-1.44', x: 0, y: 0 },
      { id: 'servo-1', part: 'servo', name: 'Servo 1', x: 30, y: 0 },
    ],
    wires: [
      { id: 'w1', from: 'servo-1:SIG', to: 'board:IO21' },
      { id: 'w2', from: 'servo-1:GND', to: 'board:GND' },
      { id: 'w3', from: 'servo-1:V+', to: 'board:5V' },
    ],
  }
  const code = codeWiring(diagram, parts, rules)
  const write = op(c3, 'pin', 'setDigitalOutput')
  const servoSetup = `${manifest.deviceId}_servo_setup`

  test("a block that names the board pin rather than the part is told what is wired there, with the pin's note", () => {
    const plan = computeWiredPinPlan([block('a', write, { PIN: '3', LEVEL: '1' })], meta, manifest, code)
    expect(plan.warnings.a).toEqual([
      'IO21 ⚠ UART0 TX: the ROM bootloader prints its banner here at every reset',
      'IO21 is wired to Servo 1 on the Wiring tab: check this block is meant for it',
    ])
    expect(plan.issues.a).toEqual([])
  })

  test("a block that names the part gets the note of the part's pin, and nothing about the wiring", () => {
    expect(meta[servoSetup]).toBeDefined()
    const plan = computeWiredPinPlan([block('s', servoSetup, { N: '1', PIN: '@servo-1:SIG' })], meta, manifest, code)
    expect(plan.warnings.s).toEqual(['IO21 ⚠ UART0 TX: the ROM bootloader prints its banner here at every reset'])
  })
})

describe('the warning badge', () => {
  test('is an orange triangle with an exclamation mark, told apart from the other badges', () => {
    expect(BADGE_STATES).toEqual(['ok', 'unknown', 'warning', 'missing'])
    expect(badgeSvg('warning')).toContain('<title>⚠</title>')
    expect(badgeSvg('warning')).toContain('fill="#ff7a00"')
    expect(badgeSvg('warning')).not.toContain('<circle cx="8" cy="8"')
    expect(badgeSvg('unknown')).toContain('<circle cx="8" cy="8"')
    for (const state of BADGE_STATES) expect(badgeStateOf(badgeDataUrl(state))).toBe(state)
    expect(new Set(BADGE_STATES.map(badgeDataUrl)).size).toBe(4)
  })
})
