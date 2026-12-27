import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import {
  getBundledBlockSet,
  getBundledBoard,
  hasIncludes,
  loadBundledBlockSets,
  loadBundledBoards,
  loadBundledParts,
  svgDataUrl,
  toLinkDescriptor,
} from '../src/index.ts'
import { BOARDS_DIR, c3Blocks, c3BlocksSource, c3Manifest, commonBlocks } from './helpers.js'

const folders = (withManifest) =>
  fs
    .readdirSync(BOARDS_DIR)
    .filter((name) => fs.statSync(path.join(BOARDS_DIR, name)).isDirectory())
    .filter((name) => fs.existsSync(path.join(BOARDS_DIR, name, 'manifest.json')) === withManifest)
    .sort()

describe('loadBundledBoards', () => {
  test('every boards/* folder with a manifest is in the index, sorted by id', () => {
    const boards = folders(true)
    expect(boards).toContain('spotpear-c3-minitv-144')
    expect(boards).toContain('example-blink')
    expect(boards).toContain('spotpear-s3-amoled-143')
    expect(loadBundledBoards().map((b) => b.id)).toEqual(boards)
  })

  test('every boards/* folder without a manifest is a shared block set', () => {
    const sets = folders(false)
    expect(sets).toEqual(['common'])
    expect(loadBundledBlockSets().map((s) => s.id)).toEqual(sets)
    expect(getBundledBlockSet('common').blocks).toEqual(commonBlocks())
    expect(getBundledBlockSet('common').blocks.categories.map((c) => c.id)).toEqual([
      'pin',
      'engines',
      'timer',
      'display',
      'sprites',
      'camera',
      'image',
      'vision',
      'sound',
      'network',
      'messages',
      'json',
      'qr',
      'movement',
      'clock',
      'sdcard',
      'pictures',
      'console',
    ])
    expect(() => getBundledBlockSet('nope')).toThrow(/no bundled block set "nope"/)
  })

  test('the C3 is written with includes and resolves to the snapshot catalogue', () => {
    const source = c3BlocksSource()
    expect(hasIncludes(source)).toBe(true)
    expect(source.categories.filter((c) => c.include).map((c) => c.include)).toEqual([
      'common:pin',
      'common:engines',
      'common:timer',
      'common:sprites',
      'common:sound',
      'common:network',
      'common:messages',
      'common:json',
      'common:qr',
      'common:console',
    ])
    const c3 = getBundledBoard('spotpear-c3-minitv-144')
    expect(hasIncludes(c3.blocks)).toBe(false)
    expect(c3.blocks).toEqual(c3Blocks())
  })

  test('the C3 carries its manifest, blocks and icon', () => {
    const c3 = getBundledBoard('spotpear-c3-minitv-144')
    expect(c3.manifest).toEqual(c3Manifest())
    expect(c3.blocks).toEqual(c3Blocks())
    expect(c3.manifest.deviceId).toBe('makerblocks')
    expect(c3.icon).toMatch(/^<svg/)
    expect(svgDataUrl(c3.icon)).toMatch(/^data:image\/svg\+xml;charset=utf-8,%3Csvg/)
    expect(c3.connectionIcon).toMatch(/^<svg/)
    expect(c3.manifest.connectionIcon).toBe('connection.svg')
  })

  test('no board exchanges green and blue in sprite palettes: each firmware shows LVGL colours as they are', () => {
    const exchanging = loadBundledBoards()
      .filter((b) => b.manifest.display?.swapGB)
      .map((b) => b.id)
    expect(exchanging).toEqual([])
  })

  test('example-blink is a second board with its own device id and blocks', () => {
    const blink = getBundledBoard('example-blink')
    expect(blink.manifest.deviceId).toBe('exampleblink')
    expect(blink.blocks.categories.map((c) => c.id)).toEqual(['blink'])
    expect(blink.blocks.hats.map((h) => h.opcode)).toEqual([
      'event_whenexampleblinkbegin',
      'event_whenexampleblinkbutton',
    ])
    expect(blink.icon).toContain('<svg')
    expect(blink.connectionIcon).toBeNull()
    expect(blink.api).toBeNull()
  })

  test('boards with a staged api.json carry it, validated', () => {
    const c3 = getBundledBoard('spotpear-c3-minitv-144')
    expect(c3.api.apiVersion).toMatch(/^1\.\d+\.\d+$/)
    expect(Object.keys(c3.api.modules.makerblocks.functions)).toContain('set_pin')
  })

  test('device ids are unique across bundled boards', () => {
    const ids = loadBundledBoards().map((b) => b.manifest.deviceId)
    expect(new Set(ids).size).toBe(ids.length)
  })

  test('getBundledBoard rejects unknown ids', () => {
    expect(() => getBundledBoard('nope')).toThrow(/no bundled board "nope"/)
  })
})

const bundled = (id) => loadBundledBoards().find((b) => b.id === id)

describe('the ESP32-S3 boards with an N8R2 module, with a firmware of their own', () => {
  const [devkit, r2] = ['esp32-s3-devkitc-1', 'esp32-s3-n8r2'].map(bundled)

  test('the same functions and blocks as the ESP32-S3-DevKitC-1', () => {
    expect({ ...r2.api, board: devkit.api.board }).toEqual(devkit.api)
    expect(r2.api.board).toBe('esp32-s3-n8r2')
    expect(toLinkDescriptor(r2.manifest).firmwareBoard).toBeUndefined()
    const opcodes = (board) =>
      board.blocks.categories.flatMap((c) => c.blocks.map((b) => (typeof b === 'string' ? b : b.opcode)))
    expect(opcodes(r2)).toEqual(opcodes(devkit).map((o) => o.replace('esp32s3devkitc1', 'esp32s3n8r2')))
  })

  test('the three pins that the other boards need for their memory, and the memory', () => {
    const extra = [35, 36, 37]
    const ids = ({ manifest }) => manifest.pins.map((p) => p.id)
    expect(ids(r2).filter((id) => !extra.includes(id))).toEqual(ids(devkit))
    expect(ids(r2)).toEqual(expect.arrayContaining(extra))
    const parts = loadBundledParts()
    for (const gpio of extra) {
      expect(parts['esp32-s3-devkitc-1'].pins[`IO${gpio}`].type).toBe('nc')
      expect(parts['esp32-s3-n8r2'].pins[`IO${gpio}`].type).toBe('io')
    }
    expect(r2.manifest.features).toEqual(expect.arrayContaining(['pins-32', 'psram']))
  })
})

describe('the ESP32-S3 development boards, with one firmware', () => {
  const [devkit, freenove, yd] = ['esp32-s3-devkitc-1', 'freenove-esp32-s3-wroom-lite', 'yd-esp32-s3'].map(bundled)

  test('the other two have the API of the board their manifests name, and say so to the serial link', () => {
    for (const board of [freenove, yd]) {
      expect(board.api).toBe(devkit.api)
      expect(toLinkDescriptor(board.manifest)).toMatchObject({ board: board.id, firmwareBoard: 'esp32-s3-devkitc-1' })
    }
  })

  test('the analog block offers the pins that can measure; the rest of the Pins category is the shared one', () => {
    for (const board of [devkit, freenove, yd]) {
      const pin = board.blocks.categories.find((c) => c.id === 'pin')
      const shared = commonBlocks().categories.find((c) => c.id === 'pin')
      const opcodes = (category) => category.blocks.map((b) => (typeof b === 'string' ? b : b.opcode))
      expect(opcodes(pin)).toEqual(opcodes(shared))
      const { PIN } = pin.blocks.find((b) => b.opcode === 'readAnalogPin').arguments
      expect(pin.menus[PIN.menu].source).toBe('pins:adc')
      const first = board.manifest.pins.find((p) => String(p.id) === PIN.default)
      expect(first.capabilities).toContain('adc')
    }
  })

  test('the same pins; the LED of the DevKitC-1 only is on a pin to choose', () => {
    const pins = ({ manifest }) => manifest.pins.map(({ id, gpio, capabilities }) => ({ id, gpio, capabilities }))
    const settings = ({ manifest }) => manifest.settings.map((s) => s.id)
    for (const board of [freenove, yd]) {
      expect(pins(board)).toEqual(pins(devkit))
      expect(board.manifest.features).toEqual(devkit.manifest.features)
      expect(settings(devkit)).toEqual(['led-pin', ...settings(board)])
    }
  })
})

describe('two boards with one firmware', () => {
  const [devkit, nano] = ['esp32-c6-devkitc-1', 'nanoesp32-c6'].map(bundled)

  test('the nanoESP32-C6 has the API of the board its manifest names, and says so to the serial link', () => {
    expect(nano.api).toBe(devkit.api)
    expect(toLinkDescriptor(nano.manifest)).toMatchObject({
      board: 'nanoesp32-c6',
      firmwareBoard: 'esp32-c6-devkitc-1',
      bannerPrefix: devkit.manifest.connection.probe.bannerPrefix,
    })
    expect(toLinkDescriptor(devkit.manifest)).not.toHaveProperty('firmwareBoard')
  })

  test('they have the same pins, blocks and settings', () => {
    expect(nano.manifest.pins).toEqual(devkit.manifest.pins)
    expect(nano.manifest.features).toEqual(devkit.manifest.features)
    expect(nano.manifest.settings).toEqual(devkit.manifest.settings)
    const opcodes = (board) =>
      board.blocks.categories.flatMap((c) => c.blocks.map((b) => (typeof b === 'string' ? b : b.opcode)))
    expect(opcodes(nano)).toEqual(opcodes(devkit))
  })
})

describe('the 16x16 show-image default', () => {
  // Every board that has the 16x16 block opens with the same picture: a heart. The MiniTV used to
  // inherit OpenBlock's default, which is the 5x5 pattern repeated to fill 256 cells and reads as
  // random dots on a 16-wide grid.
  const HEART = [
    '................',
    '................',
    '..###.....###...',
    '.#####...#####..',
    '#######.#######.',
    '################',
    '################',
    '.##############.',
    '..############..',
    '...##########...',
    '....########....',
    '.....######.....',
    '......####......',
    '.......##.......',
    '................',
    '................',
  ]
    .join('')
    .replace(/\./g, '0')
    .replace(/#/g, '1')

  const defaultsOf = (blocks) => {
    const found = []
    for (const category of blocks.categories) {
      for (const block of category.blocks ?? []) {
        if (block.opcode === 'showImage16x16') found.push(block.arguments.VALUE.default)
      }
    }
    return found
  }

  test('every bundled board that has the block opens with the heart', () => {
    const boards = loadBundledBoards().filter((board) => defaultsOf(board.blocks).length > 0)
    expect(boards.map((board) => board.id).sort()).toEqual([
      'esp32-c3-oled-042',
      'lilygo-t-dongle-s3',
      'lilygo-t-watch-2020-v3',
      'lilygo-t-watch-s3',
      'spotpear-c3-minitv-144',
      'spotpear-s3-ai-dog',
      'spotpear-s3-amoled-143',
      'spotpear-s3-lcd-128-box',
      'waveshare-esp32-p4-wifi6-dev-kit',
      'waveshare-s3-touch-lcd-169',
    ])
    for (const board of boards) {
      for (const value of defaultsOf(board.blocks)) {
        expect(value.length, `${board.id}: a 16x16 matrix is 256 cells`).toBe(256)
        expect(value, `${board.id}: the 16x16 block should open with the heart`).toBe(HEART)
      }
    }
  })
})
