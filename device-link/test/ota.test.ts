import { createHash } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { VirtualClock } from '../src/clock'
import { OtaUnsupportedError, updateFirmware } from '../src/ota'
import { type Repl, ReplError } from '../src/repl'
import type { SerialSession } from '../src/session'

/** The board's side of an update, as makerblocks_update.py behaves. */
class Board {
  active = false
  slots = 1
  running = 'ota_0'
  next = 'ota_0'
  oldFirmware = false
  refuses: string | null = null
  rollsBack = false
  log: string[] = []
  private want = 0
  private got = 0
  private out = ''

  repl = {
    promptSeen: false,
    notePrompt(rest: string) {
      this.promptSeen = rest.includes('>')
    },
    reset: () => undefined,
    enterRaw: () => Promise.resolve(),
    exitRaw: () => Promise.resolve(),
    exec: (code: string) => Promise.resolve(this.exec(code)),
    execRawNoFollow: (code: string) => {
      const [, size, sha] = /receive\((\d+),"(\w+)"\)/.exec(code) ?? []
      this.want = Number(size)
      this.got = 0
      this.log.push(`receive ${size} ${sha.slice(0, 8)}`)
      this.out = 'READY\r\n'
      return Promise.resolve()
    },
  } as unknown as Repl

  session = {
    write: (data: Uint8Array) => {
      const before = this.got
      this.got += data.length
      if (this.refuses) this.out += `\x04Traceback:\r\nValueError: ${this.refuses}\r\n\x04>`
      else if (this.got >> 15 > before >> 15) this.out += `GOT ${this.got}\r\n`
      if (!this.refuses && this.got === this.want) {
        this.next = this.running === 'ota_0' ? 'ota_1' : 'ota_0'
        this.out += 'DONE\r\n\x04\x04>'
      }
      return Promise.resolve()
    },
    readAvailable: () => {
      const out = new TextEncoder().encode(this.out)
      this.out = ''
      return out
    },
  } as unknown as SerialSession

  private exec(code: string) {
    if (code.includes('u.active')) {
      if (this.oldFirmware) throw new ReplError("ImportError: no module named 'makerblocks_update'")
      return { stdout: `ota ${this.active ? 1 : 0} ${this.slots} ${this.running}\r\n`, stderr: '' }
    }
    if (code.includes('request()')) {
      this.log.push('update mode')
      this.active = true
    }
    if (code.includes('restart()')) {
      this.log.push('restart')
      this.active = false
      if (!this.rollsBack) this.running = this.next
    }
    return { stdout: '', stderr: '' }
  }
}

const image = new Uint8Array(200000).map((_, i) => i * 7)
const sha = createHash('sha256').update(image).digest('hex').slice(0, 8)
const update = (board: Board, options = {}) =>
  updateFirmware(board.repl, board.session, image, { clock: new VirtualClock(), ...options })

describe('firmware over the board’s own link', () => {
  test('update mode first, then the image, then a restart into the other slot', async () => {
    const board = new Board()
    const stages: string[] = []
    const progress: number[] = []
    const result = await update(board, {
      onStage: (stage: string) => stages.push(stage),
      onProgress: (written: number) => progress.push(written),
    })
    expect(result).toEqual({ from: 'ota_0', to: 'ota_1' })
    expect(board.log).toEqual(['update mode', `receive 200000 ${sha}`, 'restart'])
    expect(stages).toEqual(['prepare', 'send', 'check', 'restart'])
    expect(progress.at(-1)).toBe(200000)
    expect(progress).toEqual([...progress].sort((a, b) => a - b))
  })

  test('a board already in update mode is not restarted first', async () => {
    const board = new Board()
    board.active = true
    await update(board)
    expect(board.log[0]).toMatch(/^receive/)
  })

  test('what the board says against an image is what the person reads', async () => {
    const board = new Board()
    board.refuses = 'this firmware is for another chip'
    await expect(update(board)).rejects.toThrow('this firmware is for another chip')
    expect(board.running).toBe('ota_0')
    expect(board.repl.promptSeen).toBe(true)
  })

  test('a firmware that did not start is said so', async () => {
    const board = new Board()
    board.rollsBack = true
    await expect(update(board)).rejects.toThrow('went back')
  })

  test('boards that cannot: an older firmware, room for one firmware only', async () => {
    const old = new Board()
    old.oldFirmware = true
    await expect(update(old)).rejects.toMatchObject({ reason: 'firmware' })
    const small = new Board()
    small.slots = 0
    const error = await update(small).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OtaUnsupportedError)
    expect(small.log).toEqual([])
  })
})
