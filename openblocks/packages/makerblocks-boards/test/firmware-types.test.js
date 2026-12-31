import { describe, expect, test } from 'vitest'
import {
  boardVariant,
  checkCapabilities,
  featuresOfDriver,
  getBundledBoard,
  toFirmwareDescriptor,
  toLinkDescriptor,
  validateManifest,
  variantOfBoard,
  withVariant,
} from '../src/index.ts'
import { clone } from './helpers.js'

const mini = getBundledBoard('makergo-esp32c3-supermini')
const HASH = 'a'.repeat(64)
/**
 * The board's manifest once its Wireless updates firmware is released.
 * @returns {object} the manifest
 */
const released = () => {
  const manifest = clone(mini.manifest)
  const version = 'c35958dcaa_wireless'
  manifest.firmware.alternatives = [
    {
      id: 'wireless',
      name: 'Wireless updates',
      version,
      release: `fw-${manifest.id}-${version}`,
      apiVersion: '1.10.0',
      built: '2026-12-22',
      images: ['bootloader', 'partitionTable', 'otaData', 'app'].map((name, i) => ({
        name,
        addr: ['0x0', '0x8000', '0xd000', '0x10000'][i],
        url: `firmware/${version}/${name}.bin`,
        size: 1,
        sha256: HASH,
      })),
    },
  ]
  delete manifest.variants.find(({ id }) => id === 'wireless').status
  return manifest
}
const errorsOf = (manifest) => validateManifest(manifest).errors.map((e) => `${e.path}: ${e.message}`)

describe('firmware types of one board (variantKind "firmware")', () => {
  test('the bundled board and one with both types released are valid', () => {
    expect(errorsOf(mini.manifest)).toEqual([])
    expect(errorsOf(released())).toEqual([])
  })

  test('a type names a listed firmware, unless it is not released', () => {
    const manifest = released()
    delete manifest.firmware.alternatives
    expect(errorsOf(manifest)).toEqual([
      'manifest.variants[0].firmware: "wireless" is not one of firmware.alternatives',
    ])
    const kindless = released()
    delete kindless.variantKind
    expect(errorsOf(kindless)).toEqual(['manifest.variants[0].firmware: only with "variantKind": "firmware"'])
  })

  test("a board that shares another's images names that board's release", () => {
    const { manifest } = getBundledBoard('freenove-esp32-wroom')
    expect(errorsOf(manifest)).toEqual([])
    const other = clone(manifest)
    other.firmware.alternatives[0].release = `fw-${other.id}-${other.firmware.alternatives[0].version}`
    expect(errorsOf(other).join()).toContain('expected "fw-esp32-wroom-32e-')
  })

  test('the first released type is the one to start with', () => {
    expect(boardVariant(mini.manifest, null).id).toBe('standard')
    expect(boardVariant(released(), null).id).toBe('wireless')
  })

  test('the board says its type; one with older firmware is known by its banner', () => {
    const machine = 'MakerGO ESP32-C3 SuperMini (version 0c52161846) with ESP32C3'
    const wireless = 'MakerGO ESP32-C3 SuperMini Wireless (version c35958dcaa_wireless) with ESP32C3'
    expect(variantOfBoard(mini.manifest, { type: 'wireless', machine })).toBe('wireless')
    expect(variantOfBoard(mini.manifest, { type: null, machine })).toBe('standard')
    expect(variantOfBoard(mini.manifest, { machine: wireless })).toBe('wireless')
    expect(variantOfBoard(mini.manifest, { type: 'unheard-of', machine })).toBe('standard')
  })

  test('the serial link knows every type and what the editor has of it', () => {
    const { types } = toLinkDescriptor(released())
    expect(types.map(({ id, firmware }) => [id, firmware.version])).toEqual([
      ['wireless', 'c35958dcaa_wireless'],
      ['standard', mini.manifest.firmware.version],
    ])
    expect(toLinkDescriptor(mini.manifest).types[0].firmware).toBe(null)
    expect(
      toLinkDescriptor(getBundledBoard('bbc-microbit').written ?? getBundledBoard('bbc-microbit').manifest).types,
    ).toBe(undefined)
  })

  test('each type has its own firmware and features', () => {
    const wireless = withVariant(released(), 'wireless')
    const standard = withVariant(released(), 'standard')
    expect(wireless.features).toContain('ota')
    expect(wireless.features).not.toContain('lvgl')
    expect(standard.features).not.toContain('ota')
    const descriptor = toFirmwareDescriptor(wireless, null)
    expect(descriptor).toMatchObject({ version: 'c35958dcaa_wireless', apiVersion: '1.10.0', chip: 'esp32c3' })
    expect(descriptor.app.url).toContain('_wireless/app.bin')
    expect(descriptor.otaData.addr).toBe(0xd000)
    expect(toFirmwareDescriptor(standard, null).version).toBe(mini.manifest.firmware.version)
    // not released: nothing to install
    expect(toFirmwareDescriptor(withVariant(mini.manifest, 'wireless'), null)).toBe(null)
  })
})

describe('extensions that need what a firmware type lacks', () => {
  const screen = (requires) => ({
    id: 'screen',
    pack: {
      packVersion: 1,
      id: 'screen',
      name: 'Screen',
      version: '1.0.0',
      blocks: 'blocks.json',
      driver: 'screen.py',
      requires,
    },
    blocks: {
      categories: [
        {
          id: 'screen',
          name: 'Screen',
          color1: '#5CB1D6',
          color2: '#47A8D1',
          color3: '#2E8EB8',
          blocks: [{ opcode: 'show', blockType: 'command', text: 'show', python: { code: 'screen.show()\n' } }],
        },
      ],
      hats: [],
    },
    driver: 'import time\nimport lvgl as lv\n\ndef show():\n    lv.init()\n',
  })
  const report = (type, pack, live = null) => {
    const manifest = withVariant(released(), type)
    return checkCapabilities({
      board: {
        id: mini.id,
        deviceId: mini.manifest.deviceId,
        name: manifest.name,
        manifest,
        blocks: mini.blocks,
        api: mini.api,
        variant: {
          name: boardVariant(released(), type).name,
          fullApi: mini.api,
          isFirmware: true,
          features: ['ota', 'lvgl'],
        },
      },
      packs: [pack],
      live,
      now: 1,
    }).blocks[`${mini.manifest.deviceId}_screen_show`]
  }

  test('what a driver imports is what it needs', () => {
    expect(featuresOfDriver('import lvgl as lv')).toEqual(['lvgl'])
    expect(featuresOfDriver('def f():\n    from lv_utils import event_loop\nimport lvgl')).toEqual(['lvgl'])
    expect(featuresOfDriver('# import lvgl\nimport lvglish')).toEqual([])
    expect(featuresOfDriver(null)).toEqual([])
  })

  test('refused on the type without it, with the reason; fine on the other', () => {
    for (const pack of [screen({}), screen({ features: ['lvgl'] })]) {
      const refused = report('wireless', pack)
      expect(refused.state).toBe('missing')
      expect(refused.reasons.map((reason) => reason.text)).toEqual([
        'needs lvgl, which the firmware type "Wireless updates" does not have',
      ])
      expect(report('standard', pack).state).toBe('ok')
    }
  })
})
