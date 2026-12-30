import { shownOn, type AssemblyItem } from './assembly'
import { drawPicture, drawTile, type Picture } from './pictures'
import { readShapeUse } from './shapes'
import { cellsOf, isTile, riseOf, TILES } from './tiles'

/** A picture that lies on an item, as wide and deep as it is. */
export interface Print {
  /** Undefined for a plain colour. */
  picture: Picture | undefined
  /** How high its front is above the item's place, in millimetres, and how much higher its back is. */
  above: number
  rise: number
}

/**
 * What lies on a mat or a tile to be seen from above.
 * @param item - of an assembly
 * @param pictures - the person's own ones, by their name
 * @returns the pictures, the lowest first; none for anything else
 */
export function printsOf(item: AssemblyItem, pictures?: Record<string, Picture>): Print[] {
  const shape = readShapeUse(item.use)
  if (!shape) return []
  const { kind, size } = shape
  if (kind === 'mat') {
    const name = shownOn(item)
    const isOwn = name.startsWith('own.')
    return [{ picture: isOwn ? pictures?.[name.slice(4)] : drawPicture(name, size[0], size[2]), above: 0, rise: 0 }]
  }
  if (!isTile(kind)) return []
  const picture = drawTile(kind, size[0], item)
  const { below, high = [] } = TILES[kind]
  const rise = riseOf(size[0] / cellsOf(kind))
  if (below)
    return [
      { picture: drawTile(kind, size[0], item, true), above: 0, rise: 0 },
      { picture, above: rise, rise: 0 },
    ]
  return [{ picture, above: 0, rise: high.length > 0 ? rise : 0 }]
}
