import type { Device, Wires } from './devices'
import type { Link } from './electric'
import type { DeviceSpec, DeviceState } from './types'

const SIGNALS = ['S1', 'S2', 'S3', 'S4']
/** What holds a signal down that nothing drives, in ohms: weak enough for any output to win. */
const HOLD = 100000

/**
 * A block in place of a module the simulator does not know: it takes whatever is written to it on I2C, at any address, and every
 * reading of it is 0. Its signals are low until something drives them.
 * @param _spec - its connections (V+, GND, SCL, SDA, S1 to S4)
 * @param wires - the pins
 * @returns the device; `asked` in its state is whether the program has read from it, `why` is `plain` from then on, or `power`
 */
export function makePlainBlock(_spec: DeviceSpec, wires: Wires): Device {
  let state: DeviceState = { asked: false, why: null }
  const show = (asked: boolean) => {
    const why = !wires.isPowered() ? 'power' : asked ? 'plain' : null
    if (asked !== state.asked || why !== state.why) state = { asked, why }
  }
  return {
    get state() {
      show(state.asked === true)
      return state
    },
    links: () => SIGNALS.map((pin): Link => ({ a: pin, b: 'GND', ohms: HOLD })),
    i2c: {
      address: 0,
      isAnywhere: true,
      isOn: () => wires.isPowered(),
      write: () => {},
      read: (count) => {
        show(true)
        return new Uint8Array(count)
      },
    },
  }
}
