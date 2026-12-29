/** Values between Python and an extension's C++: as text (JSON) on Python's side, as MakeCode's objects in the module's memory. */
import { fromHex, toHex } from './hex'

/** What `makerblocks_native.py` writes: numbers, truth values and null as they are, `s…` a string, `b…` bytes, `{o}` any other object. */
export type Value = number | boolean | null | string | Value[] | { o: number }

/** What `makerblocks_pxt_kind` says of a value (makerblocks_pxtrt.h). */
const KIND = { undefined: 0, false: 1, true: 2, int: 3, number: 4, string: 5, buffer: 6, other: 7, array: 8 }

/** The functions of a module that the values need (`EXPORTS` of `@makerblocks/native-build`, simulator.ts). */
export interface ValueExports {
  memory: WebAssembly.Memory
  malloc(size: number): number
  makerblocks_pxt_kind(value: number, data: number, length: number, number: number): number
  makerblocks_pxt_new_string(data: number, length: number): number
  makerblocks_pxt_new_buffer(data: number, length: number): number
  makerblocks_pxt_new_number(number: number): number
  makerblocks_pxt_new_bool(is: number): number
  makerblocks_pxt_new_array(): number
  makerblocks_pxt_array_push(array: number, value: number): void
}

/** The values of one module. */
export class Values {
  readonly #of: ValueExports
  /** Room for what `makerblocks_pxt_kind` answers: a pointer, a length and a number. */
  readonly #answer: number
  /** The objects of Python that the C++ holds: the address it knows each by, and back. */
  readonly #addresses = new Map<number, number>()
  readonly #objects = new Map<number, number>()
  /** Room for what goes in; it grows. */
  #room = { at: 0, size: 0 }

  /**
   * @param exports - the module's functions
   */
  constructor(exports: ValueExports) {
    this.#of = exports
    this.#answer = exports.malloc(16)
  }

  /**
   * Some of the module's memory.
   * @param at - its address
   * @param length - how many bytes
   * @returns a view of it, good until the module's memory grows
   */
  bytes(at: number, length: number): Uint8Array {
    return new Uint8Array(this.#of.memory.buffer, at, length)
  }

  /**
   * A C string.
   * @param at - its address
   * @returns its text
   */
  text(at: number): string {
    const memory = new Uint8Array(this.#of.memory.buffer)
    return new TextDecoder().decode(memory.slice(at, memory.indexOf(0, at)))
  }

  #put(bytes: Uint8Array): number {
    if (bytes.length > this.#room.size) {
      const size = Math.max(256, bytes.length * 2)
      this.#room = { at: this.#of.malloc(size), size }
    }
    this.bytes(this.#room.at, bytes.length).set(bytes)
    return this.#room.at
  }

  /**
   * An object of Python, by the address the C++ knows it by.
   * @param at - the address
   * @returns its number; undefined for none
   */
  objectAt(at: number): number | undefined {
    return this.#objects.get(at)
  }

  /**
   * @param value - a value of Python
   * @returns the MakeCode value, by its address or as a tagged number
   */
  toModule(value: Value): number {
    const of = this.#of
    if (value === null) return 0
    if (typeof value === 'boolean') return of.makerblocks_pxt_new_bool(value ? 1 : 0)
    if (typeof value === 'number') return of.makerblocks_pxt_new_number(value)
    if (typeof value === 'string') {
      const bytes = value.startsWith('s') ? new TextEncoder().encode(value.slice(1)) : fromHex(value.slice(1))
      const at = this.#put(bytes)
      return value.startsWith('s')
        ? of.makerblocks_pxt_new_string(at, bytes.length)
        : of.makerblocks_pxt_new_buffer(at, bytes.length)
    }
    if (Array.isArray(value)) {
      const array = of.makerblocks_pxt_new_array()
      for (const item of value) of.makerblocks_pxt_array_push(array, this.toModule(item))
      return array
    }
    let at = this.#addresses.get(value.o)
    if (at === undefined) {
      at = of.malloc(16)
      this.bytes(at, 16).fill(0)
      this.#addresses.set(value.o, at)
      this.#objects.set(at, value.o)
    }
    return at
  }

  /**
   * @param value - a MakeCode value
   * @returns the value for Python
   */
  fromModule(value: number): Value {
    const kind = this.#of.makerblocks_pxt_kind(value, this.#answer, this.#answer + 4, this.#answer + 8)
    const view = new DataView(this.#of.memory.buffer, this.#answer, 16)
    const [at, length] = [view.getUint32(0, true), view.getUint32(4, true)]
    if (kind === KIND.undefined) return null
    if (kind === KIND.false || kind === KIND.true) return kind === KIND.true
    if (kind === KIND.int || kind === KIND.number) return view.getFloat64(8, true)
    if (kind === KIND.string) return `s${new TextDecoder().decode(this.bytes(at, length).slice())}`
    if (kind === KIND.buffer) return `b${toHex(this.bytes(at, length))}`
    if (kind === KIND.array) {
      const items = new Uint32Array(this.#of.memory.buffer.slice(at, at + length * 4))
      return Array.from(items, (item) => this.fromModule(item))
    }
    const object = this.#objects.get(value)
    return object === undefined ? null : { o: object }
  }
}
