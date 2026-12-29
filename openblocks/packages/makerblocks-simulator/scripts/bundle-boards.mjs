// Gathers the Python files a simulated board runs: the board's own modules from board-firmware, the pretend modules of its
// tests, and this package's python/ in their place where it has a better one. Writes src/generated/boards/<board>.json.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const here = import.meta.dirname
const firmware = path.join(here, '../../../../board-firmware')
const out = path.join(here, '../src/generated/boards')

/**
 * Editor board -> board folder of the firmware, whether it runs in the build that has LVGL, and `changes`: file -> texts to replace.
 */
const BOARDS = {
  'esp32-s3-devkitc-1': { folder: 'ESP32S3DEVKIT' },
  'spotpear-c3-minitv-144': {
    folder: 'SPOTPEARC3',
    hasLvgl: true,
    // its LVGL is built to swap the bytes of each colour itself (LV_COLOR_16_SWAP), ours is not
    changes: { 'st77xx.py': [['None if self.bgr else lv.draw_sw_rgb565_swap', 'lv.draw_sw_rgb565_swap']] },
  },
  'spotpear-s3-ai-dog': { folder: 'SPOTPEARS3AIDOG', hasLvgl: true },
}
/** The stand-ins for what that build has itself. */
const LVGL_FAKES = ['lvgl.py', 'lv_utils.py', 'fs_driver.py']
/** Not needed: the clock is MicroPython's own here, and nothing is typed in. */
const LEFT_OUT = new Set(['time.py', 'makerblocks_stdin.py', 'manifest.py', '_boot.py', 'inisetup.py'])

/**
 * The Python files of a folder.
 * @param {string} folder - where they are
 * @returns {Promise<Array<[string, string]>>} name and text of each
 */
async function pythonFiles(folder) {
  const names = (await readdir(folder)).filter((name) => name.endsWith('.py') && !LEFT_OUT.has(name)).sort()
  return Promise.all(names.map(async (name) => [name, await readFile(path.join(folder, name), 'utf8')]))
}

await mkdir(out, { recursive: true })
for (const [board, { folder, hasLvgl = false, changes = {} }] of Object.entries(BOARDS)) {
  const files = Object.fromEntries(await pythonFiles(path.join(firmware, 'tests/fakes')))
  if (hasLvgl) for (const name of LVGL_FAKES) delete files[name]
  files['_machine_base.py'] = files['machine.py']
  for (const from of [path.join(firmware, 'boards', folder), path.join(firmware, 'boards', folder, 'modules')]) {
    Object.assign(files, Object.fromEntries(await pythonFiles(from)))
  }
  Object.assign(files, Object.fromEntries(await pythonFiles(path.join(here, '../python'))))
  for (const [name, pairs] of Object.entries(changes)) {
    for (const [from, to] of pairs) {
      if (!files[name]?.includes(from)) throw new Error(`${board}: no "${from}" in ${name}`)
      files[name] = files[name].replace(from, to)
    }
  }
  await writeFile(path.join(out, `${board}.json`), JSON.stringify({ hasLvgl, files }))
}
