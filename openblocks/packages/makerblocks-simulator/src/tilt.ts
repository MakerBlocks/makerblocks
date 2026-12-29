import { registerBus } from './chip'
import type { Device, Wires } from './devices'
import { Reading } from './sensors'
import type { DeviceSpec } from './types'
import type { Vector } from './vectors'

/** How a shake goes: its length in milliseconds, how often to and fro a second, and how strong in g. */
const SHAKE = { over: 600, often: 7, strong: 2.2 }

/** The chips: their address, the register that says what they are, and where the readings begin. 4 g is the most they measure. */
const CHIPS = {
  qmi8658: { address: 0x6b, id: 0x05, data: 0x35, bits: 16 },
  bma423: { address: 0x19, id: 0x13, data: 0x12, bits: 12 },
}

const radians = (degrees: number): number => (degrees * Math.PI) / 180
const degrees = (radians: number): number => Math.round((radians * 1800) / Math.PI) / 10

// what the person sets by hand: how far it is tilted to the right and to the front (its top edge down), in degrees
const tiltOf = (value: unknown): [number, number] | null =>
  Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === 'number' && Math.abs(n) <= 180)
    ? (value as [number, number])
    : null

/**
 * An acceleration sensor on a board: at rest it feels the pull of the earth. In the world that follows how the board lies; it does not
 * feel how the board speeds up there.
 * @param spec - its settings and connections (SCL, SDA): its `chip`, `qmi8658` or `bma423`, and `axes`, which of the chip's axes (1 to
 * 3, negative when it points the other way) are the board's: x is +1 g with the right edge down, y with the top edge down, z lying on
 * its back
 * @param wires - the clock, and how the board lies
 * @returns the device; the reading is the tilt to the right and to the front in degrees, `isShaking` whether the person shakes it
 */
export function makeTilt(spec: DeviceSpec, wires: Wires): Device {
  const chip = CHIPS[spec.settings.chip as keyof typeof CHIPS]
  const axes = spec.settings.axes as number[]
  let shaken = -Infinity
  const reading = new Reading<[number, number]>(
    wires,
    [0, 0],
    () => {
      const up = wires.upOf(spec.id)
      return { reading: [degrees(Math.asin(Math.min(1, Math.max(-1, -up[0])))), degrees(Math.atan2(up[2], up[1]))] }
    },
    tiltOf,
    { isShaking: false },
  )
  const isShaking = () => wires.now() - shaken < SHAKE.over
  const felt = (): Vector => {
    const [right, front] = reading.now().map(radians)
    const swing = isShaking()
      ? SHAKE.strong * Math.sin((2 * Math.PI * SHAKE.often * (wires.now() - shaken)) / 1000)
      : 0
    return [Math.sin(right) + swing, Math.cos(right) * Math.sin(front), Math.cos(right) * Math.cos(front)]
  }
  let bytes = new Uint8Array(6)
  const measure = () => {
    const board = felt()
    bytes = new Uint8Array(6)
    axes.forEach((axis, i) => {
      const g = Math.max(-4, Math.min(3.999, board[i] * Math.sign(axis)))
      const value = Math.round(g * 8192) & (0xffff << (16 - chip.bits))
      bytes.set([value & 255, (value >> 8) & 255], (Math.abs(axis) - 1) * 2)
    })
  }
  const own: Record<number, number> = {}
  return {
    get state() {
      if (reading.state.isShaking !== isShaking()) reading.show({ isShaking: isShaking() })
      return reading.state
    },
    set: (change) => {
      if (change.shake === true) shaken = wires.now()
      else reading.set(change)
    },
    i2c: registerBus(spec, chip.address, {
      read: (register) => {
        if (register === 0) return chip.id
        // all three axes are of the same moment
        if (register === chip.data) measure()
        const i = register - chip.data
        return i >= 0 && i < 6 ? bytes[i] : (own[register] ?? 0)
      },
      write: (register, value) => {
        own[register] = value
      },
    }),
  }
}
