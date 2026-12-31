/**
 * The CI gate of TODO 36: every block template of every bundled board (and of every bundled pack, against every
 * board it applies to) resolves against the board's frozen API (`boards/<id>/api.json`, staged by the firmware
 * build). A board with firmware must have an api.json, and so must a work-in-progress board (`status: "wip"`), whose
 * firmware is built but not released; a demo board without firmware (example-blink) is skipped.
 * A pack that fetches its driver is audited against our compatibility layer; the fetched modules count as external.
 * A board that runs someone else's MicroPython (the micro:bit) has an api.json written by hand from that
 * firmware's documentation, and its templates are held to it the same way.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import {
  auditBlocks,
  compatModules,
  compatTarget,
  driverModuleName,
  EXTERNAL_MODULES,
  fetchedModuleNames,
  formatProblems,
  loadBundledBoards,
  loadBundledPacks,
  moduleFromPython,
  packAppliesToBoard,
} from '../src/index.ts'
import { BOARDS_DIR } from './helpers.js'

const boards = loadBundledBoards()
/** Boards that run another board's firmware: audited against that board's api.json. */
const SHARED_FIRMWARE = {
  'example-blink': 'spotpear-c3-minitv-144',
  'nanoesp32-c6': 'esp32-c6-devkitc-1',
  'freenove-esp32-s3-wroom-lite': 'esp32-s3-devkitc-1',
  'yd-esp32-s3': 'esp32-s3-devkitc-1',
  'xiao-esp32s3': 'esp32-s3-devkitc-1',
  'freenove-esp32-wroom': 'esp32-wroom-32e',
}
/** Boards whose api.json describes a MicroPython that is not MakerBlocks', written by hand. */
const WRITTEN_BY_HAND = ['bbc-microbit']
const apiOf = (board) =>
  board.api ?? (SHARED_FIRMWARE[board.id] ? boards.find((b) => b.id === SHARED_FIRMWARE[board.id]).api : null)

test('the hats of every bundled board are its own: their names carry its device id', () => {
  for (const { id, manifest, blocks } of boards)
    for (const { opcode, python } of blocks.hats) {
      expect(opcode, id).toMatch(new RegExp(`^event_when${manifest.deviceId}`))
      if (python.hat.suffixKey)
        expect(python.hat.suffixKey, id).toMatch(new RegExp(`^event_when${manifest.deviceId}`))
    }
})

describe('bundled boards against their api.json', () => {
  for (const board of boards) {
    const apiFile = path.join(BOARDS_DIR, board.id, 'api.json')
    // a board sharing another's images carries that board's firmware section (stage --shared-by) but no api.json
    const byHand = WRITTEN_BY_HAND.includes(board.id)
    // a work-in-progress board has its firmware in board-firmware/boards/ but no release yet: no firmware block, and
    // the api.json that `make api-<BOARD>` writes (make check-api compares the two)
    const wip = board.manifest.status === 'wip' && !board.manifest.firmware
    const own = (board.manifest.firmware?.apiVersion !== undefined || wip) && !SHARED_FIRMWARE[board.id]
    test(`${board.id}: ${byHand ? 'has an api.json written by hand' : wip ? 'is a work in progress with an api.json' : own ? 'has an api.json' : SHARED_FIRMWARE[board.id] ? `runs the ${SHARED_FIRMWARE[board.id]} firmware` : 'has no firmware API'}`, () => {
      expect(fs.existsSync(apiFile)).toBe(own || byHand)
      // a board whose manifest names the board it shares the firmware with (connection.probe.board) has that one's API
      const named = board.manifest.connection.probe?.board
      if (named) expect(named).toBe(SHARED_FIRMWARE[board.id])
      expect(board.api === null).toBe(!own && !byHand && !named)
      // The manifest describes the released images; api.json describes the source, which gets new functions first and
      // reaches users with the next release (the editor greys what the connected board's own API lacks). So api.json
      // may be ahead of the release within the same major version, never behind it.
      if (own && !wip) {
        const [major, minor] = board.api.apiVersion.split('.').map(Number)
        const [releasedMajor, releasedMinor] = board.manifest.firmware.apiVersion.split('.').map(Number)
        expect(major).toBe(releasedMajor)
        expect(minor).toBeGreaterThanOrEqual(releasedMinor)
      }
      // its firmware is its maker's, installed unchanged: it names no API version of ours
      if (byHand) expect(board.manifest.firmware?.apiVersion).toBeUndefined()
    })
    const api = apiOf(board)
    if (!api) continue
    test(`${board.id}: every block template resolves against the API`, () => {
      const problems = auditBlocks(board.blocks, api, {
        module: board.manifest.python.module,
        extra: board.manifest.python.setup ? { 'manifest.python.setup': board.manifest.python.setup } : {},
      })
      expect(formatProblems(problems)).toBe('')
    })
  }
})

/**
 * A pack's catalogue without the blocks that a board is not offered.
 * @param {object} board - a bundled board
 * @param {object} blocks - the pack's catalogue
 * @returns {object} the blocks whose `requires` the board meets
 */
const blocksFor = (board, blocks) => ({
  ...blocks,
  categories: blocks.categories.map((category) => ({
    ...category,
    blocks: category.blocks.filter(
      (block) => block === '---' || (block.requires ?? []).every((f) => board.manifest.features.includes(f)),
    ),
  })),
})

describe('bundled packs against the boards they apply to', () => {
  for (const pack of loadBundledPacks()) {
    for (const board of boards) {
      const api = apiOf(board)
      if (!api || !packAppliesToBoard(pack.pack, board.id)) continue
      test(`${pack.id} on ${board.id}`, () => {
        const modules =
          pack.driver && pack.pack.driver
            ? { [driverModuleName(pack.pack.driver)]: moduleFromPython(pack.driver) }
            : {}
        // A pack that fetches its driver: calls into our compatibility layer are audited against its source; the
        // fetched modules are not in the repository, so calls into them are not checked here (the driver
        // importer's draft step reads them).
        const compat = compatModules(compatTarget(board.manifest))
        for (const name of pack.pack.fetch?.compat ?? []) modules[name] = moduleFromPython(compat[name])
        const externalModules = [...EXTERNAL_MODULES, ...fetchedModuleNames(pack.pack)]
        const problems = auditBlocks(blocksFor(board, pack.blocks), api, {
          module: board.manifest.python.module,
          modules,
          externalModules,
        })
        expect(formatProblems(problems)).toBe('')
      })
    }
  }
})
