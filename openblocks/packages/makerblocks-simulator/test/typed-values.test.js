/** The helpers that the Python generator puts into a program (its src/text-values.ts), run by MicroPython. */
import { expect, test } from 'vitest'
import { addHelper, HELPER_NAMES } from '../../makerblocks-python-generator/src/text-values.ts'
import { circuitWith, run } from './helpers.js'

const functions = {}
HELPER_NAMES.forEach((name) => addHelper(functions, name))

test('texts are read as the stage reads them', async () => {
  const cases = [
    ['to_number("007") + 1', '8'],
    ['to_number("1.50") + 1', '2.5'],
    ['to_number(" 5 ")', '5'],
    ['to_number("+5")', '5'],
    ['to_number(".5")', '0.5'],
    ['to_number("1e3")', '1000.0'],
    ['to_number("hello")', '0'],
    ['to_number("")', '0'],
    ['to_number(2.5)', '2.5'],
    ['compare_values("007", 7)', '0'],
    ['compare_values("1234", 1234)', '0'],
    ['compare_values("10", "9") > 0', 'True'],
    ['compare_values("b", "a") > 0', 'True'],
    ['compare_values("hello", 0) == 0', 'False'],
    ['compare_values("", "")', '0'],
    ['compare_values("0901234567890123456789", "901234567890123456789")', '0'],
    ['place_in_list([1, "05", "x"], 5)', '2'],
    ['place_in_list([1, "05", "x"], "x")', '3'],
    ['place_in_list([1], 2)', '0'],
    ['to_color("#ff0000") == 0xff0000', 'True'],
    ['to_color("16711680") == 0xff0000', 'True'],
    ['to_color(0xff0000) == 0xff0000', 'True'],
    ['rgb_color(255, 0, 7) == 0xff0007', 'True'],
    ['rgb_color(300, -4, 7.9) == 0xff0007', 'True'],
  ]
  const asks = cases.map(([ask]) => `print(${ask})`)
  const { end, printed } = await run(circuitWith([]), `${Object.values(functions).join('\n')}\n${asks.join('\n')}`)
  expect(end.error).toBe(null)
  expect(cases.map(([ask], i) => [ask, printed[i]])).toEqual(cases)
})
