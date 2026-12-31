// Ported from openblock-blocks/generators/python/operator.js
import type { Block } from 'blockly/core'
import type { PythonBlockHandler, PythonGenerator } from '../generator'
import { PyOrder } from '../order'
import { isNumeric, keptAs, literalText } from '../text-values'
import { fieldValue, isNumberCode } from './helpers'

/** Blocks that give a text, or a list, whose length is that of its items. */
const ALWAYS_TEXT = ['text', 'operator_join', 'operator_letter_of', 'data_listcontents']

export default function registerOperator(generator: PythonGenerator): void {
  const forBlock = generator.forBlock

  /**
   * The text whose letters are asked for. What is not known to be one may be a number, which has none in Python.
   * @param block - a block with a `STRING`
   * @param gen - the generator
   * @param order - precedence of what is done with it
   * @returns its code
   */
  const textCode = (block: Block, gen: PythonGenerator, order: number): string => {
    const value = block.getInputTargetBlock('STRING')
    if (!value || ALWAYS_TEXT.includes(value.type)) return gen.valueToCode(block, 'STRING', order) || "''"
    return `str(${gen.valueToCode(block, 'STRING', PyOrder.NONE)})`
  }

  const arithmetic: PythonBlockHandler = function (block, gen) {
    const oplist: Record<string, [string, number]> = {
      operator_add: [' + ', PyOrder.ADDITIVE],
      operator_subtract: [' - ', PyOrder.ADDITIVE],
      operator_multiply: [' * ', PyOrder.MULTIPLICATIVE],
      operator_divide: [' / ', PyOrder.MULTIPLICATIVE],
    }
    const [op, order] = oplist[block.type]
    // Numeric value.
    const argument0 = gen.numberToCode(block, 'NUM1', order) || '0'
    const argument1 = gen.numberToCode(block, 'NUM2', order) || '0'
    const code = argument0 + op + argument1
    return [code, order]
  }
  forBlock.operator_arithmetic = arithmetic
  forBlock.operator_add = arithmetic
  forBlock.operator_subtract = arithmetic
  forBlock.operator_multiply = arithmetic
  forBlock.operator_divide = arithmetic

  forBlock.operator_random = function (block, gen) {
    // NOTE: the old handler does not add `import random` to imports_. Preserved.
    const arg0 = gen.numberToCode(block, 'FROM', PyOrder.FUNCTION_CALL) || '0'
    const arg1 = gen.numberToCode(block, 'TO', PyOrder.FUNCTION_CALL) || '0'
    const code = `random.randint(${arg0}, ${arg1})`
    return [code, PyOrder.FUNCTION_CALL]
  }

  const compare: PythonBlockHandler = function (block, gen) {
    const oplist: Record<string, string> = {
      operator_gt: ' > ',
      operator_equals: ' == ',
      operator_lt: ' < ',
    }
    const op = oplist[block.type]
    const order = PyOrder.RELATIONAL
    const sides = ['OPERAND1', 'OPERAND2']
    const typedOf = (name: string): string | null => {
      const value = block.getInputTargetBlock(name)
      return value?.type === 'text' ? fieldValue(value, 'TEXT') : null
    }
    const mayBeText = (name: string) =>
      typedOf(name) === null && gen.texts_.mayHold(block.getInputTargetBlock(name), 'number')
    // A word is only ever compared as a text, which Python does by itself.
    const isWord = (name: string) => {
      const text = typedOf(name)
      return text !== null && text !== '' && !isNumeric(text)
    }
    if (sides.some(mayBeText) && !sides.some(isWord)) {
      const [a, b] = sides.map((name) => keptAs(gen.valueToCode(block, name, PyOrder.NONE) || "''"))
      gen.help_('compare_values')
      return [`compare_values(${a}, ${b})${op}0`, order]
    }
    const [arg0, arg1] = sides.map((name) => {
      const code = gen.valueToCode(block, name, order)
      const text = literalText(code)
      if (text === '') return '0'
      return text !== null && isNumeric(text) ? String(Number(text)) : code
    })
    return [arg0 + op + arg1, order]
  }
  forBlock.operator_compare = compare
  forBlock.operator_gt = compare
  forBlock.operator_equals = compare
  forBlock.operator_lt = compare

  const operation: PythonBlockHandler = function (block, gen) {
    const oplist: Record<string, string> = {
      operator_and: ' and ',
      operator_or: ' or ',
    }
    const order = block.type === 'operator_and' ? PyOrder.LOGICAL_AND : PyOrder.LOGICAL_OR
    const arg0 = gen.valueToCode(block, 'OPERAND1', order) || '0'
    const arg1 = gen.valueToCode(block, 'OPERAND2', order) || '0'
    const op = oplist[block.type]
    const code = arg0 + op + arg1
    return [code, order]
  }
  forBlock.operator_operation = operation
  forBlock.operator_and = operation
  forBlock.operator_or = operation

  forBlock.operator_not = function (block, gen) {
    // Negation.
    const order = PyOrder.LOGICAL_NOT
    // LEGACY: the default is lowercase 'false' (not valid Python). Preserved.
    const arg0 = gen.valueToCode(block, 'OPERAND', order) || 'false'
    const code = `not ${arg0}`
    return [code, order]
  }

  forBlock.operator_join = function (block, gen) {
    // Old code: Blockly.Python.ORDER_UNARY_PREFIX (undefined) -> see PyOrder.LEGACY_UNDEFINED
    const order = PyOrder.LEGACY_UNDEFINED
    const arg0 = gen.valueToCode(block, 'STRING1', order) || "''"
    const arg1 = gen.valueToCode(block, 'STRING2', order) || "''"
    const code = `str(${arg0}) + str(${arg1})`
    return [code, PyOrder.ADDITIVE]
  }

  forBlock.operator_letter_of = function (block, gen) {
    const arg0 = textCode(block, gen, PyOrder.UNARY_SIGN)
    let arg1: string | number = gen.numberToCode(block, 'LETTER', PyOrder.MEMBER) || '0'
    // Arg is a number
    if (isNumberCode(arg1)) {
      arg1 = Number(arg1) - 1
    } else {
      arg1 = `${arg1} - 1`
    }
    const code = `${arg0}[${arg1}]`
    return [code, PyOrder.MEMBER]
  }

  forBlock.operator_length = function (block, gen) {
    const arg0 = textCode(block, gen, PyOrder.FUNCTION_CALL)
    const code = `len(${arg0})`
    return [code, PyOrder.FUNCTION_CALL]
  }

  forBlock.operator_contains = function (block, gen) {
    const order = PyOrder.FUNCTION_CALL
    const arg0 = gen.valueToCode(block, 'STRING1', order) || "''"
    const arg1 = gen.valueToCode(block, 'STRING2', order) || '0'
    const code = `str(${arg0}).find(str(${arg1})) > -1`
    return [code, PyOrder.RELATIONAL]
  }

  forBlock.operator_mod = function (block, gen) {
    const order = PyOrder.MULTIPLICATIVE
    const arg0 = gen.numberToCode(block, 'NUM1', order) || '0'
    const arg1 = gen.numberToCode(block, 'NUM2', order) || '0'
    const code = `${arg0} % ${arg1}`
    return [code, order]
  }

  forBlock.operator_round = function (block, gen) {
    // Old code: Blockly.Python.ORDER_UNARY_POSTFIX (undefined) -> see PyOrder.LEGACY_UNDEFINED
    const order = PyOrder.LEGACY_UNDEFINED
    const arg0 = gen.numberToCode(block, 'NUM', order) || '0'
    const code = `round(${arg0})`
    return [code, PyOrder.FUNCTION_CALL]
  }

  forBlock.operator_mathop = function (block, gen) {
    const mode = fieldValue(block, 'OPERATOR')
    const arg0 = gen.numberToCode(block, 'NUM', PyOrder.FUNCTION_CALL) || '0'
    gen.imports_.math = 'import math'
    let code = ''
    let order: number = PyOrder.FUNCTION_CALL
    switch (mode) {
      case 'abs':
        code = `math.fabs(${arg0})`
        break
      case 'floor':
        code = `math.floor(${arg0})`
        break
      case 'ceiling':
        code = `math.ceil(${arg0})`
        break
      case 'sqrt':
        code = `math.sqrt(${arg0})`
        break
      case 'sin':
        code = `math.sin(${arg0} / 180.0 * math.pi)`
        break
      case 'cos':
        code = `math.cos(${arg0} / 180.0 * math.pi)`
        break
      case 'tan':
        code = `math.tan(${arg0} / 180.0 * math.pi)`
        break
      case 'asin':
        code = `math.asin(${arg0}) / math.pi * 180`
        order = PyOrder.MULTIPLICATIVE
        break
      case 'acos':
        // LEGACY: the old generator emits acosh (hyperbolic) for acos. Preserved.
        code = `math.acosh(${arg0}) / math.pi * 180`
        order = PyOrder.MULTIPLICATIVE
        break
      case 'atan':
        code = `math.atan(${arg0}) / math.pi * 180`
        order = PyOrder.MULTIPLICATIVE
        break
      case 'ln':
        code = `math.log(${arg0})`
        break
      case 'log':
        code = `math.log(${arg0}, 10)`
        break
      case 'e ^':
        code = `math.exp(${arg0})`
        break
      case '10 ^':
        code = `math.pow(10, ${arg0})`
        break
    }
    return [code, order]
  }
}
