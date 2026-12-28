import type { MainModule } from '@mujoco/mujoco'

let loaded: Promise<MainModule> | null = null

/**
 * MuJoCo, loaded once and only when something in the world can move.
 * @returns the engine
 */
export function loadPhysics(): Promise<MainModule> {
  loaded ??= import('@mujoco/mujoco').then(({ default: load }) => load())
  loaded.catch(() => {
    loaded = null
  })
  return loaded
}
