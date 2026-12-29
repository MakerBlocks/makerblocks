import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { servoAngle } from '../src/devices'
import { armWorld, circuitWith, gpio, run, volts } from './helpers'

const board = 'from makerblocks import *\n'
const packs = path.join(import.meta.dirname, '../../makerblocks-boards')

describe('a program runs with the board’s own modules', () => {
  test('to its end, at the simulated time', async () => {
    const { printed, end } = await run(circuitWith([]), `${board}sleep(60000)\nprint("done", 1 / 3)`)
    expect(end.error).toBe(null)
    expect(printed).toEqual(['done 0.33333334'])
    expect(end.t).toBeGreaterThanOrEqual(60000)
    expect(end.t).toBeLessThan(61000)
  })

  test('an error names the line of the program', async () => {
    const { end } = await run(circuitWith([]), `${board}\nset_pin(99, 1)`)
    expect(end.error).toMatch(/File "main\.py", line 3/)
    expect(end.error).toMatch(/pin 99: this board has pins/)
    expect(end.error).not.toMatch(/<stdin>/)
  })

  test('interrupts go on after the last line, and a line may be printed in pieces', async () => {
    const button = { id: 'b', is: 'switch', pins: { A: gpio(4), B: volts(0) } }
    const program = `from machine import Pin, Timer
b = Pin(4, Pin.IN, Pin.PULL_UP)
def stop(pin):
    pin.irq(None)
    print("pressed")
    t.deinit()
b.irq(stop, Pin.IRQ_FALLING)
t = Timer(0)
t.init(period=20, callback=lambda t: print(".", end=""))`
    const { text } = await run(circuitWith([button]), program, {
      speed: 1,
      act: (send, message, result) => {
        if (result.text === '...') send({ do: 'set', device: 'b', change: { pressed: true } })
      },
    })
    expect(text).toMatch(/^\.\.\.+pressed\n$/)
  })

  test('machine.reset() ends the run', async () => {
    const { end } = await run(circuitWith([]), 'import machine\nmachine.reset()')
    expect(end).toMatchObject({ error: null, reset: true })
  })

  test('endless loops with and without a wait let the page in', async () => {
    for (const body of ['pass', 'time.sleep_ms(5)']) {
      const program = `import time\nfrom machine import Pin\nb = Pin(4, Pin.IN, Pin.PULL_UP)\nprint("go")\nwhile b.value():\n  ${body}`
      const button = { id: 'b', is: 'switch', pins: { A: gpio(4), B: volts(0) } }
      const { end } = await run(circuitWith([button]), program, {
        speed: 1,
        act: (send, message) => {
          if (message.text?.trim() === 'go')
            setTimeout(() => send({ do: 'set', device: 'b', change: { pressed: true } }), 50)
        },
      })
      expect(end.error).toBe(null)
      expect(end.t).toBeLessThan(1000)
    }
  })

  test('a pause stops the clock in a wait and in a loop', async () => {
    for (const body of ['time.sleep_ms(200)', 'while time.ticks_ms() < 200: pass']) {
      const started = performance.now()
      const { end } = await run(circuitWith([]), `import time\nprint("go")\n${body}`, {
        speed: 1,
        act: (send, message) => {
          if (message.text?.trim() !== 'go') return
          setTimeout(() => send({ do: 'pause', paused: true }), 30)
          setTimeout(() => send({ do: 'pause', paused: false }), 330)
        },
      })
      expect(end.t).toBeLessThan(290)
      expect(performance.now() - started).toBeGreaterThan(480)
    }
  })
})

describe('pins', () => {
  test('a button calls its interrupt during a wait, and get_button() says it once', async () => {
    const boot = { id: 'boot', is: 'switch', pins: { A: gpio(0), B: volts(0) } }
    const program = `${board}get_button(1)\nprint("go")\nfor i in range(40):\n  sleep(10)\n  if get_button(1): print("pressed")\n  if get_button(1, "released"): print("released")\nimport machine\nmachine.reset()`
    const { printed } = await run(circuitWith([boot]), program, {
      speed: 1,
      act: (send, message) => {
        if (message.text?.trim() !== 'go') return
        setTimeout(() => send({ do: 'set', device: 'boot', change: { pressed: true } }), 60)
        setTimeout(() => send({ do: 'set', device: 'boot', change: { pressed: false } }), 200)
      },
    })
    expect(printed).toEqual(['go', 'pressed', 'released'])
  })

  test('a pin without anything on it is told once, and a pull resistor gives it a level', async () => {
    const program = `${board}n = [read_pin(5) for i in range(50)]\nprint(0 < sum(n) < 50)`
    const open = await run(circuitWith([]), program)
    expect(open.printed).toEqual(['True'])
    expect(open.floating).toEqual([5])
    const pulled = await run(circuitWith([], { 5: 3.3 }), `${board}print(read_pin(5))`)
    expect(pulled.printed).toEqual(['1'])
    expect(pulled.floating).toEqual([])
  })

  test('a potentiometer gives the voltage between its ends', async () => {
    const knob = { id: 'k', is: 'divider', pins: { A: volts(0), W: gpio(2), B: volts(3.3) } }
    const { printed } = await run(
      circuitWith([knob]),
      `${board}print(read_analog(2))\nsleep(50)\nprint(read_analog(2))`,
      {
        speed: 1,
        act: (send, message) => {
          if (message.text?.trim() === '2048') send({ do: 'set', device: 'k', change: { position: 0.25 } })
        },
      },
    )
    expect(printed).toEqual(['2048', '1024'])
  })

  test('timers run during a wait and in a loop', async () => {
    const program =
      'import time\nfrom machine import Timer\nn = [0]\ndef tick(t): n[0] += 1\nt = Timer(0, period=100, callback=tick)\ntime.sleep_ms(1050)\nprint(n[0])\nt.deinit()\ntime.sleep_ms(500)\nprint(n[0])'
    const { printed, end } = await run(circuitWith([]), program)
    expect(end.error).toBe(null)
    expect(printed).toEqual(['10', '10'])
  })
})

describe('devices', () => {
  test('an LED’s brightness comes from its resistor and the PWM, on either side of the pin', async () => {
    const leds = [
      { id: 'dim', is: 'led', settings: { volts: 2, full: 20, most: 30 }, pins: { A: gpio(4, 220), K: volts(0) } },
      { id: 'bare', is: 'led', settings: { volts: 2, full: 20, most: 30 }, pins: { A: gpio(6), K: volts(0) } },
      { id: 'low', is: 'led', settings: { volts: 2, full: 20, most: 30 }, pins: { A: volts(3.3, 220), K: gpio(5) } },
      { id: 'turned', is: 'led', settings: { volts: 2 }, pins: { A: volts(0), K: gpio(4, 220) } },
    ]
    const on = await run(circuitWith(leds), `${board}set_pin(4, 1)\nset_pin(6, 1)\nset_pin(5, 0)`)
    expect(on.states.dim.milliamps).toBeCloseTo(5.2, 1)
    expect(on.states.bare.tooMuch).toBe(true)
    expect(on.states.low.brightness).toBeCloseTo(0.26, 2)
    expect(on.states.turned.brightness).toBe(0)
    const half = await run(circuitWith(leds), `${board}set_pwm(4, 512)\nset_pin(5, 1)`)
    expect(half.states.dim.brightness).toBeCloseTo(0.13, 2)
    expect(half.states.low.brightness).toBe(0)
  })

  test('the board’s colour light', async () => {
    const led = { id: 'rgb', is: 'pixels', settings: { count: 1 }, pins: { DIN: gpio(48) } }
    const { states } = await run(circuitWith([led]), `${board}set_led_color(0xff8000)`)
    expect(states.rgb.colours).toEqual([[255, 128, 0]])
  })

  test('a servo turns to the angle of its pulse in its own time, with the pack’s driver', async () => {
    const files = { 'lib/servo.py': await readFile(path.join(packs, 'packs/c3-header-servo/servo.py'), 'utf8') }
    const servo = {
      id: 's',
      is: 'servo',
      settings: { pulse: [500, 2500], range: 180, speed: 600 },
      pins: { SIG: gpio(7), 'V+': volts(5), GND: volts(0) },
    }
    const program = `${board}import servo\nservo.servo_angle(7, 180)\nsleep(75)\nservo.servo_off(7)`
    const { states, end } = await run(circuitWith([servo]), program, { files })
    expect(end.error).toBe(null)
    expect(servoAngle(states.s, end.t)).toBeGreaterThan(130)
    expect(servoAngle(states.s, end.t)).toBeLessThan(145)
    expect(states.s.held).toBe(false)
    const unpowered = await run(circuitWith([{ ...servo, pins: { ...servo.pins, 'V+': null } }]), program, { files })
    expect(servoAngle(unpowered.states.s, 1e6)).toBe(90)
  })

  test('a servo arrives when the program is over, also after an error', async () => {
    const servo = {
      id: 's',
      is: 'servo',
      settings: { speed: 600 },
      pins: { SIG: gpio(5), 'V+': volts(5), GND: volts(0) },
    }
    const turn = 'from machine import PWM, Pin\nPWM(Pin(5), freq=50, duty_ns=833333)'
    for (const [program, error] of [
      [turn, null],
      [`${turn}\nnope`, expect.stringContaining('NameError')],
    ]) {
      const { states, end } = await run(circuitWith([servo]), program)
      expect(end.error).toEqual(error)
      expect(servoAngle(states.s, end.t)).toBeCloseTo(30, 0)
      expect(end.t).toBeGreaterThanOrEqual(99)
      // it waits for the servo only; a busy computer sees late that it is there
      expect(end.t).toBeLessThan(400)
    }
  })

  test('an OLED shows what an SSD1306 driver writes; one on other pins does not answer', async () => {
    const oled = {
      id: 'o',
      is: 'ssd1306',
      settings: { width: 128, height: 64, address: 0x3c },
      pins: { SCL: gpio(9), SDA: gpio(8), 'V+': volts(3.3), GND: volts(0) },
    }
    const program = `from machine import I2C, Pin
i2c = I2C(1, scl=Pin(9), sda=Pin(8))
print(i2c.scan())
def cmd(*b):
  for c in b: i2c.writeto(0x3c, bytes((0x80, c)))
cmd(0xae, 0x20, 0x00, 0xaf, 0xa7, 0x21, 0, 127, 0x22, 0, 7)
buf = bytearray(1024)
buf[0] = 1
buf[128 + 5] = 0x80
i2c.writevto(0x3c, (b"\\x40", buf))`
    const { printed, states, end } = await run(circuitWith([oled]), program)
    expect(end.error).toBe(null)
    expect(printed).toEqual(['[60]'])
    expect(states.o).toMatchObject({ on: true, inverted: true })
    expect([states.o.pixels[0], states.o.pixels[133], states.o.pixels.reduce((a, b) => a + b)]).toEqual([
      1, 0x80, 0x81,
    ])
    const crossed = await run(circuitWith([{ ...oled, pins: { ...oled.pins, SCL: gpio(8), SDA: gpio(9) } }]), program)
    expect(crossed.printed).toEqual(['[]'])
    expect(crossed.end.error).toMatch(/OSError: .*ENODEV/)
  })
})

describe('a world', () => {
  const servo = { id: 'servo-1', is: 'servo', pins: { SIG: gpio(6), 'V+': volts(5), GND: volts(0) } }
  const swing = `from machine import Pin, PWM
import time
p = PWM(Pin(6), freq=50, duty_u16=0)
for angle in (0, 180, 90):
    p.duty_u16(int((500 + angle * 2000 / 180) * 65535 / 20000))
    time.sleep(1)
print(time.ticks_ms() // 1000)`
  const block = {
    id: 'block+1',
    use: 'block.20x60x20',
    place: { at: [20, 0, -40], turn: [0, 0, 0, 1] },
  }

  test('its things are pushed by the program', async () => {
    const { printed, world, end } = await run(circuitWith([servo]), swing, { world: armWorld(block) })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['3'])
    expect(world.turnings['servo-1'].angle).toBeCloseTo(90, 0)
    const [x, , z] = world.poses['block+1'].at
    expect(Math.hypot(x - 20, z + 40)).toBeGreaterThan(10)
    expect(world.poses['base+1'].at).toEqual([0, 0, 0])
  })

  test('moves with the clock, and is told while it moves', async () => {
    const seen = []
    const began = performance.now()
    await run(circuitWith([servo]), swing, {
      world: armWorld(block),
      speed: 4,
      act: (send, message) => {
        if (message.is === 'world') seen.push(message)
      },
    })
    expect(performance.now() - began).toBeGreaterThan(700)
    expect(seen.length).toBeGreaterThan(20)
    // a busy computer may not keep up
    expect(seen.every(({ rate }) => rate > 0 && rate <= 1)).toBe(true)
  })

  test('an empty one needs no physics', async () => {
    const { world, states } = await run(circuitWith([servo]), swing, {
      world: { assembly: { version: 1, items: [] }, modules: {} },
    })
    expect(world).toBe(undefined)
    expect(states['servo-1'].to).toBe(90)
  })
})
