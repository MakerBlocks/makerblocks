/**
 * What is typed stays as it was typed until something calculates or compares with it (src/text-values.ts). The
 * programs run in the simulator's MicroPython too: packages/makerblocks-simulator/test/typed-values.test.js.
 */
import { describe, expect, test } from 'vitest'
import { createPythonGenerator } from '../src/index.ts'
import { generate } from './helpers.js'
import {
  ask,
  call,
  ITEM_LIST,
  letterOf,
  lengthOf,
  list,
  op,
  program,
  set,
  text,
  value,
  variable,
} from './text-xml.js'

const bodyOf = (...blocks) => {
  const code = generate(createPythonGenerator(), program(...blocks))
  return code.slice(code.indexOf('init_display()\n\n') + 'init_display()\n\n'.length)
}
const codeOf = (...blocks) => generate(createPythonGenerator(), program(...blocks))

describe('what is typed into a variable', () => {
  test.each([
    ['5', '5'],
    ['-0.5', '-0.5'],
    ['11100111', '11100111'],
    ['007', "'007'"],
    ['1.50', "'1.50'"],
    ['0901234567890123456789', "'0901234567890123456789'"],
    ['12345678901234567890', "'12345678901234567890'"],
    ['+5', "'+5'"],
    ['', "''"],
    ['hello', "'hello'"],
    ['Infinity', "'Infinity'"],
  ])('%s', (typed, kept) => {
    expect(bodyOf(set('code', text(typed)))).toBe(`code = ${kept}\n`)
  })

  test('an ordinary score needs no helper', () => {
    const code = codeOf(
      set('score', text('0')),
      set('score', op('operator_add', variable('score'), '1')),
      set('won', op('operator_gt', variable('score'), text('10'))),
    )
    expect(code).toContain('score = (score + 1)\n')
    expect(code).toContain('won = (score > 10)\n')
    expect(code).not.toContain('def ')
  })

  test('a text is read as a number only where one is wanted', () => {
    const body = bodyOf(
      set('code', text('007')),
      set('more', op('operator_add', variable('code'), '1')),
      set('right', op('operator_equals', variable('code'), text('7'))),
      set('same', op('operator_equals', variable('code'), text('hello'))),
      call('data_changevariableby', { VARIABLE: 'code' }, { VALUE: '2' }),
    )
    expect(body).toContain('more = (to_number(code) + 1)\n')
    expect(body).toContain('right = (compare_values(code, 7) == 0)\n')
    expect(body).toContain("same = (code == 'hello')\n")
    expect(body).toContain('code = to_number(code) + 2\n')
  })

  test('a variable that takes over such a text is read too', () => {
    const body = bodyOf(
      set('total', op('operator_add', variable('second'), '1')),
      set('second', variable('first')),
      set('first', text('05')),
    )
    expect(body).toContain('total = (to_number(second) + 1)\n')
  })

  test('a number has letters and a length', () => {
    const body = bodyOf(
      set('code', text('11100111')),
      set('a', letterOf('1', variable('code'))),
      set('b', lengthOf(variable('code'))),
    )
    expect(body).toContain('a = str(code)[0]\n')
    expect(body).toContain('b = len(str(code))\n')
  })

  test('a colour that a variable holds is read where something is drawn', () => {
    const body = bodyOf(
      set('ink', text('#ff0000')),
      call('makerblocks_display_drawPixel', {}, { X: '1', Y: '2', COLOR: variable('ink') }),
    )
    expect(body).toBe("ink = '#ff0000'\ndraw_pixel(1, 2, to_color(ink))\n")
  })

  test('the level of a pin is a number, also as a letter of a text', () => {
    const body = bodyOf(call('makerblocks_pin_setDigitalOutput', {}, { PIN: '2', LEVEL: letterOf('3', text('101')) }))
    expect(body).toBe("set_pin(2, to_number('101'[2]))\n")
  })

  test('no variable takes the name of a helper', () => {
    const code = codeOf(set('to number', text('05')), set('total', op('operator_add', variable('to number'), '1')))
    expect(code).toContain('total = (to_number(to_number2) + 1)\n')
  })
})

describe('what is typed into a list', () => {
  test('is looked for as it was typed, or as a number', () => {
    const plain = codeOf(
      list('data_addtolist', { ITEM: text('5') }),
      set('x', list('data_listcontainsitem', { ITEM: text('5') })),
    )
    expect(plain).toContain(`${ITEM_LIST}.append(5)\n`)
    expect(plain).toContain(`x = (5 in ${ITEM_LIST})\n`)
    const typed = codeOf(
      list('data_addtolist', { ITEM: text('05') }),
      set('x', list('data_listcontainsitem', { ITEM: text('5') })),
    )
    expect(typed).toContain(`${ITEM_LIST}.append('05')\n`)
    expect(typed).toContain(`x = (place_in_list(${ITEM_LIST}, 5) > 0)\n`)
  })
})

describe('blocks that only the stage has', () => {
  const hat = `<block type="event_whenflagclicked" x="400" y="0"><next>${set('lost', text('1')).block}</next></block>`
  const say = {
    block: `<block type="looks_say">${value('MESSAGE', text('hi'))}</block>`,
    wrap: `<block type="looks_say">${value('MESSAGE', text('hi'))}<next>@</next></block>`,
  }

  test('a hat is left out with its script, and the program stays', () => {
    const code = generate(createPythonGenerator(), program(set('x', text('1'))).replace('</xml>', `${hat}</xml>`))
    expect(code).toContain('# ✗ event_whenflagclicked: a block of the stage, a board leaves it out\n')
    expect(code).toContain('\nx = 1\n')
    expect(code).not.toContain('lost = 1')
  })

  test('a statement does nothing, and a value is 0 or False', () => {
    const generator = createPythonGenerator()
    generator.stageOnly = (block) => `not here: ${block.type}`
    const code = generate(
      generator,
      program(say, ask(say), set('t', { block: '<block type="sensing_timer"></block>' })),
    )
    expect(code).toContain('pass  # ✗ looks_say: not here: looks_say\n')
    expect(code).toContain('if False:\n  pass  # ✗ looks_say: not here: looks_say\n')
    expect(code).toContain('# ✗ sensing_mousedown: ')
    expect(code).toContain('t = 0\n')
  })
})
