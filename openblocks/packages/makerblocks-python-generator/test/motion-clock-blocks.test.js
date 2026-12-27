/**
 * The shared categories "Motion sensor" and "Clock" (common:movement, common:clock) on a board that has both: what each
 * block generates with its palette defaults and with every choice of its menus, the two hats, and that the firmware has
 * each function.
 */
import { describe, expect, test } from 'vitest'
import { boardGenerator, defineBoardHeadless, firmwareApi, pythonCalls } from './board-helpers.js'
import { generate, xml } from './helpers.js'

const BOARDS = [
  ['waveshare-s3-touch-lcd-169', 'WAVESHARES3LCD169'],
  ['lilygo-t-watch-s3', 'LILYGOTWATCHS3'],
  ['lilygo-t-watch-2020-v3', 'LILYGOTWATCH2020V3'],
]

const GOLDEN = {
  movement_shaken: 'makerblocks_motion.shaken()',
  movement_tilted: "makerblocks_motion.tilted('left')",
  movement_acceleration: "makerblocks_motion.acceleration('x')",
  clock_text: "makerblocks_clock.text('time')",
  clock_part: "makerblocks_clock.get('hour')",
  clock_isSet: 'makerblocks_clock.is_set()',
  clock_set: 'makerblocks_clock.set(2027, 1, 1, 12, 0)\n',
  clock_setFromInternet: 'makerblocks_clock.set_from_internet(0)\n',
}
const CHOICES = {
  movement_tilted: ['STATE', ['left', 'right', 'forward', 'back', 'faceup', 'facedown']],
  movement_acceleration: ['AXIS', ['x', 'y', 'z', 'strength']],
  clock_text: ['FORMAT', ['time', 'seconds', 'date']],
  clock_part: ['PART', ['hour', 'minute', 'second', 'day', 'month', 'year', 'weekday']],
}

describe.each(BOARDS)('Motion sensor and Clock on the %s', (id, firmware) => {
  const { board, deviceId, categories } = defineBoardHeadless(id)
  const api = firmwareApi(firmware)
  const program = (inner) => xml(`<block type="event_when${deviceId}begin" x="0" y="0"><next>${inner}</next></block>`)
  const print = (value) =>
    `<block type="${deviceId}_console_consolePrint"><value name="TEXT"><shadow type="text"><field name="TEXT"></field></shadow>${value}</value></block>`
  const entries = categories
    .flatMap((category) => category.blocks)
    .filter((entry) => entry !== '---' && /_(movement|clock)_/.test(entry.json.type))
  const python = (blockXml, command) => generate(boardGenerator(id), program(command ? blockXml : print(blockXml)))

  test('every block with its palette defaults', () => {
    const keys = entries.map((entry) => entry.json.type.slice(deviceId.length + 1))
    expect(keys.sort()).toEqual(Object.keys(GOLDEN).sort())
    for (const entry of entries) {
      const key = entry.json.type.slice(deviceId.length + 1)
      const code = python(entry.xml, entry.json.previousStatement === null)
      expect(code).toContain(GOLDEN[key])
      expect(code).toContain(`import makerblocks_${key.startsWith('clock') ? 'clock' : 'motion'}\n`)
      if (!api) continue
      for (const { module, name } of pythonCalls(GOLDEN[key])) {
        expect(api.modules.get(module).has(name), `${module}.${name}`).toBe(true)
      }
    }
  })

  test('every choice of the menus', () => {
    for (const [key, [field, values]] of Object.entries(CHOICES)) {
      const [categoryId, opcode] = key.split('_')
      const category = board.blocks.categories.find((c) => c.id === categoryId)
      const { menu } = category.blocks.find((b) => b.opcode === opcode).arguments[field]
      expect(category.menus[menu].items.map((item) => item.value)).toEqual(values)
      for (const value of values) {
        const code = python(`<block type="${deviceId}_${key}"><field name="${field}">${value}</field></block>`, false)
        expect(code).toContain(GOLDEN[key].replace(/'[^']*'/, `'${value}'`))
      }
    }
  })

  test('the hats look at the sensor in the loop', () => {
    const code = generate(
      boardGenerator(id),
      xml(
        `<block type="event_when${deviceId}begin" x="0" y="0"></block>` +
          `<block type="event_when${deviceId}shaken" x="0" y="200"></block>` +
          `<block type="event_when${deviceId}tilted" x="0" y="400"><field name="STATE_OPTION">facedown</field></block>`,
      ),
    )
    expect(code).toContain('import makerblocks_motion\n')
    expect(code).toContain('  if makerblocks_motion.shaken():\n    on_shaken()\n')
    expect(code).toContain("  if makerblocks_motion.tilted('facedown'):\n    on_facedown()\n")
  })
})

const WATCHES = [
  ['lilygo-t-watch-s3', 'LILYGOTWATCHS3', 'vibrate(200, 100)\n'],
  // its motor has no strength
  ['lilygo-t-watch-2020-v3', 'LILYGOTWATCH2020V3', 'vibrate(200)\n'],
]

describe.each(WATCHES)('%s: the blocks of its own parts', (id, firmware, vibrate) => {
  const { deviceId, categories } = defineBoardHeadless(id)
  const api = firmwareApi(firmware)
  const entries = categories.flatMap((category) => category.blocks).filter((entry) => entry !== '---')
  const python = (opcode) => {
    const entry = entries.find(({ json }) => json.type === `${deviceId}_${opcode}`)
    const inner =
      entry.json.previousStatement === null
        ? entry.xml
        : `<block type="${deviceId}_console_consolePrint"><value name="TEXT">${entry.xml}</value></block>`
    return generate(
      boardGenerator(id),
      xml(`<block type="event_when${deviceId}begin" x="0" y="0"><next>${inner}</next></block>`),
    )
  }

  test.each([
    ['board_vibrate', vibrate],
    ['audio_playWav', "play_wav('/assets/hello.wav')\n"],
    ['power_isCharging', 'is_charging()'],
    ['touch_gesture', 'ft6336.gesture_name(touch_get()[3])'],
  ])('%s', (opcode, golden) => {
    const code = python(opcode)
    expect(code).toContain(golden)
    if (golden.startsWith('ft6336')) expect(code).toContain('import ft6336\n')
    if (!api) return
    for (const { module, name } of pythonCalls(golden)) {
      expect(api.modules.get(module || 'makerblocks').has(name), `${module}.${name}`).toBe(true)
    }
  })

  test('there is nothing to connect: no pins, no engines, no microphone', () => {
    expect(entries.filter(({ json }) => /_(pin|engines|microphone|sdcard)_/.test(json.type))).toEqual([])
  })
})
