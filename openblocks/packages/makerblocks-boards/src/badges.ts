/**
 * Capability badges (docs/design-packs-and-capabilities.md section 5): the ✓ / ? / ✗ image that leads a block,
 * the requirement glyphs next to it and the helpers that put them into a scratch-blocks JSON definition. The
 * badge field is named `BADGE_FIELD` so the GUI can swap its image through the public Blockly field API when
 * the capability report changes.
 */
import { svgDataUrl } from './bundled'
import { featureGlyphDataUrl } from './glyphs'

/** The three capability states. */
export type CapabilityState = 'ok' | 'unknown' | 'missing'

export const CAPABILITY_STATES: readonly CapabilityState[] = Object.freeze(['ok', 'unknown', 'missing'])

/**
 * What a block's badge shows: its capability state, or `warning` for a block that can run but uses a pin with a
 * note (the pin plan's warnings), between `unknown` and `missing`.
 */
export type BadgeState = CapabilityState | 'warning'

export const BADGE_STATES: readonly BadgeState[] = Object.freeze(['ok', 'unknown', 'warning', 'missing'])

/** The text form of each badge. */
export const BADGE_TEXT: Readonly<Record<BadgeState, string>> = Object.freeze({
  ok: '✓',
  unknown: '?',
  warning: '⚠',
  missing: '✗',
})

/** Name of the leading image field that carries the badge. */
export const BADGE_FIELD = 'MAKERBLOCKS_BADGE'
/** Prefix of the requirement glyph fields (`MAKERBLOCKS_REQ_i2c`). */
export const GLYPH_FIELD_PREFIX = 'MAKERBLOCKS_REQ_'
/** Badge and glyph size on a block, in px. */
export const BADGE_SIZE = 14

const BADGE_COLOURS: Record<BadgeState, string> = {
  ok: '#2fbf5a',
  unknown: '#f2b600',
  warning: '#ff7a00',
  missing: '#e64c3c',
}

/** The badge's shape: a disc, or a triangle for a warning, so it does not read as the amber `?`. */
const BADGE_SHAPES: Record<BadgeState, string> = {
  ok: '<circle cx="8" cy="8" r="7.5" fill="{colour}"/>',
  unknown: '<circle cx="8" cy="8" r="7.5" fill="{colour}"/>',
  warning: '<path d="M8 .9l7.4 13.2a1 1 0 0 1-.9 1.4H1.5a1 1 0 0 1-.9-1.4z" fill="{colour}"/>',
  missing: '<circle cx="8" cy="8" r="7.5" fill="{colour}"/>',
}

const BADGE_MARKS: Record<BadgeState, string> = {
  ok: '<path d="M4.5 8.5l2.5 2.5 4.5-5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  unknown:
    '<path d="M5.8 6.3a2.2 2.2 0 1 1 3.2 2c-.7.4-1 .8-1 1.5" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/><circle cx="8" cy="12" r="1" fill="#fff"/>',
  warning:
    '<path d="M8 5.6v4.6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/><circle cx="8" cy="12.7" r="1.1" fill="#fff"/>',
  missing:
    '<path d="M5.2 5.2l5.6 5.6M10.8 5.2l-5.6 5.6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>',
}

/**
 * The badge as an SVG document: a coloured disc (a triangle for a warning) with a white mark.
 * @param state - ok, unknown, warning or missing
 * @returns the SVG text
 */
export function badgeSvg(state: BadgeState): string {
  const shape = BADGE_SHAPES[state].replace('{colour}', BADGE_COLOURS[state])
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16">` +
    `<title>${BADGE_TEXT[state]}</title>${shape}${BADGE_MARKS[state]}</svg>`
  )
}

const dataUrls: Partial<Record<BadgeState, string>> = {}

/**
 * The badge as an `<img src>` / `field_image` source.
 * @param state - ok, unknown, warning or missing
 * @returns a data URL
 */
export function badgeDataUrl(state: BadgeState): string {
  return (dataUrls[state] ??= svgDataUrl(badgeSvg(state)))
}

/**
 * The state a badge image shows, from its source (the inverse of `badgeDataUrl`).
 * @param src - a field_image source
 * @returns the state, or null for an unrelated image
 */
export function badgeStateOf(src: string): BadgeState | null {
  for (const state of BADGE_STATES) if (badgeDataUrl(state) === src) return state
  return null
}

/**
 * The `field_image` JSON of a badge.
 * @param state - ok, unknown or missing
 * @returns a scratch-blocks argument definition
 */
export function badgeImageField(state: CapabilityState): Record<string, unknown> {
  return {
    type: 'field_image',
    name: BADGE_FIELD,
    src: badgeDataUrl(state),
    width: BADGE_SIZE,
    height: BADGE_SIZE,
    alt: '',
  }
}

/**
 * One `field_image` per requirement glyph.
 * @param features - capability features the block requires
 * @returns argument definitions, in the given order
 */
export function glyphImageFields(features: readonly string[]): Record<string, unknown>[] {
  return features.map((feature) => ({
    type: 'field_image',
    name: `${GLYPH_FIELD_PREFIX}${feature}`,
    src: featureGlyphDataUrl(feature, '#ffffff'),
    width: BADGE_SIZE,
    height: BADGE_SIZE,
    alt: '',
  }))
}

/**
 * Prepends the badge (and the requirement glyphs) to a block definition's first line: `message0` gains leading
 * `%n` placeholders and `args0` the image fields; the existing placeholders are renumbered.
 * @param json - a scratch-blocks JSON definition (modified in place and returned)
 * @param state - the badge state
 * @param features - capability features rendered as glyphs (none by default)
 * @returns the same object
 */
export function withCapabilityFields(
  json: Record<string, unknown>,
  state: CapabilityState,
  features: readonly string[] = [],
): Record<string, unknown> {
  const lead: Record<string, unknown>[] = [badgeImageField(state), ...glyphImageFields(features)]
  const existing = Array.isArray(json.args0) ? (json.args0 as Record<string, unknown>[]) : []
  const message = typeof json.message0 === 'string' ? json.message0 : ''
  const shifted = message.replace(/%(\d+)/g, (_m, n: string) => `%${parseInt(n, 10) + lead.length}`)
  const prefix = lead.map((_f, i) => `%${i + 1}`).join(' ')
  // Without a message yet (the VM appends the block text afterwards) the trailing space separates the text.
  json.message0 = shifted ? `${prefix} ${shifted}` : `${prefix} `
  json.args0 = lead.concat(existing)
  return json
}
