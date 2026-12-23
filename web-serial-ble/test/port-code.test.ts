import { afterEach, describe, expect, test, vi } from 'vitest'
import { bytesOf, createRig, getReader, getWriter, readExactly, settle } from './helpers'

const NAME = 'MakerBlocks-BOX128-1A2B'
const board = { mode: 'direct', code: 'K7MR4X', name: NAME } as const

describe('a board that asks for its code', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  test('is answered with the HMAC of its nonce, then used like any other', async () => {
    const { bridge, port, serial } = await createRig(board)
    const asked: (string | undefined)[] = []
    serial.codeFor = (name) => {
      asked.push(name)
      return 'K7MR4X'
    }
    await port.open({ baudRate: 115200 })
    await settle()
    expect(asked).toEqual([NAME])
    expect(bridge.nonce).toBeNull()
    expect(port.getBridgeInfo()?.info?.featureFlags.codeRequired).toBe(false)
    const reader = getReader(port)
    const writer = getWriter(port)
    await writer.write(bytesOf('hello'))
    expect(await readExactly(reader, 5)).toEqual(bytesOf('hello'))
    reader.releaseLock()
    writer.releaseLock()
    await port.close()
  })

  test('without a code the page says so; the same port opens once there is one', async () => {
    const { port, serial } = await createRig(board)
    await expect(port.open({ baudRate: 115200 })).rejects.toMatchObject({
      name: 'BluetoothCodeError',
      reason: 'missing',
      deviceName: NAME,
    })
    expect(port.state).toBe('closed')
    serial.codeFor = () => 'AAAAAA'
    await expect(port.open({ baudRate: 115200 })).rejects.toMatchObject({ reason: 'wrong' })
    serial.codeFor = () => 'K7MR4X'
    await port.open({ baudRate: 115200 })
    expect(port.state).toBe('open')
    await port.close()
  })

  test('is answered again after it restarted; with another code the port is given up at once', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { bridge, port, serial } = await createRig(board)
    serial.codeFor = () => 'K7MR4X'
    let lost = 0
    port.addEventListener('disconnect', () => lost++)
    await port.open({ baudRate: 115200 })
    await settle()
    const drop = async () => {
      bridge.forceDisconnect()
      await settle()
      await vi.advanceTimersByTimeAsync(500)
      await vi.waitFor(() => expect(port.state === 'closed' || (bridge.connected && !bridge.nonce)).toBe(true))
      await settle(4)
    }
    await drop()
    expect(port.state).toBe('open')
    bridge.options.code = 'CCCCCC'
    await drop()
    expect(port.state).toBe('closed')
    expect(lost).toBe(1)
    expect(bridge.connectCount).toBe(3)
  })
})
