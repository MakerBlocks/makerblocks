/*
 * The code a board asks for before it is programmed without its cable (board-firmware/modules-common/
 * makerblocks_net.py): six characters none of which is easily taken for another, or the eight digits an earlier
 * firmware made up. Over Wi-Fi it goes with the board that was chosen (`WifiTarget.code`); over Bluetooth the browser
 * lets the person choose the board, so the codes the page knows are kept here by the boards' Bluetooth names.
 */
import { serial as bleSerial } from '@makerblocks/web-serial-ble'
import { WifiSerialPort } from './wifi-serial'

/** What a code is made of: nothing that is easily misread, such as 0 and O or 1 and I. */
export const CODE_CHARS = '34679ACDEFHJKMNPRTWXY'
export const CODE_LENGTH = 6

/**
 * A typed code as the board knows it: without spaces and dashes, and a short code in capital letters.
 * @param text As typed: any case, with spaces or dashes.
 * @returns What the board compares with.
 */
export function tidyCode(text: string): string {
  const code = text.replace(/[\s-]/g, '')
  const big = code.toUpperCase()
  return big.length === CODE_LENGTH && [...big].every((c) => CODE_CHARS.includes(c)) ? big : code
}

/** What a connected board says about itself (`makerblocks_net.info()`), as far as codes are concerned. */
export interface BoardLink {
  code?: string
  bluetoothName?: string
}

let known = new Map<string, string>()
let typed: string | null = null

/**
 * The codes to answer Bluetooth boards with from now on.
 * @param codes What the page knows: a board's Bluetooth name and its code.
 * @param code The code the person typed for the board they connect next, if they did.
 */
export function setBluetoothCodes(codes: Record<string, string>, code?: string | null): void {
  known = new Map(Object.entries(codes))
  typed = code ? tidyCode(code) : null
  bleSerial.codeFor = (name) => typed ?? (name ? known.get(name) : undefined) ?? null
}

/**
 * Take a connected board's code over, so that the connection comes back after the board restarted with a new one.
 * @param port The open port.
 * @param link What the board says.
 */
export function followCode(port: unknown, link: BoardLink): void {
  if (!link.code) return // it asks for none, or an earlier firmware kept it for itself
  if (port instanceof WifiSerialPort) port.target.code = link.code
  if (!link.bluetoothName) return
  known.set(link.bluetoothName, link.code)
  typed = null
}
