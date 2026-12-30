/**
 * The ESP32 target (src/esp32.ts): the same extension's driver for the SpotPear ESP32 boards, and the blocks that
 * do not work there with why.
 */
import { execFileSync } from 'node:child_process'
import { validatePack } from '@makerblocks/boards'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'
import { importExtension } from '../src/index'

const extension = (sources) => ({
  'pxt.json': JSON.stringify({ name: 'demo', version: '1.0.0', files: Object.keys(sources) }),
  ...sources,
})
const python3 = (() => {
  try {
    execFileSync('python3', ['-I', '-c', 'pass'])
    return true
  } catch {
    return false
  }
})()

describe('the ESP32 driver', async () => {
  const result = await importExtension(
    extension({
      'main.ts': `
namespace gadget {
    //% block="show %n"
    export function show(n: number): void { basic.showNumber(n) }
    //% block="beep"
    export function beep(): void { music.playTone(262, 100) }
    //% block="tilt"
    export function tilt(): number { return input.acceleration(Dimension.X) }
    //% block="A held"
    export function held(): boolean { return input.buttonIsPressed(Button.A) }
    //% block="set %pin to %v"
    export function set(pin: DigitalPin, v: number): void { pins.digitalWritePin(pin, v) }
    //% block="read sensor"
    export function sensor(): number { return pins.i2cReadNumber(0x40, NumberFormat.UInt8LE) }
    //% block="every second"
    export function tick(handler: () => void): void { control.inBackground(() => { while (true) { handler(); basic.pause(1000) } }) }
}`,
    }),
    { typescript: ts },
  )
  const driver = result.targetDrivers[result.pack.targets['spotpear-c3-minitv-144'].driver]
  const unavailable = result.pack.targets['spotpear-c3-minitv-144'].unavailable

  test('the pack names the ESP32 boards and their driver', () => {
    expect(validatePack(result.pack).ok).toBe(true)
    expect(Object.keys(result.pack.targets)).toEqual([
      'esp32-c3-oled-042',
      'esp32-c6-devkitc-1',
      'esp32-s3-devkitc-1',
      'esp32-s3-n8r2',
      'freenove-esp32-s3-wroom-lite',
      'lilygo-t-dongle-s3',
      'nanoesp32-c6',
      'spotpear-c3-minitv-144',
      'spotpear-s3-amoled-143',
      'spotpear-s3-lcd-128-box',
      'yd-esp32-s3',
      'xiao-esp32s3',
      'esp32-wroom-32e',
      'freenove-esp32-wroom',
      'waveshare-s3-touch-lcd-169',
      'lilygo-t-watch-s3',
      'lilygo-t-watch-2020-v3',
      'siyeenove-earm',
    ])
    expect(result.report.targets[0]).toMatchObject({ name: 'esp32', driver: 'esp32/mc_gadget.py' })
  })

  test('what the board has is mapped: its screen, its sound, its pins, I2C #1, a timer for background work', () => {
    expect(driver).toContain('display = _Display()')
    expect(driver).toContain('music = _Music()')
    expect(driver).toContain('def _pin(p):')
    expect(driver).toContain('makerblocks.PIN_MAP.get(n)')
    expect(driver).toContain('return makerblocks_engines.i2c(1)')
    expect(driver).toContain('timer = machine.Timer(-1)')
    for (const opcode of ['show', 'beep', 'set', 'sensor', 'event_mcdemo_tick'])
      expect(unavailable[opcode]).toBeUndefined()
  })

  test('what it does not have is left out with why', () => {
    expect(unavailable.tilt).toMatch(/accelerometer/)
    expect(unavailable.held).toMatch(/is_pressed/)
    expect(driver).toContain('accelerometer = _Missing(')
  })

  test.runIf(python3)('it is valid Python', () => {
    execFileSync('python3', ['-I', '-c', 'import sys; compile(sys.stdin.read(), "mc_demo.py", "exec")'], {
      input: driver,
    })
  })
})

describe('blocks that cannot work on the ESP32 boards', () => {
  test('module-level code on a micro:bit pin leaves every block out', async () => {
    const result = await importExtension(
      extension({
        'main.ts': `
namespace wired {
    pins.setPull(DigitalPin.P13, PinPullMode.PullUp)
    //% block="speed"
    export function speed(): number { return 3 }
}`,
      }),
      { typescript: ts },
    )
    expect(result.pack.targets['spotpear-c3-minitv-144'].unavailable.speed).toMatch(/pin P13/)
  })

  test("a hat's pin menu lists the micro:bit's pins", async () => {
    const result = await importExtension(
      extension({
        'main.ts': `
namespace pulse {
    //% block="on %pin pulsed"
    export function onPulse(pin: DigitalPin, handler: () => void): void { pins.onPulsed(pin, PulseValue.High, handler) }
}`,
      }),
      { typescript: ts },
    )
    const hat = result.blocks.hats[0].opcode
    expect(result.pack.targets['spotpear-c3-minitv-144'].unavailable[hat]).toMatch(/micro:bit's pins/)
  })

  test("the extension's C++ needs the board's native module", async () => {
    const result = await importExtension(
      extension({
        'shims.d.ts': `
declare namespace robot {
    //% block="turn left" shim=robot::turnLeft
    function turnLeft(): void;
}`,
      }),
      { typescript: ts },
    )
    expect(result.pack.targets['spotpear-c3-minitv-144'].unavailable.turnLeft).toMatch(
      /ESP32 runtime for MakeCode C\+\+ \(MakerBlocks ESP ABI\)/,
    )
    expect(result.targetDrivers['esp32/mc_robot.py']).toContain('return _native("robot").turn_left()')
  })
})
