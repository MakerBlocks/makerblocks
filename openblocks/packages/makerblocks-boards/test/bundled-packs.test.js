/**
 * The bundled packs: every `packs/<id>` folder shows up, validated, with its blocks, icon and driver.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { getBundledPack, getBundledBoard, loadBundledPacks, toDeviceInfo, validateBlocks } from '../src/index.ts'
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

  test('getBundledPack rejects unknown ids', () => {
    expect(() => getBundledPack('nope')).toThrow(/no bundled pack "nope"/)
  })
})
