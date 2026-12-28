import type { Assembly, ModuleOf } from './assembly'
import { MODULES, type Module } from './modules'
import type { Picture } from './pictures'
import { shapeModule } from './shapes'
import type { Circuit } from './types'

/** What a program's board stands in: the parts, the pieces and the objects, and where they are at the start. */
export interface World {
  assembly: Assembly
  /** The modules that only the page knows: boxes for parts nobody has made a module for. */
  modules: Record<string, Module>
  /** The person's own pictures on mats, by their name in the assembly. */
  pictures?: Record<string, Picture>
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

/** Behaviours that look at the world, or push it. */
const WORLDLY = new Set([
  'sonar', 'laser', 'line-sensor', 'light-sensor', 'colour-sensor', 'motion-sensor', 'magnet-switch', 'motor',
]) // prettier-ignore

/**
 * Whether something in a world can be pushed, lifted or dropped, or a sensor looks at it.
 * @param world - what the board stands in
 * @param circuit - the devices
 * @returns true when it needs physics; without, a servo only turns
 */
export const needsPhysics = (world: World, circuit: Circuit): boolean =>
  world.assembly.items.some(({ id }) => id.includes('+')) || circuit.devices.some(({ is }) => WORLDLY.has(is))
