/**
 * Parameters of a placed part: values the user sets per instance (a resistor's ohms, a supply's volts), declared
 * in `part.yaml` under `params` and saved in the instance's `config` in the base unit. A pin fact may name one
 * (`volts: $voltage`); `resolvePart` gives the part as the checker reads it for one instance.
 */
import type { DiagramPart, PartCaution, PartDefinition, PartParam, PartPin } from './types'

/**
 * The value of a parameter on a placed part: what its `config` says when that fits the declaration, the default
 * otherwise.
 * @param param - the parameter's declaration
 * @param config - the instance's settings
 * @returns the value, in the base unit for a number
 */
export function paramValue(param: PartParam, config: DiagramPart['config']): number | string | boolean {
  const value = config && Object.hasOwn(config, param.id) ? config[param.id] : undefined
  if (param.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return param.default
    if (param.min !== undefined && value < param.min) return param.min
    if (param.max !== undefined && value > param.max) return param.max
    return value
  }
  if (param.type === 'choice') {
    return typeof value === 'string' && (param.options ?? []).includes(value) ? value : param.default
  }
  return typeof value === 'boolean' ? value : param.default
}

/**
 * A part definition with the facts its parameters set filled in for one instance.
 * @param part - the part definition
 * @param config - the instance's settings
 * @returns the part to check; the same object when the part has no parameters or the settings are the defaults
 */
export function resolvePart(part: PartDefinition, config?: DiagramPart['config']): PartDefinition {
  if (!part.params || !config) return part
  const params = part.params
  let pins: Record<string, PartPin> | null = null
  for (const pin of Object.values(part.pins)) {
    if (!pin.from) continue
    const resolved = { ...pin }
    let changed = false
    for (const [fact, paramId] of Object.entries(pin.from) as [keyof NonNullable<PartPin['from']>, string][]) {
      const param = Object.hasOwn(params, paramId) ? params[paramId] : null
      const value = param ? paramValue(param, config) : undefined
      if (typeof value === 'number' && value !== pin[fact]) {
        resolved[fact] = value
        changed = true
      }
    }
    if (changed) {
      pins ??= { ...part.pins }
      pins[pin.id] = resolved
    }
  }
  return pins ? { ...part, pins } : part
}

/**
 * What to know before connecting a part, as its settings have it: the cautions without a condition and those whose
 * parameter has one of their values.
 * @param part - the part definition
 * @param config - the instance's settings; the parameters' defaults without them
 * @returns the cautions that apply, in the part's order
 */
export function partCautions(part: PartDefinition, config?: DiagramPart['config']): PartCaution[] {
  const params = part.params ?? {}
  return Object.values(part.cautions ?? {}).filter(({ when }) => {
    if (!when) return true
    const value = Object.hasOwn(params, when.param) ? paramValue(params[when.param], config) : undefined
    return typeof value !== 'number' && value !== undefined && when.is.includes(value)
  })
}

/**
 * The I2C address of a placed part: what its settings pick (`i2c.base` and `i2c.add`), else its `address`
 * setting, else the first of its addresses.
 * @param part - the part definition
 * @param config - the instance's settings
 * @returns the address, or null for a part without I2C
 */
export function i2cAddress(part: PartDefinition, config?: DiagramPart['config']): number | null {
  const i2c = part.i2c
  if (!i2c) return null
  const params = part.params ?? {}
  if (i2c.base || i2c.add) {
    let address = i2c.addresses[0]
    if (i2c.base && Object.hasOwn(params, i2c.base.param)) {
      const option = paramValue(params[i2c.base.param], config)
      if (typeof option === 'string' && Object.hasOwn(i2c.base.values, option)) address = i2c.base.values[option]
    }
    for (const [id, n] of Object.entries(i2c.add ?? {})) {
      if (Object.hasOwn(params, id) && paramValue(params[id], config) === true) address += n
    }
    return address
  }
  const chosen = config?.address
  return typeof chosen === 'number' ? chosen : i2c.addresses[0]
}

/**
 * The settings that give a part an I2C address, the reverse of `i2cAddress`: the chip and the jumpers when its
 * settings pick the address (`i2c.base`, `i2c.add`), else its `address` setting.
 * @param part - the part definition
 * @param address - the address wanted
 * @returns the settings to change (`{chip: 'PCF8574A, PCA8574A', a2: false, a1: false, a0: true}`), or null when the
 *     part cannot have that address (or has no I2C)
 */
export function addressSettings(
  part: PartDefinition,
  address: number,
): Record<string, number | string | boolean> | null {
  const i2c = part.i2c
  if (!i2c?.addresses.includes(address)) return null
  if (!i2c.base && !i2c.add) return { address }
  const params = part.params ?? {}
  const bases: [string | null, number][] = i2c.base ? Object.entries(i2c.base.values) : [[null, i2c.addresses[0]]]
  const adds = Object.entries(i2c.add ?? {}).filter(([id]) => Object.hasOwn(params, id))
  for (const [option, base] of bases) {
    let rest = address - base
    if (rest < 0) continue
    const settings: Record<string, number | string | boolean> = {}
    if (i2c.base && option !== null) settings[i2c.base.param] = option
    // The largest step first: A2 (4), then A1 (2), then A0 (1).
    for (const [id, n] of [...adds].sort((x, y) => y[1] - x[1])) {
      settings[id] = rest >= n
      if (rest >= n) rest -= n
    }
    if (rest === 0) return settings
  }
  return null
}

/**
 * A number with the unit that reads best: 4700 with `{Ω: 1, kΩ: 1000}` is "4.7 kΩ".
 * @param value - the value in the base unit
 * @param units - unit name -> how many base units it is
 * @returns the unit to show the value in, and the value in that unit
 */
export function bestUnit(value: number, units: Record<string, number>): { unit: string; value: number } {
  const sorted = Object.entries(units).sort((a, b) => a[1] - b[1])
  let [unit, factor] = sorted[0]
  for (const [name, size] of sorted) {
    if (Math.abs(value) >= size) [unit, factor] = [name, size]
  }
  return { unit, value: Number((value / factor).toPrecision(6)) }
}

/**
 * A parameter's value as text for the drawing and the details pane.
 * @param param - the parameter's declaration
 * @param value - its value, in the base unit for a number
 * @returns for example "4.7 kΩ"
 */
export function formatParam(param: PartParam, value: number | string | boolean): string {
  if (typeof value !== 'number') return String(value)
  if (!param.units) return String(value)
  const best = bestUnit(value, param.units)
  return `${best.value} ${best.unit}`
}
