/**
 * Arrays and images as block values: the argument types `array` and `image`, a reporter's `gives`, and the bundled
 * Arrays pack that uses them.
 */
import { describe, expect, test } from 'vitest'
import { getBundledBoard, getBundledPack, toDeviceInfo, validateBlocks } from '../src/index.ts'

const catalogue = (block) => ({
  categories: [{ id: 'cat', name: 'Cat', color1: '#111111', color2: '#222222', color3: '#333333', blocks: [block] }],
})
const gray = {
  opcode: 'gray',
  blockType: 'reporter',
  text: '[IMAGE] in gray',
  arguments: { IMAGE: { type: 'image' } },
  gives: 'image',
  python: { code: '${IMAGE=None}.gray()' },
}

describe('array and image values', () => {
  test('a reporter that takes and gives an image is valid, and says so to the VM', () => {
    const { ok, value, errors } = validateBlocks(catalogue(gray))
    expect(errors ?? []).toEqual([])
    expect(ok).toBe(true)
    const [category] = toDeviceInfo(getBundledBoard('spotpear-c3-minitv-144').manifest, value)
    expect(category.blocks[0]).toMatchObject({ outputType: 'picture', arguments: { IMAGE: { type: 'picture' } } })
  })

  test('only a reporter gives a value, and only an array or an image', () => {
    const messages = (block) => JSON.stringify(validateBlocks(catalogue(block)).errors)
    expect(messages({ ...gray, blockType: 'command' })).toContain('only a reporter gives a value')
    expect(messages({ ...gray, gives: 'number' })).toContain('gives')
  })

  test('the Arrays pack runs on every board; its sockets take arrays', () => {
    const pack = getBundledPack('arrays')
    expect(pack.pack.boards).toEqual(['*'])
    const [category] = toDeviceInfo(getBundledBoard('spotpear-c3-minitv-144').manifest, pack.blocks)
    const block = (opcode) => category.blocks.find((b) => b.opcode === opcode)
    expect(block('make2').outputType).toBe('array')
    expect(block('row').outputType).toBe('array')
    expect(block('get2').outputType).toBeUndefined()
    expect(block('get2').arguments.ARRAY).toEqual({ type: 'array' })
    expect(block('get2').arguments.X.defaultValue).toBe(1)
  })
})
