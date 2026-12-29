/**
 * What the C++ of an extension calls, and what the simulator makes of it: a warning before the program runs is told
 * from the functions a block may reach (`imports` and `texts` of the modules of `@makerblocks/native-build`).
 */

/**
 * Which modules the simulator runs: those built with this number. It grows with a change that modules built before it
 * do not run with.
 */
export const NATIVE_ABI = 1

/** The functions of the boards' runtime (makerblocks_codal.h) and of its header for the pins' registers that native.ts has. */
export const HAS = new Set([
  'makerblocks_mp_is_callable',
  'makerblocks_mp_to_double',
  'makerblocks_pxt_bind',
  'makerblocks_pxt_event',
  'makerblocks_pxt_run_action',
  'makerblocks_pxt_to_string',
  'makerblocks_register_read',
  'makerblocks_register_write',
  'spcodal_display_data',
  'spcodal_event_fire',
  'spcodal_i2c_read',
  'spcodal_i2c_redirect',
  'spcodal_i2c_set_frequency',
  'spcodal_i2c_write',
  'spcodal_ignore',
  'spcodal_listen',
  'spcodal_panic',
  'spcodal_pin_event_on',
  'spcodal_pin_get_analog',
  'spcodal_pin_get_analog_period_us',
  'spcodal_pin_get_digital',
  'spcodal_pin_gpio',
  'spcodal_pin_set_analog',
  'spcodal_pin_set_analog_period_us',
  'spcodal_pin_set_digital',
  'spcodal_pin_set_pull',
  'spcodal_pin_set_servo',
  'spcodal_pin_set_servo_pulse_us',
  'spcodal_random',
  'spcodal_reset',
  'spcodal_serial_baud',
  'spcodal_serial_read',
  'spcodal_serial_readable',
  'spcodal_serial_redirect',
  'spcodal_serial_write',
  'spcodal_sleep_ms',
  'spcodal_spi_configure',
  'spcodal_spi_transfer',
  'spcodal_temperature',
  'spcodal_time_us',
  'spcodal_timer_cancel',
  'spcodal_timer_event',
  'spcodal_unsupported',
  'spcodal_wait_us',
  'spcodal_ws2812',
])

/** What an extension calls for the others, by how the runtime's function begins. */
const AS_WRITTEN: [RegExp, string][] = [
  [/^spcodal_create_fiber$/, 'create_fiber'],
  [/^spcodal_display_/, 'uBit.display'],
  [/^spcodal_button/, 'MicroBitButton'],
  [/^spcodal_file_/, 'uBit.log'],
  [/^spcodal_pin_touched$/, 'isTouched'],
  [/^spcompat_ble_/, 'uBit.ble'],
  [/^spcompat_radio_|^makerblocks_radio_/, 'uBit.radio'],
]

/**
 * A C++ name out of what a compiler makes of it, as far as it has names in it.
 * @param symbol - `_ZN3foo3barEv`
 * @returns `foo::bar`
 */
const demangled = (symbol: string): string => {
  const start = /^_ZN?K?/.exec(symbol)
  if (!start) return symbol
  const names: string[] = []
  let rest = symbol.slice(start[0].length)
  for (let size = /^\d+/.exec(rest); size; size = /^\d+/.exec(rest)) {
    const from = size[0].length
    names.push(rest.slice(from, from + Number(size[0])))
    rest = rest.slice(from + Number(size[0]))
    if (!start[0].includes('N')) break
  }
  return names.length > 0 ? names.join('::') : symbol
}

/**
 * A function as the extension's C++ has it.
 * @param symbol - what its module imports
 * @returns the name in the source
 */
export const writtenName = (symbol: string): string =>
  AS_WRITTEN.find(([pattern]) => pattern.test(symbol))?.[1] ?? demangled(symbol).replace(/^spcodal_|^spcompat_/, '')
