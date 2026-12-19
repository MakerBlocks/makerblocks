/**
 * The workspace fixtures (test/fixtures/workspaces: `NN.xml` and the reviewed Python `NN.expected.py`) and the
 * opcodes whose Python deliberately differs from the hand-written C3 handlers (test/fixtures/intentional-changes.json,
 * TODO 37: the C3 blocks retargeted to the board's own API).
 */
import fs from 'node:fs'
import path from 'node:path'
import { FIXTURES_DIR } from './helpers.js'

/** The workspace fixtures' folder. */
export const WORKSPACES_DIR = path.join(FIXTURES_DIR, 'workspaces')

export const INTENTIONAL_CHANGES = JSON.parse(
  fs.readFileSync(path.join(FIXTURES_DIR, 'intentional-changes.json'), 'utf8'),
)
/** The changed opcodes. */
export const CHANGED_OPCODES = new Set(INTENTIONAL_CHANGES.changes.map((c) => c.opcode))

/**
 * Whether a workspace XML uses an opcode with an intentional change.
 * @param {string} xmlText - workspace XML
 * @returns {boolean} true when at least one changed opcode appears
 */
export const usesChangedOpcode = (xmlText) =>
  [...xmlText.matchAll(/type="([A-Za-z0-9_]+)"/g)].some((m) => CHANGED_OPCODES.has(m[1]))

/**
 * The workspace fixtures.
 * @returns {string[]} their XML file names, sorted
 */
export const fixtureFiles = () =>
  fs
    .readdirSync(WORKSPACES_DIR)
    .filter((f) => f.endsWith('.xml'))
    .sort()

/**
 * A workspace fixture.
 * @param {string} file - the fixture's XML file name
 * @returns {{xmlText: string, expected: ?string, expectedFile: string, changed: boolean}} the XML, the expected
 * Python (null when the file is missing), its path, and whether the XML uses a changed opcode
 */
export function loadFixture(file) {
  const xmlText = fs.readFileSync(path.join(WORKSPACES_DIR, file), 'utf8')
  const expectedFile = path.join(WORKSPACES_DIR, file.replace(/\.xml$/, '.expected.py'))
  const expected = fs.existsSync(expectedFile) ? fs.readFileSync(expectedFile, 'utf8') : null
  return { xmlText, expected, expectedFile, changed: usesChangedOpcode(xmlText) }
}
