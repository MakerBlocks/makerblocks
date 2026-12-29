/**
 * Bytes as text, the way Python hands them over.
 * @param bytes - what to write
 * @returns two hexadecimal digits each
 */
export const toHex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

/**
 * The bytes of such a text.
 * @param hex - two digits each
 * @returns the bytes
 */
export const fromHex = (hex: string): Uint8Array =>
  Uint8Array.from({ length: hex.length / 2 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16))
