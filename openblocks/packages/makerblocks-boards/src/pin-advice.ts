/**
 * What the editor knows about a pin a block is about to use, the same knowledge the Wiring tab shows: a pin the
 * board keeps for something of its own (the BOOT button, the bootloader's serial port, the battery's power hold,
 * a column of the micro:bit's LED display), a pin that cannot do what the block asks of it, a pin a part on the
 * wiring diagram is wired to. Pin menus mark a pin with advice (`IO9 (BOOT) ⚠`), the pin plan gives every block
 * the advice of its pins (a warning lets the upload go ahead, an error stops it), and the editor shows the
 * advice of a pin as it is chosen.
 *
 * The texts are English, made with the sentences of the language packs (`{pin} ⚠ {note}`), and translated where
 * they are shown.
 */
import type { BoardManifest, BoardPin } from './types'

/** How strongly a piece of advice warns: a warning lets the upload go ahead, an error stops it. */
export type PinAdviceLevel = 'warning' | 'error'

export interface PinAdvice {
  level: PinAdviceLevel
  /** The advice as one English sentence that names the pin (`IO9 ⚠ The BOOT button: …`). */
  text: string
}

/** The sign after a pin in a menu when the pin has advice for the menu's use. */
export const PIN_ADVICE_MARK = '⚠'

/** The capabilities written in capitals where a sentence names them. */
const ACRONYMS = new Set(['adc', 'pwm', 'i2c', 'uart', 'spi'])

/**
 * A capability as a sentence names it: `ADC`, `I2C`, `touch`.
 * @param use - a capability of the manifest
 * @returns its name in a sentence
 */
const useName = (use: string): string => (ACRONYMS.has(use) ? use.toUpperCase() : use)

/**
 * The note of a pin for a use, and how strongly it warns: the pin's `note`, else for a pin the board uses itself
 * (`usedByBoard`) how to free it (`remedy`).
 * @param pin - a pin of the manifest
 * @param use - the capability the use needs (`''` for any)
 * @returns the note and its level, or null when the pin has nothing to say about this use
 */
export function pinNote(pin: BoardPin, use = ''): { level: PinAdviceLevel; note: string } | null {
  if (use !== '' && pin.noteUnless === use) return null
  const note = pin.note ?? (pin.usedByBoard ? pin.remedy : undefined)
  return note === undefined ? null : { level: pin.noteLevel ?? 'warning', note }
}

/**
 * The pin of a manifest a menu value stands for.
 * @param manifest - the board's manifest
 * @param value - a pin menu's value (the pin's `id`, else its index)
 * @returns the pin, or undefined when the board has none with that value
 */
export function pinOfValue(manifest: BoardManifest, value: string): BoardPin | undefined {
  return (manifest.pins ?? []).find((pin, index) => String(pin.id ?? index) === value)
}

/**
 * The advice for a block that uses a pin of the board.
 * @param manifest - the board's manifest
 * @param value - the pin menu's value
 * @param use - the capability the block needs of the pin (`''` for any), as its menu says (`pins:<capability>`)
 * @returns the advice, most serious first; empty for a pin with nothing to say and for a value that is no pin
 */
export function pinAdvice(manifest: BoardManifest, value: string, use = ''): PinAdvice[] {
  const pin = pinOfValue(manifest, value)
  if (!pin) return []
  const out: PinAdvice[] = []
  // A pin listed without capabilities may do anything.
  if (use !== '' && pin.capabilities && !pin.capabilities.includes(use)) {
    out.push({ level: 'error', text: `${pin.name} cannot do ${useName(use)}: choose another pin` })
  }
  const note = pinNote(pin, use)
  if (note) out.push({ level: note.level, text: `${pin.name} ${PIN_ADVICE_MARK} ${note.note}` })
  return out
}

/**
 * The advice for a block that uses a board pin a part of the wiring diagram is wired to, rather than the part.
 * @param pinName - the pin's name (`IO7`)
 * @param parts - the names of the parts wired to it
 * @returns the advice, or null without parts
 */
export function wiredPinAdvice(pinName: string, parts: readonly string[]): PinAdvice | null {
  if (!parts.length) return null
  return {
    level: 'warning',
    text: `${pinName} is wired to ${parts.join(', ')} on the Wiring tab: check this block is meant for it`,
  }
}

/**
 * The most serious level of a list of advice.
 * @param advice - advice from `pinAdvice` and `wiredPinAdvice`
 * @returns error, warning, or null for none
 */
export const adviceLevel = (advice: readonly PinAdvice[]): PinAdviceLevel | null =>
  advice.some((a) => a.level === 'error') ? 'error' : advice.length ? 'warning' : null
