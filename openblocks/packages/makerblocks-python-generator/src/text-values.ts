/**
 * What a person types stays as it was typed until something calculates or compares with it, as on the stage: `007` is
 * three characters long and one less than 8. A number that is written the same way either way (`5`, `-0.5`) is a
 * number in the program from the start, so that most programs need nothing of this; the others (`007`, `1.50`, a text
 * joined out of digits) are read as a number where one is wanted, by the helpers here.
 */
import type { Block, Workspace } from 'blockly/core'

/** What a text may have to be read as. */
export type Reading = 'number' | 'colour'
const BOTH: readonly Reading[] = ['number', 'colour']
const NONE: readonly Reading[] = []

/** What holds what is passed to the blocks a person makes; they are not told apart. */
const ARGUMENTS = 'arguments'

const TO_NUMBER = `def to_number(value, instead=0):
  if not isinstance(value, str):
    return value
  for read in (int, float):
    try:
      return read(value)
    except ValueError:
      pass
  return instead
`

/** The helpers, each with those it needs. */
const HELPERS = {
  to_number: { needs: [], code: TO_NUMBER },
  // Above 0: a is more, below 0: less. As numbers when both are numbers, else as texts.
  compare_values: {
    needs: ['to_number'],
    code: `def compare_values(a, b):
  x = to_number(a, None)
  y = to_number(b, None)
  if x is None or y is None:
    x = str(a)
    y = str(b)
  return (x > y) - (x < y)
`,
  },
  // Where it is in a list, counted from 1; 0 when it is not there.
  place_in_list: {
    needs: ['to_number', 'compare_values'],
    code: `def place_in_list(items, value):
  for i, item in enumerate(items):
    if compare_values(item, value) == 0:
      return i + 1
  return 0
`,
  },
  to_color: {
    needs: [],
    code: `def to_color(value):
  if not isinstance(value, str):
    return value
  if value[:1] == '#':
    return int(value[1:], 16)
  return int(value)
`,
  },
  rgb_color: {
    needs: [],
    code: `def rgb_color(red, green, blue):
  color = 0
  for part in (red, green, blue):
    color = color * 256 + max(0, min(255, int(part)))
  return color
`,
  },
} as const satisfies Record<string, { needs: readonly string[]; code: string }>

export type HelperName = keyof typeof HELPERS

/** The names of the helpers, which no variable of a program may have. */
export const HELPER_NAMES = Object.keys(HELPERS) as HelperName[]

/**
 * Puts a helper into a program.
 * @param functions - the functions of the program, by name
 * @param name - which helper
 */
export function addHelper(functions: Record<string, string>, name: HelperName): void {
  for (const needed of [...HELPERS[name].needs, name] as HelperName[]) functions[needed] = HELPERS[needed].code
}

/**
 * The text of a Python string literal.
 * @param code - an operand's code
 * @returns the text between its quotes, null when it is no literal
 */
export const literalText = (code: string): string | null => /^'([^'\\]*)'$/.exec(code)?.[1] ?? null

/**
 * Whether a text is written as its number is.
 * @param text - what was typed
 * @returns true for `5` and `-0.5`, false for `007`, `1.50` and any other text
 */
const isPlainNumber = (text: string): boolean => /^-?\d+(\.\d+)?$/.test(text) && String(Number(text)) === text

/**
 * Whether a program can read a text as a number.
 * @param text - what was typed
 * @returns true for `007`, `+5`, `.5` and `1e3`
 */
export const isNumeric = (text: string): boolean => /^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i.test(text)

/**
 * What a program keeps of something typed.
 * @param code - an operand's code
 * @returns the number, when it is written as it was typed; else the code as it is
 */
export function keptAs(code: string): string {
  const text = literalText(code)
  return text !== null && isPlainNumber(text) ? text : code
}

const typed = (text: string, isPassed: boolean): readonly Reading[] => {
  if (/^#[\da-f]{6}$/i.test(text)) return ['colour']
  // what is passed to a block of one's own is passed as it was typed
  return isNumeric(text) && (isPassed || !isPlainNumber(text)) ? BOTH : NONE
}

/** Which variables, lists and arguments of a workspace may hold a text that has to be read as something else. */
export class TextValues {
  readonly #held = new Map<string, Set<Reading>>()

  /** @param workspace - the blocks of a program */
  constructor(workspace: Workspace) {
    const given: { to: string; value: Block; isPassed: boolean }[] = []
    const add = (to: string | null, value: Block | null, isPassed = false) => {
      if (to !== null && value) given.push({ to, value, isPassed })
    }
    for (const block of workspace.getAllBlocks(false)) {
      const field = (name: string) => block.getFieldValue(name) as string | null
      const value = (name: string) => (block.getInput(name) ? block.getInputTargetBlock(name) : null)
      if (block.type === 'data_setvariableto') add(field('VARIABLE'), value('VALUE'))
      else if (/^data_(addto|insertat|replaceitemof)list$/.test(block.type)) add(field('LIST'), value('ITEM'))
      else if (block.type === 'procedures_call')
        for (const { name } of block.inputList) add(ARGUMENTS, name ? value(name) : null, true)
    }
    // what is taken over from another variable comes to be known step by step
    for (let isNew = true; isNew;) {
      isNew = false
      for (const { to, value, isPassed } of given) {
        const held = this.#held.get(to) ?? new Set()
        this.#held.set(to, held)
        for (const reading of this.#readings(value, isPassed)) {
          if (held.has(reading)) continue
          held.add(reading)
          isNew = true
        }
      }
    }
  }

  #readings(value: Block | null, isPassed = false): Iterable<Reading> {
    if (!value) return NONE
    const held = (key: unknown) => this.#held.get(String(key)) ?? NONE
    switch (value.type) {
      case 'text':
        return typed(String(value.getFieldValue('TEXT')), isPassed)
      case 'operator_join':
      case 'operator_letter_of':
        return BOTH
      case 'data_variable':
        return held(value.getFieldValue('VARIABLE'))
      case 'data_itemoflist':
        return held(value.getFieldValue('LIST'))
      case 'argument_reporter_string_number':
      case 'argument_reporter_string':
      case 'argument_reporter_number':
        return held(ARGUMENTS)
      default:
        return NONE
    }
  }

  /**
   * Whether a value may be a text where something else is wanted.
   * @param value - the block that gives it
   * @param reading - what is wanted
   * @returns true when it may have to be read
   */
  mayHold(value: Block | null, reading: Reading): boolean {
    return Array.from(this.#readings(value)).includes(reading)
  }

  /**
   * Whether a variable, or an item of a list, may be a text that is a number.
   * @param id - the variable or list
   * @returns true when it has to be read before something calculates with it
   */
  mayKeepText(id: string): boolean {
    return this.#held.get(id)?.has('number') === true
  }
}
