import { serial as bleSerial } from '@makerblocks/web-serial-ble'
import { afterEach, describe, expect, test } from 'vitest'
import { followCode, setBluetoothCodes, tidyCode } from '../src/board-code'
import { WifiSerialPort } from '../src/wifi-serial'

const codeFor = (name: string) => bleSerial.codeFor?.(name)

describe('the code of a board', () => {
  afterEach(() => setBluetoothCodes({}))

  test('is taken as people type it', () => {
    expect(tidyCode(' k7m-r4x ')).toBe('K7MR4X')
    expect(tidyCode('5764 6548')).toBe('57646548')
    expect(tidyCode('mine-by-hand')).toBe('minebyhand')
  })

  test('is found by the Bluetooth name; one typed for the next board goes first', () => {
    setBluetoothCodes({ 'MakerBlocks-BOX128-1A2B': 'K7MR4X' })
    expect(codeFor('MakerBlocks-BOX128-1A2B')).toBe('K7MR4X')
    expect(codeFor('MakerBlocks-BOX128-FFFF')).toBeNull()
    setBluetoothCodes({ 'MakerBlocks-BOX128-1A2B': 'K7MR4X' }, 'aaaaaa')
    expect(codeFor('MakerBlocks-BOX128-1A2B')).toBe('AAAAAA')
  })

  test('is followed when the board changes it, so the connection comes back', () => {
    const port = new WifiSerialPort({ name: 'makerblocks-1a2b', code: '57646548' })
    followCode(port, { code: 'K7MR4X', bluetoothName: 'MakerBlocks-BOX128-1A2B' })
    expect(port.target.code).toBe('K7MR4X')
    expect(codeFor('MakerBlocks-BOX128-1A2B')).toBe('K7MR4X')
    followCode(port, { code: '' })
    expect(port.target.code).toBe('K7MR4X')
  })
})
