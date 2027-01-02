/**
 * The bundled packs: every `packs/<id>` folder shows up, validated, with its blocks, icon and driver.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import {
  bundledPartsFor,
  compatModules,
  compatTarget,
  getBundledBoard,
  getBundledPack,
  loadBundledPacks,
  resolveMenuItems,
  sharedModules,
  toDeviceInfo,
  validateBlocks,
  wiringMenuDefault,
} from '../src/index.ts'
import { HERE } from './helpers.js'

const PACKS_DIR = path.resolve(HERE, '../packs')

describe('loadBundledPacks', () => {
  test('every packs/* folder is in the index, sorted by id', () => {
    const folders = fs
      .readdirSync(PACKS_DIR)
      .filter((name) => fs.existsSync(path.join(PACKS_DIR, name, 'pack.json')))
      .sort()
    expect(folders).toContain('c3-header-neopixel')
    expect(loadBundledPacks().map((p) => p.id)).toEqual(folders)
  })

  test('the Audio streams pack brings its native modules, a file for each processor', () => {
    const { pack, modules } = getBundledPack('audio-streams')
    expect(modules.map(({ module }) => module)).toEqual(['makerblocks_dsp', 'makerblocks_mp3'])
    pack.modules.forEach(({ files }, i) => {
      for (const [mcu, file] of Object.entries(files)) {
        const bytes = Buffer.from(modules[i].files[mcu], 'base64')
        expect(bytes.equals(fs.readFileSync(path.join(PACKS_DIR, 'audio-streams', file)))).toBe(true)
        expect(String.fromCharCode(bytes[0])).toBe('M')
      }
    })
    // One of each for the processor of every board the pack is for; only the ESP32-C6 has no MP3.
    for (const id of pack.boards) {
      const { mcu } = getBundledBoard(id).manifest
      expect([id, 'makerblocks_dsp', Boolean(modules[0].files[mcu])]).toEqual([id, 'makerblocks_dsp', true])
      expect([id, 'makerblocks_mp3', Boolean(modules[1].files[mcu])]).toEqual([
        id,
        'makerblocks_mp3',
        mcu !== 'ESP32-C6',
      ])
    }
    expect(getBundledPack('c3-header-neopixel').modules).toEqual([])
  })

  test('the NeoPixel pack carries its pack.json, blocks, icon and driver', () => {
    const pack = getBundledPack('c3-header-neopixel')
    expect(pack.pack).toEqual(
      JSON.parse(fs.readFileSync(path.join(PACKS_DIR, 'c3-header-neopixel/pack.json'), 'utf8')),
    )
    expect(pack.pack.boards).toEqual(['*'])
    expect(pack.pack.requires).toEqual({ features: ['gpio'] })
    expect(pack.pack.peripherals.map((p) => p.bus)).toEqual(['gpio'])
    expect(pack.blocks.categories.map((c) => c.id)).toEqual(['pixels'])
    expect(pack.blocks.categories[0].blocks.filter((b) => b !== '---').map((b) => b.opcode)).toEqual([
      'init',
      'set',
      'fill',
      'show',
      'clear',
      'brightness',
      'rainbow',
      'shift',
      'wheel',
      'count',
    ])
    expect(pack.icon).toMatch(/^<svg/)
    expect(pack.driver).toContain('def px_init(pin, count):')
    // The blocks file is a plain blocks.json: the board validator accepts it as is.
    expect(
      validateBlocks(JSON.parse(fs.readFileSync(path.join(PACKS_DIR, 'c3-header-neopixel/blocks.json'), 'utf8'))).ok,
    ).toBe(true)
  })

  test('pack categories convert to device info against a board manifest (pins from the board)', () => {
    const pack = getBundledPack('c3-header-neopixel')
    const c3 = getBundledBoard('spotpear-c3-minitv-144')
    const [category] = toDeviceInfo(c3.manifest, pack.blocks)
    expect(category.id).toBe('pixels')
    expect(category.menus.pins.items.map((i) => i.text)).toEqual(['IO1', 'IO6', 'IO7', 'IO20 (RX) ⚠', 'IO21 (TX) ⚠'])
  })

  test('the OLED pack: a board without LVGL has no blocks that switch the drawing blocks to the OLED', () => {
    const { blocks } = getBundledPack('drv-ssd1306')
    const shown = (id) =>
      toDeviceInfo(getBundledBoard(id).manifest, blocks)[0]
        .blocks.filter((block) => !block.hideFromPalette)
        .map((block) => block.opcode ?? block)
    const drawing = ['clear', 'text', 'line', 'rect', '---', 'brightness', 'invertColours']
    expect(shown('spotpear-c3-minitv-144')).toEqual(['setup', '---', 'useOled', 'useBoard', '---', ...drawing])
    expect(shown('esp32-s3-devkitc-1')).toEqual(['setup', '---', ...drawing])
  })

  test('the e-paper pack: the setup block, the HAT and the driver know the same panels; the block fits both HATs', () => {
    const pack = getBundledPack('drv-epaper')
    const [category] = pack.blocks.categories
    const menu = category.menus.panels.items.map((item) => item.value)
    const devkit = getBundledBoard('esp32-s3-devkitc-1')
    const parts = bundledPartsFor(devkit.manifest)
    const [link] = pack.blocks.parts
    expect(link).toMatchObject({ bus: 'SPI', supply: ['PWR'], alternatives: ['waveshare-epaper-driver-hat-rev2-2'] })
    expect(category.menus.hats.items.map((item) => item.value)).toEqual([link.part, ...link.alternatives])
    expect(menu).toContain('5.65" (F)')
    for (const id of [link.part, ...link.alternatives]) {
      expect(parts[id].pack).toBe('drv-epaper')
      const { options, optionNotes } = parts[id].params.panel
      expect(options).toEqual(menu)
      expect(options.map((o) => (optionNotes[o] ? `${o} ${optionNotes[o]}` : o))).toEqual(
        category.menus.panels.items.map((item) => item.text),
      )
      expect(Object.keys(parts[id].params)).toEqual(Object.values(link.params))
    }
    // `2.9" (B) V4` is `#panel 2.9BV4` in the driver; a line that ends in U is a panel's second controller.
    const lines = [...pack.driver.matchAll(/^#panel ([0-9.A-Z]+) (?:ssd|uc) \d+ \d+ (?:bw|red|seven) /gm)].map(
      (m) => m[1],
    )
    const names = menu.slice(1).map((name) => name.replace(/[^0-9.A-Z]/g, ''))
    expect(lines.filter((name) => !name.endsWith('U')).sort()).toEqual(names.sort())
    // Every board of the pack has pins for it: two of the bus, four or five more.
    for (const id of pack.pack.boards) {
      const { manifest } = getBundledBoard(id)
      expect(manifest.features).toEqual(expect.arrayContaining(['gpio', 'spi']))
      expect(manifest.pins.filter((pin) => pin.capabilities.includes('spi')).length).toBeGreaterThanOrEqual(7)
    }
  })

  test('the microphone pack: its part, L/R to ground, and only blocks of its driver', () => {
    const { pack, blocks, driver } = getBundledPack('drv-inmp441')
    const [link] = blocks.parts
    const parts = bundledPartsFor(getBundledBoard('esp32-s3-devkitc-1').manifest)
    const part = parts[link.part]
    expect(part.pack).toBe(pack.id)
    for (const pin of [...Object.values(link.pins), ...link.ground]) expect(Object.keys(part.pins)).toContain(pin)
    for (const block of blocks.categories[0].blocks.filter((item) => typeof item === 'object')) {
      const [, name] = /^i2s_mic\.(\w+)\(/.exec(block.python.code)
      expect(driver).toContain(`def ${name}(`)
    }
    // the sound output has the first I2S controller, so a board needs a second one
    for (const id of pack.boards) expect(getBundledBoard(id).manifest.mcu).toBe('ESP32-S3')
  })

  test('the I2S speaker pack: the driver is the one the AI Dog and the watches have in their firmware', () => {
    const { pack, blocks, driver } = getBundledPack('drv-i2s-speaker')
    const firmware = path.resolve(HERE, '../../../../board-firmware/modules-common/makerblocks_i2s.py')
    expect(driver).toBe(fs.readFileSync(firmware, 'utf8'))
    const [link] = blocks.parts
    const [engine] = pack.provides.engines
    expect(blocks.categories[0].blocks[0].engine).toEqual({ provides: engine.id, number: 'N' })
    expect(engine.pins.map(({ role }) => role)).toEqual(Object.keys(link.pins))
    for (const id of pack.boards) {
      const { manifest } = getBundledBoard(id)
      expect(manifest.features).toContain('i2s')
      expect(bundledPartsFor(manifest)[link.part].pack).toBe(pack.id)
    }
  })

  test('the distance sensor and motor packs: a board they are for has every pin their blocks start with', () => {
    for (const [id, capability] of [
      ['drv-hcsr04', 'digital'],
      ['drv-dc-motor', 'pwm'],
    ]) {
      const { pack, blocks } = getBundledPack(id)
      const setup = blocks.categories[0].blocks.find((block) => block.opcode === 'setup')
      const defaults = Object.values(setup.arguments)
        .filter((argument) => argument.menu === 'pins')
        .map((argument) => argument.default)
      expect(defaults).toHaveLength(2)
      for (const board of pack.boards) {
        const { pins } = getBundledBoard(board).manifest
        // a board without such a pin starts on another one that can do it
        const items = resolveMenuItems(getBundledBoard(board).manifest, blocks.categories[0].menus.pins)
        for (const value of defaults) {
          const start = wiringMenuDefault(items, value, pins)
          const pin = pins.find((p) => String(p.id) === start)
          expect(pin?.capabilities, `${id} on ${board}, pin ${start}`).toContain(capability)
        }
      }
    }
  })

  test('the distance sensor pack: one setup block for the 3.3 V sensor and the 5 V one', () => {
    const { pack, blocks } = getBundledPack('drv-hcsr04')
    const [link] = blocks.parts
    const parts = bundledPartsFor(getBundledBoard('esp32-s3-devkitc-1').manifest)
    for (const id of [link.part, ...link.alternatives]) {
      expect(parts[id].pack).toBe(pack.id)
      for (const pin of Object.values(link.pins)) expect(Object.keys(parts[id].pins)).toContain(pin)
      expect(Object.keys(parts[id].params)).toEqual(Object.values(link.params))
    }
  })

  test('the colour screen pack: the block, the part and the driver know the same sizes and choices', () => {
    const { pack, blocks, driver } = getBundledPack('drv-st7789')
    const [{ menus, blocks: all }] = blocks.categories
    const [link] = blocks.parts
    const values = (menu) => menus[menu].items.map(({ value }) => value)
    const sizes = [...driver.matchAll(/^ {4}"([0-9.]+)": \((\d+), (\d+), /gm)].map(([, ...size]) => size)
    expect(menus.panels.items.map(({ text }) => text)).toEqual(sizes.map(([name, w, h]) => `${name}" ${w}×${h}`))
    for (const id of pack.boards) {
      const { manifest } = getBundledBoard(id)
      const part = bundledPartsFor(manifest)[link.part]
      expect(part.pack).toBe(pack.id)
      expect(part.params.panel.options).toEqual(values('panels'))
      expect(part.params.panel.options.map((size) => `${size} ${part.params.panel.optionNotes[size]}`)).toEqual(
        menus.panels.items.map(({ text }) => text),
      )
      expect(part.params.colours.options).toEqual(values('colours'))
      expect(part.params.lit.options).toEqual(values('levels'))
      expect(part.params.panel.default).toBe(all[0].arguments.PANEL.default)
      // two pins of the bus and four more
      expect(manifest.pins.filter((pin) => pin.capabilities.includes('digital')).length, id).toBeGreaterThanOrEqual(6)
    }
  })

  test('the screens that are parts draw with the same module, which alone has the letters', () => {
    const [{ module, text }] = sharedModules()
    expect(module).toBe('makerblocks_picture')
    expect(text.match(/^#font \d+ \d+$/gm)).toEqual(['#font 16 21', '#font 24 31'])
    for (const id of ['drv-epaper', 'drv-st7789']) {
      const { driver } = getBundledPack(id)
      expect(driver).toMatch(/^from makerblocks_picture import /m)
      expect(driver).not.toMatch(/#font|def (line|rect|circle|text)\b/)
    }
  })

  test('the microphone level pack: one setup block for the MAX9814 and the sound sensor, which needs no pack for its D0', () => {
    const { pack, blocks } = getBundledPack('drv-analog-mic')
    const [link] = blocks.parts
    const [setup] = blocks.categories[0].blocks
    for (const id of pack.boards) {
      const { manifest } = getBundledBoard(id)
      const parts = bundledPartsFor(manifest)
      expect(parts.max9814.pack).toBe(pack.id)
      expect(parts['sound-sensor'].pack).toBeUndefined()
      for (const part of [link.part, ...link.alternatives]) {
        expect(parts[part].pins[link.pins.PIN].role).toBe('analog.out')
        expect(Object.keys(parts[part].params)).toEqual([link.params.N])
      }
      const items = resolveMenuItems(manifest, blocks.categories[0].menus.pins)
      const start = wiringMenuDefault(items, setup.arguments.PIN.default, manifest.pins)
      expect(manifest.pins.find((p) => String(p.id) === start)?.capabilities, id).toContain('adc')
    }
  })

  test('the VL53L0X pack: the development boards have what its fetched driver needs', () => {
    const { pack } = getBundledPack('drv-vl53l0x')
    for (const id of [
      'esp32-c6-devkitc-1',
      'nanoesp32-c6',
      'esp32-s3-devkitc-1',
      'esp32-s3-n8r2',
      'freenove-esp32-s3-wroom-lite',
      'yd-esp32-s3',
      'xiao-esp32s3',
      'esp32-wroom-32e',
      'freenove-esp32-wroom',
    ]) {
      expect(pack.boards).toContain(id)
      const { manifest } = getBundledBoard(id)
      expect(manifest.features, id).toEqual(expect.arrayContaining(pack.requires.features))
      expect(Object.keys(compatModules(compatTarget(manifest))), id).toEqual(
        expect.arrayContaining(pack.fetch.compat),
      )
      expect(bundledPartsFor(manifest).vl53l0x.pack, id).toBe(pack.id)
    }
  })

  test('the distance grid pack: the part, the block, the driver and the files of the chips know the same chips', () => {
    const { pack, blocks, driver, data } = getBundledPack('drv-vl53l5cx')
    const [link] = blocks.parts
    const chips = blocks.categories[0].menus.chips.items.map(({ value }) => value)
    expect([...driver.matchAll(/^ {4}"(VL53L\dCX)": \(/gm)].map(([, chip]) => chip)).toEqual(chips)
    expect(pack.data).toEqual(chips.map((chip) => ({ file: `${chip.toLowerCase()}.bin`, for: chip })))
    expect(data.map(({ file }) => file)).toEqual(pack.data.map(({ file }) => file))
    for (const { file, bytes: base64 } of data) {
      const bytes = Buffer.from(base64, 'base64')
      // the program, settings, crosstalk and a command, then the licence of its makers
      expect(bytes.equals(fs.readFileSync(new URL(`../packs/drv-vl53l5cx/${file}`, import.meta.url))), file).toBe(
        true,
      )
      expect(bytes.subarray(86016 + 972 + 776 + 40).toString(), file).toMatch(
        /^\s*Firmware and settings of the VL53L\dCX\. Copyright \(c\) 2021 STMicroelectronics[^]*Redistributions in binary form/,
      )
    }
    for (const id of pack.boards) {
      const { manifest } = getBundledBoard(id)
      const part = bundledPartsFor(manifest)[link.part]
      expect(part.pack, id).toBe(pack.id)
      expect(part.params.chip.options).toEqual(chips)
      expect(manifest.features, id).toEqual(expect.arrayContaining(pack.requires.features))
    }
  })

  test('the colour sensor pack: the menu has every colour name of the driver and no other', () => {
    const { blocks, driver } = getBundledPack('drv-tcs34725')
    const { items } = blocks.categories[0].menus.colours
    const hues = [...driver.match(/^HUES = (.*)$/m)[1].matchAll(/"(\w+)"/g)].map((m) => m[1])
    expect(items.map((item) => item.value).sort()).toEqual([...new Set([...hues, 'white', 'black'])].sort())
  })

  test('the motor pack calls only functions of its driver, and a pin without PWM says what it is', () => {
    const { pack, blocks, driver } = getBundledPack('drv-dc-motor')
    for (const block of blocks.categories[0].blocks.filter((item) => typeof item === 'object')) {
      const [, name] = /^dcmotor\.(\w+)\(/.exec(block.python.code)
      expect(driver).toContain(`def ${name}(`)
    }
    // the pin menu has to offer a pin wired to an L298N's IN1 (a digital input) as well as one wired to a DRV8833's AIN1
    expect(blocks.categories[0].menus.pins.source).toBe('pins')
    for (const board of pack.boards)
      for (const pin of getBundledBoard(board).manifest.pins)
        if (!pin.capabilities.includes('pwm')) expect(pin.note, `${board} ${pin.name}`).toMatch(/^Input only/)
  })

  test('getBundledPack rejects unknown ids', () => {
    expect(() => getBundledPack('nope')).toThrow(/no bundled pack "nope"/)
  })
})
