/**
 * The diagram as the Code tab reads it: part names in pin menus, part references in the pin plan, engines from
 * the buses the wires imply, and pins kept for one function.
 */
import { describe, expect, test } from 'vitest'
import {
  assertPart,
  bundledRules,
  checkDiagram,
  codeWiring,
  computeWiredPinPlan,
  diagramCatalogue,
  expanderPinCode,
  getBundledBoard,
  getBundledPack,
  loadBundledParts,
  parsePartReference,
  parseYaml,
  pinFunctions,
  planMeta,
  resolveBindings,
  validateDiagram,
  wiringAddressItems,
  wiringMenuDefault,
  wiringMenuItems,
} from '../src/index.ts'

const parts = loadBundledParts()
const rules = bundledRules()
const board = getBundledBoard('spotpear-c3-minitv-144')
const { manifest } = board
const servoPack = getBundledPack('c3-header-servo')
const meta = {
  ...planMeta(board.blocks, manifest.deviceId),
  ...planMeta(servoPack.blocks, manifest.deviceId),
  ...planMeta(getBundledPack('c3-header-bmp280-aht20').blocks, manifest.deviceId),
}
const PINS_MENU = { acceptReporters: true, source: 'pins' }

/**
 * A diagram with the MiniTV and the given parts and wires.
 * @param {Array<object>} placed - the parts besides the board (`{id, part, name}`)
 * @param {Array<Array<string>>} wires - pairs of pin references
 * @param {object} [functions] - the board's pin functions
 * @returns {object} what `validateDiagram` accepts
 */
const diagramOf = (placed, wires, functions) => ({
  version: 1,
  parts: [
    {
      id: 'board',
      part: 'spotpear-c3-minitv-144',
      name: 'SpotPear C3-1.44',
      x: 0,
      y: 0,
      ...(functions && { functions }),
    },
    ...placed.map((p, i) => ({ x: 30, y: i * 10, ...p })),
  ],
  wires: wires.map(([from, to], i) => ({ id: `w${i + 1}`, from, to })),
})

const SERVO = { id: 'servo-1', part: 'servo', name: 'Servo 1' }
const servoOn = (pin) =>
  diagramOf(
    [SERVO],
    [
      ['servo-1:SIG', `board:${pin}`],
      ['servo-1:GND', 'board:GND'],
      ['servo-1:V+', 'board:5V'],
    ],
  )
const BMP = { id: 'env-1', part: 'bmp280-aht20', name: 'BMP280 1' }
const bmpOn = (sda, scl) =>
  diagramOf(
    [BMP],
    [
      ['env-1:SDA', `board:${sda}`],
      ['env-1:SCL', `board:${scl}`],
    ],
  )
const type = (category, opcode) => `${manifest.deviceId}_${category}_${opcode}`

describe('part references', () => {
  test('a menu value is a part reference or a plain pin', () => {
    expect(parsePartReference('@servo-1:SIG')).toEqual({ instance: 'servo-1', pin: 'SIG' })
    expect(parsePartReference('@env-1:V+')).toEqual({ instance: 'env-1', pin: 'V+' })
    expect(parsePartReference('2')).toBeNull()
    expect(parsePartReference(null)).toBeNull()
  })
  test('a wired servo is offered by name, with the board pin it reaches', () => {
    const code = codeWiring(servoOn('IO6'), parts, rules)
    expect(code.pins).toEqual([
      {
        ref: '@servo-1:SIG',
        instance: 'servo-1',
        pin: 'SIG',
        name: 'Servo 1',
        role: 'pwm.in',
        pack: 'c3-header-servo',
        boardPin: '2',
        capabilities: ['digital', 'pwm', 'i2c', 'uart', 'spi'],
      },
    ])
    expect(code.packs).toEqual(['c3-header-servo'])
    expect(code.reserved).toEqual({ 2: 'pwm' })
  })
  test("the servo pack's menu lists the servo first; the board's own menus do not list it", () => {
    const code = codeWiring(servoOn('IO6'), parts, rules)
    const inPack = wiringMenuItems(code, manifest, PINS_MENU, 'c3-header-servo')
    // A part says the pin it is wired to, and the pin says the part pin on it.
    expect(inPack[0]).toEqual({ text: 'Servo 1 (IO6)', value: '@servo-1:SIG' })
    expect(inPack.map((i) => i.text)).toEqual([
      'Servo 1 (IO6)',
      'IO1',
      'IO6 : SIG@Servo 1',
      'IO7',
      'IO20 (RX) ⚠',
      'IO21 (TX) ⚠',
    ])
    const inBoard = wiringMenuItems(code, manifest, PINS_MENU, null).map((i) => i.text)
    expect(inBoard).not.toContain('Servo 1 (IO6)')
    expect(inBoard).toContain('IO6 : SIG@Servo 1')
    // An enable block's menu sets up the board's pins: no part names, but the pins still say what is on them.
    expect(wiringMenuItems(code, manifest, { source: 'pins' }, 'c3-header-servo').map((i) => i.text)).toEqual([
      'IO1',
      'IO6 : SIG@Servo 1',
      'IO7',
      'IO20 (RX) ⚠',
      'IO21 (TX) ⚠',
    ])
  })
  test('a part an imported extension works is offered in its menus, not in those of its own pack', () => {
    const own = servoOn('IO21')
    const theirs = {
      ...own,
      parts: own.parts.map((p) => (p.id === 'servo-1' ? { ...p, extension: 'makecode-x' } : p)),
    }
    const { ok, value } = validateDiagram(theirs)
    expect(ok).toBe(true)
    const code = codeWiring(value, parts, rules)
    expect(code.devices).toEqual([])
    const names = (pack) => wiringMenuItems(code, manifest, PINS_MENU, pack).map((i) => i.text)
    expect(names('makecode-x')).toContain('Servo 1 (IO21)')
    expect(names('c3-header-servo')).not.toContain('Servo 1 (IO21)')
    expect(resolveBindings(value, parts).packs).toEqual([])
    expect(resolveBindings(own, parts).packs).toEqual(['c3-header-servo'])
  })
  test('a part without a pack is offered in the menus of the board', () => {
    const diagram = diagramOf([{ id: 'led-1', part: 'led-module', name: 'LED 1' }], [['led-1:SIG', 'board:IO7']])
    const code = codeWiring(diagram, parts, rules)
    expect(wiringMenuItems(code, manifest, PINS_MENU, null)[0]).toEqual({ text: 'LED 1 (IO7)', value: '@led-1:SIG' })
  })
  test('a placed part that is not wired yet is offered by its name alone, and no pin names it', () => {
    const code = codeWiring(diagramOf([{ id: 'servo-1', part: 'servo', name: 'Servo 1' }], []), parts, rules)
    const items = wiringMenuItems(code, manifest, PINS_MENU, 'c3-header-servo').map((i) => i.text)
    expect(items).toEqual(['Servo 1', 'IO1', 'IO6', 'IO7', 'IO20 (RX) ⚠', 'IO21 (TX) ⚠'])
  })
  test('a bare LED is offered by name, on the pin that drives it through its resistor', () => {
    const LED = { id: 'led-1', part: 'led', name: 'LED 1' }
    const R = { id: 'r-1', part: 'resistor', name: 'R1' }
    const pinOf = (placed, wires) => codeWiring(diagramOf(placed, wires), parts, rules).pins
    const io7 = {
      ref: '@led-1:A',
      instance: 'led-1',
      pin: 'A',
      name: 'LED 1',
      role: 'digital.in',
      pack: null,
      boardPin: '5',
      capabilities: ['digital', 'pwm', 'i2c', 'uart', 'spi'],
    }
    // pin, resistor, LED, ground
    const usual = [
      ['board:IO7', 'r-1:A'],
      ['r-1:B', 'led-1:A'],
      ['led-1:K', 'board:GND'],
    ]
    expect(pinOf([LED, R], usual)).toEqual([io7])
    const code = codeWiring(diagramOf([LED, R], usual), parts, rules)
    expect(wiringMenuItems(code, manifest, PINS_MENU, null)[0]).toEqual({ text: 'LED 1 (IO7)', value: '@led-1:A' })
    expect(code.reserved).toEqual({ 5: 'digital' })
    // the resistor on the ground side, and no resistor at all (which the checker warns about)
    const groundSide = [
      ['board:IO7', 'led-1:A'],
      ['led-1:K', 'r-1:A'],
      ['r-1:B', 'board:GND'],
    ]
    expect(pinOf([LED, R], groundSide)).toEqual([io7])
    const bare = [
      ['board:IO7', 'led-1:A'],
      ['led-1:K', 'board:GND'],
    ]
    expect(pinOf([LED], bare)).toEqual([io7])
    // from the supply through the LED to the pin: the same reference, so a block keeps naming the LED
    const fromSupply = [
      ['board:3V3', 'r-1:A'],
      ['r-1:B', 'led-1:A'],
      ['led-1:K', 'board:IO7'],
    ]
    expect(pinOf([LED, R], fromSupply)).toEqual([io7])
    // placed and not wired, and between two pins of the board: named, with no pin to program
    const unwired = { ...io7, boardPin: null, capabilities: [] }
    expect(pinOf([LED], [])).toEqual([unwired])
    const between = [
      ['board:IO7', 'led-1:A'],
      ['led-1:K', 'board:IO6'],
    ]
    expect(pinOf([LED], between)).toEqual([unwired])
    // a resistor and a capacitor are not something a block switches
    expect(pinOf([R], [['board:IO7', 'r-1:A']])).toEqual([])
  })
  test('a pin names every part pin on its line, a 555 as much as a NeoPixel: "IO6 : TRIG@555 timer 1"', () => {
    const timer = { id: 'ne555-1', part: 'ne555', name: '555 timer 1' }
    const pixel = { id: 'px-1', part: 'neopixel', name: 'NeoPixel 1' }
    const LED = { id: 'led-1', part: 'led', name: 'LED 1' }
    const R = { id: 'r-1', part: 'resistor', name: 'R1' }
    const breadboard = { id: 'bb-1', part: 'breadboard', name: 'Breadboard 1' }
    const pixelIn = Object.keys(parts.neopixel.pins).find((id) => /^(DIN|DI|IN)$/.test(id))
    const diagram = diagramOf(
      [timer, pixel, LED, R, breadboard],
      [
        // the 555's TRIG and THRES on IO6, through a breadboard column
        ['board:IO6', 'bb-1:a3'],
        ['bb-1:b3', 'ne555-1:TRIG'],
        ['bb-1:c3', 'ne555-1:THRES'],
        // its output lights an LED through a resistor, and IO7 reads it on the same line
        ['ne555-1:OUT', 'r-1:A'],
        ['r-1:B', 'led-1:A'],
        ['board:IO7', 'ne555-1:OUT'],
        [`px-1:${pixelIn}`, 'board:IO1'],
      ],
    )
    const code = codeWiring(diagram, parts, rules)
    const label = (part, pin) => parts[part].pins[pin].label
    const pixelLabel = label('neopixel', pixelIn)
    expect(code.users['2'].map((u) => `${u.label}@${u.name}`)).toEqual(['TRIG@555 timer 1', 'THRES@555 timer 1'])
    expect(code.users['5'].map((u) => `${u.label}@${u.name}`)).toEqual(['OUT@555 timer 1', '+@LED 1'])
    const items = wiringMenuItems(code, manifest, PINS_MENU, null).map((i) => i.text)
    expect(items).toContain(`IO1 : ${pixelLabel}@NeoPixel 1`)
    expect(items).toContain('IO6 : TRIG@555 timer 1, THRES@555 timer 1')
    expect(items).toContain('IO7 : OUT@555 timer 1, +@LED 1')
    expect(items).toContain('IO20 (RX) ⚠')
    // the block warnings name the parts, once each
    const plan = computeWiredPinPlan(
      [{ id: 'b', type: type('pin', 'setDigitalOutput'), fields: { PIN: '2' } }],
      meta,
      manifest,
      code,
    )
    expect(plan.warnings?.b ?? plan.blocks?.b?.warnings).toEqual([
      'IO6 is wired to 555 timer 1 on the Wiring tab: check this block is meant for it',
    ])
  })
  test('without a diagram the menu is the board alone', () => {
    const code = codeWiring(null, parts, rules)
    expect(wiringMenuItems(code, manifest, PINS_MENU, null).map((i) => i.value)).toEqual(['1', '2', '5', '4', '3'])
  })
})

describe('the pin plan of a wired board', () => {
  const servoSetup = (pin) => ({ id: 'b1', type: type('servo', 'setup'), fields: { N: '1', PIN: pin } })
  test('a pack’s block on the pin of its own part, or of one the pack names, is meant for it', () => {
    const code = codeWiring(servoOn('IO6'), parts, rules)
    const warningsOf = (pack) =>
      computeWiredPinPlan(
        [servoSetup('2')],
        { ...meta, ...planMeta(servoPack.blocks, manifest.deviceId, pack) },
        manifest,
        code,
      ).warnings?.b1 ?? []
    expect(warningsOf(servoPack.pack)).toEqual([])
    expect(warningsOf({ id: 'other', parts: ['servo'] })).toEqual([])
    expect(warningsOf({ id: 'other' })).toEqual([expect.stringContaining('is wired to Servo 1')])
  })
  test('a part reference claims the pin the part is wired to, wherever that is', () => {
    for (const [pin, value] of [
      ['IO6', '2'],
      ['IO1', '1'],
    ]) {
      const plan = computeWiredPinPlan(
        [servoSetup('@servo-1:SIG')],
        meta,
        manifest,
        codeWiring(servoOn(pin), parts, rules),
      )
      expect(plan.issues.b1).toEqual([])
      expect(plan.claims).toEqual([{ pin: value, blockId: 'b1', owner: 'a Pins block', exclusive: false }])
    }
  })
  test('a part that is placed but not wired to the board stops the upload with its name', () => {
    const code = codeWiring(diagramOf([SERVO], []), parts, rules)
    const plan = computeWiredPinPlan([servoSetup('@servo-1:SIG')], meta, manifest, code)
    expect(plan.issues.b1).toEqual(['Servo 1 is not wired to a pin of the board: connect it on the Wiring tab'])
    expect(plan.claims).toEqual([])
  })
  test('a reference to a part that is gone is a problem of the block', () => {
    const plan = computeWiredPinPlan([servoSetup('@servo-9:SIG')], meta, manifest, codeWiring(null, parts, rules))
    expect(plan.issues.b1).toEqual(['the part "servo-9" is not on the wiring diagram: choose from the menu'])
  })
  test('a plain pin is read as before', () => {
    const plan = computeWiredPinPlan([servoSetup('2')], meta, manifest, codeWiring(servoOn('IO6'), parts, rules))
    expect(plan.issues.b1).toEqual([])
    expect(plan.wired).toEqual([])
  })
})

describe('engines from the wiring', () => {
  const read = { id: 'r1', type: type('envsensor', 'bmpTemperature'), fields: { BUS: '1' } }
  const busArg = Object.keys(meta[read.type].engines)[0]
  const reading = (n) => ({ ...read, fields: { [busArg]: String(n) } })

  test('a sensor on the default I2C pins is the engine the board has anyway', () => {
    const plan = computeWiredPinPlan([reading(1)], meta, manifest, codeWiring(bmpOn('IO6', 'IO7'), parts, rules))
    expect(plan.wired).toEqual([{ protocol: 'i2c', n: 1, names: ['BMP280 1'], instances: ['env-1'], block: null }])
    expect(plan.issues.r1).toEqual([])
  })
  test('a sensor on other pins becomes I2C #1 on those pins, with no enable block in the program', () => {
    const plan = computeWiredPinPlan([reading(1)], meta, manifest, codeWiring(bmpOn('IO1', 'IO20'), parts, rules))
    expect(plan.wired).toEqual([
      {
        protocol: 'i2c',
        n: 1,
        names: ['BMP280 1'],
        instances: ['env-1'],
        block: {
          id: 'wiring:i2c:BMP280 1',
          type: type('engines', 'enableI2c'),
          fields: { N: '1', SDA: '1', SCL: '4' },
        },
      },
    ])
    expect(plan.engines).toContainEqual({ protocol: 'i2c', n: 1, blockId: 'wiring:i2c:BMP280 1', source: 'block' })
    expect(plan.issues.r1).toEqual([])
  })
  test('an enable block on the same pins is that engine; on other pins the wiring takes the next number', () => {
    const enable = (n, sda, scl) => ({
      id: `e${n}`,
      type: type('engines', 'enableI2c'),
      fields: { N: String(n), SDA: sda, SCL: scl },
    })
    const code = codeWiring(bmpOn('IO1', 'IO20'), parts, rules)
    const same = computeWiredPinPlan([enable(2, '1', '4')], meta, manifest, code)
    expect(same.wired).toEqual([{ protocol: 'i2c', n: 2, names: ['BMP280 1'], instances: ['env-1'], block: null }])
    const other = computeWiredPinPlan([enable(1, '2', '5')], meta, manifest, code)
    expect(other.wired[0]).toMatchObject({ n: 2, block: { fields: { N: '2', SDA: '1', SCL: '4' } } })
  })
  test('a block that uses a pin of an implied bus for something else is told so', () => {
    const digital = Object.keys(meta).find((t) => t.includes('_pin_') && Object.keys(meta[t].pins).length === 1)
    const arg = Object.keys(meta[digital].pins)[0]
    const code = codeWiring(bmpOn('IO1', 'IO20'), parts, rules)
    const plan = computeWiredPinPlan([{ id: 'd1', type: digital, fields: { [arg]: '1' } }], meta, manifest, code)
    expect(plan.issues.d1).toEqual(['IO1 is also used by I2C #1 SDA'])
  })
})

describe('pins kept for a function', () => {
  test('a bus pin leaves the menus of blocks that take any pin, and stays in the I2C menus', () => {
    const code = codeWiring(diagramOf([], [], { IO6: 'i2c', IO7: 'i2c', IO1: 'pwm' }), parts, rules)
    expect(code.reserved).toEqual({ 2: 'i2c', 5: 'i2c', 1: 'pwm' })
    expect(wiringMenuItems(code, manifest, PINS_MENU, null).map((i) => i.text)).toEqual([
      'IO1',
      'IO20 (RX) ⚠',
      'IO21 (TX) ⚠',
    ])
    expect(wiringMenuItems(code, manifest, { source: 'pins:i2c' }, null).map((i) => i.text)).toEqual([
      'IO6',
      'IO7',
      'IO20 (RX) ⚠',
      'IO21 (TX) ⚠',
    ])
    expect(wiringMenuItems(code, manifest, { source: 'pins:pwm' }, null).map((i) => i.text)).toEqual([
      'IO1',
      'IO20 (RX) ⚠',
      'IO21 (TX) ⚠',
    ])
  })
  test('the pins a sensor is wired to are kept for I2C without anyone saying so', () => {
    const code = codeWiring(bmpOn('IO1', 'IO20'), parts, rules)
    expect(code.reserved).toEqual({ 1: 'i2c', 4: 'i2c' })
    expect(code.pins).toEqual([])
  })
  test('a wire that brings another signal to a kept pin is a warning', () => {
    const diagram = { ...servoOn('IO6') }
    diagram.parts = diagram.parts.map((p) => (p.id === 'board' ? { ...p, functions: { IO6: 'i2c' } } : p))
    const found = checkDiagram(diagram, parts, rules).filter((v) => v.code === 'PIN-KEPT')
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({
      level: 'warning',
      message:
        'SpotPear C3-1.44 IO6 is kept for i2c, but Servo 1 SIG needs pwm. Change what the pin is for, or pick another pin.',
    })
    diagram.parts = diagram.parts.map((p) => (p.id === 'board' ? { ...p, functions: { IO6: 'pwm' } } : p))
    expect(checkDiagram(diagram, parts, rules).filter((v) => v.code === 'PIN-KEPT')).toEqual([])
  })
  test('the function is saved with the board and shown on its pad', () => {
    const diagram = diagramOf([], [], { IO6: 'i2c' })
    expect(validateDiagram(diagram)).toMatchObject({ ok: true, value: { parts: [{ functions: { IO6: 'i2c' } }] } })
    expect(validateDiagram(diagramOf([], [], { IO6: 3 })).ok).toBe(false)
    expect(pinFunctions(diagram, parts, rules)).toEqual({ 'board:IO6': 'I2C' })
  })
})

describe('the parts a project carries', () => {
  test('a definition saved in the diagram joins the bundled parts; a broken one is left out', () => {
    const yaml = [
      'part: 1',
      'id: acme-motor',
      'name: Motor',
      'kind: module',
      'category: motors',
      'outline: { shape: rect, width: 4, height: 4 }',
      'headers:',
      '  - { id: h, side: left, pins: [IN] }',
      'pins:',
      '  IN: { type: in, role: pwm.in }',
    ].join('\n')
    const diagram = { ...diagramOf([], []), definitions: { 'acme-motor': { yaml }, broken: { yaml: 'part: 9' } } }
    const catalogue = diagramCatalogue(diagram, parts)
    expect(catalogue['acme-motor']).toMatchObject({ id: 'acme-motor', name: 'Motor' })
    expect(catalogue.broken).toBeUndefined()
    expect(catalogue.servo).toBe(parts.servo)
  })
})

describe('I2C addresses from the wiring', () => {
  const expanderPack = getBundledPack('pxt-pca8574-pcf8574')
  const ADDRESSES = expanderPack.blocks.categories[0].menus.addresses
  const expanders = (configs) =>
    codeWiring(
      diagramOf(
        configs.map((config, i) => ({
          id: `exp-${i + 1}`,
          part: 'pcf8574-module',
          name: `Expander ${i + 1}`,
          config,
        })),
        [],
      ),
      parts,
      rules,
    )
  test('each placed part says its pack, its address as its settings pick it, and its settings', () => {
    const code = expanders([{ chip: 'PCF8574A, PCA8574A', a0: true, expander: 2 }])
    expect(code.devices).toEqual([
      {
        instance: 'exp-1',
        name: 'Expander 1',
        pack: 'pxt-pca8574-pcf8574',
        address: 0x39,
        settings: { chip: 'PCF8574A, PCA8574A', a2: false, a1: false, a0: true, expander: 2 },
      },
    ])
  })
  test("the address menu lists the placed expanders' addresses first, by name, then the other addresses", () => {
    const items = wiringAddressItems(
      expanders([{ chip: 'PCF8574A, PCA8574A', a0: true }, {}]),
      ADDRESSES,
      'pxt-pca8574-pcf8574',
    )
    expect(items.slice(0, 3)).toEqual([
      { text: '0x39 (Expander 1)', value: '0x39' },
      { text: '0x20 (Expander 2)', value: '0x20' },
      { text: '0x21', value: '0x21' },
    ])
    expect(items).toHaveLength(16)
    // two expanders at one address share the item (the wiring check reports the clash)
    expect(wiringAddressItems(expanders([{}, {}]), ADDRESSES, 'pxt-pca8574-pcf8574')[0]).toEqual({
      text: '0x20 (Expander 1, Expander 2)',
      value: '0x20',
    })
    // without the part the menu is its own items; another pack's menu does not list it
    expect(wiringAddressItems(codeWiring(null, parts, rules), ADDRESSES, 'pxt-pca8574-pcf8574')[0]).toEqual({
      text: '0x20',
      value: '0x20',
    })
    expect(wiringAddressItems(expanders([{ a2: true }]), ADDRESSES, 'drv-bme280')[0].value).toBe('0x20')
  })
})

describe('pins an I/O expander adds', () => {
  const EXPANDER = {
    id: 'exp-1',
    part: 'pcf8574-module',
    name: 'Expander 1',
    config: { expander: 2, chip: 'PCF8574A, PCA8574A', a0: true },
  }
  const LED = { id: 'led-1', part: 'led', name: 'LED 1' }
  const R = { id: 'r-1', part: 'resistor', name: 'R 1' }
  const onBus = [
    ['exp-1:SDA', 'board:IO6'],
    ['exp-1:SCL', 'board:IO7'],
    ['exp-1:VCC', 'board:3V3'],
    ['exp-1:GND', 'board:GND'],
  ]
  // an LED from the supply through a resistor to P3, lit when P3 is low
  const ledOnP3 = [
    ['board:3V3', 'led-1:A'],
    ['led-1:K', 'r-1:A'],
    ['r-1:B', 'exp-1:P3'],
  ]
  const wired = (wires) => codeWiring(diagramOf([EXPANDER, LED, R], wires), parts, rules)
  const setPin = (id, pin) => ({ id, type: type('pin', 'setDigitalOutput'), fields: { PIN: pin, LEVEL: '1' } })
  const PROVIDERS = { 'pxt-pca8574-pcf8574': getBundledPack('pxt-pca8574-pcf8574').blocks.pinProvider }

  test("each pin is offered by the expander's name, numbered as its setting says; a part on one names it", () => {
    const code = wired([...onBus, ...ledOnP3])
    expect(code.expanderPins).toHaveLength(8)
    expect(code.expanderPins[3]).toEqual({
      ref: '@exp-1:P3',
      instance: 'exp-1',
      pin: 'P3',
      name: 'Expander 1.P3',
      pack: 'pxt-pca8574-pcf8574',
      unit: 2,
      index: 3,
    })
    expect(code.pins.find((p) => p.instance === 'led-1')).toMatchObject({ boardPin: null, expanderPin: '@exp-1:P3' })
    const items = wiringMenuItems(code, manifest, PINS_MENU, null)
    expect(items[0]).toEqual({ text: 'LED 1 (Expander 1.P3)', value: '@led-1:A' })
    expect(items.slice(-8).map((i) => i.text)).toEqual([
      'Expander 1.P0',
      'Expander 1.P1',
      'Expander 1.P2',
      'Expander 1.P3 (LED 1)',
      'Expander 1.P4',
      'Expander 1.P5',
      'Expander 1.P6',
      'Expander 1.P7',
    ])
    // not in a pack's pin menu, nor in a menu of PWM pins
    expect(
      wiringMenuItems(code, manifest, PINS_MENU, 'c3-header-servo').some((i) => i.value.startsWith('@exp')),
    ).toBe(false)
    const pwm = { acceptReporters: true, source: 'pins:pwm' }
    expect(wiringMenuItems(code, manifest, pwm, null).some((i) => i.value.startsWith('@exp'))).toBe(false)
  })

  test('a digital pin block on an expander pin claims no board pin; other blocks are told they cannot', () => {
    const code = wired([...onBus, ...ledOnP3])
    const pwmType = type('pin', 'setPwmOutput')
    const plan = computeWiredPinPlan(
      [
        setPin('a', '@exp-1:P0'),
        setPin('b', '@led-1:A'),
        { id: 'c', type: pwmType, fields: { PIN: '@led-1:A', OUT: '50' } },
      ],
      meta,
      manifest,
      code,
    )
    expect(plan.issues.a).toEqual([])
    expect(plan.issues.b).toEqual([])
    expect(plan.issues.c).toEqual([
      'LED 1 is on an I/O expander: only the blocks that set or read a digital pin can use it',
    ])
    // only the bus the expander is on claims board pins (IO6 and IO7, ids 2 and 5)
    expect(plan.claims.filter((c) => c.blockId === 'a' || c.blockId === 'b')).toEqual([])
  })

  test('an expander that is not on an I2C bus of the board stops the upload with its name', () => {
    const plan = computeWiredPinPlan([setPin('a', '@exp-1:P0')], meta, manifest, wired(ledOnP3))
    expect(plan.issues.a).toEqual([
      'Expander 1 is not on an I2C bus of the board: connect its SDA and SCL on the Wiring tab',
    ])
  })

  test("the generator gets the pack's code for each pin, with the expander's number, address and bus", () => {
    const code = wired([...onBus, ...ledOnP3])
    const plan = computeWiredPinPlan([setPin('a', '@exp-1:P0')], meta, manifest, code)
    const pins = expanderPinCode(code, plan.wired, PROVIDERS)
    expect(pins['@exp-1:P0']).toEqual({
      write: 'pcf8574.write_pin(2, 0, ${LEVEL})',
      read: 'pcf8574.read_pin(2, 0)',
      imports: ['import pcf8574'],
      setup: 'pcf8574.setup(2, 0x39, 1)',
    })
    expect(pins['@led-1:A']).toBe(pins['@exp-1:P3'])
    // off the bus: no setup line (the plan has stopped the upload)
    expect(expanderPinCode(wired(ledOnP3), [], PROVIDERS)['@exp-1:P0'].setup).toBeNull()
  })
})

describe('the pin a new block starts on', () => {
  const declared = '1'
  test('a placed part the menu offers comes first', () => {
    const code = codeWiring(servoOn('IO6'), parts, rules)
    expect(wiringMenuDefault(wiringMenuItems(code, manifest, PINS_MENU, 'c3-header-servo'), declared)).toBe(
      '@servo-1:SIG',
    )
    // The board's own blocks do not name the servo: they keep the pin they declare.
    expect(wiringMenuDefault(wiringMenuItems(code, manifest, PINS_MENU, null), declared)).toBe('1')
  })
  test('the declared pin, unless the diagram has it spoken for: then the first pin that is free', () => {
    const none = codeWiring(null, parts, rules)
    expect(wiringMenuDefault(wiringMenuItems(none, manifest, PINS_MENU, null), declared)).toBe('1')
    const kept = codeWiring(diagramOf([], [], { IO1: 'uart' }), parts, rules)
    expect(wiringMenuDefault(wiringMenuItems(kept, manifest, PINS_MENU, null), declared)).toBe('2')
    expect(wiringMenuDefault(wiringMenuItems(kept, manifest, { source: 'pins:uart' }, null), declared)).toBe('1')
  })
  test('a board without the declared pin: the first pin that has nothing else to do', () => {
    const wroom = getBundledBoard('esp32-wroom-32e').manifest
    const items = wiringMenuItems(codeWiring(null, parts, rules), wroom, PINS_MENU, 'c3-header-servo')
    expect(items[0].value).toBe('0')
    expect(wiringMenuDefault(items, declared, wroom.pins)).toBe('4')
    expect(wiringMenuDefault(items, declared, wroom.pins, new Set(['4']))).toBe('5')
    expect(wiringMenuDefault(items, '27', wroom.pins)).toBe('27')
    expect(wiringMenuDefault(items.slice(0, 2), declared, wroom.pins)).toBe('0')
  })
  test('a menu with nothing to offer leaves the block as it is declared', () => {
    expect(wiringMenuDefault([{ text: 'none', value: '' }], declared)).toBe('1')
    expect(wiringMenuDefault([], undefined)).toBeUndefined()
  })
})

describe('SPI from the wiring', () => {
  const part = (text) => assertPart(parseYaml(text, 'test part'))
  const CARD = part(`
part: 1
id: test-card
name: Card reader
kind: module
headers:
  - { id: J1, side: left, pins: [VCC, GND, SCK, MOSI, MISO, CS] }
pins:
  VCC: { type: power-in, needs: [3.0, 3.6] }
  GND: { type: ground }
  SCK: { type: in, role: spi.sck }
  MOSI: { type: in, role: spi.mosi }
  MISO: { type: out, role: spi.miso, volts: 3.3 }
  CS: { type: in, role: spi.cs }
`)
  const SCREEN = part(`
part: 1
id: test-screen
name: Screen
kind: module
headers:
  - { id: J1, side: left, pins: [VCC, GND, SCK, MOSI, CS, DC] }
pins:
  VCC: { type: power-in, needs: [3.0, 3.6] }
  GND: { type: ground }
  SCK: { type: in, role: spi.sck }
  MOSI: { type: in, role: spi.mosi }
  CS: { type: in, role: spi.cs }
  DC: { type: in, role: digital.in }
`)
  const catalogue = { ...parts, [CARD.id]: CARD, [SCREEN.id]: SCREEN }
  const card = { id: 'card-1', part: 'test-card', name: 'Card 1' }
  const screen = { id: 'screen-1', part: 'test-screen', name: 'Screen 1' }
  const both = diagramOf(
    [card, screen],
    [
      ['card-1:SCK', 'board:IO6'],
      ['card-1:MOSI', 'board:IO7'],
      ['card-1:MISO', 'board:IO20'],
      ['card-1:CS', 'board:IO21'],
      ['card-1:VCC', 'board:3V3'],
      ['card-1:GND', 'board:GND'],
      ['screen-1:VCC', 'board:3V3'],
      ['screen-1:GND', 'board:GND'],
      ['screen-1:SCK', 'board:IO6'],
      ['screen-1:MOSI', 'board:IO7'],
      ['screen-1:CS', 'board:IO1'],
    ],
  )
  const screenOnly = diagramOf(
    [screen],
    [
      ['screen-1:SCK', 'board:IO6'],
      ['screen-1:MOSI', 'board:IO7'],
    ],
  )

  test('parts that share clock and data are one bus, with the line back of the part that has one', () => {
    expect(validateDiagram(both).ok).toBe(true)
    const serious = checkDiagram(both, catalogue, rules).filter((v) => v.level === 'refuse' || v.level === 'error')
    // The screen's DC pin is left open in this diagram; nothing is said against the bus.
    expect(serious.map((v) => [v.code, v.pins])).toEqual([['MUST-CONNECT', ['screen-1:DC']]])
    const code = codeWiring(both, catalogue, rules)
    expect(code.buses).toEqual([
      {
        protocol: 'spi',
        pins: { clk: '2', mosi: '5', miso: '4' },
        names: ['Card 1', 'Screen 1'],
        instances: ['card-1', 'screen-1'],
      },
    ])
    expect(code.reserved).toMatchObject({ 2: 'spi', 5: 'spi', 4: 'spi', 3: 'digital', 1: 'digital' })
  })
  test('the chip selects and the other pins of the parts are offered by name; the bus pins are not', () => {
    const code = codeWiring(both, catalogue, rules)
    expect(code.pins.map((p) => [p.name, p.boardPin])).toEqual([
      ['Card 1', '3'],
      ['Screen 1 CS', '1'],
      ['Screen 1 DC', null],
    ])
    expect(wiringMenuItems(code, manifest, PINS_MENU, null).map((i) => i.text)).toEqual([
      'Card 1 (IO21)',
      'Screen 1 CS (IO1)',
      'Screen 1 DC',
      'IO1 : CS@Screen 1',
      'IO21 (TX) ⚠ : CS@Card 1',
    ])
    expect(wiringMenuItems(code, manifest, { source: 'pins:spi' }, null).map((i) => i.text)).toEqual([
      // each part's own pin: the screen has no MISO, so IO20 names the card alone
      'IO6 : SCK@Card 1, SCK@Screen 1',
      'IO7 : MOSI@Card 1, MOSI@Screen 1',
      'IO20 (RX) ⚠ : MISO@Card 1',
    ])
  })
  test('the bus is SPI #1 with no enable block in the program', () => {
    const plan = computeWiredPinPlan([], meta, manifest, codeWiring(both, catalogue, rules))
    expect(plan.wired).toEqual([
      {
        protocol: 'spi',
        n: 1,
        names: ['Card 1', 'Screen 1'],
        instances: ['card-1', 'screen-1'],
        block: {
          id: 'wiring:spi:Card 1+Screen 1',
          type: type('engines', 'enableSpi'),
          fields: { N: '1', CLK: '2', MOSI: '5', MISO: '4' },
        },
      },
    ])
    expect(Object.values(plan.issues).flat()).toEqual([])
  })
  test('a bus without a line back says so to the firmware', () => {
    const plan = computeWiredPinPlan([], meta, manifest, codeWiring(screenOnly, catalogue, rules))
    expect(plan.wired[0].block.fields).toEqual({ N: '1', CLK: '2', MOSI: '5', MISO: 'None' })
  })
  test('an enable block on the same pins is that engine', () => {
    const enable = {
      id: 'e1',
      type: type('engines', 'enableSpi'),
      fields: { N: '2', CLK: '2', MOSI: '5', MISO: 'None' },
    }
    const plan = computeWiredPinPlan([enable], meta, manifest, codeWiring(screenOnly, catalogue, rules))
    expect(plan.wired).toEqual([{ protocol: 'spi', n: 2, names: ['Screen 1'], instances: ['screen-1'], block: null }])
  })
  test('clock wired to data is refused with the hint', () => {
    const wrong = diagramOf(
      [card, screen],
      [
        ['card-1:SCK', 'board:IO6'],
        ['screen-1:MOSI', 'board:IO6'],
      ],
    )
    const clash = checkDiagram(wrong, catalogue, rules).find((v) => v.code === 'SIGNAL-CLASH')
    expect(clash.message).toContain('SCK goes to SCK')
  })
})
