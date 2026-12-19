/**
 * Checks that test/define-device-blocks.js converts the device's getInfo()
 * (test/fixtures/makerblocks-device-info.json, extracted from openblock-vm's
 * makerblocks.js by test/tools/extract-device-info.cjs) into exactly the block
 * JSON / palette XML the real OpenBlock VM produced
 * (test/fixtures/makerblocks-block-json.json).
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, test, expect } from 'vitest'
import { legacyDeviceCategories as deviceCategories, FIXTURES_DIR } from './helpers.js'

const snapshotFile = path.join(FIXTURES_DIR, 'makerblocks-block-json.json')

describe('device block JSON matches the VM snapshot', () => {
  const snapshot = JSON.parse(fs.readFileSync(snapshotFile, 'utf8'))

  test('same categories', () => {
    expect(deviceCategories.map((c) => c.id)).toEqual(snapshot.categories.map((c) => c.id))
  })

  for (const [index, category] of snapshot.categories.entries()) {
    test(`category ${category.id}`, () => {
      const mine = deviceCategories[index]
      expect(mine.menus.map((m) => m.json)).toEqual(category.menus.map((m) => m.json))
      const mineBlocks = mine.blocks.map((b) => (b === '---' ? '---' : { json: b.json, xml: b.xml }))
      const theirBlocks = category.blocks.map((b) => (b === '---' ? '---' : { json: b.json, xml: b.xml }))
      expect(mineBlocks).toEqual(theirBlocks)
    })
  }
})
