import { buildNets, bundledPartsFor, getBundledBoard } from '@makerblocks/boards'
import { expect, test } from 'vitest'
import { importExtension } from '../../makerblocks-makecode-import/src/index'
import { buildCircuit } from '../src/index'
import { run } from './helpers'

const BOARD = 'bbc-microbit'
const parts = [{ id: 'board', part: BOARD, name: 'micro:bit', x: 0, y: 0 }]
const nets = buildNets({ version: 1, parts, wires: [], plugs: [] }, bundledPartsFor(getBundledBoard(BOARD).manifest))

/** An extension that looks for something in the background and forgets it at once, as the Pybit's infrared code does. */
const FILES = {
  'pxt.json': JSON.stringify({
    name: 'pxt-finder',
    version: '1.0.0',
    dependencies: { core: '*' },
    files: ['main.ts'],
  }),
  'main.ts': `//% color=#0fbc11
namespace finder {
    let found = 0
    let count = 0
    //% block="on found"
    export function onFound(handler: () => void) {
        control.inBackground(() => {
            while (true) {
                count += 1
                found = count % 20 == 0 ? count : 0
                if (found > 0) {
                    handler()
                    found = -1
                }
                basic.pause(5)
            }
        })
    }
    //% block="what was found"
    export function what(): number {
        return found
    }
}
`,
}

test("a hat's blocks read what the extension's background work found, however long they take", async () => {
  const { driver } = await importExtension(FILES)
  const { printed, end } = await run(
    buildCircuit(BOARD, { parts, nets, addressOf: () => null }),
    `
import mc_finder
from microbit import sleep
seen = 0
while seen < 3:
    if mc_finder.when_on_found():
        first = mc_finder.what()
        sleep(300)
        print(first, mc_finder.what())
        seen += 1
    sleep(1)
raise SystemExit`,
    { files: { 'mc_finder.py': driver }, speed: Infinity },
  )
  expect(end.error).toBe(null)
  expect(printed).toEqual(['20 20', '40 40', '60 60'])
})
