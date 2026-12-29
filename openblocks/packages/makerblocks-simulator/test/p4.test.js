import { buildNets, bundledPartsFor, getBundledBoard, i2cAddress } from '@makerblocks/boards'
import { describe, expect, test } from 'vitest'
import { buildCircuit } from '../src/index'
import { run } from './helpers.js'

const BOARD = 'waveshare-esp32-p4-wifi6-dev-kit'
const catalogue = bundledPartsFor(getBundledBoard(BOARD).manifest)
const POWERED = ['lcd:5V board:5V', 'lcd:GND board:GND']
const circuitOf = (parts, wires) => {
  const diagram = {
    version: 1,
    parts: Object.entries({ board: BOARD, ...parts }).map(([id, of]) => {
      const [part, config = {}] = [of].flat()
      return { id, part, config, name: id.toUpperCase(), x: 0, y: 0 }
    }),
    wires: wires.map((wire, i) => {
      const [from, to] = wire.split(' ')
      return { id: `w${i}`, from, to }
    }),
  }
  return buildCircuit(BOARD, {
    parts: diagram.parts,
    nets: buildNets(diagram, catalogue),
    addressOf: (part) => i2cAddress(catalogue[part.part], part.config),
  })
}
const withDisplay = (part = 'waveshare-7-dsi-touch-a') =>
  circuitOf({ lcd: part }, ['lcd:RIBBON board:DISPLAY', ...POWERED])
const at = ({ picture, width }, x, y) => picture[y * width + x]

describe('the ESP32-P4 board', () => {
  test.each([
    ['waveshare-7-dsi-touch-a', 720],
    ['waveshare-10-1-dsi-touch-a', 800],
  ])('shows drawings on %s', async (part, width) => {
    const program = `from makerblocks import *
clear_screen(0x000000)
draw_rectangle(0, 0, 20, 20, 0xff0000)
draw_rectangle(${width - 20}, 0, 20, 20, 0x00ff00)
draw_rectangle(0, 1260, 20, 20, 0x0000ff)
time.sleep(0.2)
print('done')`
    const { printed, end, states } = await run(withDisplay(part), program)
    expect(end.error).toBe(null)
    expect(printed).toEqual(['done'])
    const screen = states['lcd/screen']
    expect(screen).toMatchObject({ on: true, width, height: 1280 })
    expect([at(screen, 0, 0), at(screen, width - 1, 0), at(screen, 0, 1279), at(screen, 400, 600)]).toEqual([
      0xf800, 0x07e0, 0x001f, 0,
    ])
  })
  test('its touch screen says where the finger is', async () => {
    const program = `from makerblocks import *
init_display()
print('ready')
while not touches():
    time.sleep(0.01)
print(touches()[0][1:3], touch_count(), touch_finger(1, 'x'), touch_finger(2, 'x'))
while touches():
    time.sleep(0.01)
print('lifted')
raise SystemExit`
    const { printed, end } = await run(withDisplay(), program, {
      speed: 1,
      act: (send, message) => {
        if (message.is !== 'print' || !message.text.includes('ready')) return
        const touch = (ms, place) =>
          setTimeout(() => send({ do: 'set', device: 'lcd/touch', change: { touch: place } }), ms)
        touch(20, [0.25, 0.75])
        touch(120, null)
      },
    })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['ready', '[180, 960] 1 180 0', 'lifted'])
  })

  test.each([
    ['no display', [], 'no display on the DISPLAY connector'],
    ['a display without its power wires', ['lcd:RIBBON board:DISPLAY'], 'no display on the DISPLAY connector'],
  ])('%s: the program ends with the reason', async (_name, wires, reason) => {
    const { end } = await run(
      circuitOf({ lcd: 'waveshare-7-dsi-touch-a' }, wires),
      'from makerblocks import *\ninit_display()',
    )
    expect(end.error).toContain(reason)
  })

  test('the brightness, and a display that is off', async () => {
    const program = 'from makerblocks import *\nclear_screen()\nset_brightness(20)'
    const { end, states } = await run(withDisplay(), program)
    expect(end.error).toBe(null)
    expect(states['lcd/screen'].light).toBeCloseTo(0.2, 1)
  })

  test('runs without a display, and its BOOT button', async () => {
    const program = `from makerblocks import *
get_button(1, 'pressed')
print('ready')
while not get_button(1, 'pressed'):
    time.sleep(0.01)
print('pressed')
raise SystemExit`
    const { printed, end } = await run(buildCircuit(BOARD, null), program, {
      speed: 10,
      act: (send, message) => {
        if (message.is !== 'print' || !message.text.includes('ready')) return
        const press = (pressed) => send({ do: 'set', device: 'board/boot', change: { pressed } })
        press(true)
        setTimeout(() => press(false), 20)
      },
    })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['ready', 'pressed'])
  })

  test('its speaker and its microphone', async () => {
    const program = `from makerblocks import *
set_volume(80)
play_tone(440, 300)
while mic_level() < 15:
    pass
print('loud')
while mic_level() > 0:
    pass
print('quiet')`
    const { printed, end, sounds, log } = await run(buildCircuit(BOARD, null), program, {
      speed: 1,
      act: (send, message) => {
        if (message.is === 'print' && message.text.includes('loud'))
          send({ do: 'set', device: 'board/microphone', change: { source: 'quiet' } })
      },
    })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['loud', 'quiet'])
    expect(Math.max(...sounds.flatMap(({ samples }) => Array.from(samples, Math.abs)))).toBeGreaterThan(0.1)
    expect(log.some(({ states }) => states['board/speaker']?.isSounding)).toBe(true)
  })

  test('the resistors on its board pull pins up', async () => {
    const program = `from machine import Pin
print([Pin(n, Pin.IN, Pin.PULL_DOWN if n < 27 else None).value() for n in (7, 8, 32, 33, 36, 26)])`
    const { printed, floating } = await run(buildCircuit(BOARD, null), program)
    expect(printed).toEqual(['[1, 1, 1, 1, 1, 0]'])
    expect(floating).toEqual([])
  })
})

/** "MakerBlocks" as a QR code, a row of 21 squares per number (board-firmware/hw-tests/device/media.py). */
const QR = [
  0x1fcb7f, 0x104e41, 0x175b5d, 0x174a5d, 0x17455d, 0x104141, 0x1fd57f, 0x001b00, 0x1dfec4, 0x19b07b, 0x1cc5bf,
  0x0d9c20, 0x03d122, 0x001abe, 0x1fdebb, 0x105731, 0x175210, 0x174ae2, 0x1751bd, 0x105932, 0x1fd59b,
]

describe('a camera on the CAMERA socket', () => {
  const RIBBON = 'cam:RIBBON board:CAMERA'
  const withCamera = (version) => circuitOf({ cam: ['raspberry-pi-camera', { version }] }, [RIBBON])
  /**
   * The page's part: a picture for each one that is wanted.
   * @param {(x: number, y: number, wanted: object) => number} colourAt - the colours, 16 bits
   * @param {number} [delay] - real milliseconds it takes
   * @returns {(send: (message: object) => void, message: object) => void} the `act` of `run`
   */
  const page = (colourAt, delay = 0) => {
    let answered = 0
    return (send, { is, states }) => {
      const wanted = is === 'states' && states.cam?.wanted
      if (!wanted || wanted.id === answered) return
      answered = wanted.id
      const { id, width, height } = wanted
      const pixels = Uint16Array.from({ length: width * height }, (_, i) =>
        colourAt(i % width, Math.floor(i / width), wanted),
      )
      setTimeout(() => send({ do: 'set', device: 'cam', change: { frame: { id, pixels } } }), delay)
    }
  }

  test.each([
    ['1', 800, 800],
    ['2', 1640, 1232],
    ['3', 1920, 1080],
  ])('version %s: is found, and its pictures come from the page', async (version, width, height) => {
    const program = `from makerblocks import *
print(camera_setup())
picture = camera_picture(1, 320, 240)
print(picture.width, picture.height, hex(image_colour(picture, 0, 0)), hex(image_colour(picture, 319, 239)))
print(image_brightness(image_gray(picture)))
camera_stop()
print(i2c(1).scan())`
    const { printed, end, states } = await run(withCamera(version), program, {
      act: page((x) => (x < 160 ? 0xf800 : 0x001f)),
    })
    expect(end.error).toBe(null)
    expect(printed[0]).toBe(version)
    expect(printed[1]).toMatch(/^320 240 0xf[8f]0000 0xf[8f]$/)
    expect(Number(printed[2])).toBeGreaterThan(40)
    expect(printed[3]).toContain(String({ 1: 0x36, 2: 0x10, 3: 0x1a }[version]))
    // twelve small ones while it finds its exposure
    expect(states.cam).toMatchObject({ isOpen: false, wanted: null, taken: 13, view: { width, height }, why: null })
  })

  test('the clock stands still while the page makes a picture', async () => {
    const program = `from makerblocks import *
camera_setup()
start = time.ticks_ms()
for n in range(5):
    camera_picture(1, 32, 32)
print(time.ticks_diff(time.ticks_ms(), start))`
    const { printed, end } = await run(withCamera('2'), program, { speed: 1, act: page(() => 0, 60) })
    expect(end.error).toBe(null)
    expect(Number(printed[0])).toBeGreaterThan(130)
    expect(Number(printed[0])).toBeLessThan(260)
  })

  test('a page that does not answer: a black picture, and the reason', async () => {
    const program = `import makerblocks_camera as c
c.open(0)
print(c.capture(8, 8).average())`
    const { printed, end, states } = await run(withCamera('2'), program)
    expect(end.error).toBe(null)
    expect(printed).toEqual(['0'])
    expect(states.cam.why).toBe('late')
  }, 10000)

  test('a page that says it needs longer is waited for', async () => {
    const program = `import makerblocks_camera as c
c.open(0)
print(c.capture(8, 8).average())`
    let timer = null
    const { printed, end } = await run(withCamera('2'), program, {
      act: (send, { is, states }) => {
        const wanted = is === 'states' && states.cam?.wanted
        if (!wanted || timer) return
        const answer = (frame) => send({ do: 'set', device: 'cam', change: { frame: { id: wanted.id, ...frame } } })
        timer = setInterval(answer, 1000)
        setTimeout(() => {
          clearInterval(timer)
          answer({ pixels: new Uint16Array(64).fill(0xffff) })
        }, 4000)
      },
    })
    expect(end.error).toBe(null)
    expect(Number(printed[0])).toBeGreaterThan(240)
  }, 10000)

  test('no camera, and one whose cable is not in', async () => {
    const program = 'from makerblocks import *\ncamera_setup()'
    for (const circuit of [buildCircuit(BOARD, null), circuitOf({ cam: 'raspberry-pi-camera' }, [])]) {
      expect((await run(circuit, program)).end.error).toContain('no camera on the CAMERA connector')
    }
    const other = await run(withCamera('3'), 'from makerblocks import *\ncamera_setup(1, 2)')
    expect(other.end.error).toContain('is a Camera Module 3')
  })

  test('reads a QR code', async () => {
    const program = `from makerblocks import *
camera_setup()
print(image_qr(camera_picture(1, 320, 240)), image_qr(image_gray(camera_picture(1, 960, 960))))`
    const code = (x, y, { width, height }) => {
      const size = Math.floor(Math.min(width, height) / 30)
      const [column, row] = [x - (width - 21 * size) / 2, y - (height - 21 * size) / 2].map((n) =>
        Math.floor(n / size),
      )
      const isDark = row >= 0 && row < 21 && column >= 0 && column < 21 && (QR[row] >> (20 - column)) & 1
      return isDark ? 0 : 0xffff
    }
    const { printed, end } = await run(withCamera('2'), program, { act: page(code) })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['MakerBlocks MakerBlocks'])
  })

  test('sees the faces and hands the person put in front of it', async () => {
    const program = `from makerblocks import *
camera_setup()
picture = camera_picture(1, 320, 240)
print(image_faces(picture), image_hands(picture), repr(image_gesture(picture)))
print(image_faces(image_resize(picture, 160, 120)), image_faces(camera_picture(1, 64, 240)))`
    const marks = [
      { is: 'face', x: 0.25, y: 0.5, width: 0.2, height: 0.4 },
      { is: 'hand', x: 0.75, y: 0.25, width: 0.1, height: 0.2, gesture: 'thumb up' },
      { is: 'hand', x: 0.5, y: 0.5, width: 0.1, height: 0.2, gesture: 'a fist' },
    ]
    const take = page(() => 0)
    let isSent = false
    const { printed, end } = await run(withCamera('2'), program, {
      act: (send, message) => {
        if (!isSent) {
          send({ do: 'set', device: 'cam', change: { marks: marks.slice(0, 2) } })
          // one with a gesture that is not known: refused as a whole
          send({ do: 'set', device: 'cam', change: { marks } })
        }
        isSent = true
        take(send, message)
      },
    })
    expect(end.error).toBe(null)
    expect(printed[0]).toBe("[[80, 120, 64, 96, 90]] [[240, 60, 32, 48, 90, 'thumb up']] 'thumb up'")
    expect(printed[1]).toBe('[[40, 60, 32, 48, 90]] []')
  })
})

describe.each([BOARD, 'spotpear-s3-lcd-128-box', 'lilygo-t-dongle-s3'])('the memory card of %s', (id) => {
  test('keeps lines, and goes missing when it is taken out', async () => {
    const program = `import makerblocks_sd as sd, time
sd.add_line('notes.txt', 'one')
sd.add_line('notes.txt', 'two')
print(sd.text('notes.txt').split(), sd.names(), sd.exists('other.txt'))
sd.eject()
print(sd.ready(), sd.text('notes.txt').split()[1])
sd.eject()
print('take it out')
while sd.ready():
    sd.eject()
    time.sleep(0.01)
print('gone')`
    const { printed, end, states } = await run(buildCircuit(id, null), program, {
      speed: 20,
      act: (send, message) => {
        if (message.is === 'print' && message.text.includes('take'))
          send({ do: 'set', device: 'board/card', change: { isIn: false } })
      },
    })
    expect(end.error).toBe(null)
    expect(printed).toEqual(["['one', 'two'] ['notes.txt'] False", 'True two', 'take it out', 'gone'])
    expect(states['board/card']).toMatchObject({ isIn: false })
    expect(states['board/card'].blocks).toBeGreaterThan(0)
  })
})
