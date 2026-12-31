import { gpioOf } from './chip'
import type { Device, Wires } from './devices'
import { heardAt } from './serial'
import type { DeviceSpec, DeviceState } from './types'

/** What the Bluetooth adapter finds here, as if both were in pairing mode beside it: when a search hears of them, and how well. */
const AROUND = [
  { name: 'Speaker', kind: 'speaker', address: '02:00:00:00:00:01', signal: -48, after: 700 },
  { name: 'Headset', kind: 'headset', address: '02:00:00:00:00:02', signal: -61, after: 1500 },
] as const
type Peer = (typeof AROUND)[number]

/** Speed of its serial line, in bits a second. */
const BAUD = 115200
/** How long things took with a real speaker, in milliseconds. */
const TOOK = { answer: 5, pair: 1200, connect: 900, ready: 100, disconnect: 300 }
/** Buttons of a headset, as the adapter names them. */
const BUTTONS = ['play', 'pause', 'stop', 'next', 'previous']
const LONGEST = 127

/** The blue light: the share of its time it is on, and how long that time is, in milliseconds. */
const LIGHT = { waiting: [1 / 16, 2000], busy: [0.5, 250] } as const

/**
 * The Bluetooth adapter: an ESP32 board with the firmware in `bluetooth-adapter/`. It answers the same commands on its serial line and
 * plays what comes over I2S while a pretend speaker or headset is connected.
 * @param spec - its connections (RXD, TXD, SCK, WS, SD)
 * @param wires - the pins
 * @returns the device; `connected` in its state is the name of what plays, `press` in a change is a button of the headset
 */
export function makeBluetoothAdapter(spec: DeviceSpec, wires: Wires): Device {
  const pins = [gpioOf(spec.pins.SCK), gpioOf(spec.pins.WS), gpioOf(spec.pins.SD)]
  const [sck, ws, sd] = pins
  const wire = sck !== null && ws !== null && sd !== null ? wires.sound.wire({ sck, ws, sd }) : null

  let said = ''
  let command = ''
  /** What it is about to do and say, in this order. */
  let plans: { at: number; line?: string; act?: () => void }[] = []
  let found: Peer[] = []
  let paired: Peer[] = []
  let peer: Peer | null = null
  let isReady = false
  let isBusy = false
  let isFinding = false
  let volume = 50

  const voice = wires.sound.voice(
    spec.id,
    [
      {
        get isStill() {
          return !wire?.isPlaying
        },
        next: (time: number) => (wire && isReady ? (wire.valueAt(time) * volume) / 100 : 0),
      },
    ],
    () => undefined,
  )
  const plan = (after: number, line?: string, act?: () => void) => {
    plans.push({ at: wires.now() + after, line, act })
    plans.sort((a, b) => a.at - b.at)
  }
  /** Say and do what is due. */
  const settle = () => {
    for (let next = plans.at(0); next && next.at <= wires.now(); next = plans.at(0)) {
      plans.shift()
      if (next.act) {
        voice.before()
        next.act()
      }
      if (next.line !== undefined) said += `${next.line}\r\n`
    }
  }

  const find = (seconds: number) => {
    if (isFinding || isBusy) return plan(TOOK.answer, 'busy')
    const length = Math.min(61, Math.max(1, seconds)) * 1000
    found = []
    isFinding = true
    plan(TOOK.answer, 'finding')
    AROUND.filter(({ after }) => after < length).forEach((one, i) => {
      const line = `found ${i + 1} ${one.kind} ${one.signal} ${one.address} ${one.name}`
      plan(one.after, line, () => found.push(one))
    })
    plan(length, undefined, stopFinding)
  }
  const stopFinding = () => {
    if (!isFinding) return
    isFinding = false
    plans = plans.filter(({ line }) => !line?.startsWith('found '))
    plan(0, `searched ${found.length}`)
  }
  const lookUp = (who: string): Peer | undefined => {
    const name = who.toLowerCase()
    const isIt = (one: Peer) => one.name.toLowerCase().startsWith(name) || one.address === name
    if (name === '') return paired[0]
    return found[/^\d+$/.test(name) ? Number(name) - 1 : -1] ?? [...found, ...paired].find(isIt)
  }
  const connect = (who: string) => {
    const one = lookUp(who)
    if (peer || isBusy) return plan(TOOK.answer, 'busy')
    if (!one) return plan(TOOK.answer, `unknown ${who}`)
    stopFinding()
    isBusy = true
    plan(TOOK.answer, `connecting ${one.address} ${one.name}`)
    const pairing = paired.includes(one) ? 0 : TOOK.pair
    if (pairing > 0) plan(pairing, `paired ${one.name}`)
    plan(pairing + TOOK.connect, `connected ${one.address} ${one.name}`, () => {
      paired = [one, ...paired.filter((other) => other !== one)]
      peer = one
      isBusy = false
    })
    plan(pairing + TOOK.connect + TOOK.ready, 'ready', () => {
      isReady = true
    })
  }
  const disconnect = () => {
    const isOn = peer !== null || isBusy
    // what was still to come of a connection does not come any more
    if (isOn) plans = plans.filter(({ line }) => !/^(paired|connected|ready)/.test(line ?? ''))
    plan(isOn ? TOOK.disconnect : TOOK.answer, 'disconnected', () => {
      peer = null
      isReady = isBusy = false
    })
  }
  const forget = (who: string) => {
    const one = who === '' ? undefined : lookUp(who)
    if (who !== 'all' && !one) return plan(TOOK.answer, `unknown ${who}`)
    if (peer && (who === 'all' || one === peer)) disconnect()
    paired = who === 'all' ? [] : paired.filter((other) => other !== one)
    plan(TOOK.answer, 'forgotten')
  }
  const tell = () => {
    const is = isReady ? 'ready' : peer ? 'connected' : isBusy ? 'connecting' : 'free'
    plan(TOOK.answer, `state ${is}${isFinding ? ' finding' : ''} volume ${volume} frames 0`)
    if (peer) plan(TOOK.answer, `connected ${peer.address} ${peer.name}`)
    if (isReady) plan(TOOK.answer, 'ready')
  }
  const obey = (line: string) => {
    const [word] = line.split(' ', 1)
    const rest = line.slice(word.length).trimStart()
    if (word === 'hello') plan(TOOK.answer, 'bluetooth-adapter 0.2 free 134000')
    else if (word === 'state') tell()
    else if (word === 'find') find(rest === '' ? 10 : parseInt(rest, 10) || 1)
    else if (word === 'stop') stopFinding()
    else if (word === 'connect') connect(rest)
    else if (word === 'disconnect') disconnect()
    else if (word === 'forget') forget(rest)
    else if (word === 'known') {
      for (const one of paired) plan(TOOK.answer, `known ${one.address} ${one.name}`)
      plan(TOOK.answer, `knows ${paired.length}`)
    } else if (word === 'volume' && rest !== '') {
      voice.before()
      volume = Math.min(100, Math.max(0, parseInt(rest, 10) || 0))
      plan(TOOK.answer, `volume ${volume}`)
    } else plan(TOOK.answer, `what ${word}`)
  }

  const brightness = () => {
    if (peer) return 1
    const [share, length] = isBusy || isFinding ? LIGHT.busy : LIGHT.waiting
    return wires.now() % length < share * length ? 1 : 0
  }
  let state: DeviceState = { frequency: null }
  return {
    get state() {
      settle()
      const now: DeviceState = {
        frequency: null,
        isSounding: Boolean(wire?.isPlaying) && isReady && volume > 0,
        connected: peer?.name ?? null,
        hasButtons: peer?.kind === 'headset',
        doing: isFinding ? 'finds' : isBusy ? 'connects' : null,
        volume,
        brightness: brightness(),
        why: wire ? null : 'unwired',
      }
      if (Object.entries(now).some(([key, value]) => state[key] !== value)) state = now
      return state
    },
    set: ({ press }) => {
      settle()
      if (typeof press === 'string' && BUTTONS.includes(press) && peer?.kind === 'headset') plan(0, `button ${press}`)
    },
    serial: {
      baud: BAUD,
      write: (bytes, sent) => {
        settle()
        for (const letter of new TextDecoder().decode(heardAt(BAUD, sent, bytes))) {
          if (letter !== '\n' && letter !== '\r') command += letter
          else {
            if (command !== '' && command.length <= LONGEST) obey(command)
            command = ''
          }
        }
      },
      read: () => {
        settle()
        const bytes = new TextEncoder().encode(said)
        said = ''
        return bytes
      },
    },
  }
}
