/**
 * The sound effects of the micro:bit, as its runtime makes them (codal-microbit-v2: SoundExpressions.cpp, SoundSynthesizerEffects.cpp,
 * SoundEmojiSynthesizer.cpp; Copyright (c) 2017 Lancaster University, MIT License).
 */

/** Digits of one effect; a comma stands between two. */
const DIGITS = 72
/** In how many steps the volume goes from its start to its end. */
const VOLUME_STEPS = 36

const CHROMATIC = [1, 1.0417, 1.125, 1.2, 1.25, 1.3333, 1.4063, 1.5, 1.6, 1.6667, 1.8, 1.875]
/** The scales of the shapes 8 to 17, one for going up and one for going down. */
const SCALES = [
  [0, 2, 4, 5, 7, 9, 11],
  [0, 2, 3, 5, 7, 8, 10],
  [0, 3, 6, 9],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  [0, 2, 4, 6, 8, 10],
].map((scale) => scale.map((note) => CHROMATIC[note]))

// the waves by their number, from -1 to 1 over a turn; `noise` gives another number each time
const WAVES: ((turn: number, noise: () => number) => number)[] = [
  (turn) => -Math.cos(2 * Math.PI * turn),
  (turn) => 2 * turn - 1,
  (turn) => (turn < 0.5 ? 4 * turn - 1 : 3 - 4 * turn),
  (turn) => (turn < 0.5 ? 1 : -1),
  (_turn, noise) => noise() * 2 - 1,
]

/**
 * The pitch at a step of an effect.
 * @param shape - its number
 * @param step - from 0
 * @param steps - how many there are
 * @param from - the pitch at the start
 * @param to - and at the end
 * @returns in Hz
 */
function pitchAt(shape: number, step: number, steps: number, from: number, to: number): number {
  const degrees = (step * Math.PI) / 180
  if (shape === 1) return from + ((to - from) * step) / steps
  if (shape === 2) return from + Math.sin(degrees) * (to - from)
  if (shape === 5) return from + Math.sin(degrees) * to
  if (shape === 6) return from + Math.cos(degrees) * to
  if (shape === 18) return Math.max(0, from + (Math.log10(Math.max(1, step)) * (to - from)) / 1.95)
  if (shape < 8 || shape > 17) return from
  const scale = SCALES[(shape - 8) >> 1]
  const note = shape % 2 === 0 ? step : steps - step - 1
  return from * 2 ** Math.floor(note / scale.length) * scale[note % scale.length]
}

/**
 * The samples of sound effects, one after the other.
 * @param text - 72 digits for each, with commas between them
 * @param rate - samples a second
 * @param random - gives numbers from 0 to 1: many effects are a little different each time
 * @returns 16-bit samples
 */
export function soundEffect(text: string, rate: number, random: () => number): Int16Array {
  const pieces = text.split(',').map((digits) => {
    if (!new RegExp(`^\\d{${String(DIGITS)}}$`).test(digits)) throw new Error('not a sound effect')
    const at = (from: number, count = 4) => Number(digits.slice(from, from + count))
    const about = (value: number, by: number) => Math.abs(value + Math.floor(random() * (by * 2 + 1)) - by)
    const volume = (value: number) => Math.min(1023, value) / 1023
    const wave = WAVES[at(0, 1)] ?? WAVES[0]
    const [from, to] = [about(at(5), at(44)), about(at(18), at(48))]
    const [loud, end] = [volume(about(at(1), at(52))), volume(about(at(26), at(56)))]
    const duration = about(at(9), at(60))
    const [shape, steps] = [at(13, 2), Math.max(1, at(30))]
    const [fx, amount] = [at(34, 2), about(at(36), at(64))]
    const turns = Math.floor((duration / 10000) * about(at(40), at(68)))
    const samples = new Int16Array(Math.floor((duration * rate) / 1000))
    const stepAt = (i: number, count: number) => Math.min(count - 1, Math.floor((i * count) / samples.length))
    let phase = 0
    let [pitch, strength] = [from, loud]
    let last = [-1, -1, -1]
    for (let i = 0; i < samples.length; i++) {
      const now = [stepAt(i, steps), stepAt(i, VOLUME_STEPS), turns > 0 ? stepAt(i, turns) : -1]
      if (now[0] !== last[0]) pitch = pitchAt(shape, now[0], steps, from, to)
      if (now[1] !== last[1]) strength = loud + ((end - loud) * now[1]) / VOLUME_STEPS
      if (now[2] > 0 && now[2] !== last[2]) {
        const change = now[2] % 2 === 0 ? 1 / Math.max(1, amount) : amount
        if (fx === 1) pitch *= change
        else if (fx === 2) strength *= change
        else if (fx === 3) pitch = from + Math.sin(now[2]) * (amount - from)
      }
      last = now
      samples[i] = wave(phase, random) * Math.min(1, strength) * 32767
      phase = (phase + pitch / rate) % 1
    }
    return samples
  })
  const all = new Int16Array(pieces.reduce((sum, { length }) => sum + length, 0))
  let at = 0
  for (const piece of pieces) {
    all.set(piece, at)
    at += piece.length
  }
  return all
}
