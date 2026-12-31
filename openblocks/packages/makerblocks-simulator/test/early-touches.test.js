import { describe, expect, test } from 'vitest'
import { EarlyTouches } from '../src/early-touches'
import { circuitWith, gpio, run, volts } from './helpers.js'

const button = { id: 'b', is: 'switch', pins: { A: gpio(4), B: volts(0) } }
/** Counts the presses of a button by an interrupt that it sets after a while, as the firmware of a board does. */
const COUNTS = `import time
from machine import Pin
count = 0
time.sleep_ms(400)
b = Pin(4, Pin.IN, Pin.PULL_UP)
def pressed(pin):
  global count
  count += 1
b.irq(pressed, Pin.IRQ_FALLING)
time.sleep_ms(1200)
b.irq(None)
print(count)`
const press = (send, ...holds) => {
  holds.forEach((held) => send({ do: 'set', device: 'b', change: { pressed: held } }))
}

describe('what a person does while a program starts', () => {
  test('a press before the program runs is there when it looks', async () => {
    const { end, printed } = await run(circuitWith([button]), COUNTS, {
      speed: 1,
      act: (send, message) => {
        if (message.is === 'running') press(send, true, false)
      },
    })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['1'])
  })

  test('a program that takes long to look, as on a slow computer, gets the press too', async () => {
    const { printed } = await run(circuitWith([button]), COUNTS.replace('sleep_ms(400)', 'sleep_ms(6000)'), {
      speed: 10,
      act: (send, message) => {
        if (message.is === 'running') press(send, true, false)
      },
    })
    expect(printed).toEqual(['1'])
  })

  test('a press and its end that come in the same moment are still a press', () => {
    const { now } = performance
    performance.now = () => 5
    try {
      const touches = new EarlyTouches()
      for (const pressed of [true, false]) touches.keep('b', { pressed }, null, false)
      const seen = [10, 109, 110, 229, 230].map((t) => touches.due(t, () => true).map(({ change }) => change.pressed))
      expect(seen).toEqual([[], [], [true], [], [false]])
      expect(touches.isEmpty).toBe(true)
    } finally {
      performance.now = now
    }
  })

  test('two quick presses stay two', async () => {
    const { printed } = await run(circuitWith([button]), COUNTS, {
      speed: 1,
      act: (send, message) => {
        if (message.is === 'running') press(send, true, false, true, false)
      },
    })
    expect(printed).toEqual(['2'])
  })

  test('a button that is held is held', async () => {
    const program =
      'import time\nfrom machine import Pin\nb = Pin(4, Pin.IN, Pin.PULL_UP)\nb.value()\ntime.sleep_ms(600)\nprint(b.value())'
    const { printed } = await run(circuitWith([button]), program, {
      speed: 1,
      act: (send, message) => {
        if (message.is === 'running') press(send, true)
      },
    })
    expect(printed).toEqual(['0'])
  })

  test('a button that no pin of the board is on works at once', async () => {
    const lamp = [
      { id: 'b', is: 'switch', pins: { A: volts(3.3), B: { device: 'x', pin: 'y' } } },
      { ...button, id: 'c' },
    ]
    const { states } = await run(circuitWith(lamp), 'import time\ntime.sleep_ms(300)', {
      speed: 1,
      act: (send, message) => {
        if (message.is === 'running') press(send, true)
      },
    })
    expect(states.b.pressed).toBe(true)
  })
})
