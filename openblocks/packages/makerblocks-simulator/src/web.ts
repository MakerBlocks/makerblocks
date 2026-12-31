/**
 * The network of a simulated board (python/socket.py): what it asks a web server for, the browser gets. A server that does not
 * allow web pages to read it (CORS) stays closed to the simulator, though not to a board; the page is told why.
 */
import { toHex } from './hex'
import type { WebBlock } from './types'

/** Bytes that wait for the program; the browser reads on when there are fewer. */
const MOST_WAITING = 131072

/** Milliseconds a server has to show that it is there at all. */
const PROBE_MS = 4000

/** Names and addresses of a home network. */
const LOCAL =
  /^(localhost|[^.]+|.*\.(local|lan|home|internal)|(127|10)\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|\[.*\])$/i

/** What the console of the program says, for each reason. */
const SAID: Record<WebBlock, string> = {
  refused: 'the site does not let web pages read it; a board can',
  insecure: 'it does not answer over https, and this page may not use http; a board may, if the address is right',
  local: 'the browser does not let this page read your own network; a board can',
  offline: 'this computer is offline',
  missing: 'nothing answers there',
  raw: 'a browser cannot open connections that are not for web pages; a board can',
  sending: 'the simulator only gets pages and sends nothing; a board can',
}

/** How far a request is: on its way, answered, or failed. */
const STATE = { asked: 0, answered: 1, failed: 2 }

interface Request {
  state: number
  /** The answer's first lines, as a server sends them. */
  head: string
  pieces: Uint8Array[]
  waiting: number
  isOver: boolean
  isReading: boolean
  reader: ReadableStreamDefaultReader<Uint8Array> | null
  stop: AbortController
}

/**
 * What a program may see of an answer: its own lines, but not those about a packing the browser has undone.
 * @param response - the answer
 * @returns its first lines
 */
const headOf = (response: Response): string => {
  const isPacked = response.headers.has('content-encoding')
  const lines = [...response.headers]
    .filter(([name]) => !/^(content-encoding|transfer-encoding|connection)$/.test(name))
    .filter(([name]) => !(isPacked && name === 'content-length'))
    .map(([name, value]) => `${name}: ${value}\r\n`)
  return `HTTP/1.0 ${response.status} ${response.statusText || '-'}\r\n${lines.join('')}\r\n`
}

/** The web requests of one run. */
export class Web {
  readonly #requests = new Map<number, Request>()
  /** host -> the reasons the page was told */
  readonly #told = new Map<string, WebBlock[]>()
  readonly #print: (text: string) => void
  readonly #onBlocked: (host: string, why: WebBlock) => void
  #last = 0

  /**
   * @param print - prints a line for the person at the program's console
   * @param onBlocked - called once for each server and reason the program gets nothing from it
   */
  constructor(print: (text: string) => void, onBlocked: (host: string, why: WebBlock) => void) {
    this.#print = print
    this.#onBlocked = onBlocked
  }

  #tell(host: string, why: WebBlock): void {
    const told = this.#told.get(host) ?? []
    if (told.includes(why)) return
    this.#told.set(host, [...told, why])
    this.#print(`simulator: nothing from ${host}: ${SAID[why]}.\n`)
    this.#onBlocked(host, why)
  }

  /**
   * Why a request failed. The browser does not say; but it does say whether a server is there, when nobody wants to read
   * the answer (`no-cors`).
   * @param address - what was asked for
   * @param stop - fires when nobody waits for the request any more
   * @returns the reason
   */
  async #reason(address: string, stop: AbortSignal): Promise<WebBlock> {
    const { hostname, protocol } = new URL(address)
    if (LOCAL.test(hostname)) return 'local'
    if ((navigator.onLine as boolean | undefined) === false) return 'offline'
    const isBarred = protocol === 'http:' && (globalThis.location as Location | undefined)?.protocol === 'https:'
    try {
      await fetch(isBarred ? address.replace('http:', 'https:') : address, {
        method: 'HEAD',
        mode: 'no-cors',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.any([stop, AbortSignal.timeout(PROBE_MS)]),
      })
      return 'refused'
    } catch {
      return isBarred ? 'insecure' : 'missing'
    }
  }

  async #ask({ stop }: Request, address: string, range: string): Promise<Response> {
    const options: RequestInit = {
      signal: stop.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      ...(range ? { headers: { Range: range } } : {}),
    }
    try {
      return await fetch(address, options)
    } catch (error) {
      // a page that came by https may not read http
      if (stop.signal.aborted || !address.startsWith('http://')) throw error
      return fetch(address.replace('http://', 'https://'), options)
    }
  }

  /**
   * Take in what comes, as long as there is room.
   * @param request - an answered one
   */
  #read(request: Request): void {
    const { reader } = request
    if (request.isReading || request.isOver || !reader || request.waiting >= MOST_WAITING) return
    request.isReading = true
    const onPart = ({ done, value }: { done: boolean; value?: Uint8Array }) => {
      request.isReading = false
      request.isOver = done
      if (value) {
        request.pieces.push(value)
        request.waiting += value.length
      }
      this.#read(request)
    }
    reader.read().then(onPart, () => {
      request.isOver = true
    })
  }

  /** Give up everything that is still on its way. */
  close(): void {
    for (const id of [...this.#requests.keys()]) this.python.close(id)
  }

  /** What `socket.py` calls (the Python module `_web`). */
  readonly python = {
    /**
     * Get what is at an address.
     * @param address - with http:// or https://
     * @param range - the part of it, as the header Range says it; "" for all
     * @returns the number of the request
     */
    open: (address: string, range: string): number => {
      const request: Request = {
        state: STATE.asked,
        head: '',
        pieces: [],
        waiting: 0,
        isOver: false,
        isReading: false,
        reader: null,
        stop: new AbortController(),
      }
      this.#requests.set(++this.#last, request)
      const onAnswer = (response: Response) => {
        request.reader = response.body?.getReader() ?? null
        request.isOver = !request.reader
        request.head = headOf(response)
        request.state = STATE.answered
        this.#read(request)
      }
      const onFailure = async () => {
        const host = address.split('/')[2] ?? address
        if (!this.#told.has(host)) {
          const why = await this.#reason(address, request.stop.signal).catch((): WebBlock => 'missing')
          if (!request.stop.signal.aborted) this.#tell(host, why)
        }
        request.state = STATE.failed
      }
      this.#ask(request, address, range).then(onAnswer, onFailure)
      return this.#last
    },
    /**
     * The program wants what no browser does.
     * @param host - of whom
     * @param why - `raw` or `sending`
     */
    refuse: (host: string, why: WebBlock): void => {
      this.#tell(host, why)
    },
    /**
     * @param id - a request
     * @returns 0 while it is on its way, 1 when the server answered, 2 when it failed
     */
    state: (id: number): number => this.#requests.get(id)?.state ?? STATE.failed,
    /**
     * @param id - a request
     * @returns the first lines of the answer
     */
    head: (id: number): string => this.#requests.get(id)?.head ?? '',
    /**
     * @param id - a request
     * @param most - so many bytes at most
     * @returns the next ones in hexadecimal, "" when none are there yet, null after the last one
     */
    read: (id: number, most: number): string | null => {
      const request = this.#requests.get(id)
      if (!request) return null
      const first = request.pieces[0] as Uint8Array | undefined
      if (!first) return request.isOver ? null : ''
      const part = first.subarray(0, most)
      if (part.length < first.length) request.pieces[0] = first.subarray(most)
      else request.pieces.shift()
      request.waiting -= part.length
      this.#read(request)
      return toHex(part)
    },
    close: (id: number): void => {
      const request = this.#requests.get(id)
      if (!request) return
      this.#requests.delete(id)
      request.stop.abort()
    },
  }
}
