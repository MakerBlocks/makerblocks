import type { Assembly, ModuleOf } from './assembly'
import { MODULES, type Module } from './modules'
import { shapeModule } from './shapes'

/** What a program's board stands in: the parts, the pieces and the objects, and where they are at the start. */
export interface World {
  assembly: Assembly
  /** The modules that only the page knows: boxes for parts nobody has made a module for. */
  modules: Record<string, Module>
}

/**
 * What every item of a world is.
 * @param modules - the modules that do not come with the simulator
 * @returns the module of an id: a bundled one, a world object, or one of `modules`
 */
export const modulesWith =
  (modules: Record<string, Module>): ModuleOf =>
  (use) =>
    MODULES[use] ?? shapeModule(use) ?? modules[use]

/**
 * Whether something in a world can be pushed, lifted or dropped.
 * @param world - what the board stands in
 * @returns true when it needs physics; without, a servo only turns
 */
export const canMove = (world: World): boolean => world.assembly.items.some(({ id }) => id.includes('+'))
