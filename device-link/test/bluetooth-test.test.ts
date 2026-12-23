import { serial as bleSerial } from '@makerblocks/web-serial-ble'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { type BluetoothChooser, testBluetooth } from '../src/bluetooth-test'
import { setBluetoothCodes } from '../src/board-code'
import { getCurrentTransport } from '../src/transport'

const NAME = 'MakerBlocks-BOX128-1A2B'
const failing = (name: string, message = name) => Object.assign(new Error(message), { name })

const rig = (opens: () => Promise<void>) => {
  const disconnect = vi.fn()
  const requestDevice = vi.fn(() => Promise.resolve({ name: NAME, gatt: { disconnect } }))
  const port = { open: vi.fn(opens), close: vi.fn(() => Promise.resolve()) }
  const env = {
    bluetooth: { requestDevice } as unknown as BluetoothChooser,
    portFor: () => port as unknown as SerialPort,
  }
  return { disconnect, requestDevice, port, env }
}

describe('trying a board over Bluetooth', () => {
  afterEach(() => setBluetoothCodes({}))

  test('the browser lists this board, its code is known, and the link is let go at once', async () => {
    let code: string | null | undefined
    const { env, requestDevice, port, disconnect } = rig(() => {
      code = bleSerial.codeFor?.(NAME)
      return Promise.resolve()
    })
    const transport = getCurrentTransport()
    expect(await testBluetooth({ name: NAME, code: 'K7MR4X' }, env)).toEqual({ result: 'works' })
    expect(requestDevice.mock.calls[0]).toMatchObject([{ filters: [{ namePrefix: NAME }] }])
    expect(code).toBe('K7MR4X')
    expect(port.close).toHaveBeenCalled()
    expect(disconnect).toHaveBeenCalled()
    expect(getCurrentTransport()).toBe(transport)
  })

  test('a refused code and a board that does not answer are told apart', async () => {
    const refused = rig(() => Promise.reject(failing('BluetoothCodeError')))
    expect(await testBluetooth({ name: NAME, code: 'AAAAAA' }, refused.env)).toEqual({ result: 'code' })
    const silent = rig(() => Promise.reject(failing('NetworkError', 'out of range')))
    expect(await testBluetooth({ name: NAME, code: '' }, silent.env)).toEqual({
      result: 'failed',
      detail: 'out of range',
    })
    expect(silent.disconnect).toHaveBeenCalled()
  })

  test('nothing chosen, and a browser without Bluetooth', async () => {
    const bluetooth = { requestDevice: () => Promise.reject(failing('NotFoundError')) } as unknown as BluetoothChooser
    expect(await testBluetooth({ name: NAME, code: '' }, { bluetooth })).toEqual({ result: 'cancelled' })
    expect(await testBluetooth({ name: NAME, code: '' })).toEqual({ result: 'unsupported' })
  })
})
