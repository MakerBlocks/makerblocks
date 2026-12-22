// The sounds the demo projects carry (TODO 124): the editor uploads a sound with the program that plays it, so a demo
// runs on a board with an empty /assets. Each is a name and the bytes of a 16-bit mono WAV file.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

/** Scratch's Meow, from the editor's default project. */
export const MEOW = {
  name: 'Meow',
  wav: fs.readFileSync(
    path.join(here, '../../../scratch-gui/src/lib/default-project/83c36d806dc92327b9e7049a565c6bff.wav'),
  ),
}

/**
 * A 16-bit mono WAV file of notes played one after the other, each fading out.
 * @param {Array<[number, number]>} notes - frequency (Hz) and length (ms) of each note
 * @param {number} rate - samples a second
 * @returns {Buffer} the file
 */
function chime(notes, rate = 16000) {
  const samples = notes.flatMap(([frequency, ms]) => {
    const count = Math.round((rate * ms) / 1000)
    return Array.from({ length: count }, (_, i) => {
      const angle = (2 * Math.PI * frequency * i) / rate
      const fade = Math.min(1, i / 80) * (1 - i / count)
      // the fundamental and two overtones: a small speaker hardly plays a pure low tone
      return Math.round(fade * 20000 * (Math.sin(angle) + 0.4 * Math.sin(2 * angle) + 0.2 * Math.sin(3 * angle)))
    })
  })
  const file = Buffer.alloc(44 + samples.length * 2)
  file.write('RIFF', 0)
  file.writeUInt32LE(36 + samples.length * 2, 4)
  file.write('WAVEfmt ', 8)
  file.writeUInt32LE(16, 16)
  file.writeUInt16LE(1, 20) // PCM
  file.writeUInt16LE(1, 22) // mono
  file.writeUInt32LE(rate, 24)
  file.writeUInt32LE(rate * 2, 28)
  file.writeUInt16LE(2, 32)
  file.writeUInt16LE(16, 34)
  file.write('data', 36)
  file.writeUInt32LE(samples.length * 2, 40)
  samples.forEach((sample, i) => file.writeInt16LE(sample, 44 + i * 2))
  return file
}

/** A short rising greeting: C5 E5 G5 C6. */
export const HELLO = {
  name: 'hello',
  wav: chime([
    [523, 160],
    [659, 160],
    [784, 160],
    [1047, 480],
  ]),
}
