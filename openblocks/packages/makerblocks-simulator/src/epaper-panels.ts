/** What the simulator has to know of an e-paper panel. */
export interface PaperPanel {
  /** The family of its controller: `ssd` is busy while BUSY is high, `uc` while it is low. */
  chip: 'ssd' | 'uc'
  /** Its pixels as the controller has them: columns, rows. */
  columns: number
  rows: number
  /** Its colours beside white: black; black and red; black and five others. */
  colours: 'bw' | 'red' | 'seven'
  /** On `uc`: a 0 in the second memory is the colour. */
  isInverted: boolean
}

/** The panels of the e-paper blocks, named as their driver does (packs/drv-epaper/epaper.py); `v`: `isInverted`. */
const PANELS = `1.54V2 ssd 200 200 bw|1.54BV2 ssd 200 200 red|2.13V4 ssd 122 250 bw|2.13V3 ssd 122 250 bw|2.13V2 ssd 122 250 bw
2.13D uc 104 212 bw|2.13BV4 ssd 122 250 red|2.13BV3 uc 104 212 red v|2.66 ssd 152 296 bw|2.66B ssd 152 296 red
2.7V2 ssd 176 264 bw|2.7BV2 ssd 176 264 red|2.9V3 ssd 128 296 bw|2.9V2 ssd 128 296 bw|2.9V1 ssd 128 296 bw|2.9D uc 128 296 bw
2.9BV4 ssd 128 296 red|2.9BV3 uc 128 296 red v|3.7 ssd 280 480 bw|4.01F uc 640 400 seven|4.2V2 ssd 400 300 bw|4.2V1 uc 400 300 bw
4.2BV2 ssd 400 300 red|4.2C uc 400 300 red v|5.65F uc 600 448 seven|5.83V2 uc 648 480 bw|5.83BV2 uc 648 480 red
7.5V2 uc 800 480 bw|7.5BV2 uc 800 480 red|13.3K ssd 960 680 bw|13.3B ssd 960 680 red`

const TABLE = new Map(
  PANELS.split(/[|\n]/).map((line): [string, PaperPanel] => {
    const [name, chip, columns, rows, colours, flag] = line.split(' ')
    return [
      name,
      { chip, columns: Number(columns), rows: Number(rows), colours, isInverted: flag === 'v' } as PaperPanel,
    ]
  }),
)

/**
 * The panel of a name as the wiring diagram has it.
 * @param name - such as `2.9" (B) V4`
 * @returns undefined when there is none, also for the dash of a HAT without a panel
 */
export const paperPanel = (name: unknown): PaperPanel | undefined =>
  TABLE.get(
    String(name)
      .toUpperCase()
      .replace(/[^0-9A-Z.]/g, ''),
  )

/**
 * How large the picture of a panel is: its name is its diagonal.
 * @param name - such as `2.9" (B) V4`
 * @returns width and height in millimetres, the long side first; [0, 0] without a panel
 */
export function paperSize(name: unknown): [number, number] {
  const panel = paperPanel(name)
  if (!panel) return [0, 0]
  const [long, short] = [Math.max(panel.columns, panel.rows), Math.min(panel.columns, panel.rows)]
  const pixel = (parseFloat(String(name)) * 25.4) / Math.hypot(long, short)
  return [long * pixel, short * pixel]
}
