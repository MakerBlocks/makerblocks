/** The siyeenove eArm's own blocks: what each generates, with its palette defaults and with every choice of its menus. */
import { describe, expect, test } from 'vitest'
import { boardGenerator, defineBoardHeadless, firmwareApi, pythonCalls } from './board-helpers.js'
import { generate, xml } from './helpers.js'

const GOLDEN = {
  arm_moveJoint: 'move_joint(1, 90, 1 * 1000)\n',
  arm_moveArm: 'move_arm(90, 90, 90, 90, 1 * 1000)\n',
  arm_steer: 'steer_arm()\n',
  arm_jointAngle: 'joint_angle(1)',
  arm_relax: 'relax_arm(0)\n',
  joysticks_pushed: "joystick(1, 'x')",
  joysticks_was: "get_button(1, 'pressed')",
}
const CHOICES = [
  ['arm_moveJoint', 'JOINT', ['1', '2', '3', '4'], (v) => `move_joint(${v}, 90, 1 * 1000)`],
  ['arm_jointAngle', 'JOINT', ['1', '2', '3', '4'], (v) => `joint_angle(${v})`],
  ['arm_relax', 'PART', ['0', '1', '2', '3', '4'], (v) => `relax_arm(${v})`],
  ['joysticks_pushed', 'STICK', ['1', '2'], (v) => `joystick(${v}, 'x')`],
  ['joysticks_pushed', 'AXIS', ['x', 'y'], (v) => `joystick(1, '${v}')`],
  ['joysticks_was', 'STICK', ['1', '2'], (v) => `get_button(${v}, 'pressed')`],
]

describe('The siyeenove eArm: the blocks of the arm and its joysticks', () => {
  const { deviceId, categories } = defineBoardHeadless('siyeenove-earm')
  const api = firmwareApi('SIYEENOVEEARM')
  const entries = categories
    .flatMap((category) => category.blocks)
    .filter((entry) => entry !== '---' && /_(arm|joysticks)_/.test(entry.json.type))
  const entryOf = (key) => entries.find(({ json }) => json.type === `${deviceId}_${key}`)
  const python = (entry, blockXml = entry.xml) => {
    const inner =
      entry.json.previousStatement === null
        ? blockXml
        : `<block type="${deviceId}_console_consolePrint"><value name="TEXT">${blockXml}</value></block>`
    return generate(
      boardGenerator('siyeenove-earm'),
      xml(`<block type="event_when${deviceId}begin" x="0" y="0"><next>${inner}</next></block>`),
    )
  }

  test('every block with its palette defaults', () => {
    expect(entries.map(({ json }) => json.type.slice(deviceId.length + 1)).sort()).toEqual(Object.keys(GOLDEN).sort())
    for (const [key, golden] of Object.entries(GOLDEN)) expect(python(entryOf(key)), key).toContain(golden)
  })

  test.each(CHOICES)('%s: every choice of %s', (key, argument, values, golden) => {
    const entry = entryOf(key)
    for (const value of values) {
      const field = `<field name="${argument}">${value}</field>`
      const chosen = new RegExp(`<field name="${argument}">[^<]*</field>`)
      const blockXml = chosen.test(entry.xml)
        ? entry.xml.replace(chosen, field)
        : entry.xml.replace(/\/>$|>/, (end) => (end === '/>' ? `>${field}</block>` : `>${field}`))
      expect(python(entry, blockXml)).toContain(golden(value))
    }
  })

  test('the firmware has every function', () => {
    if (!api) return
    for (const golden of Object.values(GOLDEN)) {
      for (const { module, name } of pythonCalls(golden)) {
        expect(api.modules.get(module || 'makerblocks').has(name), name).toBe(true)
      }
    }
  })

  test('no screen, motion sensor or clock blocks', () => {
    const types = categories.flatMap((category) => category.blocks).filter((entry) => entry !== '---')
    expect(types.filter(({ json }) => /_(display|movement|clock|touch)_/.test(json.type))).toEqual([])
  })
})
