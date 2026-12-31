// Ported from openblock-blocks/generators/python/data.js
import type { Block } from 'blockly/core'
import type { PythonGenerator } from '../generator'
import { PyOrder } from '../order'
import { keptAs } from '../text-values'
import { fieldValue } from './helpers'

export default function registerData(generator: PythonGenerator): void {
  const forBlock = generator.forBlock
  const VARIABLE = generator.Blockly.Names.NameType.VARIABLE
  const varName = (gen: PythonGenerator, block: Block, field: string): string =>
    gen.nameDB_.getName(fieldValue(block, field), VARIABLE)
  const itemCode = (block: Block, gen: PythonGenerator): string =>
    keptAs(gen.valueToCode(block, 'ITEM', PyOrder.ADDITIVE) || '0')
  /**
   * Whether an item is looked for by comparing it with each of a list, as one of them may be a text that is a number.
   * @param block - the block that looks for it
   * @param gen - the generator
   * @returns true when Python's own search could miss it
   */
  const isCompared = (block: Block, gen: PythonGenerator): boolean =>
    gen.texts_.mayKeepText(fieldValue(block, 'LIST')) ||
    gen.texts_.mayHold(block.getInputTargetBlock('ITEM'), 'number')

  forBlock.data_variable = function (block, gen) {
    return [varName(gen, block, 'VARIABLE'), PyOrder.ATOMIC]
  }

  forBlock.data_setvariableto = function (block, gen) {
    const name = varName(gen, block, 'VARIABLE')
    if (name === 'unnamed') {
      return ''
    }
    const arg0 = keptAs(gen.valueToCode(block, 'VALUE', PyOrder.ADDITIVE) || '0')
    return `${name} = ${arg0}\n`
  }

  forBlock.data_changevariableby = function (block, gen) {
    const arg0 = gen.numberToCode(block, 'VALUE', PyOrder.ADDITIVE) || '0'
    const name = varName(gen, block, 'VARIABLE')
    if (name === 'unnamed') {
      return ''
    }
    if (gen.texts_.mayKeepText(fieldValue(block, 'VARIABLE'))) {
      gen.help_('to_number')
      return `${name} = to_number(${name}) + ${arg0}\n`
    }
    return `${name} += ${arg0}\n`
  }

  forBlock.data_showvariable = function () {
    return ''
  }

  forBlock.data_hidevariable = function () {
    return ''
  }

  forBlock.data_listcontents = function (block, gen) {
    return [varName(gen, block, 'LIST'), PyOrder.ATOMIC]
  }

  forBlock.data_addtolist = function (block, gen) {
    const item = itemCode(block, gen)
    const name = varName(gen, block, 'LIST')
    if (name === 'unnamed') {
      return ''
    }
    return `${name}.append(${item})\n`
  }

  forBlock.data_deleteoflist = function (block, gen) {
    const index = gen.numberToCode(block, 'INDEX', PyOrder.ADDITIVE) || '0'
    const name = varName(gen, block, 'LIST')
    if (name === 'unnamed') {
      return ''
    }
    return `del ${name}[${index} - 1]\n`
  }

  forBlock.data_deletealloflist = function (block, gen) {
    const name = varName(gen, block, 'LIST')
    if (name === 'unnamed') {
      return ''
    }
    return `del ${name}[0:]\n`
  }

  forBlock.data_insertatlist = function (block, gen) {
    const item = itemCode(block, gen)
    const index = gen.numberToCode(block, 'INDEX', PyOrder.ADDITIVE) || '0'
    const name = varName(gen, block, 'LIST')
    if (name === 'unnamed') {
      return ''
    }
    return `${name}.insert(${index} - 1, ${item})\n`
  }

  forBlock.data_replaceitemoflist = function (block, gen) {
    const item = itemCode(block, gen)
    const index = gen.numberToCode(block, 'INDEX', PyOrder.ADDITIVE) || '0'
    const name = varName(gen, block, 'LIST')
    if (name === 'unnamed') {
      return ''
    }
    return `${name}[${index} - 1] = ${item}\n`
  }

  forBlock.data_itemoflist = function (block, gen) {
    const index = gen.numberToCode(block, 'INDEX', PyOrder.ADDITIVE) || '0'
    const name = varName(gen, block, 'LIST')
    return [`${name}[${index} - 1]`, PyOrder.ATOMIC]
  }

  forBlock.data_itemnumoflist = function (block, gen) {
    const item = itemCode(block, gen)
    const name = varName(gen, block, 'LIST')
    if (isCompared(block, gen)) {
      gen.help_('place_in_list')
      return [`place_in_list(${name}, ${item})`, PyOrder.FUNCTION_CALL]
    }
    return [`${name}.index(${item}) + 1`, PyOrder.UNARY_SIGN]
  }

  forBlock.data_lengthoflist = function (block, gen) {
    const name = varName(gen, block, 'LIST')
    return [`len(${name})`, PyOrder.ATOMIC]
  }

  forBlock.data_listcontainsitem = function (block, gen) {
    const item = itemCode(block, gen)
    const name = varName(gen, block, 'LIST')
    if (isCompared(block, gen)) {
      gen.help_('place_in_list')
      return [`place_in_list(${name}, ${item}) > 0`, PyOrder.RELATIONAL]
    }
    return [`${item} in ${name}`, PyOrder.RELATIONAL]
  }

  forBlock.data_showlist = function () {
    return ''
  }

  forBlock.data_hidelist = function () {
    return ''
  }
}
