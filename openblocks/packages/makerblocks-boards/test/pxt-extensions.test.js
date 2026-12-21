/**
 * The MakeCode extensions MakerBlocks writes itself (pxt/<name>/ at the repository root, pxt/README.md) and their
 * editor packs (packs/pxt-<name>/): both offer the same blocks, by the same ids (MakeCode's blockId
 * `<prefix>_<opcode>`), with the same words. Only the editor's blocks name an I2C bus (MakeCode has one), so the
 * words " on I2C [ENGINE]" may be the editor's alone.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { getBundledPack } from '../src/index.ts'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PXT = path.resolve(HERE, '../../../../pxt')
const extensions = fs
  .readdirSync(PXT, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

/**
 * A block's words with its inputs as "[]": `set expander %n pin %pin` and `set expander [N] pin [PIN]` alike.
 * @param {string} text - the block's text, MakeCode's or the pack's
 * @returns {string} the words to compare
 */
const words = (text) =>
  text
    .replace(/[%$]\w+/g, '[]')
    .replace(/\[[A-Z0-9_]+\]/g, '[]')
    .replace(/ on I2C \[\]/, '')
    .replace(/\|/g, ' ')
    .trim()

/**
 * The blocks of a MakeCode extension: every `//% blockId=... block="..."` of its TypeScript files.
 * @param {string} dir - the extension's folder
 * @returns {Map<string, string>} opcode (the blockId after its first "_") -> the block's words
 */
const makeCodeBlocks = (dir) => {
  const pxt = JSON.parse(fs.readFileSync(path.join(dir, 'pxt.json'), 'utf8'))
  const out = new Map()
  for (const file of pxt.files.filter((f) => f.endsWith('.ts'))) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8')
    for (const m of text.matchAll(/\/\/% blockId=(\w+) block="([^"]+)"/g)) {
      out.set(m[1].slice(m[1].indexOf('_') + 1), words(m[2]))
    }
  }
  return out
}

describe('pxt/: our own MakeCode extensions', () => {
  test('there is at least the PCF8574 one', () => {
    expect(extensions).toContain('pca8574-pcf8574')
  })

  for (const name of extensions) {
    test(`${name}: the MakeCode extension and the pack pxt-${name} have the same blocks`, () => {
      const pack = getBundledPack(`pxt-${name}`)
      const editor = new Map()
      for (const category of pack.blocks.categories) {
        for (const block of category.blocks ?? [])
          if (typeof block === 'object') editor.set(block.opcode, words(block.text))
      }
      // a pack's hats are block types of their own, so their opcodes are longer: event_<category>_<opcode>
      for (const hat of pack.blocks.hats ?? []) editor.set(hat.opcode.split('_').pop(), words(hat.text))
      const makeCode = makeCodeBlocks(path.join(PXT, name))
      expect([...makeCode.keys()].sort()).toEqual([...editor.keys()].sort())
      for (const [opcode, text] of makeCode) expect(editor.get(opcode), opcode).toBe(text)
    })

    test(`${name}: MIT licence, a README, and translations for the six other languages`, () => {
      const dir = path.join(PXT, name)
      const pxt = JSON.parse(fs.readFileSync(path.join(dir, 'pxt.json'), 'utf8'))
      expect(pxt.license).toBe('MIT')
      expect(pxt.files).toContain('README.md')
      for (const file of pxt.files) expect(fs.existsSync(path.join(dir, file)), file).toBe(true)
      const languages = pxt.files.filter((f) => f.startsWith('_locales/')).map((f) => f.split('/')[1].toLowerCase())
      expect(languages.sort()).toEqual(['de', 'es', 'ja', 'ko', 'zh-cn', 'zh-tw'])
    })
  }
})
