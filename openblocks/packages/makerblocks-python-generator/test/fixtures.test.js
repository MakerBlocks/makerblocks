/**
 * Golden workspaces: every fixture of test/fixtures/workspaces is loaded into a headless scratch-blocks 2 workspace,
 * run through the generator and compared byte-for-byte with its reviewed Python (`NN.expected.py`). Set
 * WRITE_EXPECTED=1 to (re)write those files from the current generator, then review the diff by eye.
 */
import fs from 'node:fs'
import { describe, test, expect } from 'vitest'
import { createPythonGenerator } from '../src/index.ts'
import { generate } from './helpers.js'
import { fixtureFiles, loadFixture } from './workspace-fixtures.js'

const files = fixtureFiles()

describe('golden workspace fixtures', () => {
  test('the fixtures are present', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  for (const file of files) {
    const fixture = loadFixture(file)
    test(file, () => {
      const generator = createPythonGenerator()
      const actual = generate(generator, fixture.xmlText)
      if (process.env.WRITE_EXPECTED) {
        fs.writeFileSync(fixture.expectedFile, actual)
        fixture.expected = actual
      }
      expect(fixture.expected, `${fixture.expectedFile} is missing`).not.toBeNull()
      expect(actual).toBe(fixture.expected)
    })
  }

  test('the same generator instance can be reused across workspaces', () => {
    const generator = createPythonGenerator()
    for (const file of files) {
      const fixture = loadFixture(file)
      expect(generate(generator, fixture.xmlText)).toBe(fixture.expected)
    }
  })
})
