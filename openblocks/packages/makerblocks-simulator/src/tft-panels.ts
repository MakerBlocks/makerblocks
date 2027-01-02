import type { DeviceState } from './types'

/**
 * The colour screens of the ST7789 blocks, named as their driver does (packs/drv-st7789/colour_screen.py): columns and rows of
 * the glass, which of the controller's memory is its first column and row, its usual colours (the order in which they lie, and
 * INV when it needs the command for inverted ones) and the level that lights it.
 */
const PANELS = `1.14 135 240 52 40 RGB,INV HIGH|1.3 240 240 0 0 RGB,INV HIGH|1.47 172 320 34 0 RGB,INV HIGH|1.54 240 240 0 0 RGB,INV HIGH
1.69 240 280 0 20 RGB,INV HIGH|1.9 170 320 35 0 RGB,INV HIGH|2.0 240 320 0 0 RGB,INV HIGH|2.25 76 284 82 18 BGR LOW
2.4 240 320 0 0 RGB,INV HIGH|2.8 240 320 0 0 RGB,INV HIGH`

/** The controller's memory: columns and rows. */
const MEMORY: [number, number] = [240, 320]
/** Columns from the right, and rows and columns exchanged: how the picture is upright when the long side lies across. */
const LYING = 0x60

const TABLE = new Map(PANELS.split(/[|\n]/).map((line): [string, string[]] => [line.split(' ')[0], line.split(' ')]))

/**
 * A choice of the part: the dash stands for what is usual for the size.
 * @param setting - what the part says
 * @param usual - what is usual
 * @returns the choice that holds
 */
const chosen = (setting: unknown, usual: string): string =>
  typeof setting === 'string' && setting !== '–' ? setting : usual

/**
 * The settings of a colour screen whose part says only how large it is, as a person sees it with its pins on the left.
 * @param settings - the device's: `panel` such as `2.25"`, `colours` and `lit`
 * @returns what `makeColourScreen` needs to know, with `millimetres`, the size of the picture; the settings themselves
 * without a panel
 */
export function panelSettings(settings: Record<string, unknown>): Record<string, unknown> {
  const name = String(settings.panel).replace('"', '')
  const panel = TABLE.get(name)
  if (!panel) return settings
  const [width, height, left, top] = panel.slice(1, 5).map(Number)
  const colours = chosen(settings.colours, panel[5])
  const pixel = (Number(name) * 25.4) / Math.hypot(width, height)
  return {
    width: height,
    height: width,
    memory: MEMORY,
    first: [top, MEMORY[0] - width - left],
    upright: LYING,
    bgr: colours.startsWith('BGR'),
    inverted: colours.endsWith('INV'),
    litBy: chosen(settings.lit, panel[6]).toLowerCase(),
    millimetres: [height * pixel, width * pixel],
  }
}

/**
 * What a colour screen shows before a program ran.
 * @param settings - its settings
 * @returns its state: a dark glass of its size; null for one that is built into a board
 */
export function blankScreen(settings: Record<string, unknown>): DeviceState | null {
  const { width, height, millimetres } = panelSettings(settings)
  return millimetres ? { on: false, width, height, light: 0, picture: null, millimetres, why: null } : null
}
