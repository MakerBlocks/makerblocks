import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { SOUND_RATE } from '../src/index'
import { circuitWith, gpio, run, volts } from './helpers.js'

const pack = (name) => readFile(new URL(`../../makerblocks-boards/packs/${name}`, import.meta.url), 'utf8')
const files = {
  'lib/streams.py': await pack('audio-streams/streams.py'),
  'lib/files.py': await pack('files/files.py'),
  'lib/makerblocks_i2s.py': await pack('drv-i2s-speaker/makerblocks_i2s.py'),
  'lib/i2s_mic.py': await pack('drv-inmp441/i2s_mic.py'),
}
/** Three seconds of 500 Hz. */
const mp3 = await readFile(new URL('../../../../board-firmware/tests/data/tone.mp3', import.meta.url))

const speaker = {
  id: 'a',
  is: 'amplifier',
  pins: { SCK: gpio(10), WS: gpio(11), SD: gpio(18), 'V+': volts(5), GND: volts(0) },
}
const microphone = {
  id: 'm',
  is: 'microphone',
  pins: { SCK: gpio(5), WS: gpio(4), SD: gpio(6), LR: volts(0), 'V+': volts(3.3), GND: volts(0) },
}
const card = {
  id: 'c',
  is: 'sd-card',
  pins: { SCK: gpio(12), MOSI: gpio(13), MISO: gpio(14), CS: gpio(15), 'V+': volts(3.3), GND: volts(0) },
}
// the timer of the streams keeps a program going: each ends itself
const START = 'import makerblocks, makerblocks_i2s, streams, time\nmakerblocks_i2s.setup(1, 18, 10, 11)\n'

/**
 * How much of a pitch is in what was played, where it is the loudest.
 * @param {object[]} sounds - the messages with sound
 * @param {number} frequency - the pitch in Hz
 * @returns {number} its amplitude
 */
const loudest = (sounds, frequency) => {
  const samples = sounds.flatMap((piece) => [...piece.samples])
  const turn = (2 * Math.PI * frequency) / SOUND_RATE
  const size = Math.round(SOUND_RATE / 10)
  let most = 0
  for (let at = 0; at + size <= samples.length; at += size) {
    let [re, im] = [0, 0]
    for (let i = at; i < at + size; i++) {
      re += samples[i] * Math.cos(turn * i)
      im += samples[i] * Math.sin(turn * i)
    }
    most = Math.max(most, (2 * Math.hypot(re, im)) / size)
  }
  return most
}

let server
let host
beforeAll(async () => {
  server = createServer(({ url, headers }, answer) => {
    if (url === '/list.m3u') {
      answer.writeHead(200, { 'Content-Type': 'audio/x-mpegurl' }).end(`#EXTM3U\nhttp://${headers.host}/tone.mp3\n`)
    } else if (url === '/tone.mp3') {
      answer.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': mp3.length })
      answer.write(mp3.subarray(0, 3000))
      setTimeout(() => answer.end(mp3.subarray(3000)), 50)
    } else answer.writeHead(404).end('none')
  })
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  host = `127.0.0.1:${server.address().port}`
})
afterAll(() => {
  server.close()
})

describe('the pack Audio streams', () => {
  test('plays an MP3 of a web server, by way of a playlist, while the program goes on', async () => {
    const program = `${START}
print(streams.open_web(1, "http://${host}/list.m3u"))
streams.play(1)
rounds = 0
while not streams.ended(1):
    time.sleep_ms(10)
    rounds += 1
print(150 < rounds < 450)
time.sleep_ms(400)
raise SystemExit`
    const { sounds, printed, end } = await run(circuitWith([speaker]), program, { speed: 1, files })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['True', 'True'])
    expect(loudest(sounds, 500)).toBeGreaterThan(0.1)
  })

  test('the web blocks get what is at an address', async () => {
    const program = `import makerblocks_web as web
print(web.lines("http://${host}/list.m3u")[0], len(web.fetch("http://${host}/tone.mp3")))
print(repr(web.text("http://${host}/none")))`
    const { printed, end } = await run(circuitWith([]), program, { speed: 1 })
    expect(end.error).toBe(null)
    expect([printed[0], printed.at(-1)]).toEqual([`#EXTM3U ${mp3.length}`, "''"])
  })

  test('tells why there is nothing to hear', async () => {
    const program = `${START}
streams.open_web(1, "http://${host}/none.mp3")
streams.play(1)
time.sleep_ms(300)
print(streams.ended(1))
streams.open_web(2, "http://127.0.0.1:1/a.mp3")
streams.play(2)
time.sleep_ms(300)
raise SystemExit`
    const { printed, end } = await run(circuitWith([speaker]), program, { speed: 1, files })
    expect(end.error).toBe(null)
    expect(printed).toEqual([
      expect.stringMatching(/^stream #1: the server of .* answered 404/),
      'True',
      expect.stringMatching(/^simulator: nothing from 127\.0\.0\.1:1: the browser does not let/),
    ])
  })

  test('records the microphone to a card module, and plays the recording', async () => {
    const program = `${START}import files, i2s_mic
i2s_mic.setup(6, 5, 4)
files.setup_card(12, 13, 14, 15)
print(files.card_ready())
files.make_folder("/sd/voice")
streams.open_microphone(1)
streams.record(1, "/sd/voice/a.wav")
time.sleep_ms(1500)
streams.stop_recording(1)
streams.stop(1)
print(files.names("/sd/voice"), files.size("/sd/voice/a.wav") > 40000)
streams.open_file(2, "/sd/voice/a.wav")
print(1.2 < streams.length(2) < 1.7)
streams.play(2)
while not streams.ended(2):
    time.sleep_ms(20)
files.eject()
raise SystemExit`
    const pitch = Float32Array.from({ length: 16000 }, (_, i) => Math.sin((i * 2 * Math.PI * 500) / 16000))
    const act = (send, { is }) => {
      if (is !== 'running') return
      send({ do: 'set', device: 'm', change: { source: 'file', file: 'a.wav', samples: pitch, rate: 16000 } })
    }
    const devices = [speaker, microphone, card]
    const { sounds, printed, end, states } = await run(circuitWith(devices), program, { speed: 1, files, act })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['True', "['a.wav'] True", 'True'])
    expect(states.c.blocks).toBeGreaterThan(80)
    expect(loudest(sounds, 500)).toBeGreaterThan(0.02)
  })

  test('a card module on other pins has no card', async () => {
    const program = 'import makerblocks, files\nfiles.setup_card(12, 13, 14, 16)\nprint(files.card_ready())'
    const { printed, end } = await run(circuitWith([card]), program, { files })
    expect(end.error).toBe(null)
    expect(printed).toEqual(['False'])
  })
})
