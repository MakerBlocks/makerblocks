// Loads MicroPython's WebAssembly build (scripts/build-wasm.sh; this file is not generated).
//
// Plain JavaScript beside the build, outside the Vite bundle: a bundler that builds an app with this package sees the literal
// `import()` and `new URL(..., import.meta.url)` here, and emits the build as a lazily loaded chunk and asset.

const BUILDS = {
  plain: { url: () => new URL('./micropython.wasm', import.meta.url), load: () => import('./micropython.mjs') },
  // three times as large, so only for the boards that draw with LVGL
  lvgl: {
    url: () => new URL('./micropython-lvgl.wasm', import.meta.url),
    load: () => import('./micropython-lvgl.mjs'),
  },
}
const compiled = {}

/**
 * A compiled MicroPython, fetched once in browsers and read from the file system in Node.
 * @param {'plain' | 'lvgl'} build which one
 * @returns {Promise<WebAssembly.Module>} the module
 */
function compile(build) {
  compiled[build] ??= (async () => {
    const url = BUILDS[build].url()
    if (url.protocol === 'file:') {
      const { readFile } = await import(/* webpackIgnore: true */ /* @vite-ignore */ 'node:fs/promises')
      return WebAssembly.compile(await readFile(url))
    }
    const response = await fetch(url)
    if (!response.ok) throw new Error(`simulator: cannot load ${url.href}: HTTP ${response.status}`)
    return WebAssembly.compile(await response.arrayBuffer())
  })()
  compiled[build].catch(() => {
    delete compiled[build]
  })
  return compiled[build]
}

/**
 * Start a MicroPython.
 * @param {object} options loadMicroPython's options, with `sim`: the machine it asks for the time and for events
 * @param {boolean} hasLvgl whether the build with LVGL is needed
 * @returns {Promise<object>} the interpreter
 */
export async function loadMicroPython(options, hasLvgl = false) {
  const build = hasLvgl ? 'lvgl' : 'plain'
  const [wasm, { loadMicroPython: load }] = await Promise.all([compile(build), BUILDS[build].load()])
  return load({ ...options, wasm })
}
