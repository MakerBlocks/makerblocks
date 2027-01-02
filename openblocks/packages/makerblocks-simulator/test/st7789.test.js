import fs from 'node:fs'
import { bundledPartsFor, getBundledBoard, getBundledPack } from '@makerblocks/boards'
import { describe, expect, test } from 'vitest'
import { stateAtRest } from '../src/index'
import { panelSettings } from '../src/tft-panels'
import { circuitOf, GND, io, run, SHARED, V3 } from './helpers'

const DRIVER = fs.readFileSync(
  new URL('../../makerblocks-boards/packs/drv-st7789/colour_screen.py', import.meta.url),
  'utf8',
)
const files = { 'colour_screen.py': DRIVER, ...SHARED }
const [RED, GREEN, BLUE, WHITE] = [0xf800, 0x07e0, 0x001f, 0xffff]
const bus = [`s:SCL ${io(12)}`, `s:SDA ${io(11)}`, `s:DC ${io(4)}`]
const power = [`s:VCC ${V3}`, `s:GND ${GND}`]
const signals = [...bus, `s:CS ${io(7)}`, `s:RST ${io(5)}`]
const wires = [...power, ...signals, `s:BL ${io(6)}`]
const start = (size, rest = '7, 4, 5, 6') => `from makerblocks import *
import colour_screen
enable_spi(1, 12, 11)
s = colour_screen.Screen('${size}', spi(1), ${rest})
`
const go = (config, program, on = wires) => run(circuitOf({ s: ['st7789', config] }, on), program, { files })
const at = ({ picture, width }, x, y) => picture[y * width + x]
const corners = (state) => {
  const [x, y] = [state.width - 1, state.height - 1]
  return [at(state, 0, 0), at(state, x, 0), at(state, 0, y), at(state, x, y)]
}
const MARKS = `
w, h = s.width, s.height
s.rect(0, 0, 3, 3, 0xff0000)
s.rect(w - 3, 0, 3, 3, 0x00ff00)
s.rect(0, h - 3, 3, 3, 0x0000ff)
s.rect(w - 3, h - 3, 3, 3, 0xffffff)
s.show()
print(w, h)
`
const sizes = bundledPartsFor(getBundledBoard('esp32-s3-devkitc-1').manifest).st7789.params.panel.options

describe('a colour screen with its blocks', () => {
  test('every size: the block, the part, the driver and the simulator have the same, and the picture fills the glass', async () => {
    const items = getBundledPack('drv-st7789').blocks.categories[0].menus.panels.items
    expect(items.map(({ value }) => value)).toEqual(sizes)
    for (const size of sizes) {
      const { printed, end, states } = await go({ panel: size }, `${start(size)}${MARKS}`)
      expect(end.error, size).toBe(null)
      const { width, height } = panelSettings({ panel: size })
      expect(printed, size).toEqual([`${width} ${height}`])
      expect(states.s).toMatchObject({ on: true, width, height, light: 1, why: null })
      expect(corners(states.s), size).toEqual([RED, GREEN, BLUE, WHITE])
      expect(states.s.picture.filter(Boolean), size).toHaveLength(36)
    }
  })

  test('the picture tall and upside down', async () => {
    const turned = async (way) => {
      const { printed, states } = await go({}, `${start('2.25"')}s.turn(${way})${MARKS}`)
      return [printed[0], corners(states.s)]
    }
    expect(await turned(0)).toEqual(['284 76', [RED, GREEN, BLUE, WHITE]])
    // the pins are on top then
    expect(await turned(90)).toEqual(['76 284', [GREEN, WHITE, RED, BLUE]])
    expect(await turned(180)).toEqual(['284 76', [WHITE, BLUE, GREEN, RED]])
    expect(await turned(270)).toEqual(['76 284', [BLUE, RED, WHITE, GREEN]])
  })

  test('another maker: its colours and the level of BL are chosen on the part and in the block', async () => {
    for (const colours of ['RGB', 'BGR', 'RGB INV', 'BGR INV']) {
      const right = await go(
        { colours, lit: 'HIGH' },
        `${start('2.25"', `7, 4, 5, 6, "${colours}", "HIGH"`)}${MARKS}`,
      )
      expect(corners(right.states.s), colours).toEqual([RED, GREEN, BLUE, WHITE])
    }
    const wrong = await go({ colours: 'RGB' }, `${start('2.25"')}${MARKS}`)
    expect(corners(wrong.states.s)).toEqual([BLUE, GREEN, RED, WHITE])
    const dark = await go({ lit: 'HIGH' }, `${start('2.25"')}${MARKS}`)
    expect(dark.states.s).toMatchObject({ on: false, picture: null, why: 'light' })
  })

  test('without pins for CS, RST and BL: these wired for good', async () => {
    const fixed = [...power, ...bus, `s:CS ${GND}`, `s:RST ${V3}`, `s:BL ${GND}`]
    const { end, states } = await go(
      {},
      `${start('2.25"', '"None", 4, "None", "None"')}${MARKS}s.brightness(50)`,
      fixed,
    )
    expect(end.error).toBe(null)
    expect(corners(states.s)).toEqual([RED, GREEN, BLUE, WHITE])
  })

  test('the brightness, and off: no note then', async () => {
    const half = await go({}, `${start('2.25"')}s.brightness(25)`)
    expect(half.states.s.light).toBeCloseTo(0.25, 2)
    const bright = await go({ lit: 'HIGH' }, `${start('2.25"', '7, 4, 5, 6, "", "HIGH"')}s.brightness(25)`)
    expect(bright.states.s.light).toBeCloseTo(0.25, 2)
    const { states } = await go({}, `${start('2.25"')}s.pixel(0, 0)\ns.show()\ns.brightness(0)`)
    expect(states.s).toMatchObject({ on: false, why: null })
  })

  test('what is dark says why: no power, or nothing on BL', async () => {
    const program = `${start('2.25"')}${MARKS}`
    expect((await go({}, program, wires.slice(1))).states.s).toMatchObject({ on: false, why: 'power' })
    expect((await go({}, program, wires.slice(0, -1))).states.s).toMatchObject({ on: false, why: 'light' })
  })

  test('before a program: a dark glass as large as the chosen one', () => {
    const rest = stateAtRest({ is: 'colour-screen', settings: { panel: '2.25"' } })
    expect(rest).toMatchObject({ on: false, width: 284, height: 76, picture: null })
    expect(rest.millimetres.map(Math.round)).toEqual([55, 15])
    expect(stateAtRest({ is: 'colour-screen', settings: { width: 240, height: 280 } })).toBe(null)
  })

  test('what is drawn goes out a moment later by itself', async () => {
    const { end, states } = await go(
      {},
      `import time\n${start('2.25"')}s.rect(0, 0, 9, 9, 0x00ff00)\nprint(s._new)\ntime.sleep_ms(60)\nprint(s._new)\nraise SystemExit`,
    )
    expect(end.error).toBe(null)
    expect(at(states.s, 5, 5)).toBe(GREEN)
  })
})
