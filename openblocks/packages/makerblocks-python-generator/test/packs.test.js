/**
 * The bundled block packs (packs/c3-header-*, packs/drv-*) on the C3: every pack's blocks get a
 * generator handler, a fixture program per pack (test/fixtures/packs/<id>.xml, built from the palette defaults of
 * every block of the pack) produces the checked-in Python (<id>.expected.py) byte for byte, and the driver module
 * each block imports is the pack's: its own driver.py, or the module it fetches (`fetch.module`), which it may
 * reach through our compatibility layer (`fetch.compat`). Set WRITE_PACK_FIXTURES=1 to (re)write the fixtures, then review the diff by eye.
 *
 * The `require_api("<major.minor>")` line (docs section 1) is covered here too: the C3's api.json has
 * `require_api`, so the GUI asks for it; a board API without it gets nothing.
 */
import fs from 'node:fs'
import path from 'node:path'
import { getBundledBoard, loadBundledPacks, packAppliesToBoard, toDeviceInfo } from '@makerblocks/boards'
import { describe, expect, test } from 'vitest'
import { bundledMakerBlocksC3, createPythonGenerator, defineBoardBlocks, requireApiVersion } from '../src/index.ts'
import { convertDeviceInfo, defineDeviceBlocks } from './define-device-blocks.js'
import { generate, HERE, setupBlocks, xml } from './helpers.js'

const c3 = getBundledBoard('spotpear-c3-minitv-144')
const DEVICE = c3.manifest.deviceId
const FIXTURES = path.join(HERE, 'fixtures', 'packs')
// A pack that does not fit the C3 (an e-paper HAT takes more pins than it has) is generated for a board it fits.
const devkit = getBundledBoard('esp32-s3-devkitc-1')
const packs = loadBundledPacks().filter((pack) => [c3, devkit].some((b) => packAppliesToBoard(pack.pack, b.id)))
const manifestFor = (pack) => (packAppliesToBoard(pack.pack, c3.id) ? c3.manifest : devkit.manifest)

let defined = false
/**
 * Define every pack's blocks on scratch-blocks (once) and return the per-pack device categories.
 * @returns {Map<string, Array<object>>} pack id -> converted categories (with each block's default XML)
 */
const definePacks = () => {
  const SB = setupBlocks()
  const categories = new Map()
  for (const pack of packs) {
    const converted = convertDeviceInfo(toDeviceInfo(manifestFor(pack), pack.blocks), DEVICE)
    if (!defined) defineDeviceBlocks(SB, converted)
    categories.set(pack.id, converted)
  }
  defined = true
  return categories
}

const packGenerator = () => {
  const generator = createPythonGenerator({ boards: [bundledMakerBlocksC3()] })
  for (const pack of packs)
    defineBoardBlocks(generator, pack.blocks, { deviceId: DEVICE, python: c3.manifest.python })
  return generator
}

/**
 * A program that uses every block of a pack once with its palette defaults: commands chained under the begin
 * hat, reporters and booleans printed.
 * @param {Array<object>} categories - the pack's converted categories
 * @returns {string} workspace XML
 */
const programOf = (categories) => {
  const pin = (blockXml) =>
    blockXml.replace(
      /<shadow type="colour_picker"><\/shadow>/g,
      '<shadow type="colour_picker"><field name="COLOUR">#ff8800</field></shadow>',
    )
  const printOf = (valueXml) =>
    `<block type="${DEVICE}_console_consolePrint"><value name="TEXT"><shadow type="text"><field name="TEXT"></field></shadow>${valueXml}</value></block>`
  const items = []
  for (const category of categories) {
    for (const entry of category.blocks) {
      if (entry === '---') continue
      const blockXml = pin(entry.xml)
      items.push(entry.json.previousStatement === null ? blockXml : printOf(blockXml))
    }
  }
  const chain = (blocks) => {
    if (blocks.length === 0) return ''
    const [first, ...rest] = blocks
    const inner = chain(rest)
    return first.replace(/<\/block>$/, `${inner ? `<next>${inner}</next>` : ''}</block>`)
  }
  return xml(`<block type="event_when${DEVICE}begin" x="40" y="40"><next>${chain(items)}</next></block>`)
}

describe('bundled packs on the C3, or on the S3 DevKitC where they need more pins', () => {
  test('the Arrays and Board link packs, the six header packs, the five fetched-driver packs, the e-paper and our MakeCode ones are bundled', () => {
    expect(packs.map((pack) => pack.id)).toEqual([
      'arrays',
      'audio-streams',
      'bluetooth-sound',
      'board-link',
      'c3-header-bmp280-aht20',
      'c3-header-buzzer',
      'c3-header-ds18b20',
      'c3-header-gpio',
      'c3-header-neopixel',
      'c3-header-servo',
      'drv-analog-mic',
      'drv-bme280',
      'drv-dc-motor',
      'drv-dht',
      'drv-epaper',
      'drv-hcsr04',
      'drv-i2s-speaker',
      'drv-inmp441',
      'drv-sht3x',
      'drv-ssd1306',
      'drv-st7789',
      'drv-tcs34725',
      'drv-vl53l0x',
      'drv-vl53l5cx',
      'files',
      'pxt-pca8574-pcf8574',
    ])
  })

  for (const pack of packs) {
    test(`${pack.id}: every block generates through its driver; the fixture program matches`, () => {
      const categories = definePacks().get(pack.id)
      const generator = packGenerator()
      const module = pack.pack.driver ? pack.pack.driver.replace(/\.py$/, '') : pack.pack.fetch.module
      const compat = pack.pack.fetch?.compat ?? []
      for (const category of categories) {
        for (const entry of category.blocks) {
          if (entry === '---') continue
          expect(typeof generator.forBlock[entry.json.type]).toBe('function')
        }
      }
      const xmlFile = path.join(FIXTURES, `${pack.id}.xml`)
      const expectedFile = path.join(FIXTURES, `${pack.id}.expected.py`)
      if (process.env.WRITE_PACK_FIXTURES) {
        fs.mkdirSync(FIXTURES, { recursive: true })
        fs.writeFileSync(xmlFile, `${programOf(categories)}\n`)
        fs.writeFileSync(expectedFile, generate(generator, programOf(categories)))
      }
      expect(fs.existsSync(xmlFile), `${xmlFile} is missing (WRITE_PACK_FIXTURES=1 writes it)`).toBe(true)
      const code = generate(generator, fs.readFileSync(xmlFile, 'utf8'))
      expect(code).toBe(fs.readFileSync(expectedFile, 'utf8'))
      expect(code).toMatch(new RegExp(`\\nimport ${module}(\\.\\w+)*\\n`))
      expect(code).toContain(`${module}.`)
      // One line per block of the pack at least (the print wrappers count as the reporters' lines). Blocks bound
      // to an engine call their driver object (`_env_1.`), constructed once from the module in setup.
      const instanceNames = new Set()
      for (const category of pack.blocks.categories) {
        for (const block of category.blocks) {
          if (block !== '---' && block.python.instance) instanceNames.add(`_${block.python.instance.name}`)
        }
      }
      // A setup block that only constructs the driver object (`"code": ""`) writes no line of its own.
      const silent = pack.blocks.categories.reduce(
        (n, c) => n + c.blocks.filter((b) => b !== '---' && b.python.code === '').length,
        0,
      )
      const blockCount = categories.reduce((n, c) => n + c.blocks.filter((b) => b !== '---').length, 0) - silent
      const usesDriver = (line) =>
        (line.includes(`${module}.`) && !line.startsWith('import ')) ||
        compat.some((name) => line.includes(`${name}.`)) ||
        [...instanceNames].some((name) => line.includes(`${name}_`) || line.includes(`${name}.`))
      const lines = code.split('\n')
      // the driver objects constructed in setup: `_env_1 = envsensor.EnvSensor(i2c(1))`
      const constructions = lines.filter((l) =>
        [...instanceNames].some((name) => new RegExp(`^${name}_\\w+ = `).test(l)),
      ).length
      expect(lines.filter(usesDriver).length).toBe(blockCount + constructions)
    })
  }
})

describe('the distance sensor, colour sensor and motor packs', () => {
  const block = (type, fields, inputs = '') =>
    `<block type="${DEVICE}_${type}">${Object.entries(fields)
      .map(([name, value]) => `<field name="${name}">${value}</field>`)
      .join('')}${inputs}`
  const number = (name, value) =>
    `<value name="${name}"><shadow type="math_number"><field name="NUM">${value}</field></shadow></value>`
  const chain = (blocks) => blocks.reduceRight((rest, open) => `${open}${rest && `<next>${rest}</next>`}</block>`, '')
  const program = (...blocks) => {
    definePacks()
    return generate(
      packGenerator(),
      xml(`<block type="event_when${DEVICE}begin" x="40" y="40"><next>${chain(blocks)}</next></block>`),
    )
  }
  const print = (value) =>
    `${block('console_consolePrint', {})}<value name="TEXT"><shadow type="text"><field name="TEXT"></field></shadow>${value}</block></value>`

  test('every choice of their menus is the word the driver knows', () => {
    const colours = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'white', 'black']
    const code = program(
      ...colours.map((name) => print(block('colour_sees', { ENGINE: '1', COLOUR: name }))),
      print(block('colour_value', { ENGINE: '1', CHANNEL: 'brightness' })),
      block('dcmotor_stop', { N: '1', HOW: 'coast' }),
      ...['forward', 'backward', 'left', 'right'].map((way) =>
        block('dcmotor_steer', { DIRECTION: way }, number('SPEED', 60)),
      ),
    )
    for (const name of colours) expect(code).toContain(`print(_colour_1.sees('${name}'))\n`)
    expect(code).toContain("print(_colour_1.value('brightness'))\n")
    expect(code).toContain("dcmotor.stop(1, 'coast')\n")
    for (const way of ['forward', 'backward', 'left', 'right'])
      expect(code).toContain(`dcmotor.steer('${way}', 60)\n`)
  })

  test('two distance sensors are two objects', () => {
    const code = program(
      block('sonar_setup', { N: '1', TRIG: '1', ECHO: '4' }),
      block('sonar_setup', { N: '2', TRIG: '5', ECHO: '2' }),
      print(block('sonar_distance', { N: '2' })),
    )
    expect(code).toContain('_hcsr04_1 = hcsr04.HCSR04(1, 4)\n')
    expect(code).toContain('_hcsr04_2 = hcsr04.HCSR04(5, 2)\n')
    expect(code).toContain('print(_hcsr04_2.distance())\n')
  })
})

describe('a wired project', () => {
  // "set up servo 1 on pin …" then "servo 1 to 90 degrees": the pin is read once, in the setup block.
  const servo = (value) =>
    xml(
      `<block type="event_when${DEVICE}begin" x="40" y="40"><next><block type="${DEVICE}_servo_setup">` +
        `<field name="N">1</field>` +
        `<value name="PIN"><shadow type="${DEVICE}_servo_menu_pins"><field name="pins">${value}</field></shadow></value>` +
        `<next><block type="${DEVICE}_servo_angle"><field name="N">1</field>` +
        `<value name="ANGLE"><shadow type="math_angle"><field name="NUM">90</field></shadow></value>` +
        `</block></next></block></next></block>`,
    )

  test('a setup block that names a part gets the pin the part is wired to, and follows the wire', () => {
    definePacks()
    const generator = packGenerator()
    generator.wiring = { pins: { '@servo-1:SIG': '2' }, engines: [] }
    const program = generate(generator, servo('@servo-1:SIG'))
    expect(program).toContain('\n_servo_1 = 2\n')
    expect(program).toContain('servo.servo_angle(_servo_1, 90)\n')
    generator.wiring = { pins: { '@servo-1:SIG': '4' }, engines: [] }
    expect(generate(generator, servo('@servo-1:SIG'))).toContain('\n_servo_1 = 4\n')
    expect(generate(generator, servo('5'))).toContain('\n_servo_1 = 5\n')
  })

  test('a part that is not wired, or a project without a diagram, never falls back to a default pin', () => {
    definePacks()
    const generator = packGenerator()
    generator.wiring = { pins: { '@servo-1:SIG': null }, engines: [] }
    expect(generate(generator, servo('@servo-1:SIG'))).toContain('\n_servo_1 = None\n')
    generator.wiring = null
    expect(generate(generator, servo('@servo-1:SIG'))).toContain('\n_servo_1 = None\n')
  })

  test('two numbered devices of a pack get one driver object each', () => {
    definePacks()
    const generator = packGenerator()
    const strip = (n, pin) =>
      `<block type="${DEVICE}_pixels_init"><field name="N">${n}</field>` +
      `<value name="PIN"><shadow type="${DEVICE}_pixels_menu_pins"><field name="pins">${pin}</field></shadow></value>` +
      `<value name="COUNT"><shadow type="math_number"><field name="NUM">8</field></shadow></value>`
    const program = generate(
      generator,
      xml(
        `<block type="event_when${DEVICE}begin" x="40" y="40"><next>${strip(1, 2)}<next>${strip(2, 5)}<next>` +
          `<block type="${DEVICE}_pixels_show"><field name="N">2</field></block>` +
          `</next></block></next></block></next></block>`,
      ),
    )
    expect(program).toContain('_pixels_1 = pixels.Strip(2, 8)\n')
    expect(program).toContain('_pixels_2 = pixels.Strip(5, 8)\n')
    expect(program).toContain('_pixels_2.show()\n')
  })

  test('an array in a variable: made, set and read by position, and passed from block to block', () => {
    definePacks()
    const variable = '<block type="data_variable"><field name="VARIABLE" id="v1">grid</field></block>'
    const program = generate(
      packGenerator(),
      xml(
        `<block type="event_when${DEVICE}begin" x="40" y="40"><next>` +
          `<block type="data_setvariableto"><field name="VARIABLE" id="v1">grid</field><value name="VALUE">` +
          `<block type="${DEVICE}_arrays_make2"><value name="WIDTH"><shadow type="math_number"><field name="NUM">4</field>` +
          `</shadow></value><value name="HEIGHT"><shadow type="math_number"><field name="NUM">3</field></shadow></value>` +
          `<value name="VALUE"><shadow type="math_number"><field name="NUM">0</field></shadow></value></block></value><next>` +
          `<block type="${DEVICE}_arrays_set2"><value name="X"><shadow type="math_number"><field name="NUM">2</field>` +
          `</shadow></value><value name="Y"><shadow type="math_number"><field name="NUM">1</field></shadow></value>` +
          `<value name="ARRAY">${variable}</value><value name="VALUE"><block type="${DEVICE}_arrays_get1">` +
          `<value name="X"><shadow type="math_number"><field name="NUM">3</field></shadow></value><value name="ARRAY">` +
          `<block type="${DEVICE}_arrays_row"><value name="Y"><shadow type="math_number"><field name="NUM">3</field>` +
          `</shadow></value><value name="ARRAY">${variable}</value></block></value></block></value></block>` +
          `</next></block></next></block>`,
      ),
    )
    expect(program).toContain('import arrays\n')
    expect(program).toContain('grid = arrays.make2(4, 3, 0)\n')
    expect(program).toContain('arrays.set2(grid, 2, 1, arrays.get1(arrays.row(grid, 3), 3))')
  })

  test('a bus the wires imply is enabled in setup without an enable block', () => {
    definePacks()
    const generator = packGenerator()
    const begin = xml(`<block type="event_when${DEVICE}begin" x="40" y="40"></block>`)
    generator.wiring = {
      pins: {},
      engines: [{ type: `${DEVICE}_engines_enableI2c`, fields: { N: '2', SDA: '1', SCL: '4' } }],
    }
    expect(generate(generator, begin)).toContain('enable_i2c(2, 1, 4, 100)\n')
    generator.wiring = null
    expect(generate(generator, begin)).not.toContain('enable_i2c')
  })

  test('an SPI bus the wires imply is enabled too, without a line back when no part has one', () => {
    definePacks()
    const generator = packGenerator()
    const begin = xml(`<block type="event_when${DEVICE}begin" x="40" y="40"></block>`)
    const spi = (miso) => ({
      type: `${DEVICE}_engines_enableSpi`,
      fields: { N: '1', CLK: '2', MOSI: '5', MISO: miso },
    })
    generator.wiring = { pins: {}, engines: [spi('4')] }
    expect(generate(generator, begin)).toContain('enable_spi(1, 2, 5, 4, 1000000)\n')
    generator.wiring = { pins: {}, engines: [spi('None')] }
    expect(generate(generator, begin)).toContain('enable_spi(1, 2, 5, None, 1000000)\n')
  })
})

describe('a digital pin block on a pin an I/O expander adds', () => {
  const block = (type, pin, level) =>
    xml(
      `<block type="event_when${DEVICE}begin" x="40" y="40"><next><block type="${DEVICE}_pin_${type}">` +
        `<value name="PIN"><shadow type="${DEVICE}_pin_menu_pins"><field name="pins">${pin}</field></shadow></value>` +
        (level === undefined
          ? ''
          : `<value name="LEVEL"><shadow type="${DEVICE}_pin_menu_level"><field name="level">${level}</field></shadow></value>`) +
        `</block></next></block>`,
    )
  const reading = (pin) =>
    xml(
      `<block type="event_when${DEVICE}begin" x="40" y="40"><next><block type="${DEVICE}_console_consolePrint">` +
        `<value name="TEXT"><shadow type="text"><field name="TEXT"></field></shadow><block type="${DEVICE}_pin_readDigitalPin">` +
        `<value name="PIN"><shadow type="${DEVICE}_pin_menu_pins"><field name="pins">${pin}</field></shadow></value>` +
        `</block></value></block></next></block>`,
    )
  const P0 = {
    // eslint-disable-next-line no-template-curly-in-string -- the template the pack writes
    write: 'pcf8574.write_pin(2, 0, ${LEVEL})',
    read: 'pcf8574.read_pin(2, 0)',
    imports: ['import pcf8574'],
    setup: 'pcf8574.setup(2, 0x39, 1)',
  }

  test("writes and reads through the expander's pack, sets the expander up once, and leaves board pins alone", () => {
    definePacks()
    const generator = packGenerator()
    generator.wiring = { pins: { '@led-1:A': null }, engines: [], expanderPins: { '@exp-1:P0': P0, '@led-1:A': P0 } }
    const code = generate(generator, block('setDigitalOutput', '@exp-1:P0', '0'))
    expect(code).toContain('\nimport pcf8574\n')
    expect(code).toContain('pcf8574.setup(2, 0x39, 1)\n')
    expect(code).toContain('pcf8574.write_pin(2, 0, 0)\n')
    expect(code).not.toContain('set_pin(')
    expect(generate(generator, block('setDigitalOutput', '@led-1:A', '1'))).toContain('pcf8574.write_pin(2, 0, 1)\n')
    expect(generate(generator, reading('@exp-1:P0'))).toContain('print(pcf8574.read_pin(2, 0))')
    // "digital pin reads high": the expander's read compared with the level
    const reads = xml(
      `<block type="event_when${DEVICE}begin" x="40" y="40"><next><block type="${DEVICE}_console_consolePrint">` +
        `<value name="TEXT"><shadow type="text"><field name="TEXT"></field></shadow><block type="${DEVICE}_pin_digitalPinReads">` +
        `<value name="PIN"><shadow type="${DEVICE}_pin_menu_pins"><field name="pins">@exp-1:P0</field></shadow></value>` +
        `<value name="LEVEL"><shadow type="${DEVICE}_pin_menu_level"><field name="level">1</field></shadow></value>` +
        `</block></value></block></next></block>`,
    )
    expect(generate(generator, reads)).toContain('print((pcf8574.read_pin(2, 0) == 1))')
    // a board pin is the board's own code, as before
    const plain = generate(generator, block('setDigitalOutput', '5', '1'))
    expect(plain).toContain('set_pin(5, 1)\n')
    expect(plain).not.toContain('pcf8574')
  })
})

describe('greyed-out blocks (their part is not set up)', () => {
  const GREY = 'disabled-reasons="makerblocks-unused"'
  const program = (attributes) =>
    xml(
      `<block type="event_when${DEVICE}begin" x="40" y="40"><next>` +
        `<block type="${DEVICE}_pin_setDigitalOutput" ${attributes.write ?? ''}>` +
        `<value name="PIN"><shadow type="${DEVICE}_pin_menu_pins"><field name="pins">5</field></shadow></value>` +
        `<value name="LEVEL"><shadow type="${DEVICE}_pin_menu_level"><field name="level">1</field></shadow></value>` +
        `<next><block type="${DEVICE}_console_consolePrint"><value name="TEXT"><shadow type="text"><field name="TEXT"></field></shadow>` +
        `<block type="${DEVICE}_pin_readDigitalPin" ${attributes.read ?? ''}>` +
        `<value name="PIN"><shadow type="${DEVICE}_pin_menu_pins"><field name="pins">6</field></shadow></value></block>` +
        `</value><next><block type="${DEVICE}_console_consolePrint"><value name="TEXT"><shadow type="text"><field name="TEXT"></field></shadow>` +
        `<block type="${DEVICE}_pin_digitalPinReads" ${attributes.reads ?? ''}>` +
        `<value name="PIN"><shadow type="${DEVICE}_pin_menu_pins"><field name="pins">7</field></shadow></value>` +
        `<value name="LEVEL"><shadow type="${DEVICE}_pin_menu_level"><field name="level">1</field></shadow></value>` +
        `</block></value></block></next></block></next></block></next></block>`,
    )

  test('a statement does nothing, a value is 0, a condition is False; the blocks after them still run', () => {
    definePacks()
    const generator = packGenerator()
    const normal = generate(generator, program({}))
    expect(normal).toContain('set_pin(5, 1)\n')
    expect(normal).toContain('print(read_pin(6))')
    expect(normal).toContain('print((read_pin(7) == 1))')
    const greyed = generate(generator, program({ write: GREY, read: GREY, reads: GREY }))
    expect(greyed).not.toContain('set_pin(5, 1)')
    expect(greyed).toContain('print(0)')
    expect(greyed).toContain('print(False)')
  })

  test('a greyed-out hat leaves its script out', () => {
    definePacks()
    const generator = packGenerator()
    const code = generate(
      generator,
      xml(
        `<block type="event_when${DEVICE}begin" x="40" y="40" ${GREY}><next><block type="${DEVICE}_pin_setDigitalOutput">` +
          `<value name="PIN"><shadow type="${DEVICE}_pin_menu_pins"><field name="pins">5</field></shadow></value>` +
          `<value name="LEVEL"><shadow type="${DEVICE}_pin_menu_level"><field name="level">1</field></shadow></value>` +
          `</block></next></block>`,
      ),
    )
    expect(code).not.toContain('set_pin(5, 1)')
  })
})

describe('require_api', () => {
  test('the C3 api.json has require_api, so the program should require major.minor of the manifest', () => {
    // major.minor of whatever API the staged C3 image carries (a hard-coded '1.8' went stale at 1.9.0)
    const [major, minor] = c3.manifest.firmware.apiVersion.split('.')
    expect(requireApiVersion(c3.api, c3.manifest.firmware.apiVersion)).toBe(`${major}.${minor}`)
    expect(requireApiVersion(c3.api, '2.7.3')).toBe('2.7')
    expect(requireApiVersion(null, '1.0.0')).toBeNull()
    expect(requireApiVersion(c3.api, null)).toBeNull()
    const without = {
      ...c3.api,
      modules: { makerblocks: { functions: { set_pin: c3.api.modules.makerblocks.functions.set_pin } } },
    }
    expect(requireApiVersion(without, '1.0.0')).toBeNull()
    expect(requireApiVersion(c3.api, '1.0.0', 'other')).toBeNull()
  })

  test('the begin hat opens with require_api when asked, before the manifest setup', () => {
    setupBlocks()
    const board = bundledMakerBlocksC3()
    const generator = createPythonGenerator({ boards: [] })
    defineBoardBlocks(generator, board.blocks, { deviceId: board.deviceId, python: board.python, requireApi: '1.0' })
    const program = xml(
      `<block type="event_whenmakerblocksbegin" x="40" y="40"><next><block type="makerblocks_display_clearDisplay"></block></next></block>`,
    )
    expect(generate(generator, program)).toBe(
      '# generated by OpenBlock\nfrom makerblocks import *\n\n' +
        'require_api("1.0")\n' +
        'import random\nimport math\nimport machine\nimport st77xx\nimport lvgl as lv\n\ninit_display()\n\n' +
        'clear_screen()\n',
    )
    const plain = createPythonGenerator({ boards: [] })
    defineBoardBlocks(plain, board.blocks, { deviceId: board.deviceId, python: board.python, requireApi: null })
    expect(generate(plain, program)).not.toContain('require_api')
  })
})
