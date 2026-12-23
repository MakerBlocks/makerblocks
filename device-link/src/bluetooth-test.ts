/*
 * Whether a board can be reached over Bluetooth now, asked beside the cable it is connected with: the browser lists
 * the board, the link opens and the board accepts its code. Nothing is sent to the REPL, and the transport the editor
 * uses stays what it is.
 */
import { NUS, serial as bleSerial, SERVICE_UUID } from '@makerblocks/web-serial-ble'
import { setBluetoothCodes } from './board-code'

/** The part of `navigator.bluetooth` this uses, so tests can give their own. */
export type BluetoothChooser = Pick<Bluetooth, 'requestDevice'>

export interface BluetoothTestResult {
  /**
   * `works`; `cancelled`: nothing was chosen in the browser's list; `code`: the board refused the code;
   * `unsupported`: this browser has no Web Bluetooth; `failed`: the board did not answer.
   */
  result: 'works' | 'cancelled' | 'code' | 'unsupported' | 'failed'
  detail?: string
}

/**
 * Try a board's Bluetooth link. Call it from a click: the browser shows its list of devices, with this board only.
 * @param board Its Bluetooth name and its code.
 * @param board.name As `makerblocks_net.info()` gives it (`MakerBlocks-BOX128-1A2B`).
 * @param board.code The code, empty when the board asks for none.
 * @param env For tests.
 * @param env.bluetooth Instead of `navigator.bluetooth`.
 * @param env.portFor Instead of the Bluetooth serial port of a device.
 * @returns How it went.
 */
export async function testBluetooth(
  board: { name: string; code: string },
  env: { bluetooth?: BluetoothChooser; portFor?: (device: BluetoothDevice) => SerialPort } = {},
): Promise<BluetoothTestResult> {
  const bluetooth =
    env.bluetooth ?? (typeof navigator !== 'undefined' && 'bluetooth' in navigator ? navigator.bluetooth : undefined)
  if (!bluetooth) return { result: 'unsupported' }
  let device: BluetoothDevice
  try {
    device = await bluetooth.requestDevice({
      filters: [{ namePrefix: board.name }],
      optionalServices: [SERVICE_UUID, NUS.SERVICE],
    })
  } catch (error) {
    const { name, message } = error as Error
    return name === 'NotFoundError' ? { result: 'cancelled' } : { result: 'failed', detail: message }
  }
  if (board.code) setBluetoothCodes({ [board.name]: board.code })
  const port = env.portFor ? env.portFor(device) : bleSerial.portForDevice(device)
  try {
    await port.open({ baudRate: 115200 })
    await port.close()
    return { result: 'works' }
  } catch (error) {
    const { name, message } = error as Error
    return name === 'BluetoothCodeError' ? { result: 'code' } : { result: 'failed', detail: message }
  } finally {
    device.gatt?.disconnect() // the board is free again at once: after close() the link would linger
  }
}
