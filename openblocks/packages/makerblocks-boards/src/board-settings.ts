/**
 * Board settings (`manifest.settings`): choices a project makes for its board that the editor stores on the board
 * at every upload, such as the micro:bit's Bluetooth security. A project saves the values that are not the
 * default, each with where it came from: the person (`user`) or an extension that needs it (`extension:<pack id>`,
 * from the pack's `targets[board].settings`). The person's choice wins; extensions that disagree get the option
 * listed last (the strictest), and the editor says so.
 */
import type { BoardManifest, BoardSetting, BoardSettingOption, BoardSettingRaw } from './types'

/** Where a text setting's statements take the text, as a Python string. */
// eslint-disable-next-line no-template-curly-in-string -- the manifests' placeholder, not a template
const TEXT_VALUE = '${value}'
/** The source of a value the person chose. */
export const USER_SOURCE = 'user'
/** The source of a value the connected board says it has. */
export const BOARD_SOURCE = 'board'
/** A value an extension asked for has the source `extension:<pack id>`. */
export const EXTENSION_SOURCE_PREFIX = 'extension:'

/** A value a project saves: the option and where it came from. */
export interface StoredSetting {
  value: string
  source: string
}

/** What one extension asks of the board's settings: setting id -> option value. */
export interface SettingRequest {
  /** `extension:<pack id>` */
  source: string
  values: Record<string, string>
}

/** A setting with the value in force. */
export interface ResolvedSetting {
  id: string
  setting: BoardSetting
  value: string
  /** `default`, `user`, `board` or `extension:<pack id>` */
  source: string
  isDefault: boolean
  /** False for a setting the board or the browser keeps while neither says what it is: `value` is a guess then. */
  known: boolean
  /** Whether it counts now (`setting.when`): the dialog shows it and an upload applies it only then. */
  active: boolean
  /** What the extensions ask for, valid options only. */
  requests: { source: string; value: string }[]
}

/**
 * Something the editor says about a setting: extensions that disagree (`conflict`, `value` is the one used), the
 * person's choice over an extension's (`overridden`, `value` is what the extensions asked), a saved or asked value
 * that is none of the options (`unknown-value`).
 */
export interface SettingNotice {
  kind: 'conflict' | 'overridden' | 'unknown-value'
  setting: string
  sources: string[]
  value: string
  values?: string[]
}

/** What an upload runs on the board for one setting. */
export interface SettingToApply {
  id: string
  label: string
  value: string
  /** The value as the upload's log may show it: dots for a secret text. */
  shown: string
  python: string
  /** The firmware module the statements import, or null. */
  module: string | null
  /** The option is the default: a board without the module behaves that way already. */
  isDefault: boolean
}

const optionOf = (setting: BoardSetting, value: unknown): BoardSettingOption | undefined =>
  setting.options.find((option) => option.value === value)

/**
 * The firmware modules a board's settings need, each once: the connect probe looks for them.
 * @param manifest - the board's manifest
 * @returns the module names
 */
export function settingModules(manifest: Pick<BoardManifest, 'settings'>): string[] {
  return [...new Set((manifest.settings ?? []).flatMap((s) => (s.requires ? [s.requires.module] : [])))]
}

/**
 * The texts of a board's settings that the language packs translate: labels and descriptions.
 * @param manifest - the board's manifest
 * @returns the texts, in order
 */
export function settingTexts(manifest: Pick<BoardManifest, 'settings'>): string[] {
  return (manifest.settings ?? []).flatMap((setting) => [
    setting.label,
    ...(setting.description ? [setting.description] : []),
    ...setting.options.flatMap((option) => [option.label, ...(option.description ? [option.description] : [])]),
  ])
}

/**
 * The value in force for each of a board's settings.
 * @param settings - the board's settings (`manifest.settings`)
 * @param stored - what the project saved: setting id -> value and source; for the settings of another scope, what this
 *   browser or the board keeps (`storedValues` puts them together)
 * @param requests - what the extensions loaded for the board ask for, one entry per extension (with `values` `{}`
 *   when it asks for nothing): a saved `extension:` value stands in for an extension that is not among them
 * @returns each setting with its value and source, and what the editor should say about them
 */
export function resolveBoardSettings(
  settings: readonly BoardSetting[],
  stored: Readonly<Record<string, StoredSetting>>,
  requests: readonly SettingRequest[],
): { settings: ResolvedSetting[]; notices: SettingNotice[] } {
  const notices: SettingNotice[] = []
  const loaded = new Set(requests.map((request) => request.source))
  const before = new Map<string, ResolvedSetting>()
  const resolved = settings.map((setting): ResolvedSetting => {
    const entry = resolveOne(setting)
    before.set(setting.id, entry)
    return entry
  })
  return { settings: resolved, notices }

  // a setting that hangs on one nobody knows the value of may count
  function appliesWith({ setting, value }: NonNullable<BoardSetting['when']>): boolean {
    const other = before.get(setting)
    return other !== undefined && (!other.known || other.value === value)
  }

  function resolveOne(setting: BoardSetting): ResolvedSetting {
    const id = setting.id
    const asked: { source: string; value: string }[] = []
    const ask = (source: string, value: string) => {
      if (optionOf(setting, value)) asked.push({ source, value })
      else notices.push({ kind: 'unknown-value', setting: id, sources: [source], value })
    }
    // what the person or the board keeps is not for an extension to ask
    for (const request of setting.scope ? [] : requests) {
      if (Object.hasOwn(request.values, id)) ask(request.source, request.values[id])
    }
    const saved = Object.hasOwn(stored, id) ? stored[id] : undefined
    if (saved && saved.source.startsWith(EXTENSION_SOURCE_PREFIX) && !loaded.has(saved.source)) {
      ask(saved.source, saved.value)
    }
    const done = (value: string, source: string): ResolvedSetting => ({
      id,
      setting,
      value,
      source,
      isDefault: value === setting.default,
      known: !setting.scope || saved !== undefined,
      active: !setting.when || appliesWith(setting.when),
      requests: asked,
    })

    if (setting.type === 'text') return done(saved?.value ?? '', saved?.value ? saved.source : 'default')
    if (saved && (saved.source === USER_SOURCE || saved.source === BOARD_SOURCE)) {
      if (optionOf(setting, saved.value)) {
        const others = asked.filter((request) => request.value !== saved.value)
        if (others.length) {
          notices.push({
            kind: 'overridden',
            setting: id,
            sources: others.map((request) => request.source),
            value: others[0].value,
          })
        }
        return done(saved.value, saved.source)
      }
      notices.push({ kind: 'unknown-value', setting: id, sources: [USER_SOURCE], value: saved.value })
    }
    if (!asked.length) return done(setting.default, 'default')
    const rank = (value: string) => setting.options.findIndex((option) => option.value === value)
    const winner = asked.reduce((best, request) => (rank(request.value) > rank(best.value) ? request : best))
    const different = new Set(asked.map((request) => request.value))
    if (different.size > 1) {
      notices.push({
        kind: 'conflict',
        setting: id,
        sources: asked.map((request) => request.source),
        values: asked.map((request) => request.value),
        value: winner.value,
      })
    }
    return done(winner.value, winner.source)
  }
}

/** Where `storedValues` finds the values of a board's settings. */
export interface SettingSources {
  /** What the project saved. */
  project: Readonly<Record<string, StoredSetting>>
  /** What this browser keeps: setting id -> value. */
  computer: Readonly<Record<string, string>>
  /** What the connected board says about itself (`runtime.boardLink` of the VM), or null. */
  link?: Readonly<Record<string, unknown>> | null
  /** What the person chose in the dialog and has not saved: setting id -> value, or null for back to the default. */
  chosen?: Readonly<Record<string, string | null>>
}

/**
 * The values a board's settings are resolved with: the project's, this browser's for the settings of the `computer`
 * scope and the connected board's own for those of the `board` scope; over them, what the person is choosing. A
 * project's word on the last two does not count: opening somebody's project must not send a board to another network.
 * @param settings - the board's settings
 * @param sources - where the values are
 * @param requests - what the extensions ask for: over them, a setting put back to its default is the person's choice
 * @returns setting id -> value and source
 */
export function storedValues(
  settings: readonly BoardSetting[],
  sources: SettingSources,
  requests: readonly SettingRequest[] = [],
): Record<string, StoredSetting> {
  const { project, computer, link = null, chosen = {} } = sources
  const out = new Map<string, StoredSetting>()
  for (const setting of settings) {
    const { id, scope, reads, of } = setting
    const choice = Object.hasOwn(chosen, id) ? chosen[id] : undefined
    const said = link && reads ? link[reads] : undefined
    if (typeof choice === 'string') {
      out.set(id, { value: choice, source: USER_SOURCE })
    } else if (scope === 'board') {
      // an earlier firmware does not say it, nor can it be changed there
      if (said !== undefined) out.set(id, { value: said ? 'on' : 'off', source: BOARD_SOURCE })
    } else if (scope === 'computer') {
      const other = of ? out.get(of) : undefined
      if (typeof said === 'string' && said) out.set(id, { value: said, source: BOARD_SOURCE })
      else if (of && other?.value !== kept(of)) {
        // Kept with another text. The person who types a new one sees an empty field, and that is what it says
        if (other?.source === USER_SOURCE) out.set(id, { value: '', source: USER_SOURCE })
      } else if (kept(id) !== undefined) out.set(id, { value: computer[id], source: USER_SOURCE })
    } else if (choice === null) {
      if (requests.some(({ values }) => Object.hasOwn(values, id))) {
        out.set(id, { value: setting.default, source: USER_SOURCE })
      }
    } else if (Object.hasOwn(project, id)) out.set(id, project[id])
  }
  return Object.fromEntries(out)

  function kept(id: string): string | undefined {
    return Object.hasOwn(computer, id) ? computer[id] : undefined
  }
}

/**
 * What a project saves of its settings: the values that are not the default, each with its source, and the default
 * the person chose over an extension's request (without it, the extension's value would be in force again).
 * @param resolved - the settings in force (`resolveBoardSettings`)
 * @returns setting id -> value and source
 */
export function settingsToStore(resolved: readonly ResolvedSetting[]): Record<string, StoredSetting> {
  const out: Record<string, StoredSetting> = {}
  for (const setting of resolved) {
    if (setting.source === 'default' || setting.setting.scope) continue
    if (setting.isDefault && !(setting.source === USER_SOURCE && setting.requests.length)) continue
    out[setting.id] = { value: setting.value, source: setting.source }
  }
  return out
}

const statementsOf = (entries: readonly ResolvedSetting[]): SettingToApply[] =>
  entries.flatMap(({ id, setting, value, isDefault }) => {
    // A JSON string is a Python string too: quotes, backslashes and line ends are escaped the same way
    const python =
      setting.type === 'text'
        ? setting.python?.replace(TEXT_VALUE, () => JSON.stringify(value))
        : optionOf(setting, value)?.python
    if (!python) return []
    return [
      {
        id,
        label: setting.label,
        value,
        shown: setting.secret ? '••••••' : value,
        python,
        module: setting.requires?.module ?? null,
        isDefault,
      },
    ]
  })

/**
 * What an upload runs on the board: every setting of the project, the default too, since the board keeps the last value
 * stored. What the board or this browser keeps is not the upload's business.
 * @param resolved - the settings in force (`resolveBoardSettings`)
 * @returns one entry per setting
 */
export function settingsToApply(resolved: readonly ResolvedSetting[]): SettingToApply[] {
  return statementsOf(resolved.filter((entry) => entry.active && !entry.setting.scope))
}

/**
 * What saving the dialog runs on the connected board: the settings the board keeps that the person changed, and the
 * texts that go with a changed one (the network's name and password when Wi-Fi is switched on). A password nobody told
 * this browser stays as it is on the board.
 * @param resolved - the settings in force with the person's choices
 * @param chosen - the ids of the settings the person changed
 * @returns one entry per setting
 */
export function settingsToSave(resolved: readonly ResolvedSetting[], chosen: readonly string[]): SettingToApply[] {
  const changed = new Set(chosen)
  return statementsOf(
    resolved.filter(({ active, id, known, setting }) => {
      if (!setting.scope || !active || !known) return false
      return [id, setting.when?.setting, setting.of].some((one) => one !== undefined && changed.has(one))
    }),
  )
}

const MAKECODE = 'MakeCode'

/**
 * A value of `yotta.config` by its dotted name (`microbit-dal.bluetooth.open`).
 * @param config - pxt.json's `yotta.config`
 * @param name - the dotted name
 * @returns `{found, value}`
 */
const configValue = (config: unknown, name: string): { found: boolean; value: unknown } => {
  let at: unknown = config
  for (const key of name.split('.')) {
    if (!at || typeof at !== 'object' || Array.isArray(at) || !Object.hasOwn(at, key)) {
      return { found: false, value: undefined }
    }
    at = (at as Record<string, unknown>)[key]
  }
  return { found: true, value: at }
}

/**
 * Whether a value of `yotta.config` is an option's: `1` and `"1"` are the same; null is only null.
 * @param a - the option's value
 * @param b - the extension's value
 * @returns true when they are the same
 */
const sameValue = (a: BoardSettingRaw['value'], b: unknown): boolean => {
  if (a === null || b === null) return a === b
  return (typeof b === 'string' || typeof b === 'number' || typeof b === 'boolean') && String(a) === String(b)
}

const said = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value))

/**
 * The board settings a MakeCode extension's `pxt.json` asks for through `yotta.config`, read by the names the
 * options give for MakeCode (`raw` with `system: "MakeCode"`). An option fits when every name the extension sets
 * has the option's value; the names it leaves out are free. When several options fit, the default is used if it is
 * one of them (MakeCode fills what an extension leaves out with its defaults); otherwise, or when none fits, the
 * combination is reported and nothing is asked.
 * @param settings - the board's settings
 * @param config - pxt.json's `yotta.config`, or undefined
 * @returns setting id -> option value, and the warnings for the import report
 */
export function makeCodeSettingValues(
  settings: readonly BoardSetting[],
  config: unknown,
): { values: Record<string, string>; warnings: string[] } {
  const values: Record<string, string> = {}
  const warnings: string[] = []
  for (const setting of settings) {
    const names = [
      ...new Set(
        setting.options.flatMap((option) =>
          (option.raw ?? []).filter((r) => r.system === MAKECODE).map((r) => r.name),
        ),
      ),
    ]
    const set = names.flatMap((name) => {
      const found = configValue(config, name)
      return found.found ? [{ name, value: found.value }] : []
    })
    if (!set.length) continue
    const fits = setting.options.filter((option) =>
      set.every(({ name, value }) => {
        const raw = (option.raw ?? []).find((r) => r.system === MAKECODE && r.name === name)
        return raw !== undefined && sameValue(raw.value, value)
      }),
    )
    const chosen = fits.length === 1 ? fits[0] : (fits.find((option) => option.value === setting.default) ?? null)
    if (chosen) {
      values[setting.id] = chosen.value
      continue
    }
    warnings.push(
      `yotta.config sets ${set.map(({ name, value }) => `${name} = ${said(value)}`).join(', ')}, which is none ` +
        `of the ${setting.label} choices (${setting.options.map((option) => option.label).join(', ')}): not used`,
    )
  }
  return { values, warnings }
}
