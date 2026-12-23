import { createHmac, webcrypto } from 'node:crypto'
import { describe, expect, test, vi } from 'vitest'
import {
  answerNonce,
  lookForBoard,
  type WebSocketLike,
  WifiConnectError,
  type WifiEnv,
  WifiSerialPort,
  wifiHosts,
  type WifiTarget,
} from '../src/wifi-serial'

const NONCE = '00112233445566778899aabbccddeeff'
const CODE = '12345678'
const right = createHmac('sha256', CODE).update(Buffer.from(NONCE, 'hex')).digest('hex')

/** A board that answers at some hosts; time runs only as fast as the code under test waits. */
class Lan {
  up = new Set<string>()
  tried: string[] = []
  sockets: FakeSocket[] = []
  now = 0
  private sleepers: { at: number; wake: () => void }[] = []
  env: WifiEnv = {
    webSocket: (url) => {
      const host = new URL(url).hostname
      this.tried.push(host)
      const socket = new FakeSocket(this.up.has(host))
      this.sockets.push(socket)
      return socket
    },
    subtle: webcrypto.subtle as unknown as SubtleCrypto,
    sleep: (ms) => new Promise((wake) => this.sleepers.push({ at: this.now + ms, wake })),
  }

  get last(): FakeSocket {
    return this.sockets[this.sockets.length - 1]
  }

  async pass(ms: number): Promise<void> {
    const end = this.now + ms
    while (this.now < end) {
      this.now += 100
      const due = this.sleepers.filter((s) => s.at <= this.now)
      this.sleepers = this.sleepers.filter((s) => s.at > this.now)
      due.forEach((s) => s.wake())
      await settle()
    }
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 2))

class FakeSocket implements WebSocketLike {
  binaryType: BinaryType = 'blob'
  bufferedAmount = 0
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: ((event: unknown) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  sent: string[] = []
  closed = false
  /** What the board sends in the same moment as its "ok". */
  static kept: string | null = null
  /** Whether the board asks for a code; an earlier firmware does not say. */
  static asks: boolean | undefined = undefined

  constructor(answers: boolean) {
    if (answers)
      queueMicrotask(() =>
        this.onmessage?.({ data: JSON.stringify({ makerblocks: 1, nonce: NONCE, code: FakeSocket.asks }) }),
      )
  }

  send(data: unknown): void {
    if (typeof data === 'string') {
      this.onmessage?.({ data: data === right || FakeSocket.asks === false ? 'ok' : 'wrong code' })
      if (FakeSocket.kept) this.onmessage?.({ data: bytes(FakeSocket.kept) })
    } else this.sent.push(Buffer.from(data as ArrayBuffer).toString())
  }

  close(): void {
    this.closed = true
  }

  says(data: unknown): void {
    this.onmessage?.({ data })
  }
}

const writer = (port: WifiSerialPort) => {
  if (!port.writable) throw new Error('the port is closed')
  return port.writable.getWriter()
}
const reader = (port: WifiSerialPort) => {
  if (!port.readable) throw new Error('the port is closed')
  return port.readable.getReader()
}
const bytes = (text: string) => new TextEncoder().encode(text).buffer
const board: WifiTarget = { name: 'makerblocks-1a2b', address: '192.168.1.57', code: CODE }

describe('a board on Wi-Fi as a serial port', () => {
  test('answers the nonce with its HMAC, never with the code', async () => {
    expect(await answerNonce(webcrypto.subtle as unknown as SubtleCrypto, CODE, NONCE)).toBe(right)
  })

  test('tries the name first, then the address', () => {
    expect(wifiHosts(board)).toEqual(['makerblocks-1a2b.local', '192.168.1.57'])
    expect(wifiHosts({ name: 'robot.local', address: 'robot.local', code: '' })).toEqual(['robot.local'])
    expect(wifiHosts({ address: ' 192.168.4.1 ', code: '' })).toEqual(['192.168.4.1'])
  })

  test('finds the board by its address when the name is not found, and carries bytes both ways', async () => {
    const lan = new Lan()
    lan.up.add('192.168.1.57')
    const port = new WifiSerialPort(board, lan.env)
    const opened = port.open()
    await lan.pass(7000)
    await opened
    expect(port.host).toBe('192.168.1.57')
    const socket = lan.last
    const out = writer(port)
    await out.write(new TextEncoder().encode('\x03'))
    expect(socket.sent).toEqual(['\x03'])
    socket.says(bytes('>>> '))
    const { value } = await reader(port).read()
    expect(new TextDecoder().decode(value)).toBe('>>> ')
  })

  test('a board that asks for no code is connected without one, any other is not', async () => {
    const lan = new Lan()
    lan.up.add('makerblocks-1a2b.local')
    const refused = new WifiSerialPort({ ...board, code: '' }, lan.env).open()
    await expect(refused).rejects.toMatchObject({ name: 'WifiConnectError', reason: 'code' })
    FakeSocket.asks = false
    try {
      const port = new WifiSerialPort({ ...board, code: '' }, lan.env)
      await port.open()
      expect(port.connected).toBe(true)
      await port.close()
    } finally {
      FakeSocket.asks = undefined
    }
  })

  test('what the board kept of its console, sent right behind its "ok", is not lost', async () => {
    const lan = new Lan()
    lan.up.add('makerblocks-1a2b.local')
    FakeSocket.kept = 'Traceback'
    try {
      const port = new WifiSerialPort(board, lan.env)
      await port.open()
      const input = reader(port)
      expect(new TextDecoder().decode((await input.read()).value)).toBe('Traceback')
      lan.last.onclose?.({})
      await lan.pass(3000)
      expect(lan.sockets.length).toBe(2)
      expect(new TextDecoder().decode((await input.read()).value)).toBe('Traceback')
    } finally {
      FakeSocket.kept = null
    }
  })

  test('a wrong code is said as such, and only once: wrong answers lock the board', async () => {
    const lan = new Lan()
    lan.up.add('makerblocks-1a2b.local').add('192.168.1.57')
    const error = await new WifiSerialPort({ ...board, code: '00000000' }, lan.env).open().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(WifiConnectError)
    expect((error as WifiConnectError).reason).toBe('code')
    expect(lan.tried).toEqual(['makerblocks-1a2b.local'])
  })

  test('nobody there, no board chosen, no secure page', async () => {
    const lan = new Lan()
    const nobody = new WifiSerialPort(board, lan.env).open().catch((e: WifiConnectError) => e.reason)
    await lan.pass(13000)
    expect(await nobody).toBe('unreachable')
    await expect(new WifiSerialPort({ code: '' }, lan.env).open()).rejects.toMatchObject({ reason: 'no-target' })
    await expect(new WifiSerialPort(board, { ...lan.env, subtle: null }).open()).rejects.toMatchObject({
      reason: 'insecure',
    })
  })

  test('a restart keeps the port open: it connects again and sends what was written meanwhile', async () => {
    const lan = new Lan()
    lan.up.add('makerblocks-1a2b.local')
    const port = new WifiSerialPort(board, lan.env)
    await port.open()
    lan.up.clear()
    lan.sockets[0].onclose?.({})
    const written = writer(port).write(new TextEncoder().encode('hello'))
    await lan.pass(9000)
    lan.up.add('makerblocks-1a2b.local')
    await lan.pass(9000)
    await written
    expect(lan.last.sent).toEqual(['hello'])
  })

  test('silence means the board was reset; its heartbeat keeps the connection', async () => {
    const lan = new Lan()
    lan.up.add('makerblocks-1a2b.local')
    const port = new WifiSerialPort(board, lan.env)
    await port.open()
    for (let i = 0; i < 10; i++) {
      await lan.pass(3000)
      lan.sockets[0].says('.')
    }
    expect(lan.sockets).toHaveLength(1)
    await lan.pass(20000)
    expect(lan.sockets.length).toBeGreaterThan(1)
    expect(lan.sockets[0].closed).toBe(true)
  })

  test('a board that does not come back is lost', async () => {
    const lan = new Lan()
    lan.up.add('makerblocks-1a2b.local')
    const port = new WifiSerialPort(board, lan.env)
    await port.open()
    const lost = vi.fn()
    port.addEventListener('disconnect', lost)
    const reading = reader(port).read()
    reading.catch(() => undefined)
    lan.up.clear()
    lan.sockets[0].onclose?.({})
    await lan.pass(1300000)
    await expect(reading).rejects.toThrow('lost')
    expect(lost).toHaveBeenCalledOnce()
  }, 60000)

  test('asks a board whether it is there', async () => {
    const asked: string[] = []
    const get = ((url: string, init: { targetAddressSpace?: string }) => {
      asked.push(`${url} ${init.targetAddressSpace}`)
      return url.includes('.local')
        ? Promise.reject(new TypeError('no'))
        : Promise.resolve(new Response(JSON.stringify({ makerblocks: 1, name: 'makerblocks-1a2b', board: 'x' })))
    }) as unknown as typeof fetch
    expect(await lookForBoard(board, { fetch: get })).toEqual({ name: 'makerblocks-1a2b', board: 'x' })
    expect(asked).toEqual(['http://makerblocks-1a2b.local:8266/info local', 'http://192.168.1.57:8266/info local'])
    expect(await lookForBoard({ address: 'printer' }, { fetch: () => Promise.resolve(new Response('{}')) })).toBe(
      null,
    )
  })
})
