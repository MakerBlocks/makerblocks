import { expect, test } from 'vitest'
import { circuitWith, run } from './helpers.js'

test('the radio blocks run, though no other board is there', async () => {
  const program =
    'from makerblocks import *\nradio_on()\nradio_config(3)\nradio_send("hello")\nprint("sent")\nraise SystemExit'
  for (const board of ['esp32-s3-devkitc-1', 'esp32-wroom-32e', 'spotpear-c3-minitv-144']) {
    const { printed, end } = await run({ ...circuitWith([]), board }, program)
    expect([board, end.error, printed]).toEqual([board, null, ['sent']])
  }
})
