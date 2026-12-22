/*
 * Firmware without the cable: over the board's own Bluetooth or Wi-Fi link into its other OTA slot
 * (board-firmware/modules-common/makerblocks_update.py). The running firmware is not touched; a new one that does not
 * start is undone by the board's next reset.
 */
import { type Clock, realClock, sleep } from './clock'
import { sha256Hex } from './flasher'
import { type Repl, ReplError } from './repl'
import type { SerialSession } from './session'

export type OtaStage = 'prepare' | 'send' | 'check' | 'restart'

export interface OtaOptions {
  onStage?: (stage: OtaStage) => void
  onProgress?: (written: number, total: number) => void
  clock?: Clock
  /** How long the board may take to come back from a restart (it joins the network again). */
  restartTimeoutMs?: number
}

/** The board's firmware cannot take an update without the cable; `reason` picks the message. */
export class OtaUnsupportedError extends Error {
  readonly reason: 'firmware' | 'slots'
  constructor(reason: OtaUnsupportedError['reason'], message: string) {
    super(message)
    this.name = 'OtaUnsupportedError'
    this.reason = reason
  }
}

const CHUNK = 4096
/** How far the board may be behind: it says how much it has every 32 KB. */
const WINDOW = 98304
const decoder = new TextDecoder()

const STATE = [
  'import esp32',
  'p=esp32.Partition(esp32.Partition.RUNNING)',
  'try:',
  ' n=p.get_next_update().info()[4]',
  'except OSError:',
  " n=''",
  's=1 if n and n!=p.info()[4] else 0',
  'import makerblocks_update as u',
  "print('ota',1 if u.active else 0,s,p.info()[4])",
].join('\n')

async function state(repl: Repl): Promise<{ active: boolean; slots: boolean; running: string }> {
  try {
    const { stdout } = await repl.exec(STATE)
    const match = /ota (\d) (\d) (\S+)/.exec(stdout)
    if (!match) throw new Error(`unexpected answer: ${stdout}`)
    return { active: match[1] === '1', slots: match[2] === '1', running: match[3] }
  } catch (error) {
    if (error instanceof ReplError && error.traceback.includes('ImportError')) {
      throw new OtaUnsupportedError(
        'firmware',
        'The firmware on the board cannot be updated without the cable yet: install the new one once over USB',
      )
    }
    throw error
  }
}

// Until the board answers after a restart; its port connects again by itself.
async function comeBack(repl: Repl, clock: Clock, timeoutMs: number): Promise<void> {
  const deadline = clock.now() + timeoutMs
  await sleep(clock, 1500)
  for (;;) {
    try {
      repl.reset()
      await repl.enterRaw({ timeoutMs: 3000 })
      return
    } catch (error) {
      if (clock.now() > deadline) throw error
      await sleep(clock, 500)
    }
  }
}

/**
 * Install firmware over the open connection.
 * @param repl The board's REPL, over a link that survives restarts (`Repl` option `wireless`).
 * @param session Its session.
 * @param image The application image (`micropython.bin`).
 * @param options Progress and time limits.
 * @returns The slots before and after.
 */
export async function updateFirmware(
  repl: Repl,
  session: SerialSession,
  image: Uint8Array,
  options: OtaOptions = {},
): Promise<{ from: string; to: string }> {
  const clock = options.clock ?? realClock
  const restartTimeoutMs = options.restartTimeoutMs ?? 60000
  options.onStage?.('prepare')
  await repl.enterRaw()
  let now = await state(repl)
  if (!now.slots) {
    throw new OtaUnsupportedError('slots', 'This board has room for one firmware only: it is installed over USB')
  }
  if (!now.active) {
    // Without the program: nothing else uses the radio or the memory, and motors are off
    await repl.exec('import makerblocks_update\nmakerblocks_update.request()')
    await comeBack(repl, clock, restartTimeoutMs)
    now = await state(repl)
    if (!now.active) throw new Error('The board did not start in update mode')
  }
  const sha256 = await sha256Hex(image)
  options.onStage?.('send')
  await repl.execRawNoFollow(`import makerblocks_update\nmakerblocks_update.receive(${image.length},"${sha256}")`)
  const START = 'READY\r\n'
  let text = ''
  let sent = 0
  let got = 0
  let quietSince = clock.now()
  const listen = () => {
    const more = decoder.decode(session.readAvailable())
    if (!more) return
    text += more
    quietSince = clock.now()
    for (const match of text.matchAll(/GOT (\d+)\r\n/g)) got = Math.max(got, Number(match[1]))
    if (got) options.onProgress?.(got, image.length)
  }
  // The board's answer ends with \x04 stdout-end and \x04 stderr-end; an error may come at any time.
  while (text.split('\x04').length < 3) {
    listen()
    if (text.includes(START) && sent < image.length && sent - got < WINDOW) {
      const end = Math.min(sent + CHUNK, image.length)
      await session.write(image.subarray(sent, end))
      sent = end
      if (sent === image.length) options.onStage?.('check')
      quietSince = clock.now()
      continue
    }
    if (clock.now() - quietSince > 45000)
      throw new Error(`The board stopped answering at ${got} of ${image.length} bytes`)
    await sleep(clock, 5)
  }
  const [stdout, stderr, rest] = text.split('\x04')
  repl.notePrompt(rest)
  if (stderr) throw new ReplError(stderr, stdout)
  options.onProgress?.(image.length, image.length)
  options.onStage?.('restart')
  await repl.exec('import makerblocks_update\nmakerblocks_update.restart()')
  await comeBack(repl, clock, restartTimeoutMs)
  const after = await state(repl)
  if (after.running === now.running) {
    throw new Error('The new firmware did not start; the board went back to the one it had')
  }
  await repl.exitRaw()
  return { from: now.running, to: after.running }
}
