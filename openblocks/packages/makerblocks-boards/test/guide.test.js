/**
 * The user guide (docs/guide, published into the wiki on each release; docs/design-repo-migration.md decision 13)
 * stays in step with the boards: its wiki links name pages that exist, the Python it shows calls functions the
 * C3's API has, and the block categories it lists for each board are that board's.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { getBundledBoard } from '../src/index.ts'

const GUIDE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../docs/guide')
const pages = fs.existsSync(GUIDE) ? fs.readdirSync(GUIDE).filter((f) => f.endsWith('.md')) : []
const read = (name) => fs.readFileSync(path.join(GUIDE, name), 'utf8')

describe.skipIf(!pages.length)('the user guide', () => {
  test('every wiki link names a page of the guide', () => {
    const names = new Set(pages.map((p) => p.replace(/\.md$/, '')))
    for (const page of pages) {
      for (const [, target] of read(page).matchAll(/\]\(([A-Za-z][\w-]*)\)/g)) {
        expect(names.has(target), `${page} links to ${target}`).toBe(true)
      }
    }
  })

  test('the Python examples call functions the C3 API has', () => {
    const api = getBundledBoard('spotpear-c3-minitv-144').api
    const known = new Set([
      ...Object.keys(api.modules.makerblocks.functions),
      ...Object.keys(api.modules.makerblocks_board?.functions ?? {}),
      'print',
      'open',
      'import',
    ])
    const code = [...read('Programming-in-Python.md').matchAll(/```python\n([\s\S]*?)```/g)]
      .map((m) => m[1])
      .join('\n')
    const defined = new Set([...code.matchAll(/^def (\w+)/gm)].map((m) => m[1]))
    const calls = [...code.replace(/#.*$/gm, '').matchAll(/(?<![.\w])([a-z_]\w*)\(/g)].map((m) => m[1])
    expect(calls.length).toBeGreaterThan(0)
    for (const name of calls)
      expect(known.has(name) || defined.has(name), `${name}() is not in the C3 API`).toBe(true)
  })

  test('each board lists the block categories it has', () => {
    const boards = read('Boards.md')
    const sections = {
      'spotpear-c3-minitv-144': '## C3 MiniTV',
      'spotpear-s3-lcd-128-box': '## 1.28 BOX',
      'spotpear-s3-amoled-143': '## 1.43 AMOLED',
      'spotpear-s3-ai-dog': '## AI Dog',
      'makergo-esp32c3-supermini': '## ESP32-C3 SuperMini',
      'lilygo-t-dongle-s3': '## T-Dongle S3',
      'esp32-c3-oled-042': '## ESP32-C3 0.42" OLED',
      'esp32-c6-devkitc-1': '## ESP32-C6-DevKitC-1',
      'nanoesp32-c6': '## nanoESP32-C6',
      'esp32-s3-devkitc-1': '## ESP32-S3-DevKitC-1',
      'esp32-s3-n8r2': '## ESP32-S3 N8R2',
      'freenove-esp32-s3-wroom-lite': '## Freenove ESP32-S3 WROOM Lite',
      'yd-esp32-s3': '## YD-ESP32-S3',
      'xiao-esp32s3': '## XIAO ESP32-S3 (Seeed Studio)',
      'esp32-wroom-32e': '## ESP32 DevKit (ESP32-WROOM-32E)',
      'freenove-esp32-wroom': '## Freenove ESP32 WROOM (FNK0090)',
      'waveshare-s3-touch-lcd-169': '## Waveshare ESP32-S3-Touch-LCD-1.69',
      'lilygo-t-watch-s3': '## T-Watch S3 (LilyGO T-Watch S3)',
      'lilygo-t-watch-2020-v3': '## T-Watch 2020 V3 (LilyGO T-Watch 2020 V3)',
      'siyeenove-earm': '## eArm (siyeenove eArm)',
      'waveshare-esp32-p4-wifi6-dev-kit': '## ESP32-P4 WIFI6 DEV KIT',
      'bbc-microbit': '## BBC micro:bit',
    }
    for (const [id, heading] of Object.entries(sections)) {
      const start = boards.indexOf(heading)
      expect(start, heading).toBeGreaterThanOrEqual(0)
      const section = boards.slice(start, boards.indexOf('\n## ', start + 1))
      const listed = /- Blocks: ([\s\S]*?)\.\n/.exec(section)[1].replace(/\s+/g, ' ')
      const names = getBundledBoard(id).blocks.categories.map((c) => c.name)
      for (const name of names) expect(listed.includes(name), `${id}: the guide does not list "${name}"`).toBe(true)
    }
  })
})
