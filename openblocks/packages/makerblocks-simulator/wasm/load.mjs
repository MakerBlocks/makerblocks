// Loads MicroPython's WebAssembly build (scripts/build-wasm.sh; this file is not generated).
//
// Plain JavaScript beside the build, outside the Vite bundle: a bundler that builds an app with this package sees the literal
// `import()` and `new URL(..., import.meta.url)` here, and emits the build as a lazily loaded chunk and asset.

let compiled = null

/**
 * The compiled MicroPython, fetched once in browsers and read from the file system in Node.
 * @returns {Promise<WebAssembly.Module>} the module
 */
function compile() {
  compiled ??= (async () => {
    const url = new URL('./micropython.wasm', import.meta.url)
    if (url.protocol === 'file:') {
      const { readFile } = await import(/* webpackIgnore: true */ /* @vite-ignore */ 'node:fs/promises')
      return WebAssembly.compile(await readFile(url))
    }
    const response = await fetch(url)
    if (!response.ok) throw new Error(`simulator: cannot load ${url.href}: HTTP ${response.status}`)
    return WebAssembly.compile(await response.arrayBuffer())
  })()
  compiled.catch(() => {
    compiled = null
  })
  return compiled
}

/**
 * Start a MicroPython.
 * @param {object} options loadMicroPython's options, with `sim`: the machine it asks for the time and for events
 * @returns {Promise<object>} the interpreter
 */
export async function loadMicroPython(options) {
  const [wasm, { loadMicroPython: load }] = await Promise.all([compile(), import('./micropython.mjs')])
  return load({ ...options, wasm })
}
