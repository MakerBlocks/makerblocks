import type { Assembly, ModuleOf } from './assembly'
import { MODULES, type Module } from './modules'
import type { Picture } from './pictures'
import { shapeModule } from './shapes'
import { thingModule, type Model } from './things'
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
 * @param models - the person's own 3D models, those of the assembly
 * @returns the module of an id: a bundled one, a world object, or one of `modules`
 */
export const modulesWith =
  (modules: Record<string, Module>, models?: Record<string, Model>): ModuleOf =>
  (use) =>
    MODULES[use] ?? shapeModule(use) ?? thingModule(use, models) ?? modules[use]

/**
 * An assembly without what only the page needs.
 * @param assembly - where everything sits
 * @returns it without the files of the own models and without the pictures and videos
 */
export function forRun(assembly: Assembly): Assembly {
  const { pictures: _, videos: __, models, ...rest } = assembly
  if (!models) return rest
  const light = Object.entries(models).map(([key, { file: ___, ...model }]) => [key, model] as const)
  return { ...rest, models: Object.fromEntries(light) }
}

/** Behaviours that look at the world, or push it. */
const WORLDLY = new Set([
  'sonar', 'laser', 'distance-grid', 'line-sensor', 'light-sensor', 'colour-sensor', 'motion-sensor', 'magnet-switch', 'motor',
]) // prettier-ignore

/**
 * Whether something in a world can be pushed, lifted or dropped, a sensor looks at it, or something moves with
 * servos of its own: legs, an arm.
 * @param world - what the board stands in
 * @param circuit - the devices
 * @returns true when it needs physics; without, a servo only turns
 */
export const needsPhysics = (world: World, circuit: Circuit): boolean =>
  world.assembly.items.some(({ id }) => id.includes('+')) ||
  circuit.devices.some(({ id, is }) => WORLDLY.has(is) || (is === 'servo' && id.includes('/')))
