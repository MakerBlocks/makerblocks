/**
 * The bundled wiring catalogue: every part.yaml and rule set loads, boards take their pin facts from their
 * manifest, and parts only use roles, tags and packs that exist.
 */
import { describe, expect, test } from 'vitest'
import {
  bundledRules,
  checkConnection,
  checkDiagram,
  codeWiring,
  getBundledBoard,
  getBundledPack,
  layoutPart,
  loadBundledBoards,
  loadBundledPacks,
  loadBundledParts,
  loadBundledRuleSets,
  partCautions,
  resolveBindings,
} from '../src/index.ts'

const parts = loadBundledParts()
const rules = bundledRules()

describe('bundled parts', () => {
  test('the catalogue has the boards with pads and the first parts', () => {
    expect(Object.keys(parts).sort()).toEqual([
      '28byj-48',
      '74ahct125',
      '74hc02',
      '74hc138',
      '74hc165',
      '74hc4051',
      '74hc595',
      'acs712',
      'battery-2aa',
      'battery-4aa',
      'battery-9v',
      'battery-cr2032',
      'battery-lipo-1s',
      'bbc-microbit',
      'bluetooth-adapter',
      'bme280',
      'bmp280-aht20',
      'breadboard',
      'breadboard-half',
      'breadboard-rails',
      'button-module',
      'buzzer',
      'capacitive-soil-moisture-sensor',
      'capacitor',
      'cd4017',
      'cd74hc4067',
      'dc-motor',
      'dht',
      'diode',
      'dip-switch-4',
      'dip-switch-8',
      'drv8833',
      'ds1307',
      'ds18b20',
      'ds3231',
      'esp32-c3-oled-042',
      'esp32-c6-devkitc-1',
      'esp32-s3-devkitc-1',
      'esp32-s3-n8r2',
      'esp32-wroom-32e',
      'flame-sensor',
      'flex-sensor',
      'force-sensing-resistor',
      'freenove-esp32-s3-wroom-lite',
      'freenove-esp32-wroom',
      'hall-sensor-a3144',
      'hc-05-bluetooth',
      'hc-sr04',
      'hc-sr04-5v',
      'hex-inverter',
      'ht16k33',
      'inductor',
      'inmp441',
      'ir-receiver',
      'ir-transmitter',
      'joystick-module',
      'junction',
      'ky-040',
      'l293d',
      'l298n',
      'led',
      'led-module',
      'level-shifter',
      'lilygo-t-dongle-s3',
      'lm35-tmp36',
      'lm358',
      'makergo-esp32c3-supermini',
      'matrix-keypad',
      'max7219',
      'max9814',
      'max98357a',
      'mq-gas-sensor',
      'n-mosfet',
      'nanoesp32-c6',
      'ne555',
      'neopixel',
      'npn-transistor-cbe',
      'npn-transistor-ebc',
      'ntc-thermistor',
      'pc817-optocoupler',
      'pcf8574-module',
      'photoresistor',
      'pir-motion-sensor',
      'plain-block',
      'pnp-transistor-cbe',
      'pnp-transistor-ebc',
      'potentiometer',
      'power-supply',
      'push-button',
      'quad-gate',
      'raindrop-sensor',
      'raspberry-pi-camera',
      'reed-switch',
      'regulator-7805',
      'regulator-ams1117-3v3',
      'relay',
      'resistor',
      'rgbled',
      'sdcard',
      'servo',
      'seven-segment-4digit',
      'seven-segment-digit',
      'sht3x',
      'siyeenove-earm',
      'siyeenove-pybit',
      'slide-potentiometer',
      'slide-switch',
      'soil-moisture-sensor',
      'solenoid',
      'sound-sensor',
      'speaker',
      'spotpear-c3-minitv-144',
      'spotpear-s3-lcd-128-box',
      'ssd1306',
      'st7789',
      'tb6612',
      'tca9548a',
      'tcrt5000',
      'tcs34725',
      'tilt-switch',
      'tm1637',
      'toggle-switch',
      'trimmer-potentiometer',
      'ttp223-touch',
      'vibration-motor',
      'vl53l0x',
      'vl53l5cx',
      'water-level-sensor',
      'waveshare-10-1-dsi-touch-a',
      'waveshare-7-dsi-touch-a',
      'waveshare-epaper-driver-hat',
      'waveshare-epaper-driver-hat-rev2-2',
      'waveshare-esp32-p4-wifi6-dev-kit',
      'waveshare-s3-touch-lcd-169',
      'xiao-esp32s3',
      'yd-esp32-s3',
      'zener-diode',
    ])
  })
  test('a board pin takes its GPIO, firmware id, capabilities and note from the manifest', () => {
    const c3 = parts['spotpear-c3-minitv-144']
    expect(c3.pins.IO7).toMatchObject({ gpio: 7, firmwareId: 5, volts: 3.3, tolerates: 3.6 })
    expect(c3.pins.IO1.caps).toContain('adc')
    expect(c3.pins.IO21.note).toMatch(/ROM bootloader/)
    expect(c3.pins['3V3']).toEqual({ id: '3V3', label: '3V3', type: 'power-out', volts: 3.3 })
  })
  test('the MiniTV is laid out as the board is: the IO row on top, the power pads below, four keys', () => {
    const c3 = parts['spotpear-c3-minitv-144']
    expect(c3.layoutVerified).toBe(true)
    const layout = layoutPart(c3)
    expect([layout.width, layout.height]).toEqual([18, 13])
    const top = ['IO1', 'IO6', 'IO7', 'IO20', 'IO21', 'GND']
    expect(top.map((id) => layout.pins[id].x)).toEqual([4, 6, 8, 10, 12, 14])
    for (const id of top) expect(layout.pins[id]).toMatchObject({ y: 1, side: 'top' })
    expect(layout.pins['3V3']).toMatchObject({ x: 6, y: 12, side: 'bottom' })
    expect(layout.pins['5V']).toMatchObject({ x: 12, y: 12, side: 'bottom' })
    expect(top.slice(0, 5).map((id) => c3.pins[id].silk)).toEqual(['1', '6', '7', '20', '21'])
    expect(c3.pins.IO6.label).toBe('IO6')
    expect(Object.keys(c3.controls)).toEqual(['K1', 'K2', 'RESET', 'BOOT'])
    expect(c3.controls.K1.gpio).toBe(8)
    expect(c3.controls.K2.gpio).toBe(10)
  })
  test('the S3 BOX is round, every pad inside its rim, and says its pad positions are not verified', () => {
    const box = parts['spotpear-s3-lcd-128-box']
    expect(box.layoutVerified).toBe(false)
    const layout = layoutPart(box)
    expect(layout.outline).toEqual({ shape: 'circle', cx: 8, cy: 8, r: 8 })
    for (const [id, pin] of Object.entries(layout.pins)) {
      expect(Math.hypot(pin.x - 8, pin.y - 8), id).toBeLessThanOrEqual(7.001)
    }
  })
  test('every board pin of a manifest is a pad of the board part', () => {
    for (const board of loadBundledBoards()) {
      const part = parts[board.id]
      if (!part) continue
      for (const pin of board.manifest.pins ?? [])
        expect(part.pins[pin.name], `${board.id} ${pin.name}`).toBeDefined()
    }
  })
  test('the ESP32-P4 board: header pads the board keeps for itself are drawn, said why, and offered to no block', () => {
    const { manifest } = loadBundledBoards().find((b) => b.id === 'waveshare-esp32-p4-wifi6-dev-kit')
    const part = parts['waveshare-esp32-p4-wifi6-dev-kit']
    const kept = ['IO24', 'IO25', 'IO54', 'TXD', 'RXD']
    for (const id of kept) {
      expect(part.pins[id].type, id).toBe('nc')
      expect(part.pins[id].note, id).toBeTruthy()
      expect(
        manifest.pins.map((pin) => pin.name),
        id,
      ).not.toContain(id)
    }
    const count = manifest.pins.length
    expect(manifest.features).toContain(`pins-${count}`)
    expect(manifest.description).toContain(`${count} pins`)
    const gpios = manifest.pins.map((pin) => pin.gpio)
    for (const pin of manifest.buses.onewire.pins) expect(gpios).toContain(pin)
    for (const id of ['IO32', 'IO33', 'IO36', 'IO45']) expect(part.pins[id].note, id).toBeTruthy()
  })
  test('roles, tags and packs that parts name exist, and every part can be drawn', () => {
    const packs = loadBundledPacks().map((p) => p.id)
    for (const part of Object.values(parts)) {
      if (part.pack) expect(packs, part.id).toContain(part.pack)
      for (const pin of Object.values(part.pins)) {
        if (pin.role) expect(Object.keys(rules.signals), `${part.id} ${pin.id}`).toContain(pin.role)
        for (const tag of pin.tags ?? []) expect(Object.keys(rules.tags), `${part.id} ${pin.id}`).toContain(tag)
      }
      expect(Object.keys(layoutPart(part).pins).sort()).toEqual(Object.keys(part.pins).sort())
    }
  })
})

describe('bundled rules', () => {
  test('the electrical set is the default', () => {
    expect(Object.keys(loadBundledRuleSets())).toEqual(['electrical'])
    expect(rules.id).toBe('electrical')
  })
  test('on the MiniTV: 5 V into the sensor is refused, a servo signal on IO21 is allowed with a remark', () => {
    const d = {
      version: 1,
      parts: [
        { id: 'board', part: 'spotpear-c3-minitv-144', name: 'MiniTV', x: 0, y: 0 },
        { id: 'env', part: 'bmp280-aht20', name: 'Sensor', x: 10, y: 0 },
        { id: 'servo', part: 'servo', name: 'Servo', x: 10, y: 10 },
      ],
      wires: [],
    }
    const hot = checkConnection(d, parts, rules, { from: 'board:5V', to: 'env:VCC' })
    expect(hot.allowed).toBe(false)
    expect(hot.verdicts[0].message).toBe('MiniTV 5V puts 5 V on this wire, but Sensor VCC only tolerates 3.6 V.')
    const boot = checkConnection(d, parts, rules, { from: 'servo:SIG', to: 'board:IO21' })
    expect(boot.allowed).toBe(true)
    expect(boot.verdicts[0].code).toBe('CONSOLE-PIN')
    expect(checkConnection(d, parts, rules, { from: 'servo:V+', to: 'board:5V' })).toEqual({
      allowed: true,
      verdicts: [],
    })
  })
})

describe('parts the pin blocks drive', () => {
  // The part on the MiniTV (or another board), fed from `supply`, with `wires` besides power and ground.
  const onBoard = (partId, supply, wires, board = 'spotpear-c3-minitv-144', power = ['VCC', 'GND']) => ({
    version: 1,
    parts: [
      { id: 'board', part: board, name: 'Board', x: 0, y: 0 },
      { id: 'p', part: partId, name: 'Part', x: 30, y: 0 },
    ],
    wires: [...(supply ? [[`board:${supply}`, `p:${power[0]}`]] : []), ['board:GND', `p:${power[1]}`], ...wires].map(
      ([from, to], i) => ({ id: `w${i}`, from, to }),
    ),
  })
  const found = (d) => checkDiagram(d, parts, rules).map((v) => v.code)

  test('a 5 V module on 3.3 V may not work: relay, HC-SR501, MQ heater, LM35, HC-05', () => {
    const cases = [
      ['relay', [['p:IN', 'board:IO6']]],
      ['pir-motion-sensor', [['p:OUT', 'board:IO6']]],
      ['mq-gas-sensor', [['p:AO', 'board:IO1']]],
      ['lm35-tmp36', [['p:VOUT', 'board:IO1']], ['VS', 'GND']],
      [
        'hc-05-bluetooth',
        [
          ['p:TXD', 'board:IO6'],
          ['p:RXD', 'board:IO7'],
        ],
      ],
    ]
    for (const [id, wires, power] of cases) {
      expect(found(onBoard(id, '3V3', wires, undefined, power)), id).toContain('UNDER-VOLTAGE')
      expect(found(onBoard(id, '5V', wires, undefined, power)), id).not.toContain('UNDER-VOLTAGE')
    }
  })

  test("outputs that follow a 5 V supply warn on a 3.3 V pin; the HC-SR501's 3.3 V output does not", () => {
    const pullup = (d) => checkDiagram(d, parts, rules).filter((v) => v.code === 'PULLUP-VOLTAGE')
    expect(pullup(onBoard('mq-gas-sensor', '5V', [['p:AO', 'board:IO1']])).map((v) => v.pins)).toEqual([
      ['p:AO', 'board:IO1'],
    ])
    expect(pullup(onBoard('mq-gas-sensor', '5V', [['p:DO', 'board:IO6']])).map((v) => v.pins)).toEqual([
      ['p:DO', 'board:IO6'],
    ])
    for (const [id, pin] of [
      ['flame-sensor', 'AO'],
      ['sound-sensor', 'DO'],
      ['raindrop-sensor', 'AO'],
      ['tcrt5000', 'DO'],
      ['ttp223-touch', 'IO'],
      ['photoresistor', 'S'],
      ['water-level-sensor', 'S'],
      ['joystick-module', 'VRX'],
    ]) {
      const target = pin === 'DO' || pin === 'IO' ? 'IO6' : 'IO1'
      expect(pullup(onBoard(id, '5V', [[`p:${pin}`, `board:${target}`]])).length, id).toBe(1)
      expect(pullup(onBoard(id, '3V3', [[`p:${pin}`, `board:${target}`]])), id).toEqual([])
    }
    expect(pullup(onBoard('pir-motion-sensor', '5V', [['p:OUT', 'board:IO6']]))).toEqual([])
  })

  test('an analog output needs an ADC pin; the HC-05 needs UART pins, which the micro:bit does not offer', () => {
    const joystick = onBoard('joystick-module', '3V3', [])
    expect(checkConnection(joystick, parts, rules, { from: 'p:VRX', to: 'board:IO1' }).allowed).toBe(true)
    const io6 = checkConnection(joystick, parts, rules, { from: 'p:VRY', to: 'board:IO6' })
    expect(io6.allowed).toBe(false)
    expect(io6.verdicts[0].code).toBe('NO-CAPABILITY')
    const bt = onBoard('hc-05-bluetooth', '3V', [], 'bbc-microbit')
    expect(checkConnection(bt, parts, rules, { from: 'p:TXD', to: 'board:P1' }).verdicts[0].code).toBe(
      'NO-CAPABILITY',
    )
  })

  test('the I2S microphone: its wires go to any pin, L/R must be joined, 5 V is refused', () => {
    const wires = [
      ['p:SD', 'board:IO6'],
      ['p:SCK', 'board:IO5'],
      ['p:WS', 'board:IO4'],
    ]
    const S3 = 'esp32-s3-devkitc-1'
    const powered = (more) => onBoard('inmp441', '3V3', [...wires, ...more], S3, ['VDD', 'GND'])
    expect(found(powered([['p:LR', 'board:GND']]))).toEqual([])
    expect(found(powered([]))).toEqual(['MUST-CONNECT'])
    const onFive = checkConnection(onBoard('inmp441', '3V3', [], S3, ['GND', 'GND']), parts, rules, {
      from: 'p:VDD',
      to: 'board:5V',
    })
    expect(onFive.allowed).toBe(false)
  })

  test('the I2S speaker: three wires and power are enough, from 5 V too; its clock on a pin that only reads is refused', () => {
    const wires = (bclk) => [
      ['p:DIN', 'board:IO18'],
      ['p:BCLK', `board:${bclk}`],
      ['p:LRC', 'board:IO5'],
    ]
    const powered = (pad, bclk = 'IO4', board = 'esp32-s3-devkitc-1') =>
      found(onBoard('max98357a', pad, wires(bclk), board, ['VIN', 'GND']))
    expect(powered('3V3')).toEqual([])
    expect(powered('5V')).toEqual([])
    expect(powered('3V3', 'IO34', 'esp32-wroom-32e')).not.toEqual([])
  })

  test('the Bluetooth adapter: six wires and no supply, on every board its pack is for', () => {
    const { pack, blocks } = getBundledPack('bluetooth-sound')
    const [{ part, pins }] = blocks.parts
    const free = (board) => {
      const { manifest } = getBundledBoard(board)
      return manifest.pins.filter((pin) => pin.capabilities.includes('uart')).map((pin) => pin.name)
    }
    const wired = (board) => {
      const names = free(board)
      const wires = Object.values(pins).map((pin, i) => [`p:${pin}`, `board:${names[i]}`])
      return onBoard(part, null, wires, board, ['', 'GND'])
    }
    expect(parts[part].pack).toBe(pack.id)
    for (const board of pack.boards) {
      const diagram = wired(board)
      expect([board, found(diagram).filter((code) => code !== 'BOOT-PIN')]).toEqual([board, []])
      // its setup block opens the UART: a second "enable UART" would close it
      expect(codeWiring(diagram, parts, rules).buses).toEqual([])
    }
  })

  test('the ultrasonic sensor: from 3.3 V it is wired straight, and fed 5 V its ECHO warns', () => {
    const wires = [
      ['p:TRIG', 'board:IO1'],
      ['p:ECHO', 'board:IO4'],
    ]
    const S3 = 'esp32-s3-devkitc-1'
    // READ-NOTES: how to tell it from the 5 V one
    expect(found(onBoard('hc-sr04', '3V3', wires, S3))).toEqual(['READ-NOTES'])
    expect(found(onBoard('hc-sr04', '5V', wires, S3))).toEqual(['PULLUP-VOLTAGE', 'READ-NOTES'])
  })

  test('the classic 5 V ultrasonic sensor: ECHO on a pin is refused; a divider or a level shifter is right', () => {
    const S3 = 'esp32-s3-devkitc-1'
    const trig = ['p:TRIG', 'board:IO1']
    const straight = checkConnection(onBoard('hc-sr04-5v', '5V', [trig], S3), parts, rules, {
      from: 'p:ECHO',
      to: 'board:IO4',
    })
    expect(straight.allowed).toBe(false)
    expect(straight.verdicts[0].message).toBe('Part ECHO puts 5 V on this wire, but Board IO4 only tolerates 3.6 V.')
    const between = (more, wires) => {
      const d = onBoard('hc-sr04-5v', '5V', [trig, ...wires], S3)
      return found({
        ...d,
        parts: [...d.parts, ...more.map(([id, part], i) => ({ id, part, name: id, x: 60, y: i * 9 }))],
      })
    }
    const divider = [
      ['r1', 'resistor'],
      ['r2', 'resistor'],
    ]
    expect(
      between(divider, [
        ['p:ECHO', 'r1:A'],
        ['r1:B', 'board:IO4'],
        ['r2:A', 'board:IO4'],
        ['r2:B', 'board:GND'],
      ]),
    ).toEqual(['READ-NOTES'])
    expect(
      between(
        [['ls', 'level-shifter']],
        [
          ['p:ECHO', 'ls:HV1'],
          ['ls:LV1', 'board:IO4'],
          ['ls:LV', 'board:3V3'],
          ['ls:HV', 'board:5V'],
          ['ls:GND', 'board:GND'],
        ],
      ).filter((code) => code !== 'DRIVER-ON-SHARED-LINE'),
    ).toEqual(['READ-NOTES'])
    expect(found(onBoard('hc-sr04-5v', '3V3', [trig], S3))).toContain('UNDER-VOLTAGE')
  })

  test('the colour sensor works with I2C and power alone, and clashes with a VL53L0X or a distance grid on the same bus', () => {
    const S3 = 'esp32-s3-devkitc-1'
    const wires = [
      ['p:SDA', 'board:IO8'],
      ['p:SCL', 'board:IO9'],
    ]
    const alone = onBoard('tcs34725', '3V3', wires, S3, ['VIN', 'GND'])
    expect(found(alone)).toEqual([])
    const both = (laser) => ({
      ...alone,
      parts: [...alone.parts, { id: 'laser', part: laser, name: 'Laser', x: 60, y: 0 }],
      wires: [
        ...alone.wires,
        ...[
          ['board:3V3', 'laser:VIN'],
          ['board:GND', 'laser:GND'],
          ['board:IO8', 'laser:SDA'],
          ['board:IO9', 'laser:SCL'],
        ].map(([from, to], i) => ({ id: `x${i}`, from, to })),
      ],
    })
    for (const laser of ['vl53l0x', 'vl53l5cx']) expect(found(both(laser)), laser).toContain('I2C-ADDRESS-CLASH')
  })

  test('a module with two outputs works with either one wired; the relay works with its contacts open', () => {
    expect(found(onBoard('flame-sensor', '3V3', [['p:DO', 'board:IO6']]))).toEqual([])
    expect(found(onBoard('sound-sensor', '3V3', [['p:AO', 'board:IO1']]))).toEqual([])
    expect(found(onBoard('relay', '5V', [['p:IN', 'board:IO6']]))).toEqual([])
    expect(
      found(
        onBoard('hc-05-bluetooth', '5V', [
          ['p:TXD', 'board:IO6'],
          ['p:RXD', 'board:IO7'],
        ]),
      ),
    ).toEqual([])
    expect(found(onBoard('joystick-module', '3V3', [['p:VRX', 'board:IO1']]))).toContain('MUST-CONNECT')
  })

  test('in the Code tab each signal pin is offered by name, and the HC-05 is a UART', () => {
    const code = (d) => codeWiring(d, parts, rules)
    const named = (d) => code(d).pins.map((p) => [p.name, p.role, p.boardPin])
    expect(named(onBoard('pir-motion-sensor', '5V', [['p:OUT', 'board:IO6']]))).toEqual([
      ['Part', 'digital.out', '2'],
    ])
    expect(named(onBoard('mq-gas-sensor', '5V', [['p:AO', 'board:IO1']]))).toEqual([
      ['Part D0', 'digital.out', null],
      ['Part A0', 'analog.out', '1'],
    ])
    const tilt = {
      version: 1,
      parts: [
        { id: 'board', part: 'spotpear-c3-minitv-144', name: 'Board', x: 0, y: 0 },
        { id: 't', part: 'tilt-switch', name: 'Tilt', x: 30, y: 0 },
      ],
      wires: [
        { id: 'a', from: 't:S', to: 'board:IO7' },
        { id: 'b', from: 't:G', to: 'board:GND' },
      ],
    }
    expect(named(tilt)).toEqual([['Tilt', 'digital.out', '5']])
    const bt = code(
      onBoard('hc-05-bluetooth', '5V', [
        ['p:TXD', 'board:IO6'],
        ['p:RXD', 'board:IO7'],
      ]),
    )
    expect(bt.buses).toEqual([{ protocol: 'uart', pins: { rx: '2', tx: '5' }, names: ['Part'], instances: ['p'] }])
    expect(bt.pins.map((p) => p.name)).toEqual(['Part EN', 'Part STATE'])
  })
})

describe('generic components', () => {
  // Parts placed beside the MiniTV (id, part id, settings), wired as given.
  const circuit = (placed, wires) => ({
    version: 1,
    parts: [
      { id: 'board', part: 'spotpear-c3-minitv-144', name: 'Board', x: 0, y: 0 },
      ...placed.map(([id, part, config], i) => ({
        id,
        part,
        name: id,
        x: 30,
        y: i * 10,
        ...(config ? { config } : {}),
      })),
    ],
    wires: wires.map(([from, to], i) => ({ id: `w${i}`, from, to })),
  })
  const found = (d) => checkDiagram(d, parts, rules).map((v) => v.code)

  test('a diode the wrong way round is a warning; a Zener, which is used reversed, says nothing', () => {
    const reversed = () => [
      ['board:3V3', 'd:K'],
      ['d:A', 'r:A'],
      ['r:B', 'board:GND'],
    ]
    expect(
      found(
        circuit(
          [
            ['d', 'diode'],
            ['r', 'resistor'],
          ],
          reversed(),
        ),
      ),
    ).toContain('REVERSED-POLARITY')
    expect(
      found(
        circuit(
          [
            ['d', 'zener-diode'],
            ['r', 'resistor'],
          ],
          reversed(),
        ),
      ),
    ).toEqual([])
  })

  test("the optocoupler's LED needs a resistor in its line", () => {
    const direct = circuit(
      [['u', 'pc817-optocoupler']],
      [
        ['board:IO6', 'u:A'],
        ['u:K', 'board:GND'],
      ],
    )
    expect(found(direct)).toContain('NO-SERIES-RESISTOR')
    const fine = circuit(
      [
        ['u', 'pc817-optocoupler'],
        ['r', 'resistor'],
      ],
      [
        ['board:IO6', 'r:A'],
        ['r:B', 'u:A'],
        ['u:K', 'board:GND'],
      ],
    )
    expect(found(fine)).toEqual([])
  })

  test('the TO-92 transistors put their legs in the order their name says', () => {
    const order = (id) =>
      Object.entries(layoutPart(parts[id]).pins)
        .sort((a, b) => a[1].x - b[1].x)
        .map(([pin]) => pin)
        .join('')
    expect(order('npn-transistor-ebc')).toBe('EBC')
    expect(order('pnp-transistor-ebc')).toBe('EBC')
    expect(order('npn-transistor-cbe')).toBe('CBE')
    expect(order('pnp-transistor-cbe')).toBe('CBE')
    expect(order('n-mosfet')).toBe('GDS')
    expect(order('rgbled')).toBe('RCOMGB')
  })

  test('the A3144 needs 4.5 V; its open-collector output on a pin with its pull-up is fine', () => {
    const hall = (supply) =>
      circuit(
        [['h', 'hall-sensor-a3144']],
        [
          [`board:${supply}`, 'h:VCC'],
          ['h:GND', 'board:GND'],
          ['h:OUT', 'board:IO6'],
        ],
      )
    expect(found(hall('3V3'))).toEqual(['UNDER-VOLTAGE'])
    expect(found(hall('5V'))).toEqual([])
  })

  test('a resistive sensor reads on an analog pin; the switches read on any pin', () => {
    const fsr = circuit([['f', 'force-sensing-resistor']], [])
    expect(checkConnection(fsr, parts, rules, { from: 'f:A', to: 'board:IO1' }).allowed).toBe(true)
    expect(checkConnection(fsr, parts, rules, { from: 'f:A', to: 'board:IO6' }).verdicts[0].code).toBe(
      'NO-CAPABILITY',
    )
    for (const [id, pin] of [
      ['slide-switch', 'COM'],
      ['toggle-switch', 'COM'],
      ['reed-switch', 'S'],
    ]) {
      const d = circuit([['s', id]], [])
      expect(checkConnection(d, parts, rules, { from: `s:${pin}`, to: 'board:IO6' }), id).toEqual({
        allowed: true,
        verdicts: [],
      })
    }
  })
})

describe('power and motors', () => {
  const circuit = (placed, wires) => ({
    version: 1,
    parts: [
      { id: 'board', part: 'spotpear-c3-minitv-144', name: 'Board', x: 0, y: 0 },
      ...placed.map(([id, part]) => ({ id, part, name: id, x: 30, y: 0 })),
    ],
    wires: wires.map(([from, to], i) => ({ id: `w${i}`, from, to })),
  })
  const found = (d) => checkDiagram(d, parts, rules).map((v) => v.code)
  const wire = (d, from, to) => checkConnection(d, parts, rules, { from, to })

  test('a battery above 3.6 V is refused on a 3.3 V part; two supplies are never joined', () => {
    for (const id of ['battery-4aa', 'battery-9v', 'battery-lipo-1s']) {
      const d = circuit(
        [
          ['bat', id],
          ['env', 'bmp280-aht20'],
        ],
        [],
      )
      expect(wire(d, 'bat:V+', 'env:VCC').verdicts[0].code, id).toBe('OVER-VOLTAGE')
    }
    const two = circuit(
      [
        ['bat', 'battery-2aa'],
        ['env', 'bmp280-aht20'],
      ],
      [],
    )
    expect(wire(two, 'bat:V+', 'env:VCC')).toEqual({ allowed: true, verdicts: [] })
    expect(wire(two, 'bat:V+', 'board:3V3').verdicts[0].code).toBe('SUPPLY-CLASH')
  })

  test('a coin cell cannot carry a relay coil', () => {
    const d = circuit(
      [
        ['cell', 'battery-cr2032'],
        ['relay', 'relay'],
      ],
      [
        ['cell:V+', 'relay:VCC'],
        ['cell:GND', 'relay:GND'],
        ['relay:GND', 'board:GND'],
        ['relay:IN', 'board:IO6'],
      ],
    )
    expect(found(d)).toContain('RAIL-CURRENT')
  })

  test('the 7805 needs 7 V in and gives 5 V; the AMS1117 gives 3.3 V from 5 V', () => {
    const reg = (battery) =>
      circuit(
        [
          ['bat', battery],
          ['reg', 'regulator-7805'],
          ['relay', 'relay'],
        ],
        [
          ['bat:V+', 'reg:IN'],
          ['bat:GND', 'reg:GND'],
          ['reg:GND', 'board:GND'],
          ['reg:OUT', 'relay:VCC'],
          ['relay:GND', 'board:GND'],
          ['relay:IN', 'board:IO6'],
        ],
      )
    expect(found(reg('battery-9v'))).toEqual([])
    expect(found(reg('battery-4aa'))).toEqual(['UNDER-VOLTAGE'])
    const ams = circuit(
      [
        ['reg', 'regulator-ams1117-3v3'],
        ['env', 'bmp280-aht20'],
      ],
      [
        ['board:5V', 'reg:IN'],
        ['reg:GND', 'board:GND'],
        ['reg:OUT', 'env:VCC'],
        ['env:GND', 'board:GND'],
        ['env:SDA', 'board:IO6'],
        ['env:SCL', 'board:IO7'],
      ],
    )
    expect(found(ams)).toEqual([])
    expect(wire(circuit([['reg', 'regulator-7805']], []), 'reg:OUT', 'board:IO6').verdicts[0].code).toBe(
      'OVER-VOLTAGE',
    )
  })

  test("the L298N's 5 V output is not joined to the board's 5 V; its outputs follow the motor supply", () => {
    const d = circuit([['drv', 'l298n']], [])
    expect(wire(d, 'drv:5V', 'board:5V').verdicts[0].code).toBe('SUPPLY-CLASH')
    const fed = circuit(
      [
        ['bat', 'battery-9v'],
        ['drv', 'l298n'],
      ],
      [
        ['bat:V+', 'drv:VS'],
        ['bat:GND', 'drv:GND'],
        ['drv:GND', 'board:GND'],
        ['drv:IN1', 'board:IO6'],
        ['drv:OUT1', 'board:IO7'],
      ],
    )
    expect(found(fed)).toEqual(['PULLUP-VOLTAGE'])
  })

  test('motor drivers: the logic supply of the L293D needs 4.5 V, the TB6612 must be taken out of standby', () => {
    const l293 = (supply) =>
      circuit(
        [
          ['bat', 'battery-4aa'],
          ['drv', 'l293d'],
        ],
        [
          [`board:${supply}`, 'drv:VCC1'],
          ['bat:V+', 'drv:VCC2'],
          ['bat:GND', 'drv:GND1'],
          ['drv:GND4', 'board:GND'],
          ['drv:1A', 'board:IO6'],
        ],
      )
    expect(found(l293('5V'))).toEqual([])
    expect(found(l293('3V3'))).toEqual(['UNDER-VOLTAGE'])
    const tb = circuit(
      [
        ['bat', 'battery-4aa'],
        ['drv', 'tb6612'],
      ],
      [
        ['board:3V3', 'drv:VCC'],
        ['bat:V+', 'drv:VM'],
        ['bat:GND', 'drv:GND3'],
        ['drv:GND', 'board:GND'],
        ['drv:PWMA', 'board:IO6'],
      ],
    )
    expect(found(tb)).toEqual(['MUST-CONNECT'])
  })
})

describe('displays and modules', () => {
  const circuit = (placed, wires, board = 'spotpear-c3-minitv-144') => ({
    version: 1,
    parts: [
      { id: 'board', part: board, name: 'Board', x: 0, y: 0 },
      ...placed.map(([id, part]) => ({ id, part, name: id, x: 30, y: 0 })),
    ],
    wires: wires.map(([from, to], i) => ({ id: `w${i}`, from, to })),
  })
  const found = (d) => checkDiagram(d, parts, rules).map((v) => v.code)
  const wire = (d, from, to) => checkConnection(d, parts, rules, { from, to })
  // A part with its supply and ground on the board, and its I2C pins on IO6 and IO7.
  const onI2c = (id, part, supply) => [
    [`board:${supply}`, `${id}:VCC`],
    [`${id}:GND`, 'board:GND'],
    [`${id}:SDA`, 'board:IO6'],
    [`${id}:SCL`, 'board:IO7'],
  ]

  test('the DS3231 and the DS1307 both answer at 0x68', () => {
    const one = circuit([['rtc', 'ds3231']], onI2c('rtc', 'ds3231', '3V3'))
    expect(found(one)).toEqual([])
    const two = circuit(
      [
        ['rtc', 'ds3231'],
        ['old', 'ds1307'],
      ],
      [...onI2c('rtc', 'ds3231', '3V3'), ...onI2c('old', 'ds1307', '5V')],
    )
    expect(found(two)).toContain('I2C-ADDRESS-CLASH')
  })

  test('the e-Paper Driver HAT: every signal is wired, PWR may go to the supply, and 5 V is found out', () => {
    // [the HAT's part, its extra wire, the supply]
    const hat = (part, supply, extra = []) =>
      circuit(
        [['hat', part]],
        [
          [`board:${supply}`, 'hat:VCC'],
          ['hat:GND', 'board:GND'],
          ['hat:DIN', 'board:IO2'],
          ['hat:CLK', 'board:IO3'],
          ['hat:CS', 'board:IO4'],
          ['hat:DC', 'board:IO5'],
          ['hat:RST', 'board:IO20'],
          ['hat:BUSY', 'board:IO21'],
          ...extra,
        ],
        'waveshare-esp32-p4-wifi6-dev-kit',
      )
    const errors = (d) => found(d).filter((code) => code !== 'READ-NOTES')
    const now = 'waveshare-epaper-driver-hat'
    expect(errors(hat(now, '3V3', [['hat:PWR', 'board:3V3']]))).toEqual([])
    expect(errors(hat(now, '3V3'))).toEqual(['MUST-CONNECT'])
    expect(errors(hat(now, '5V', [['hat:PWR', 'board:3V3']]))).toEqual(['PULLUP-VOLTAGE'])
    expect(errors(hat(`${now}-rev2-2`, '3V3'))).toEqual([])
    expect(errors(hat(`${now}-rev2-2`, '5V'))).toEqual(['PULLUP-VOLTAGE'])
    expect(found(hat(now, '3V3', [['hat:PWR', 'board:3V3']]))).toEqual(['READ-NOTES'])
    // Not a word before the first wire but that it has none.
    expect(found(circuit([['hat', now]], []))).toEqual(['NOT-WIRED'])
  })

  test("the e-Paper Driver HAT's notes follow the panel chosen, and every panel has its switch position", () => {
    const hat = parts['waveshare-epaper-driver-hat']
    const old = parts['waveshare-epaper-driver-hat-rev2-2']
    const ids = (part, panel) => partCautions(part, panel ? { panel } : undefined).map((caution) => caution.id)
    const common = ['ribbon', 'fits', 'wires', 'sleep']
    expect(ids(hat)).toEqual(['supply', 'socket', 'power-pin', 'interface', 'choose-panel', ...common])
    expect(ids(old)).toEqual(['supply', 'socket', 'reset-pin', 'interface', 'choose-panel', ...common])
    const switches = (panel) => ids(hat, panel).filter((id) => id.startsWith('switch') || id === 'choose-panel')
    expect(switches('7.5" V2')).toEqual(['switch-b'])
    expect(switches('2.13" V4')).toEqual(['switch-a'])
    // Waveshare's wiki and its older manual disagree about this one.
    expect(switches('4.2" V2')).toEqual(['switch-a', 'switch-doubt'])
    for (const panel of hat.params.panel.options.slice(1)) {
      expect(switches(panel).filter((id) => id === 'switch-a' || id === 'switch-b')).toHaveLength(1)
      // The version has to be right for the driver too: a panel sold in several says where it is written.
      expect(ids(hat, panel).includes('version')).toBe(/ V\d$/.test(panel))
    }
    expect(old.params).toEqual(hat.params)
  })

  test('5 V boards pull their lines up to 5 V: HT16K33, DS1307, TM1637; the TM1637 on 3.3 V does not', () => {
    const ht = circuit([['led', 'ht16k33']], onI2c('led', 'ht16k33', '5V'))
    expect(found(ht)).toEqual(['PULLUP-VOLTAGE', 'PULLUP-VOLTAGE'])
    expect(found(circuit([['led', 'ht16k33']], onI2c('led', 'ht16k33', '3V3')))).toContain('UNDER-VOLTAGE')
    expect(found(circuit([['rtc', 'ds1307']], onI2c('rtc', 'ds1307', '5V')))).toContain('PULLUP-VOLTAGE')
    const tm = (supply) =>
      circuit(
        [['tm', 'tm1637']],
        [
          [`board:${supply}`, 'tm:VCC'],
          ['tm:GND', 'board:GND'],
          ['tm:CLK', 'board:IO6'],
          ['tm:DIO', 'board:IO7'],
        ],
      )
    expect(found(tm('5V'))).toEqual(['PULLUP-VOLTAGE', 'PULLUP-VOLTAGE'])
    expect(found(tm('3V3'))).toEqual([])
  })

  test('SPI parts need SPI pins on the micro:bit; chained MAX7219 boards share their CS wire', () => {
    const mx = circuit([['mx', 'max7219']], [], 'bbc-microbit')
    expect(wire(mx, 'mx:DIN', 'board:P15').allowed).toBe(true)
    expect(wire(mx, 'mx:DIN', 'board:P0').verdicts[0].code).toBe('NO-CAPABILITY')
    expect(wire(mx, 'mx:CS', 'board:P0').allowed).toBe(true)
    const chain = circuit(
      [
        ['a', 'max7219'],
        ['b', 'max7219'],
      ],
      [
        ['board:5V', 'a:VCC'],
        ['a:GND', 'board:GND'],
        ['a:DIN', 'board:IO6'],
        ['a:CLK', 'board:IO7'],
        ['a:CS', 'board:IO1'],
        ['a:VCC2', 'b:VCC'],
        ['a:GND2', 'b:GND'],
        ['a:DOUT', 'b:DIN'],
        ['a:CS2', 'b:CS'],
        ['a:CLK2', 'b:CLK'],
      ],
    )
    expect(found(chain)).toEqual([])
  })

  test("the microSD board's MISO comes back at 3.3 V though it is fed 5 V", () => {
    const sd = circuit(
      [['sd', 'sdcard']],
      [
        ['board:5V', 'sd:VCC'],
        ['sd:GND', 'board:GND'],
        ['sd:MOSI', 'board:IO6'],
        ['sd:SCK', 'board:IO7'],
        ['sd:MISO', 'board:IO1'],
        ['sd:CS', 'board:IO20'],
      ],
    )
    // IO20 carries the C3's boot messages, the only verdict here.
    expect(found(sd)).toEqual(['CONSOLE-PIN'])
  })

  test('the IR LED needs a series resistor; analog outputs that follow 5 V warn, the capacitive sensor does not', () => {
    const ir = circuit(
      [['ir', 'ir-transmitter']],
      [
        ['ir:S', 'board:IO6'],
        ['ir:GND', 'board:GND'],
      ],
    )
    expect(found(ir)).toContain('NO-SERIES-RESISTOR')
    const analog = (id, pin) =>
      circuit(
        [['s', id]],
        [
          ['board:5V', 's:VCC'],
          ['s:GND', 'board:GND'],
          [`s:${pin}`, 'board:IO1'],
        ],
      )
    expect(found(analog('acs712', 'OUT'))).toEqual(['PULLUP-VOLTAGE'])
    expect(found(analog('soil-moisture-sensor', 'AO'))).toEqual(['PULLUP-VOLTAGE'])
    expect(found(analog('capacitive-soil-moisture-sensor', 'AOUT'))).toEqual([])
  })

  test('the TCA9548A needs only its upstream bus; the level shifter joins 3.3 V pins to a 5 V part', () => {
    const mux = circuit(
      [['mux', 'tca9548a']],
      [['board:3V3', 'mux:VIN'], ...onI2c('mux', 'tca9548a', '3V3').slice(1)],
    )
    expect(found(mux)).toEqual([])
    const ls = circuit(
      [['ls', 'level-shifter']],
      [
        ['board:3V3', 'ls:LV'],
        ['board:5V', 'ls:HV'],
        ['ls:GND', 'board:GND'],
        ['ls:LV1', 'board:IO6'],
      ],
    )
    expect(found(ls)).toEqual([])
  })

  test('the 7-segment digit has its two COM pins joined, and its pins in datasheet order', () => {
    expect(parts['seven-segment-digit'].internal).toEqual([['COM1', 'COM2']])
    const digit = parts['seven-segment-digit']
    const pins = layoutPart(digit).pins
    const side = (name) =>
      Object.keys(pins)
        .filter((id) => pins[id].side === name)
        .sort((a, b) => pins[a].x - pins[b].x)
        .map((id) => digit.pins[id].label ?? id)
    expect(side('bottom')).toEqual(['E', 'D', 'COM', 'C', 'DP'])
    expect(side('top')).toEqual(['G', 'F', 'COM', 'A', 'B'])
  })
})

describe('logic chips', () => {
  const circuit = (placed, wires) => ({
    version: 1,
    parts: [
      { id: 'board', part: 'spotpear-c3-minitv-144', name: 'Board', x: 0, y: 0 },
      ...placed.map(([id, part]) => ({ id, part, name: id, x: 30, y: 0 })),
    ],
    wires: wires.map(([from, to], i) => ({ id: `w${i}`, from, to })),
  })
  const found = (d) => checkDiagram(d, parts, rules).map((v) => v.code)
  const wire = (d, from, to) => checkConnection(d, parts, rules, { from, to })
  // A 74HC595 on three pins with its control pins tied, fed from `supply`.
  const shift = (supply, extra = []) => [
    [`board:${supply}`, 'sr:VCC'],
    ['sr:GND', 'board:GND'],
    ['sr:SER', 'board:IO6'],
    ['sr:SRCLK', 'board:IO7'],
    ['sr:RCLK', 'board:IO1'],
    ['sr:OE', 'board:GND'],
    ['sr:SRCLR', `board:${supply}`],
    ...extra,
  ]

  test('the 74HC595 wants its control pins tied; its outputs follow its supply', () => {
    expect(found(circuit([['sr', '74hc595']], shift('3V3')))).toEqual([])
    const loose = circuit([['sr', '74hc595']], shift('3V3').slice(0, 5))
    expect(found(loose)).toEqual(['MUST-CONNECT', 'MUST-CONNECT'])
    const fed5 = circuit([['sr', '74hc595']], shift('5V', [['sr:QA', 'board:IO20']]))
    expect(found(fed5)).toContain('PULLUP-VOLTAGE')
  })

  test('chips chain to chips: QH′ to the next SER; two outputs on one wire are refused', () => {
    const two = circuit(
      [
        ['sr', '74hc595'],
        ['next', '74hc595'],
      ],
      shift('3V3'),
    )
    expect(wire(two, 'sr:QHS', 'next:SER').allowed).toBe(true)
    expect(wire(two, 'sr:QA', 'next:QA').verdicts[0].code).toBe('TWO-DRIVERS')
    const gates = circuit([['g', 'quad-gate']], [])
    expect(wire(gates, 'g:1Y', 'g:2A').allowed).toBe(true)
    expect(wire(gates, 'g:1Y', 'board:GND').verdicts[0].code).toBe('OUTPUT-TO-GROUND')
  })

  test('the 74AHCT125 needs 5 V and takes a 3.3 V pin; the 4051 needs VEE on ground', () => {
    const buffer = (supply) =>
      circuit(
        [['buf', '74ahct125']],
        [
          [`board:${supply}`, 'buf:VCC'],
          ['buf:GND', 'board:GND'],
          ['buf:1A', 'board:IO6'],
          ['buf:1OE', 'board:GND'],
        ],
      )
    expect(found(buffer('5V'))).toEqual([])
    expect(found(buffer('3V3'))).toEqual(['UNDER-VOLTAGE'])
    const mux = (vee) =>
      circuit(
        [['mux', '74hc4051']],
        [
          ['board:3V3', 'mux:VCC'],
          ['mux:GND', 'board:GND'],
          ['mux:E', 'board:GND'],
          ['mux:S0', 'board:IO6'],
          ['mux:COM', 'board:IO1'],
          ...(vee ? [['mux:VEE', 'board:GND']] : []),
        ],
      )
    expect(found(mux(true))).toEqual([])
    expect(found(mux(false))).toEqual(['NO-GROUND'])
  })

  test('DIP pins run down the left from pin 1 and back up the right', () => {
    const order = (id) => {
      const pins = layoutPart(parts[id]).pins
      const side = (name, dir) =>
        Object.keys(pins)
          .filter((p) => pins[p].side === name)
          .sort((a, b) => dir * (pins[a].y - pins[b].y))
      return [...side('left', 1), ...side('right', -1)]
    }
    expect(order('74hc595')).toEqual('QB QC QD QE QF QG QH GND QHS SRCLR SRCLK RCLK OE SER QA VCC'.split(' '))
    expect(order('74hc02')).toEqual('1Y 1A 1B 2Y 2A 2B GND 3A 3B 3Y 4A 4B 4Y VCC'.split(' '))
    expect(order('quad-gate')).toEqual('1A 1B 1Y 2A 2B 2Y GND 3Y 3A 3B 4Y 4A 4B VCC'.split(' '))
    expect(order('cd4017')).toEqual('Q5 Q1 Q0 Q2 Q6 Q7 Q3 VSS Q8 Q4 Q9 CO CLKINH CLK RST VDD'.split(' '))
  })
})

describe('the 555 and the LM358', () => {
  const circuit = (part, wires) => ({
    version: 1,
    parts: [
      { id: 'board', part: 'spotpear-c3-minitv-144', name: 'Board', x: 0, y: 0 },
      { id: 'u', part, name: 'U1', x: 30, y: 0 },
    ],
    wires: wires.map(([from, to], i) => ({ id: `w${i}`, from, to })),
  })
  const found = (d) => checkDiagram(d, parts, rules).map((v) => v.code)

  test('the NE555 needs 4.5 V and its RESET tied; the LM358 output follows its supply', () => {
    const timer = (supply, reset = true) =>
      circuit('ne555', [
        [`board:${supply}`, 'u:VCC'],
        ['u:GND', 'board:GND'],
        ...(reset ? [['u:RESET', 'u:VCC']] : []),
      ])
    expect(found(timer('5V'))).toEqual([])
    expect(found(timer('3V3'))).toEqual(['UNDER-VOLTAGE'])
    expect(found(timer('5V', false))).toEqual(['MUST-CONNECT'])
    const amp = (supply) =>
      circuit('lm358', [
        [`board:${supply}`, 'u:VP'],
        ['u:VM', 'board:GND'],
        ['u:OUT1', 'board:IO1'],
      ])
    expect(found(amp('3V3'))).toEqual([])
    expect(found(amp('5V'))).toEqual(['PULLUP-VOLTAGE'])
  })
})

describe('the ribbon cables of the ESP32-P4 board', () => {
  const circuit = (wires) => ({
    version: 1,
    parts: [
      { id: 'board', part: 'waveshare-esp32-p4-wifi6-dev-kit', name: 'Board', x: 0, y: 0 },
      { id: 'lcd', part: 'waveshare-7-dsi-touch-a', name: 'Display', x: 30, y: 0 },
      { id: 'lcd2', part: 'waveshare-10-1-dsi-touch-a', name: 'Display 2', x: 60, y: 0 },
      { id: 'cam', part: 'raspberry-pi-camera', name: 'Camera', x: 90, y: 0 },
      { id: 'bread', part: 'breadboard', name: 'Breadboard', x: 0, y: 60 },
    ],
    wires: wires.map(([from, to], i) => ({ id: `w${i}`, from, to })),
  })
  const connect = (from, to, wires = []) => checkConnection(circuit(wires), parts, rules, { from, to })

  test('each cable goes into its own socket', () => {
    expect(connect('lcd:RIBBON', 'board:DISPLAY')).toEqual({ allowed: true, verdicts: [] })
    expect(connect('board:CAMERA', 'cam:RIBBON')).toEqual({ allowed: true, verdicts: [] })
  })

  test.each([
    ['cam:RIBBON', 'board:DISPLAY'],
    ['lcd:RIBBON', 'board:CAMERA'],
    ['lcd:RIBBON', 'board:IO7'],
    ['lcd:RIBBON', 'board:3V3'],
    ['lcd:RIBBON', 'board:GND'],
    ['lcd:RIBBON', 'cam:RIBBON'],
    ['lcd:RIBBON', 'bread:a1'],
    ['board:CAMERA', 'board:IO8'],
  ])('%s does not fit on %s', (from, to) => {
    const { allowed, verdicts } = connect(from, to)
    expect(allowed).toBe(false)
    expect(verdicts[0]).toMatchObject({ code: 'WRONG-CONNECTOR', level: 'refuse' })
    expect(verdicts[0].message).toContain('goes into the socket DISPLAY')
  })

  test('the sentence names the cable first', () => {
    expect(connect('board:DISPLAY', 'cam:RIBBON').verdicts[0].message).toMatch(
      /^Camera RIBBON does not fit on Board DISPLAY\./,
    )
  })

  test('a cable lands on its socket, and is no pin for the pin blocks', () => {
    const diagram = circuit([['cam:RIBBON', 'board:CAMERA']])
    const cables = resolveBindings(diagram, parts).pins.map(({ instance, boardPin }) => [instance, boardPin?.pin])
    expect(cables).toEqual([
      ['lcd', undefined],
      ['lcd2', undefined],
      ['cam', 'CAMERA'],
    ])
    expect(codeWiring(diagram, parts, rules).pins).toEqual([])
  })

  test('a socket takes one cable', () => {
    expect(connect('lcd2:RIBBON', 'board:DISPLAY', [['lcd:RIBBON', 'board:DISPLAY']]).allowed).toBe(false)
  })

  test('a display without its two power wires, and one wired completely', () => {
    const found = (wires) =>
      checkDiagram(circuit(wires), parts, rules)
        .filter((v) => v.parts.includes('lcd') && v.level !== 'info')
        .map((v) => v.code)
    const cable = ['lcd:RIBBON', 'board:DISPLAY']
    expect(found([cable]).sort()).toEqual(['NO-GROUND', 'UNPOWERED-PART'])
    expect(found([cable, ['lcd:5V', 'board:5V'], ['lcd:GND', 'board:GND']])).toEqual([])
    expect(found([cable, ['lcd:5V', 'board:3V3'], ['lcd:GND', 'board:GND']])).toEqual(['UNDER-VOLTAGE'])
  })
})
