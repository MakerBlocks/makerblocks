/**
 * What the drivers of several packs have in common (`shared/*.py`), such as the drawing of the screens: a module goes along with
 * a driver that imports it.
 */
import { sharedFiles } from './bundled-files'

/** A module that drivers import, with its text. */
export interface SharedModule {
  module: string
  text: string
}

/**
 * The modules that the drivers of packs share.
 * @returns each with its text
 */
export function sharedModules(): SharedModule[] {
  return Object.entries(sharedFiles).map(([path, text]) => ({
    module: path.slice(path.lastIndexOf('/') + 1).replace(/\.py$/, ''),
    text,
  }))
}
