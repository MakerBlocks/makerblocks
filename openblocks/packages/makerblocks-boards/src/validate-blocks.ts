import { boundedNumberType, supportedRangesText } from './argument-types'
import { FEATURES } from './features'
import { parseTemplate, TemplateSyntaxError } from './template'
import {
  PY_ORDER_NAMES,
  PYTHON_BUILTINS,
  type BoardArgumentType,
  type BoardObjectType,
  type BoardBlocksSource,
  type HatKind,
  type ValidationResult,
} from './types'
import { CATEGORY_ID, Checker, HEX_COLOUR, IDENTIFIER, isObject, KEBAB_ID, type JsonObject } from './validation'

const ROOT_KEYS = ['categories', 'hats', 'pinProvider', 'parts']
const PART_LINK_KEYS = [
  'category',
  'setup',
  'part',
  'alternatives',
  'variant',
  'key',
  'params',
  'address',
  'bus',
  'pins',
  'supply',
  'ground',
]
const PIN_PROVIDER_KEYS = ['write', 'read', 'setup', 'imports']
const PIN_ACCESS_KEYS = ['pin', 'does', 'level']
const CATEGORY_KEYS = ['id', 'name', 'color1', 'color2', 'color3', 'blocks', 'menus']
const CATEGORY_INCLUDE_KEYS = ['include']
const BLOCK_INCLUDE_KEYS = ['include', 'blocks']
/** `<set>:<category>`: a kebab-case set id and a category id. */
/** A part id of the wiring catalogue (`pcf8574-module`). */
const PART_ID = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/
export const INCLUDE_REF = /^([a-z0-9]+(?:-[a-z0-9]+)*):([a-z0-9]+)$/i
const MENU_KEYS = ['acceptReporters', 'items', 'source']
const ITEM_KEYS = ['text', 'value', 'python']
/**
 * Menu item sources: the manifest's pins (optionally only those with a capability), the manifest's engines of a
 * protocol (`engines:<protocol>`, every instance, for enable blocks; `engines:<protocol>:enabled`, only the
 * instances the workspace enabled, for the blocks that use one), the project's sprites, costumes, backdrops or
 * sounds
 * (`project:<kind>`, filled by the editor at run time), and the I2C addresses of the placed parts that ask for the
 * menu's pack (`wiring:i2c-address`, listed before the menu's own items).
 */
export const MENU_SOURCE =
  /^(?:pins(?::[a-z0-9-]+)?|engines:[a-z0-9-]+(?::enabled)?|project:(?:sprites|costumes|backdrops|sounds)|wiring:i2c-address)$/
const BLOCK_KEYS = [
  'opcode',
  'blockType',
  'text',
  'arguments',
  'gives',
  'disableMonitor',
  'notes',
  'requires',
  'engine',
  'python',
]
const ENGINE_KEYS = ['provides', 'number', 'needs']
const ARGUMENT_KEYS = ['type', 'menu', 'options', 'default', 'min', 'max']
const PYTHON_KEYS = [
  'code',
  'order',
  'argOrder',
  'imports',
  'definitions',
  'builtin',
  'hoist',
  'instance',
  'hat',
  'pinAccess',
]
const HOIST_KINDS = ['engines', 'setup'] as const
const INSTANCE_KEYS = ['name', 'code', 'key']
const HAT_KEYS = ['kind', 'name', 'condition', 'params', 'suffixKey', 'imports', 'preamble']
const BLOCK_TYPES = ['command', 'reporter', 'boolean'] as const
const ARGUMENT_TYPES: readonly BoardArgumentType[] = [
  'number',
  'string',
  'menu',
  'matrix',
  'matrix16x16',
  'color',
  'angle',
  'boolean',
  'array',
  'image',
]
const OBJECT_TYPES: readonly BoardObjectType[] = ['array', 'image']
const HAT_KINDS: readonly HatKind[] = ['begin', 'poll', 'function']
const TEXT_PLACEHOLDER = /\[(.+?)]/g

interface BlockContext {
  /** Menus of the enclosing category (none for hats). */
  menus: Record<string, JsonObject> | null
  isHat: boolean
}

/**
 * Whether a category or block entry is an include reference (`{"include": "<set>:<category>", ...}`).
 * @param value - an entry of `categories` or of a category's `blocks`
 * @returns true for include entries
 */
export const isInclude = (value: unknown): value is { include: unknown } =>
  isObject(value) && Object.prototype.hasOwnProperty.call(value, 'include')

/**
 * Checks the shape of a parsed `blocks.json`, include references left in place. Every problem is reported with
 * its JSON path (`blocks.categories[2].blocks[0]...`). `validateBlocks` (resolve-blocks.ts) is the public entry:
 * it runs this and then splices the referenced block sets in.
 * @param input - the parsed JSON
 * @returns the catalogue as written (typed) or the list of errors
 */
export function validateBlocksShape(input: unknown): ValidationResult<BoardBlocksSource> {
  const c = new Checker('blocks')
  const root = c.object('blocks', input)
  if (!root) return c.result(null as unknown as BoardBlocksSource)
  c.onlyKeys('blocks', root, ROOT_KEYS)

  const categories = c.array('blocks.categories', root.categories, true, true)
  const categoryIds = new Set<string>()
  const opcodes = new Set<string>()
  if (categories) {
    categories.forEach((category, i) => {
      const path = `blocks.categories[${i}]`
      if (isInclude(category)) {
        c.onlyKeys(path, category, CATEGORY_INCLUDE_KEYS)
        checkIncludeRef(c, `${path}.include`, category.include)
        return
      }
      const cat = c.object(path, category)
      if (!cat) return
      c.onlyKeys(path, cat, CATEGORY_KEYS)
      const id = c.string(`${path}.id`, cat.id, true, CATEGORY_ID, 'must be letters and digits only')
      if (id !== null) {
        if (categoryIds.has(id)) c.fail(`${path}.id`, `duplicate category id "${id}"`)
        categoryIds.add(id)
      }
      c.string(`${path}.name`, cat.name)
      for (const key of ['color1', 'color2', 'color3']) {
        c.string(`${path}.${key}`, cat[key], true, HEX_COLOUR, 'expected a "#rrggbb" colour')
      }
      const menus = checkMenus(c, `${path}.menus`, cat.menus)
      const blocks = c.array(`${path}.blocks`, cat.blocks)
      if (blocks) {
        const seen = new Set<string>()
        blocks.forEach((block, j) => {
          if (block === '---') return
          if (isInclude(block)) {
            const b = block as JsonObject
            c.onlyKeys(`${path}.blocks[${j}]`, b, BLOCK_INCLUDE_KEYS)
            checkIncludeRef(c, `${path}.blocks[${j}].include`, b.include)
            const names = c.stringArray(`${path}.blocks[${j}].blocks`, b.blocks, false, true)
            names?.forEach((name, k) => {
              if (!IDENTIFIER.test(name)) c.fail(`${path}.blocks[${j}].blocks[${k}]`, 'must be an opcode')
            })
            return
          }
          const opcode = checkBlock(c, `${path}.blocks[${j}]`, block, { menus, isHat: false })
          if (opcode !== null) {
            if (seen.has(opcode))
              c.fail(`${path}.blocks[${j}].opcode`, `duplicate opcode "${opcode}" in category "${id}"`)
            seen.add(opcode)
          }
        })
      }
    })
  }

  const hats = c.array('blocks.hats', root.hats, false)
  if (hats) {
    hats.forEach((hat, i) => {
      const opcode = checkBlock(c, `blocks.hats[${i}]`, hat, { menus: null, isHat: true })
      if (opcode !== null) {
        if (opcodes.has(opcode)) c.fail(`blocks.hats[${i}].opcode`, `duplicate hat opcode "${opcode}"`)
        opcodes.add(opcode)
      }
    })
  }

  const provider = c.object('blocks.pinProvider', root.pinProvider, false)
  if (provider) {
    c.onlyKeys('blocks.pinProvider', provider, PIN_PROVIDER_KEYS)
    for (const [key, names] of [
      ['write', ['UNIT', 'INDEX', 'LEVEL']],
      ['read', ['UNIT', 'INDEX']],
      ['setup', ['UNIT', 'ADDRESS', 'ENGINE']],
    ] as const) {
      const template = c.string(`blocks.pinProvider.${key}`, provider[key])
      if (template !== null)
        checkTemplate(c, `blocks.pinProvider.${key}`, template, new Set(names), ['value'], new Set())
    }
    c.stringArray('blocks.pinProvider.imports', provider.imports, false)
  }

  checkPartLinks(c, root.parts, categories ?? [])

  return c.result(root as unknown as BoardBlocksSource)
}

/**
 * The setup blocks' links to parts (`parts`): each names a setup block of a category of this file, and every
 * argument it names is one of that block's.
 * @param c - the checker
 * @param value - `blocks.parts` as written
 * @param categories - the file's categories as written
 */
function checkPartLinks(c: Checker, value: unknown, categories: unknown[]): void {
  const links = c.array('blocks.parts', value, false)
  links?.forEach((raw, i) => {
    const path = `blocks.parts[${i}]`
    const link = c.object(path, raw)
    if (!link) return
    c.onlyKeys(path, link, PART_LINK_KEYS)
    const categoryId = c.string(`${path}.category`, link.category)
    const setup = c.string(`${path}.setup`, link.setup)
    c.string(`${path}.part`, link.part, true, PART_ID, 'expected a part id')
    const category = categories.find(
      (cat): cat is JsonObject => typeof cat === 'object' && cat !== null && (cat as JsonObject).id === categoryId,
    )
    if (categoryId !== null && !category) {
      c.fail(`${path}.category`, `no category "${categoryId}" in this file`)
      return
    }
    const blocks = Array.isArray(category?.blocks) ? (category.blocks as unknown[]) : []
    const block = blocks.find(
      (b): b is JsonObject => typeof b === 'object' && b !== null && (b as JsonObject).opcode === setup,
    )
    if (setup !== null && category && !block) {
      c.fail(`${path}.setup`, `no block "${setup}" in category "${categoryId}"`)
      return
    }
    const args = new Set(Object.keys((block?.arguments as JsonObject | undefined) ?? {}))
    const isArg = (at: string, name: unknown): void => {
      if (typeof name !== 'string') c.fail(at, 'expected an argument name')
      else if (block && !args.has(name)) c.fail(at, `"${name}" is not an argument of "${setup}"`)
    }
    if (link.key !== undefined) isArg(`${path}.key`, link.key)
    if (link.address !== undefined) isArg(`${path}.address`, link.address)
    if (link.bus !== undefined) isArg(`${path}.bus`, link.bus)
    if (link.variant !== undefined) isArg(`${path}.variant`, link.variant)
    for (const key of ['params', 'pins'] as const) {
      const map = c.object(`${path}.${key}`, link[key], false)
      for (const [arg, target] of Object.entries(map ?? {})) {
        isArg(`${path}.${key}.${arg}`, arg)
        c.string(`${path}.${key}.${arg}`, target)
      }
    }
    c.array(`${path}.alternatives`, link.alternatives, false)?.forEach((id, j) => {
      c.string(`${path}.alternatives[${j}]`, id, true, PART_ID, 'expected a part id')
    })
    c.array(`${path}.supply`, link.supply, false)?.forEach((name, j) => {
      if (typeof name !== 'string' || !Object.hasOwn(link.pins ?? {}, name))
        c.fail(`${path}.supply[${j}]`, 'expected an argument in "pins"')
    })
    c.array(`${path}.ground`, link.ground, false)?.forEach((pin, j) => {
      c.string(`${path}.ground[${j}]`, pin)
    })
    // The key names the part among several, so it must be something the part is told apart by.
    if (typeof link.key === 'string') {
      const params = (link.params ?? {}) as JsonObject
      const pins = (link.pins ?? {}) as JsonObject
      if (link.key !== link.bus && !Object.hasOwn(params, link.key) && !Object.hasOwn(pins, link.key)) {
        c.fail(`${path}.key`, 'must be the bus argument, or an argument in "params" or "pins"')
      }
    }
  })
}

function checkIncludeRef(c: Checker, path: string, value: unknown): void {
  c.string(path, value, true, INCLUDE_REF, 'expected "<set>:<category>" (e.g. "common:display")')
}

function checkMenus(c: Checker, path: string, value: unknown): Record<string, JsonObject> | null {
  const menus = c.object(path, value, false)
  if (!menus) return {}
  const out: Record<string, JsonObject> = {}
  for (const [name, menu] of Object.entries(menus)) {
    const menuPath = `${path}.${name}`
    if (!IDENTIFIER.test(name)) c.fail(menuPath, 'menu name must be an identifier')
    const m = c.object(menuPath, menu)
    if (!m) continue
    c.onlyKeys(menuPath, m, MENU_KEYS)
    c.boolean(`${menuPath}.acceptReporters`, m.acceptReporters, false)
    const source = c.string(
      `${menuPath}.source`,
      m.source,
      false,
      MENU_SOURCE,
      'expected "pins", "pins:<capability>", "engines:<protocol>[:enabled]", "project:<kind>" or "wiring:i2c-address"',
    )
    if (m.items === undefined && source === null && m.source === undefined) c.fail(`${menuPath}.items`, 'required')
    if (m.items !== undefined) checkItems(c, `${menuPath}.items`, m.items)
    out[name] = m
  }
  return out
}

function checkItems(c: Checker, path: string, value: unknown): void {
  const items = c.array(path, value, true, true)
  if (!items) return
  items.forEach((item, i) => {
    const it = c.object(`${path}[${i}]`, item)
    if (!it) return
    c.onlyKeys(`${path}[${i}]`, it, ITEM_KEYS)
    c.string(`${path}[${i}].text`, it.text)
    if (typeof it.value !== 'string') c.fail(`${path}[${i}].value`, 'expected a string')
    c.string(`${path}[${i}].python`, it.python, false)
  })
}

/**
 * Checks one block.
 * @param c - the error collector
 * @param path - JSON path of the block
 * @param value - the block as parsed
 * @param ctx - the enclosing category's menus, or the hat context
 * @returns the opcode when it is valid, else null
 */
function checkBlock(c: Checker, path: string, value: unknown, ctx: BlockContext): string | null {
  const b = c.object(path, value)
  if (!b) return null
  c.onlyKeys(path, b, BLOCK_KEYS)
  const opcode = c.string(`${path}.opcode`, b.opcode, true, IDENTIFIER, 'must be an identifier')
  if (ctx.isHat) {
    if (b.blockType !== 'hat') c.fail(`${path}.blockType`, 'hats must have blockType "hat"')
  } else if (b.blockType === 'hat') {
    c.fail(`${path}.blockType`, 'hat blocks belong in the top-level "hats" list, not in a category')
  } else {
    c.oneOf(`${path}.blockType`, b.blockType, BLOCK_TYPES)
  }
  const text = c.string(`${path}.text`, b.text)
  c.oneOf(`${path}.gives`, b.gives, OBJECT_TYPES, false)
  if (b.gives !== undefined && b.blockType !== 'reporter') c.fail(`${path}.gives`, 'only a reporter gives a value')
  c.boolean(`${path}.disableMonitor`, b.disableMonitor, false)
  c.string(`${path}.notes`, b.notes, false)
  c.stringArray(`${path}.requires`, b.requires, false)?.forEach((feature, i) => {
    if (!FEATURES.includes(feature)) c.fail(`${path}.requires[${i}]`, `unknown feature "${feature}"`)
  })

  const argNames = checkArguments(c, `${path}.arguments`, b.arguments, ctx)
  const menuArgs = menuArgumentNames(b.arguments)
  if (text !== null && argNames !== null) {
    const used = new Set<string>()
    for (const m of text.matchAll(TEXT_PLACEHOLDER)) {
      used.add(m[1])
      if (!argNames.has(m[1])) c.fail(`${path}.text`, `placeholder [${m[1]}] has no matching argument`)
    }
    for (const name of argNames) {
      if (!used.has(name)) c.fail(`${path}.arguments.${name}`, `argument is not used in the block text`)
    }
  }

  const engine = c.object(`${path}.engine`, b.engine, false)
  if (engine) {
    c.onlyKeys(`${path}.engine`, engine, ENGINE_KEYS)
    if (ctx.isHat) c.fail(`${path}.engine`, 'hats have no engine role')
    const provides = c.string(`${path}.engine.provides`, engine.provides, false, KEBAB_ID, 'must be kebab-case')
    const number = c.string(`${path}.engine.number`, engine.number, false)
    c.string(`${path}.engine.needs`, engine.needs, false, KEBAB_ID, 'must be kebab-case')
    if (provides !== null && number === null) c.fail(`${path}.engine.number`, 'required with "provides"')
    if (number !== null && argNames && !argNames.has(number)) {
      c.fail(`${path}.engine.number`, `no argument named "${number}"`)
    }
  }

  checkPython(c, `${path}.python`, b.python, ctx, argNames ?? new Set(), menuArgs)
  return opcode
}

/**
 * The arguments that select a menu item (`menu` or inline `options`), the only ones `${NAME:item}` may read.
 * @param value - the block's `arguments` as parsed
 * @returns the names of the menu-backed arguments
 */
function menuArgumentNames(value: unknown): Set<string> {
  const names = new Set<string>()
  if (!isObject(value)) return names
  for (const [name, arg] of Object.entries(value)) {
    if (isObject(arg) && (arg.menu !== undefined || arg.options !== undefined)) names.add(name)
  }
  return names
}

function checkArguments(c: Checker, path: string, value: unknown, ctx: BlockContext): Set<string> | null {
  const args = c.object(path, value, false)
  const names = new Set<string>()
  if (!args) return names
  let ok = true
  for (const [name, arg] of Object.entries(args)) {
    const argPath = `${path}.${name}`
    if (!IDENTIFIER.test(name)) {
      c.fail(argPath, 'argument name must be an identifier')
      ok = false
    }
    names.add(name)
    const a = c.object(argPath, arg)
    if (!a) continue
    c.onlyKeys(argPath, a, ARGUMENT_KEYS)
    const type = c.oneOf(`${argPath}.type`, a.type, ARGUMENT_TYPES)
    if (a.menu !== undefined) {
      const menu = c.string(`${argPath}.menu`, a.menu)
      if (menu !== null) {
        if (ctx.isHat) c.fail(`${argPath}.menu`, 'hats have no category menus; use inline "options"')
        else if (ctx.menus && !Object.prototype.hasOwnProperty.call(ctx.menus, menu)) {
          c.fail(
            `${argPath}.menu`,
            `unknown menu "${menu}" (declared: ${Object.keys(ctx.menus).join(', ') || 'none'})`,
          )
        }
      }
    }
    if (a.options !== undefined) checkItems(c, `${argPath}.options`, a.options)
    if (ctx.isHat && a.options === undefined && type !== null && type !== 'string' && type !== 'menu') {
      c.fail(argPath, 'a hat has "options" to choose from, or a "string" to type in')
    }
    if (type === 'menu' && a.menu === undefined && a.options === undefined) {
      c.fail(argPath, 'a "menu" argument needs "menu" (a category menu) or "options"')
    }
    if (a.default !== undefined && typeof a.default !== 'string' && typeof a.default !== 'number') {
      c.fail(`${argPath}.default`, 'expected a string or a number')
    }
    const min = c.number(`${argPath}.min`, a.min, false)
    const max = c.number(`${argPath}.max`, a.max, false)
    if ((a.min === undefined) !== (a.max === undefined)) {
      c.fail(argPath, '"min" and "max" must be given together')
    } else if (min !== null && max !== null) {
      if (type !== 'number') c.fail(argPath, '"min"/"max" are only valid for "number" arguments')
      else if (!boundedNumberType(min, max)) {
        c.fail(argPath, `unsupported range ${min}..${max} (supported: ${supportedRangesText()})`)
      }
    }
  }
  return ok ? names : null
}

function checkPython(
  c: Checker,
  path: string,
  value: unknown,
  ctx: BlockContext,
  argNames: Set<string>,
  menuArgs: Set<string>,
): void {
  const p = c.object(path, value)
  if (!p) return
  c.onlyKeys(path, p, PYTHON_KEYS)
  const code = c.string(`${path}.code`, p.code, false)
  const builtin = c.oneOf(`${path}.builtin`, p.builtin, PYTHON_BUILTINS, false)
  c.oneOf(`${path}.order`, p.order, PY_ORDER_NAMES, false)
  c.oneOf(`${path}.argOrder`, p.argOrder, PY_ORDER_NAMES, false)
  c.stringArray(`${path}.imports`, p.imports, false)
  const definitions = c.object(`${path}.definitions`, p.definitions, false)
  if (definitions) {
    for (const [name, def] of Object.entries(definitions)) {
      if (typeof def !== 'string') c.fail(`${path}.definitions.${name}`, 'expected a string')
    }
  }
  if (code !== null && builtin !== null) c.fail(path, '"code" and "builtin" are mutually exclusive')
  c.oneOf(`${path}.hoist`, p.hoist, HOIST_KINDS, false)
  const codeArgs = new Set(argNames)
  const instance = c.object(`${path}.instance`, p.instance, false)
  if (instance) {
    c.onlyKeys(`${path}.instance`, instance, INSTANCE_KEYS)
    c.string(`${path}.instance.name`, instance.name, true, IDENTIFIER, 'must be an identifier')
    const instanceKey = c.string(`${path}.instance.key`, instance.key, false)
    if (instanceKey !== null && !argNames.has(instanceKey)) {
      c.fail(`${path}.instance.key`, `"${instanceKey}" is not an argument of the block`)
    }
    const instanceCode = c.string(`${path}.instance.code`, instance.code, false)
    if (instanceCode !== null) {
      checkTemplate(c, `${path}.instance.code`, instanceCode, argNames, ['value', 'field', 'item'], menuArgs)
    }
    codeArgs.add('INSTANCE')
  }
  if (code !== null) {
    checkTemplate(c, `${path}.code`, code, codeArgs, ['value', 'field', 'item', 'matrix', 'indent'], menuArgs)
  }
  const access = c.object(`${path}.pinAccess`, p.pinAccess, false)
  if (access) {
    c.onlyKeys(`${path}.pinAccess`, access, PIN_ACCESS_KEYS)
    const pin = c.string(`${path}.pinAccess.pin`, access.pin)
    const does = c.oneOf(`${path}.pinAccess.does`, access.does, ['write', 'read'] as const)
    const level = c.string(`${path}.pinAccess.level`, access.level, does === 'write')
    for (const [key, name] of [
      ['pin', pin],
      ['level', level],
    ] as const) {
      if (name !== null && !argNames.has(name)) c.fail(`${path}.pinAccess.${key}`, `"${name}" is not an argument`)
    }
  }

  if (ctx.isHat) {
    if (code !== null || builtin !== null) c.fail(path, 'hats use "hat", not "code" or "builtin"')
    const hat = c.object(`${path}.hat`, p.hat)
    if (!hat) return
    c.onlyKeys(`${path}.hat`, hat, HAT_KEYS)
    const kind = c.oneOf(`${path}.hat.kind`, hat.kind, HAT_KINDS)
    const name = c.string(`${path}.hat.name`, hat.name, false)
    const condition = c.string(`${path}.hat.condition`, hat.condition, false)
    const suffixKey = c.string(`${path}.hat.suffixKey`, hat.suffixKey, false)
    c.stringArray(`${path}.hat.params`, hat.params, false)
    c.stringArray(`${path}.hat.imports`, hat.imports, false)
    c.string(`${path}.hat.preamble`, hat.preamble, false)
    if (kind === 'begin') {
      for (const key of ['name', 'condition', 'params', 'suffixKey']) {
        if (hat[key] !== undefined) c.fail(`${path}.hat.${key}`, 'not valid for a "begin" hat')
      }
    } else if (kind !== null) {
      if (name === null && hat.name === undefined) c.fail(`${path}.hat.name`, `required for a "${kind}" hat`)
      if (kind === 'poll' && condition === null && hat.condition === undefined) {
        c.fail(`${path}.hat.condition`, 'required for a "poll" hat')
      }
      if (kind === 'function' && hat.condition !== undefined)
        c.fail(`${path}.hat.condition`, 'not valid for a "function" hat')
      if (hat.preamble !== undefined) c.fail(`${path}.hat.preamble`, 'only valid for a "begin" hat')
    }
    for (const [key, template] of [
      ['name', name],
      ['condition', condition],
      ['suffixKey', suffixKey],
    ] as const) {
      if (template === null) continue
      const sources = key === 'condition' ? ['field', 'item'] : ['field']
      checkTemplate(c, `${path}.hat.${key}`, template, argNames, sources, menuArgs)
    }
  } else {
    if (p.hat !== undefined) c.fail(`${path}.hat`, 'only valid for hat blocks')
    if (code === null && builtin === null && p.code === undefined && p.builtin === undefined) {
      c.fail(path, '"code" (a template) or "builtin" is required')
    }
  }
}

function checkTemplate(
  c: Checker,
  path: string,
  template: string,
  argNames: Set<string>,
  sources: readonly string[],
  menuArgs: Set<string>,
): void {
  let segments
  try {
    segments = parseTemplate(template)
  } catch (e) {
    c.fail(path, e instanceof TemplateSyntaxError ? e.message : String(e))
    return
  }
  for (const segment of segments) {
    if (segment.kind !== 'placeholder') continue
    if (segment.source === 'statement') {
      c.fail(path, `${segment.raw}: statement inputs are not supported (no C-block types yet)`)
      continue
    }
    if (!sources.includes(segment.source)) {
      c.fail(path, `${segment.raw}: only ${sources.join('/')} placeholders are valid here`)
      continue
    }
    if (segment.source !== 'indent' && !argNames.has(segment.name)) {
      c.fail(path, `${segment.raw}: no argument named "${segment.name}"`)
    } else if (segment.source === 'item' && !menuArgs.has(segment.name)) {
      c.fail(path, `${segment.raw}: ":item" needs an argument with a menu or options`)
    }
  }
}
