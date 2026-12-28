import { bytesOf } from './pictures'

/** Red, green and blue: a share of white, or lux. */
export type Light = [number, number, number]

// How well something throws light back, by a byte of its colour: half as bright on a screen is a fifth.
const straight = (n: number): number => (n / 255) ** 2.2

/**
 * What a surface throws back.
 * @param color - `#rrggbb`
 * @returns the share of red, green and blue, 0 to 1
 */
export const reflected = (color: string): Light => bytesOf(color).map(straight) as Light

/**
 * The light of a coloured lamp.
 * @param color - `#rrggbb`
 * @param strength - 0 to 1
 * @returns its red, green and blue
 */
export const mix = (color: string, strength: number): Light => reflected(color).map((n) => n * strength) as Light

/**
 * How bright a light is for the eye, or a sensor like it.
 * @param light - red, green and blue
 * @returns one number, as much as white of that strength
 */
export const brightnessOf = (light: Light): number => 0.3 * light[0] + 0.59 * light[1] + 0.11 * light[2]

/**
 * How dark or light a surface is for infrared light, which most dyes but black throw back.
 * @param color - `#rrggbb`
 * @returns 0 to 1
 */
export function infraredOf(color: string): number {
  const [r, g, b] = reflected(color)
  return Math.min(1, 0.7 * Math.max(r, g, b) + 0.3 * r)
}
