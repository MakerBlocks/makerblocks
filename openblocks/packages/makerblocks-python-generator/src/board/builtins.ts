// Generator built-ins: handlers for blocks whose legacy output is computed rather than templated. A block selects
// one with `"python": {"builtin": "<name>"}` in blocks.json; the names are listed in `PYTHON_BUILTINS` of
// @makerblocks/boards so the validator can check them.
import type { PythonBuiltin } from '@makerblocks/boards'
import { rawCode } from '../blocks/helpers'
import type { PythonBlockHandler } from '../generator'
import { PyOrder } from '../order'

const clamped = (part: number): number => Math.max(0, Math.min(part, 255))

/**
 * `r[RED] g[GREEN] b[BLUE] to hex`: one number, worked out here when all three parts are typed, else by the program.
 * @param block - the `makerblocks_display_rgb` instance being generated
 * @param gen - the generator
 * @returns the number, or the call that works it out
 */
const legacyRgb: PythonBlockHandler = (block, gen) => {
  const parts = ['RED', 'GREEN', 'BLUE'].map((name) => gen.numberToCode(block, name, PyOrder.NONE) || '0')
  if (parts.some((part) => isNaN(Number(part)))) {
    gen.help_('rgb_color')
    return [`rgb_color(${parts.join(', ')})`, PyOrder.ATOMIC]
  }
  return [rawCode(parts.reduce((colour, part) => colour * 256 + clamped(Number(part)), 0)), PyOrder.ATOMIC]
}

export const BUILTINS: Readonly<Record<PythonBuiltin, PythonBlockHandler>> = Object.freeze({
  legacyRgb,
})
