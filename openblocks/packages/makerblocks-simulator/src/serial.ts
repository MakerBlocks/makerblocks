import type { Device, Wires } from './devices'
import type { DeviceSpec, DeviceState } from './types'

/** What a part does at the two ends of a serial line, its pins RXD and TXD. */
export interface Serial {
  /** The speed it understands, in bits a second. */
  baud: number
  /** Bytes for it, sent at `baud`. */
  write(bytes: Uint8Array, baud: number): void
  /** What it has said since the last time. */
  read(): Uint8Array
}

const isSameSpeed = (one: number, other: number) => Math.abs(one / other - 1) < 0.05

/**
 * What an ear for one speed makes of bytes that were sent at another: something else.
 * @param own - the speed it listens at, in bits a second
 * @param sent - the speed they were sent at
 * @param bytes - what was sent
 * @returns what it hears
 */
export const heardAt = (own: number, sent: number, bytes: Uint8Array): Uint8Array =>
  isSameSpeed(own, sent) ? bytes : bytes.map((byte) => (byte * 37 + 0x95) & 255)

/** How much of what was sent stays to be seen, in characters. */
const SHOWN = 2000

/**
 * An HC-05 or HC-06: a serial line by Bluetooth to a phone, which is the person here.
 * @param spec - its settings (`baud`) and connections (V+, GND, RXD, TXD)
 * @param wires - the pins
 * @returns the device; `heard` in its state is what the program sent; `say` in a change is what the phone sends
 */
export function makeSerialRadio(spec: DeviceSpec, wires: Wires): Device {
  const baud = Number(spec.settings.baud)
  let state: DeviceState = { heard: '', why: null }
  let said: number[] = []
  const show = (change: DeviceState) => {
    state = { ...state, ...change }
  }
  return {
    get state() {
      const isOn = wires.isPowered()
      if (isOn === (state.why === 'power')) show({ why: isOn ? null : 'power' })
      return state
    },
    set: ({ say }) => {
      if (typeof say === 'string') said.push(...new TextEncoder().encode(say))
    },
    volts: (pin) => (pin === 'STATE' && wires.isPowered() ? 3.3 : null),
    serial: {
      baud,
      write: (bytes, sent) => {
        if (!wires.isPowered()) return
        const heard = String(state.heard) + new TextDecoder().decode(heardAt(baud, sent, bytes))
        show({ heard: heard.slice(-SHOWN), why: isSameSpeed(baud, sent) ? null : 'baud' })
      },
      read: () => {
        const bytes = Uint8Array.from(said)
        said = []
        return wires.isPowered() ? bytes : new Uint8Array()
      },
    },
  }
}
