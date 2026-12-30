/**
 * The network of a simulated board (python/socket.py): what it asks a web server for, the browser gets. A server that does not
 * allow web pages to read it (CORS) stays closed to the simulator, though not to a board.
 */
import { toHex } from './hex'

/** Bytes that wait for the program; the browser reads on when there are fewer. */
const MOST_WAITING = 131072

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
  readonly #told = new Set<string>()
  readonly #tell: (text: string) => void
  #last = 0

  /**
   * @param tell - prints a line for the person at the program's console
   */
  constructor(tell: (text: string) => void) {
    this.#tell = tell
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
      this.#ask(request, address, range).then(onAnswer, () => {
        request.state = STATE.failed
        const host = address.split('/')[2] ?? address
        if (request.stop.signal.aborted || this.#told.has(host)) return
        this.#told.add(host)
        this.#tell(
          `simulator: the browser got nothing from ${host}. Many servers do not let web pages read them; a board can.\n`,
        )
      })
      return this.#last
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
