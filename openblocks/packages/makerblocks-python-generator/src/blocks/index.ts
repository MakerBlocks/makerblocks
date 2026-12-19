import type { PythonGenerator } from '../generator'
import registerColour from './colour'
import registerControl from './control'
import registerData from './data'
import registerEvent from './event'
import registerMakerBlocks from './makerblocks'
import registerMath from './math'
import registerMatrix from './matrix'
import registerOperator from './operator'
import registerProcedures from './procedures'
import registerText from './text'

/**
 * Registers the core Scratch blocks (control, data, operators, ...) on `generator.forBlock`. Board blocks come
 * from their `blocks.json` (see `defineBoardBlocks`).
 * @param generator - generator to register the handlers on
 */
export function registerCoreBlocks(generator: PythonGenerator): void {
  registerColour(generator)
  registerControl(generator)
  registerData(generator)
  registerMath(generator)
  registerMatrix(generator)
  registerOperator(generator)
  registerProcedures(generator)
  registerText(generator)
}

/**
 * Registers the hand-written SpotPear C3 handlers (`blocks/makerblocks.ts`, `blocks/event.ts`), the reference the
 * data-driven C3 is checked against and the only implementation of the `ff3a7402` variant.
 * @param generator - generator to register the handlers on
 */
export function registerLegacyMakerBlocksBlocks(generator: PythonGenerator): void {
  registerEvent(generator)
  registerMakerBlocks(generator)
}

/**
 * Registers every supported block on `generator.forBlock`: the core blocks and the hand-written C3 handlers.
 * @param generator - generator to register the handlers on
 */
export function registerAllBlocks(generator: PythonGenerator): void {
  registerCoreBlocks(generator)
  registerLegacyMakerBlocksBlocks(generator)
}
