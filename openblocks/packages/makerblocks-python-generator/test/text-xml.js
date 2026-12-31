/** Small programs for the C3 MiniTV as block XML, for the tests of what is typed (text-values.test.js). */
import { xml } from './helpers.js'

const LIST = 'things'
/** The name of the list in the program. */
export const ITEM_LIST = LIST

const names = [
  'score',
  'code',
  'more',
  'right',
  'same',
  'won',
  'first',
  'second',
  'total',
  'a',
  'b',
  'ink',
  'to number',
  'x',
  'lost',
  't',
]
const field = (name, of, type = '') =>
  `<field name="${name}" id="${of.replace(' ', '_')}" variabletype="${type}">${of}</field>`

// A block as `{block, wrap}`: its XML, and the same with `@` where the next block goes.
const made = (type, inner) => ({
  block: `<block type="${type}">${inner}</block>`,
  wrap: `<block type="${type}">${inner}<next>@</next></block>`,
})

// An input: a block, or a number as it is typed.
export const value = (name, of) =>
  `<value name="${name}">${typeof of === 'string' ? `<shadow type="math_number"><field name="NUM">${of}</field></shadow>` : of.block}</value>`

export const text = (of) => ({ block: `<shadow type="text"><field name="TEXT">${of}</field></shadow>` })
export const variable = (of) => made('data_variable', field('VARIABLE', of))
export const set = (of, to) => made('data_setvariableto', field('VARIABLE', of) + value('VALUE', to))
export const letterOf = (n, of) => made('operator_letter_of', value('LETTER', n) + value('STRING', of))
export const lengthOf = (of) => made('operator_length', value('STRING', of))
export const op = (type, a, b) => {
  const [first, second] = /add|subtract|multiply|divide|mod/.test(type)
    ? ['NUM1', 'NUM2']
    : type === 'operator_join'
      ? ['STRING1', 'STRING2']
      : ['OPERAND1', 'OPERAND2']
  return made(type, value(first, a) + value(second, b))
}
export const list = (type, inputs) =>
  made(
    type,
    field('LIST', LIST, 'list') +
      Object.entries(inputs)
        .map(([name, of]) => value(name, of))
        .join(''),
  )
export const call = (type, variables, inputs) =>
  made(
    type,
    Object.entries(variables)
      .map(([name, of]) => field(name, of))
      .join('') +
      Object.entries(inputs)
        .map(([name, of]) => value(name, of))
        .join(''),
  )
export const ask = (then) =>
  made(
    'control_if',
    `<value name="CONDITION"><block type="sensing_mousedown"></block></value><statement name="SUBSTACK">${then.block}</statement>`,
  )

// The XML of a program: the blocks one after the other under "when board starts".
export const program = (...blocks) => {
  const stack = blocks.reduceRight((next, { block, wrap }) => (next ? wrap.replace('@', () => next) : block), '')
  return xml(
    `<variables>${names.map((name) => `<variable type="" id="${name.replace(' ', '_')}">${name}</variable>`).join('')}` +
      `<variable type="list" id="${LIST}">${LIST}</variable></variables>` +
      `<block type="event_whenmakerblocksbegin" x="0" y="0"><next>${stack}</next></block>`,
  )
}
