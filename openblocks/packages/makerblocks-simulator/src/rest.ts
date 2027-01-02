import { blankPaper } from './epaper'
import { blankScreen } from './tft-panels'
import type { DeviceSpec, DeviceState } from './types'

const AT_REST: Partial<Record<string, (settings: Record<string, unknown>) => DeviceState | null>> = {
  paper: blankPaper,
  'colour-screen': blankScreen,
}

/**
 * What a device with a size of its own, such as a sheet of e-paper, looks like before a program ran.
 * @param device - its specification
 * @param device.is - which behaviour it has
 * @param device.settings - what is set on it, such as the size
 * @returns its state; null for one that its module shows
 */
export const stateAtRest = ({ is, settings }: Pick<DeviceSpec, 'is' | 'settings'>): DeviceState | null =>
  AT_REST[is]?.(settings) ?? null
