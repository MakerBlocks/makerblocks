// Gathers the Python files of each firmware that a simulated board runs (src/boards.json): its own modules from
// board-firmware, the pretend modules of its tests, and this package's python/ in their place where it has a better one.
// Writes src/generated/firmware/<folder>.json.
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import boards from '../src/boards.json' with { type: 'json' }

const here = import.meta.dirname
const firmware = path.join(here, '../../../../board-firmware')
const out = path.join(here, '../src/generated/firmware')

/**
 * What there is to say about a firmware's folder: whether it runs in the build that has LVGL, further folders with modules,
 * `changes`: file -> texts to replace, `start`: what its _boot.py does that a program relies on, which is not run here, and
 * `memory`: the megabytes its programs have when the usual ones are too few.
 */
const FIRMWARE = {
  // the Standard firmware; it has LVGL as well, but no screen
  MAKERGOC3SUPERMINI: { also: ['types/standard'] },
  ESP32C3OLED042: { hasLvgl: true },
  SPOTPEARC3: {
    hasLvgl: true,
    // its LVGL is built to swap the bytes of each colour itself (LV_COLOR_16_SWAP), ours is not
    changes: { 'st77xx.py': [['None if self.bgr else lv.draw_sw_rgb565_swap', 'lv.draw_sw_rgb565_swap']] },
  },
  SPOTPEARS3AIDOG: { hasLvgl: true },
  LILYGOTDONGLES3: { hasLvgl: true },
  SPOTPEARS3LCD128BOX: { hasLvgl: true },
  SPOTPEARS3AMOLED143: { hasLvgl: true },
  // the timer that looks after its PWR key does not keep a program going
  WAVESHARES3LCD169: {
    hasLvgl: true,
    start: 'import _sim, power\npower.start()\n_sim.background(power._timer._id)',
  },
  LILYGOTWATCH2020V3: { hasLvgl: true, start: 'import power\npower.start()' },
  LILYGOTWATCHS3: { hasLvgl: true, start: 'import power\npower.start()' },
  // a picture of its screen has 2 MB; the board has 32
  WAVESHAREP4WIFI6: { hasLvgl: true, memory: 16 },
}
/** The stand-ins for what that build has itself. */
const LVGL_FAKES = ['lvgl.py', 'lv_utils.py', 'fs_driver.py']
/** Not needed: the clock is MicroPython's own here, and nothing is typed in. */
const LEFT_OUT = new Set(['time.py', 'makerblocks_stdin.py', 'manifest.py', '_boot.py', 'inisetup.py'])

/** The micro:bit has MicroPython of its own, not a folder in board-firmware: python/microbit stands in for its modules. */
const MICROBIT = 'BBCMICROBIT'

/**
 * The Python files of a folder.
 * @param {string} folder - where they are
 * @returns {Promise<Array<[string, string]>>} name and text of each
 */
async function pythonFiles(folder) {
  const names = (await readdir(folder)).filter((name) => name.endsWith('.py') && !LEFT_OUT.has(name)).sort()
  return Promise.all(names.map(async (name) => [name, await readFile(path.join(folder, name), 'utf8')]))
}

/**
 * The files of the micro:bit. Its `machine` has little in it; the whole one is `_machine` there.
 * @returns {Promise<Record<string, string>>} name -> text
 */
async function microbitFiles() {
  const own = Object.fromEntries(await pythonFiles(path.join(here, '../python')))
  return {
    '_machine_base.py': await readFile(path.join(firmware, 'tests/fakes/machine.py'), 'utf8'),
    '_machine.py': own['machine.py'],
    'sim_screen.py': own['sim_screen.py'],
    'makerblocks_native.py': own['makerblocks_native.py'],
    ...Object.fromEntries(await pythonFiles(path.join(here, '../python/microbit'))),
  }
}

await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })
for (const folder of new Set(Object.values(boards))) {
  const { hasLvgl = false, also = [], changes = {}, start = '', memory } = FIRMWARE[folder] ?? {}
  if (folder === MICROBIT) {
    await writeFile(
      path.join(out, `${folder}.json`),
      JSON.stringify({ hasLvgl, start, files: await microbitFiles() }),
    )
    continue
  }
  const files = Object.fromEntries(await pythonFiles(path.join(firmware, 'tests/fakes')))
  if (hasLvgl) for (const name of LVGL_FAKES) delete files[name]
  // the boards' own ones stand on C modules that are not here
  const { 'espnow.py': radio } = files
  files['_machine_base.py'] = files['machine.py']
  files['_network_base.py'] = files['network.py']
  for (const from of ['.', 'modules', ...also]) {
    Object.assign(files, Object.fromEntries(await pythonFiles(path.join(firmware, 'boards', folder, from))))
  }
  files['espnow.py'] = radio
  Object.assign(files, Object.fromEntries(await pythonFiles(path.join(here, '../python'))))
  for (const [name, pairs] of Object.entries(changes)) {
    for (const [from, to] of pairs) {
      if (!files[name]?.includes(from)) throw new Error(`${folder}: no "${from}" in ${name}`)
      files[name] = files[name].replace(from, to)
    }
  }
  await writeFile(path.join(out, `${folder}.json`), JSON.stringify({ hasLvgl, start, memory, files }))
}
