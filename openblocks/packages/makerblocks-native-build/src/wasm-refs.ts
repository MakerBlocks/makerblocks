// What each function of a module that wasm-ld linked with --emit-relocs may reach: the functions it calls, those whose
// address it takes or finds in the data it uses (a table of methods, a handler), and the texts it uses. From the
// relocations, which name each reference; the format is in WebAssembly's tool conventions (Linking.md).

const FUNCTION_LEB = 0
const TABLE_INDEX = new Set([1, 2, 12, 18, 19, 24])
const MEMORY_ADDRESS = new Set([3, 4, 5, 11, 14, 15, 16, 17, 21, 22, 23, 25])
/** Relocations that have an addend after their index. */
const WITH_ADDEND = new Set([...MEMORY_ADDRESS, 8, 9])

const SYMBOL = { function: 0, data: 1, section: 3 }
const UNDEFINED = 0x10
const EXPLICIT_NAME = 0x40

class Reader {
  readonly bytes: Uint8Array
  at: number
  readonly #end: number

  constructor(bytes: Uint8Array, at = 0, end = bytes.length) {
    this.bytes = bytes
    this.at = at
    this.#end = end
  }

  get isAtEnd(): boolean {
    return this.at >= this.#end
  }

  byte(): number {
    return this.bytes[this.at++]
  }

  leb(): number {
    let value = 0
    let scale = 1
    for (;;) {
      const byte = this.byte()
      value += (byte & 0x7f) * scale
      if (byte < 0x80) return value
      scale *= 128
    }
  }

  name(): string {
    const length = this.leb()
    this.at += length
    return new TextDecoder().decode(this.bytes.subarray(this.at - length, this.at))
  }

  list<T>(item: () => T): T[] {
    return Array.from({ length: this.leb() }, item)
  }
}

interface Section {
  id: number
  name: string
  /** Where it starts, and its content (after a custom section's name). */
  start: number
  from: number
  end: number
}

interface Relocation {
  type: number
  at: number
  index: number
}

interface Symbol {
  kind: number
  index: number
  /** A data symbol's place in its segment. */
  offset: number
  size: number
}

function sectionsOf(wasm: Uint8Array): Section[] {
  const reader = new Reader(wasm, 8)
  const sections: Section[] = []
  while (!reader.isAtEnd) {
    const start = reader.at
    const id = reader.byte()
    const size = reader.leb()
    const end = reader.at + size
    const name = id === 0 ? reader.name() : ''
    sections.push({ id, name, start, from: reader.at, end })
    reader.at = end
  }
  return sections
}

/**
 * The module without what only a linker reads.
 * @param wasm a module
 * @returns the same one, without its custom sections
 */
export function stripped(wasm: Uint8Array): Uint8Array<ArrayBuffer> {
  const parts = [wasm.subarray(0, 8)]
  for (const { id, start, end } of sectionsOf(wasm)) if (id !== 0) parts.push(wasm.subarray(start, end))
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

function skipLimits(reader: Reader): void {
  const flags = reader.leb()
  reader.leb()
  if (flags & 1) reader.leb()
}

// The names of the functions a module imports, in the order of their indexes.
function importedFunctions(reader: Reader): string[] {
  const names: string[] = []
  reader.list(() => {
    reader.name()
    const name = reader.name()
    const kind = reader.byte()
    if (kind === 0) {
      reader.leb()
      names.push(name)
    } else if (kind === 1) {
      reader.byte()
      skipLimits(reader)
    } else if (kind === 2) skipLimits(reader)
    else reader.at += 2
  })
  return names
}

function readRelocations(reader: Reader): Relocation[] {
  reader.leb() // the section they are for
  return reader.list(() => {
    const type = reader.byte()
    const at = reader.leb()
    const index = reader.leb()
    if (WITH_ADDEND.has(type)) reader.leb()
    return { type, at, index }
  })
}

function readSymbols(reader: Reader): Symbol[] {
  reader.leb() // the version
  while (!reader.isAtEnd) {
    const type = reader.byte()
    const end = reader.leb() + reader.at
    if (type !== 8) {
      reader.at = end
      continue
    }
    return reader.list(() => {
      const kind = reader.byte()
      const flags = reader.leb()
      const symbol = { kind, index: -1, offset: 0, size: 0 }
      if (kind === SYMBOL.data) {
        reader.name()
        if (!(flags & UNDEFINED)) {
          symbol.index = reader.leb()
          symbol.offset = reader.leb()
          symbol.size = reader.leb()
        }
      } else {
        symbol.index = reader.leb()
        if (kind !== SYMBOL.section && (!(flags & UNDEFINED) || flags & EXPLICIT_NAME)) reader.name()
      }
      return symbol
    })
  }
  return []
}

// Where each data segment's bytes are in the file.
function segmentsOf(reader: Reader): number[] {
  return reader.list(() => {
    const flags = reader.leb()
    if (flags === 2) reader.leb()
    if (flags !== 1) {
      // the place in memory: a constant, then `end`
      reader.byte()
      reader.leb()
      reader.byte()
    }
    const length = reader.leb()
    reader.at += length
    return reader.at - length
  })
}

/** What a function of a module may reach. */
export interface Reached {
  /** The functions the module imports. */
  imports: string[]
  /** The texts in the data it uses. */
  texts: string[]
}

/**
 * What the exported functions of a module may reach. A function whose address is taken counts as reached; one that is
 * found by an address the code works out does not show.
 * @param wasm a module linked with --emit-relocs
 * @param names the exported functions asked about
 * @returns name -> what it reaches
 */
export function reachedBy(wasm: Uint8Array, names: string[]): Record<string, Reached> {
  const sections = sectionsOf(wasm)
  const read = (test: (section: Section) => boolean): Reader => {
    const section = sections.find(test)
    return section ? new Reader(wasm, section.from, section.end) : new Reader(Uint8Array.of(0))
  }
  const imported = importedFunctions(read(({ id }) => id === 2))
  const exported = new Map<string, number>()
  const exports = read(({ id }) => id === 7)
  exports.list(() => {
    const name = exports.name()
    const kind = exports.byte()
    const index = exports.leb()
    if (kind === 0) exported.set(name, index)
  })
  const symbols = readSymbols(read(({ name }) => name === 'linking'))
  const code = read(({ id }) => id === 10)
  const codeStart = code.at
  const bodies = code.list(() => {
    const size = code.leb()
    code.at += size
    return { from: code.at - size - codeStart, end: code.at - codeStart }
  })
  const data = read(({ id }) => id === 11)
  const dataStart = data.at
  const segments = segmentsOf(data)
  const inCode = readRelocations(read(({ name }) => name === 'reloc.CODE'))
  const inData = readRelocations(read(({ name }) => name === 'reloc.DATA'))
  const within = (list: Relocation[], from: number, end: number) => list.filter(({ at }) => at >= from && at < end)

  const reach = (start: number): Reached => {
    const seen = new Set<number>()
    const seenData = new Set<number>()
    const texts = new Set<string>()
    const imports = new Set<string>()
    const pending = [start]
    const follow = (relocations: Relocation[]) => {
      for (const { type, index } of relocations) {
        if (type === FUNCTION_LEB || TABLE_INDEX.has(type)) {
          if (symbols[index].kind === SYMBOL.function) pending.push(symbols[index].index)
        } else if (MEMORY_ADDRESS.has(type) && symbols[index].index >= 0 && !seenData.has(index)) {
          seenData.add(index)
          const { index: segment, offset, size } = symbols[index]
          const from = segments[segment] + offset
          const text = /^([\x20-\x7e]+)\0/.exec(
            String.fromCharCode(...wasm.subarray(from, from + Math.min(size, 200))),
          )
          if (text) texts.add(text[1])
          follow(within(inData, from - dataStart, from - dataStart + size))
        }
      }
    }
    for (let index = pending.pop(); index !== undefined; index = pending.pop()) {
      if (seen.has(index)) continue
      seen.add(index)
      if (index < imported.length) {
        imports.add(imported[index])
        continue
      }
      const { from, end } = bodies[index - imported.length]
      follow(within(inCode, from, end))
    }
    return { imports: [...imports].sort(), texts: [...texts].sort() }
  }
  return Object.fromEntries(
    names.flatMap((name) => {
      const index = exported.get(name)
      return index === undefined ? [] : [[name, reach(index)]]
    }),
  )
}
