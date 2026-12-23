/*
 * A board on the network as a Web Serial port: its REPL on a WebSocket (board-firmware/modules-common/
 * makerblocks_ws.py). A page cannot look for boards, so the caller says which one with `setWifiTarget()`: the board's
 * name (`makerblocks-1a2b`, looked up as `makerblocks-1a2b.local`), its last address and its code. The code is never
 * sent: the board's nonce is answered with an HMAC-SHA256 keyed with it.
 *
 * A board that restarts drops the connection; the port stays open meanwhile and connects again, as the Bluetooth
 * port does.
 */

export const WIFI_PORT = 8266

/** Which board, and what proves that the person may program it. */
export interface WifiTarget {
  /** The board's name on the network, without `.local`; may be missing when only the address is known. */
  name?: string | null
  /** An IP address or host name, tried when the name is not found. */
  address?: string | null
  /** Empty for a board that asks for none. */
  code: string
}

/** Why a board on the network could not be connected; `reason` picks the message the person sees. */
export class WifiConnectError extends Error {
  readonly reason: 'unreachable' | 'code' | 'busy' | 'insecure' | 'no-target'
  constructor(reason: WifiConnectError['reason'], message: string) {
    super(message)
    this.name = 'WifiConnectError'
    this.reason = reason
  }
}

/** The part of WebSocket this uses, so tests can give their own. */
export type WebSocketLike = Pick<WebSocket, 'send' | 'close' | 'binaryType' | 'bufferedAmount'> & {
  onmessage: ((event: { data: unknown }) => void) | null
  onclose: ((event: unknown) => void) | null
  onerror: ((event: unknown) => void) | null
}

export interface WifiEnv {
  webSocket: (url: string) => WebSocketLike
  subtle: Pick<SubtleCrypto, 'importKey' | 'sign'> | null
  sleep: (ms: number) => Promise<void>
}

// `crypto.subtle` exists on secure pages only (https, localhost)
const hasSubtle = (): boolean => 'crypto' in globalThis && 'subtle' in globalThis.crypto

const browserEnv = (): WifiEnv => ({
  webSocket: (url) => new WebSocket(url) as unknown as WebSocketLike,
  subtle: hasSubtle() ? globalThis.crypto.subtle : null,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
})

const NAME_TIMEOUT_MS = 6000
const RECONNECT_MS = 90000
const RECONNECT_EVERY_MS = 1000
const HIGH_WATER = 65536
/** The board says something every 3 s; after this much silence it was reset or left the network. */
const SILENCE_MS = 12000
const SILENCE_CHECK_MS = 2000

const hexToBytes = (hex: string): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(hex.length >> 1)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16)
  return out
}

/**
 * The answer to a board's nonce.
 * @param subtle Web Crypto.
 * @param code The board's code.
 * @param nonce The nonce, in hex.
 * @returns The HMAC-SHA256, in hex.
 */
export async function answerNonce(
  subtle: NonNullable<WifiEnv['subtle']>,
  code: string,
  nonce: string,
): Promise<string> {
  const key = await subtle.importKey(
    'raw',
    new TextEncoder().encode(code),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const mac = new Uint8Array(await subtle.sign('HMAC', key, hexToBytes(nonce)))
  return Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * The hosts to try for a board, the name first: it stays right when the router gives another address.
 * @param target The board.
 * @returns Host names and addresses.
 */
export function wifiHosts(target: WifiTarget): string[] {
  const name = target.name?.trim().replace(/\.local\.?$/i, '')
  const hosts = [name ? `${name}.local` : undefined, target.address?.trim()]
  return hosts.filter((host, i): host is string => !!host && hosts.indexOf(host) === i)
}

interface Link {
  socket: WebSocketLike
  /** The REPL's bytes that came right behind the "ok", before the port listened. */
  early: Uint8Array[]
}

// One connection attempt: resolves with an authenticated socket whose messages are the REPL's bytes.
async function connectOnce(host: string, code: string, env: WifiEnv, timeoutMs: number): Promise<Link> {
  const { subtle } = env
  if (!subtle) {
    throw new WifiConnectError(
      'insecure',
      'Programming by Wi-Fi needs the editor on a secure page (https or localhost)',
    )
  }
  const address = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
  const socket = env.webSocket(`ws://${address}:${WIFI_PORT}/`)
  socket.binaryType = 'arraybuffer'
  return new Promise((resolve, reject) => {
    let greeted = false
    let done = false
    const fail = (error: WifiConnectError) => {
      if (done) return
      done = true
      socket.onmessage = socket.onclose = socket.onerror = null
      socket.close()
      reject(error)
    }
    const unreachable = () => fail(new WifiConnectError('unreachable', `No board answered at ${host}`))
    socket.onclose = unreachable
    socket.onerror = unreachable
    void env.sleep(timeoutMs).then(unreachable)
    socket.onmessage = ({ data }) => {
      if (typeof data !== 'string') return
      if (!greeted) {
        let hello: { nonce?: unknown; code?: unknown }
        try {
          hello = JSON.parse(data) as typeof hello
        } catch {
          hello = {}
        }
        const { nonce } = hello
        if (typeof nonce !== 'string') return unreachable()
        greeted = true
        if (hello.code === false) {
          socket.send('-') // the board asks for no code and takes any answer
          return
        }
        if (!code) return fail(new WifiConnectError('code', 'The board asks for its code'))
        answerNonce(subtle, code, nonce).then((answer) => {
          if (!done) socket.send(answer)
        }, unreachable)
      } else if (data === 'ok') {
        done = true
        const early: Uint8Array[] = []
        socket.onmessage = ({ data }) => {
          if (data instanceof ArrayBuffer) early.push(new Uint8Array(data))
        }
        resolve({ socket, early })
      } else {
        fail(new WifiConnectError('code', 'The board refused the code'))
      }
    }
  })
}

/** A board on the network, as a Web Serial `SerialPort`. */
export class WifiSerialPort extends EventTarget {
  readable: ReadableStream<Uint8Array> | null = null
  writable: WritableStream<Uint8Array> | null = null
  onconnect: ((this: SerialPort, ev: Event) => unknown) | null = null
  ondisconnect: ((this: SerialPort, ev: Event) => unknown) | null = null
  readonly target: WifiTarget
  /** The host that answered last. */
  host: string | null = null
  private readonly env: WifiEnv
  private socket: WebSocketLike | null = null
  private linked: Promise<void> = Promise.resolve()
  private input: ReadableStreamDefaultController<Uint8Array> | null = null
  private isOpen = false
  private heard = false

  constructor(target: WifiTarget, env: WifiEnv = browserEnv()) {
    super()
    this.target = target
    this.env = env
  }

  get connected(): boolean {
    return this.socket !== null
  }

  getInfo(): SerialPortInfo {
    return {}
  }

  getSignals(): Promise<SerialInputSignals> {
    return Promise.resolve({ clearToSend: true, dataCarrierDetect: true, dataSetReady: true, ringIndicator: false })
  }

  // There are no reset lines; the board is restarted through its REPL.
  setSignals(): Promise<void> {
    return Promise.reject(new DOMException('A board on Wi-Fi has no control lines', 'NotSupportedError'))
  }

  async forget(): Promise<void> {
    await this.close().catch(() => undefined)
  }

  async open(): Promise<void> {
    if (this.isOpen) throw new DOMException('The port is already open.', 'InvalidStateError')
    const link = await this.connect()
    this.isOpen = true
    this.readable = new ReadableStream<Uint8Array>({
      start: (controller) => {
        this.input = controller
      },
    })
    this.writable = new WritableStream<Uint8Array>({ write: (chunk) => this.write(chunk) })
    this.attach(link)
  }

  close(): Promise<void> {
    if (!this.isOpen) return Promise.resolve()
    this.isOpen = false
    const socket = this.socket
    this.detach()
    socket?.close()
    try {
      this.input?.close()
    } catch {
      // cancelled by the reader already
    }
    this.input = null
    this.readable = null
    this.writable = null
    return Promise.resolve()
  }

  private async connect(): Promise<Link> {
    const hosts = wifiHosts(this.target)
    if (this.host && hosts.includes(this.host))
      hosts.sort((a, b) => Number(b === this.host) - Number(a === this.host))
    let failure: unknown = new WifiConnectError('no-target', 'No board was chosen')
    for (const host of hosts) {
      try {
        const link = await connectOnce(host, this.target.code, this.env, NAME_TIMEOUT_MS)
        this.host = host
        return link
      } catch (error) {
        failure = error
        // The board was found: another address is the same board, and wrong answers lock it for a while
        if (error instanceof WifiConnectError && error.reason !== 'unreachable') break
      }
    }
    throw failure
  }

  private attach({ socket, early }: Link): void {
    this.socket = socket
    for (const chunk of early) this.input?.enqueue(chunk)
    this.heard = true
    socket.onmessage = ({ data }) => {
      this.heard = true
      if (data instanceof ArrayBuffer) this.input?.enqueue(new Uint8Array(data))
    }
    socket.onerror = null
    const lost = () => {
      if (this.socket !== socket) return
      this.detach()
      socket.close()
      if (this.isOpen) this.linked = this.reconnect()
    }
    socket.onclose = lost
    void this.watch(socket, lost)
  }

  // Give a connection up when the board has gone silent: a reset closes nothing on this side.
  private async watch(socket: WebSocketLike, lost: () => void): Promise<void> {
    for (let silent = 0; this.socket === socket; silent += SILENCE_CHECK_MS) {
      if (this.heard) silent = 0
      this.heard = false
      if (silent >= SILENCE_MS) return lost()
      await this.env.sleep(SILENCE_CHECK_MS)
    }
  }

  private detach(): void {
    if (this.socket) this.socket.onmessage = this.socket.onclose = this.socket.onerror = null
    this.socket = null
  }

  // Through a call, so TypeScript does not keep an old answer across an `await`
  private stillOpen(): boolean {
    return this.isOpen
  }

  private async reconnect(): Promise<void> {
    for (let waited = 0; waited < RECONNECT_MS && this.stillOpen(); waited += RECONNECT_EVERY_MS) {
      await this.env.sleep(RECONNECT_EVERY_MS)
      if (!this.stillOpen()) return
      try {
        const link = await this.connect()
        if (this.stillOpen()) this.attach(link)
        else link.socket.close()
        return
      } catch (error) {
        if (error instanceof WifiConnectError && error.reason === 'code') break
      }
    }
    if (!this.stillOpen()) return
    this.isOpen = false
    this.input?.error(new DOMException('The device has been lost.', 'NetworkError'))
    this.input = null
    this.readable = null
    this.writable = null
    this.dispatchEvent(new Event('disconnect'))
  }

  private async write(chunk: Uint8Array): Promise<void> {
    await this.linked
    if (!this.socket) throw new DOMException('The device has been lost.', 'NetworkError')
    this.socket.send(chunk.slice().buffer)
    const { socket } = this
    while (this.socket === socket && socket.bufferedAmount > HIGH_WATER) await this.env.sleep(5)
  }
}

let target: WifiTarget | null = null
const ports: WifiSerialPort[] = []

/**
 * Say which board the next `requestPort()` of the Wi-Fi transport connects to.
 * @param next The board, or null.
 */
export function setWifiTarget(next: WifiTarget | null): void {
  target = next
}

/** The Wi-Fi transport's `navigator.serial`: no chooser of its own, the page's dialog chose the board. */
export const wifiSerial = {
  requestPort(): Promise<WifiSerialPort> {
    if (!target) return Promise.reject(new WifiConnectError('no-target', 'No board was chosen'))
    const port = new WifiSerialPort(target)
    ports.push(port)
    return Promise.resolve(port)
  },
  getPorts(): Promise<WifiSerialPort[]> {
    return Promise.resolve(ports.slice())
  },
}

/** What a board says about itself without the code (`GET /info`). */
export interface WifiBoardInfo {
  name: string
  board: string
}

/**
 * Ask a board whether it is on the network now.
 * @param where Its name and address.
 * @param options What to ask with.
 * @param options.fetch For tests.
 * @param options.timeoutMs How long to wait at each address (default 4000).
 * @returns What it says, or null when it does not answer.
 */
export async function lookForBoard(
  where: Pick<WifiTarget, 'name' | 'address'>,
  options: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<WifiBoardInfo | null> {
  const get = options.fetch ?? globalThis.fetch
  for (const host of wifiHosts({ ...where, code: '' })) {
    try {
      // `targetAddressSpace` tells Chrome that a secure page asks a device on the local network
      const init = { signal: AbortSignal.timeout(options.timeoutMs ?? 4000), targetAddressSpace: 'local' }
      const reply = await get(`http://${host}:${WIFI_PORT}/info`, init)
      const info = (await reply.json()) as { makerblocks?: unknown; name?: unknown; board?: unknown }
      if (info.makerblocks && typeof info.name === 'string')
        return { name: info.name, board: typeof info.board === 'string' ? info.board : '' }
    } catch {
      // not there, or the browser does not let the page ask
    }
  }
  return null
}
