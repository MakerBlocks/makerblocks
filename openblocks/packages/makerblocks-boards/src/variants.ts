/**
 * Board variants: versions of one board that share its entry in the library, its blocks and its saved projects,
 * and differ in what their pins do and in what they have (the micro:bit V1 and V2). A manifest lists them under
 * `variants`; `withVariant` lays one over the manifest as written, and `withVariantApi` takes out of the board's
 * API what the variant lacks, so the blocks that need it carry the ✗ badge.
 */
import type { BoardApi, BoardFirmware, BoardManifest, BoardVariant } from './types'

/**
 * The variants of a board.
 * @param manifest - the board's manifest as written
 * @returns the variants in the order written, empty for a board with one version
 */
export const boardVariants = (manifest: BoardManifest): BoardVariant[] => manifest.variants ?? []

/**
 * One variant of a board.
 * @param manifest - the board's manifest as written
 * @param id - the variant's id; null or an id the board does not have means the first variant that is not `wip`
 * @returns the variant, or null for a board without variants
 */
export function boardVariant(manifest: BoardManifest, id: string | null | undefined): BoardVariant | null {
  const variants = boardVariants(manifest)
  return (
    variants.find((variant) => variant.id === id) ??
    variants.find((variant) => variant.status !== 'wip') ??
    variants.at(0) ??
    null
  )
}

/**
 * The variant a board's banner names.
 * @param manifest - the board's manifest as written
 * @param machine - what `os.uname().machine` said
 * @returns the id of the variant whose `bannerPrefix` starts the banner (the longest when several do), or null
 */
export function variantOfBanner(manifest: BoardManifest, machine: string): string | null {
  let found: BoardVariant | null = null
  for (const variant of boardVariants(manifest)) {
    const prefix = variant.bannerPrefix
    if (prefix === undefined || prefix === '' || !machine.startsWith(prefix)) continue
    if (found === null || prefix.length > (found.bannerPrefix ?? '').length) found = variant
  }
  return found?.id ?? null
}

/** A firmware type of a board, as the serial link knows it: what tells it apart, and the image the editor has of it. */
export interface FirmwareType {
  id: string
  name: string
  bannerPrefix: string | null
  /** Null for a type that is not released. */
  firmware: { version: string; apiVersion?: string; built?: string } | null
}

/**
 * The firmware types of a board.
 * @param manifest - the board's manifest as written
 * @returns the types, empty for a board with one
 */
export function firmwareTypesOf(manifest: BoardManifest): FirmwareType[] {
  if (manifest.variantKind !== 'firmware') return []
  return boardVariants(manifest).map((variant) => {
    const firmware = firmwareOfVariant(manifest, variant)
    return {
      id: variant.id,
      name: variant.name,
      bannerPrefix: variant.bannerPrefix ?? null,
      firmware: firmware
        ? { version: firmware.version, apiVersion: firmware.apiVersion, built: firmware.built }
        : null,
    }
  })
}

/**
 * The firmware type a connected board runs.
 * @param types - what `firmwareTypesOf` lists for the board
 * @param found - what the board said of itself
 * @param found.type - its firmware type (`makerblocks_board.info()`), null from firmware that does not say
 * @param found.machine - what `os.uname().machine` said
 * @returns the type, or null
 */
export function firmwareTypeOf(
  types: readonly FirmwareType[],
  found: { type?: string | null; machine?: string | null },
): FirmwareType | null {
  const machine = found.machine ?? ''
  const byBanner = types
    .filter(({ bannerPrefix }) => bannerPrefix !== null && machine.startsWith(bannerPrefix))
    .sort((a, b) => (b.bannerPrefix ?? '').length - (a.bannerPrefix ?? '').length)
  return types.find(({ id }) => id === found.type) ?? byBanner.at(0) ?? null
}

/**
 * The variant a connected board is.
 * @param manifest - the board's manifest as written
 * @param found - what the board said of itself
 * @param found.type - its firmware type (`makerblocks_board.info()`), null from firmware that does not say
 * @param found.machine - what `os.uname().machine` said
 * @returns the variant's id, or null
 */
export function variantOfBoard(
  manifest: BoardManifest,
  found: { type?: string | null; machine?: string | null },
): string | null {
  if (manifest.variantKind === 'firmware') return firmwareTypeOf(firmwareTypesOf(manifest), found)?.id ?? null
  return variantOfBanner(manifest, found.machine ?? '')
}

/**
 * The firmware of a variant that is a firmware type.
 * @param manifest - the board's manifest as written
 * @param variant - one of its variants
 * @returns the manifest's `firmware`, with what the alternative the variant names has of its own; undefined when it is
 * not released
 */
function firmwareOfVariant(manifest: BoardManifest, variant: BoardVariant): BoardFirmware | undefined {
  const own = manifest.firmware
  if (variant.firmware === undefined) return own
  const alternative = own?.alternatives?.find(({ id }) => id === variant.firmware)
  if (!own || !alternative) return undefined
  const { version, release, images, built, apiVersion } = alternative
  return {
    ...own,
    version,
    release,
    images,
    ...(built !== undefined ? { built } : {}),
    ...(apiVersion !== undefined ? { apiVersion } : {}),
  }
}

/**
 * The manifest of one variant: the manifest as written with the variant's `mcu`, its extra features, its firmware and its
 * pins laid over it. Give it the manifest as written, not the result of an earlier call.
 * @param manifest - the board's manifest as written
 * @param id - the variant's id (see `boardVariant` for an id the board does not have)
 * @returns the variant's manifest; the manifest itself for a board without variants
 */
export function withVariant(manifest: BoardManifest, id: string | null | undefined): BoardManifest {
  const variant = boardVariant(manifest, id)
  if (!variant) return manifest
  const out: BoardManifest = { ...manifest }
  if (variant.mcu !== undefined) out.mcu = variant.mcu
  if (variant.firmware !== undefined) out.firmware = firmwareOfVariant(manifest, variant)
  if (variant.features) out.features = [...new Set([...(manifest.features ?? []), ...variant.features])]
  if (variant.pins && manifest.pins) {
    const changed = new Map(variant.pins.map((pin) => [pin.name, pin]))
    out.pins = manifest.pins.map((pin) => ({ ...pin, ...changed.get(pin.name) }))
  }
  return out
}

/**
 * A board's API as one variant has it.
 * @param api - what `api.json` describes: the board with everything any variant has (null without the file)
 * @param manifest - the board's manifest as written
 * @param id - the variant's id (see `boardVariant` for an id the board does not have)
 * @returns the API without the modules and functions the variant's `without` names
 */
export function withVariantApi(
  api: BoardApi | null,
  manifest: BoardManifest,
  id: string | null | undefined,
): BoardApi | null {
  const without = boardVariant(manifest, id)?.without ?? []
  if (!api || without.length === 0) return api
  const modules = { ...api.modules }
  for (const name of without) {
    const dot = name.indexOf('.')
    const module = dot < 0 ? name : name.slice(0, dot)
    if (!Object.hasOwn(modules, module)) continue
    if (dot < 0) {
      delete modules[module]
      continue
    }
    const functions = { ...modules[module].functions }
    delete functions[name.slice(dot + 1)]
    modules[module] = { ...modules[module], functions }
  }
  return { ...api, modules }
}
