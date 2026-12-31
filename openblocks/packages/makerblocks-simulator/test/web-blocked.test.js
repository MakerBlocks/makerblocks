import { afterEach, describe, expect, test, vi } from 'vitest'
import { buildCircuit } from '../src/index'
import { circuitWith, run } from './helpers.js'

/**
 * The browser's view of a few servers: Node reads them all, a browser does not.
 * @param {string} page - the protocol the editor came by
 */
const pretendWeb = (page) => {
  vi.stubGlobal('location', { protocol: page })
  vi.stubGlobal('fetch', (address, { mode, signal }) => {
    const { protocol, hostname } = new URL(address)
    const isThere =
      protocol === page || page === 'http:' ? ['open.example.org', 'closed.example.org'].includes(hostname) : false
    signal?.throwIfAborted()
    if (isThere && (mode === 'no-cors' || hostname.startsWith('open'))) return Promise.resolve(new Response('hello'))
    return Promise.reject(new TypeError('Failed to fetch'))
  })
}
afterEach(() => {
  vi.unstubAllGlobals()
})

const get = async (...addresses) => {
  const asks = addresses.map((address) => `print(repr(web.text("${address}")))`)
  const { blocked, end, printed } = await run(circuitWith([]), `import makerblocks_web as web\n${asks.join('\n')}`)
  expect(end.error).toBe(null)
  return { blocked, printed }
}

describe('what a program does not get from the web, and why', () => {
  test('a site that lets web pages read it is read', async () => {
    pretendWeb('https:')
    expect(await get('https://open.example.org/a')).toEqual({ blocked: [], printed: ["'hello'"] })
  })

  test('a site that is there but refuses is told from one that is not there', async () => {
    pretendWeb('https:')
    const { blocked, printed } = await get(
      'https://closed.example.org/a',
      'https://closed.example.org/b',
      'https://nobody.example.org/',
    )
    expect(blocked).toEqual([
      ['closed.example.org', 'refused'],
      ['nobody.example.org', 'missing'],
    ])
    expect(printed.filter((line) => line.startsWith('simulator:'))).toEqual([
      'simulator: nothing from closed.example.org: the site does not let web pages read it; a board can.',
      'simulator: nothing from nobody.example.org: nothing answers there.',
    ])
  })

  test('http without https counts only where the page came by https', async () => {
    pretendWeb('https:')
    expect((await get('http://nobody.example.org/')).blocked).toEqual([['nobody.example.org', 'insecure']])
    expect((await get('http://closed.example.org/')).blocked).toEqual([['closed.example.org', 'refused']])
    pretendWeb('http:')
    expect((await get('http://nobody.example.org/')).blocked).toEqual([['nobody.example.org', 'missing']])
  })

  test('devices in the own network', async () => {
    pretendWeb('https:')
    const { blocked } = await get('http://192.168.1.20/', 'http://makerblocks-1234.local/', 'http://172.20.0.3/')
    expect(blocked.map(([, why]) => why)).toEqual(['local', 'local', 'local'])
  })

  test('a computer without internet', async () => {
    pretendWeb('https:')
    vi.stubGlobal('navigator', { onLine: false })
    expect((await get('https://open.example.net/')).blocked).toEqual([['open.example.net', 'offline']])
  })

  test('a connection that is not for a web page, a time server, and sending', async () => {
    pretendWeb('https:')
    const program = `import makerblocks_web as web, makerblocks_clock as clock, requests
web.connect(1, "chat.example.org", 7000)
print(web.send(1, "hello"))
try:
    clock.set_from_internet()
except OSError as e:
    print("clock")
try:
    requests.post("https://open.example.org/new", json={})
except OSError as e:
    print("post")`
    // a watch: its firmware has a clock
    const { blocked, end, printed } = await run(buildCircuit('lilygo-t-watch-s3', null), program)
    expect(end.error).toBe(null)
    expect(printed).toEqual(expect.arrayContaining(['False', 'clock', 'post']))
    expect(blocked).toEqual([
      ['chat.example.org', 'raw'],
      ['pool.ntp.org', 'raw'],
      ['open.example.org', 'sending'],
    ])
  })

  test('a call to every board in the network is no blocked server', async () => {
    const program = `import socket
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
for a in ("255.255.255.255", "192.168.4.255", "224.0.0.251"):
    s.sendto(b"x", (a, 5000))`
    const { blocked, end } = await run(circuitWith([]), program)
    expect([blocked, end.error]).toEqual([[], null])
  })
})
