/**
 * Fetch a MakeCode extension from GitHub, at the root of a repository or in a folder of it: `pxt.json`, the
 * TypeScript and translation files it lists. Files come from raw.githubusercontent.com (CORS `*`, not counted
 * against the GitHub API's limit); the GitHub API (CORS `*`, 60 requests an hour without signing in) is asked for
 * the list of `_locales` files when `pxt.json` lists none: once, or once per reading of a `/tree/` URL whose ref
 * may hold a `/` until one names a ref GitHub knows. Nothing fetched is run.
 */
import { dependenciesOf, parsePxtJson } from './import-extension'
import type { ExtensionDependency, ExtensionFiles, ExtensionSource, ImportProgress } from './types'

export interface GitHubRepo {
  owner: string
  repo: string
  /** Branch, tag or commit; null for the default branch. */
  ref: string | null
  /** The extension's folder in the repository (`pxt/pca8574-pcf8574`); '' for the repository's root. */
  path: string
  /**
   * A `/tree/<ref>/<path>` or `/blob/<ref>/<path>/<file>` URL does not say where the ref ends and the folder
   * begins: `tree/a/b` is ref `a` with folder `b`, or ref `a/b`. `ref` and `path` are the reading with the
   * shortest ref (a branch like `main` with a folder is the common case); these are the others, shortest ref first.
   */
  alternatives?: { ref: string; path: string }[]
}

export interface FetchOptions {
  /** The fetch to use (`globalThis.fetch` when not given). */
  fetch?: typeof fetch
  /** Ask the GitHub API for `_locales` files when `pxt.json` lists none (one API request). Default true. */
  listLocales?: boolean
  /** Called as the files arrive: `{stage: 'fetch', done, total, ...}` (ImportProgress). */
  onProgress?: (progress: ImportProgress) => void
}

export interface FetchedExtension {
  files: ExtensionFiles
  source: ExtensionSource
  dependencies: ExtensionDependency[]
  /** Requests made: to raw.githubusercontent.com and to api.github.com. */
  requests: { raw: number; api: number }
  /** The GitHub API's limit after the last API request, when one was made. */
  rateLimit: { limit: number; remaining: number; reset: Date } | null
  /** Listed files that were not fetched because the importer does not read them (C++, README...). */
  skipped: string[]
  notes: string[]
}

/** Raised with a message meant for the user. */
export class FetchError extends Error {
  readonly status: number | null
  readonly url: string
  constructor(message: string, url: string, status: number | null = null) {
    super(message)
    this.name = 'FetchError'
    this.url = url
    this.status = status
  }
}

const NAME = /^[A-Za-z0-9_.-]+$/
const MAX_FILES = 200
/** The C++ an extension's `shim=` functions are built from (@makerblocks/native-build). */
const CPP_FILE = /\.(cpp|c|h)$/i
const MAX_FILE_BYTES = 2 * 1024 * 1024

/**
 * The repository and folder a URL names: `https://github.com/<owner>/<repo>[/tree/<ref>[/<path>]]` or
 * `.../blob/<ref>/<path>/<file>` (the file's folder), also without `https://` and with `.git`; MakeCode's
 * `github:<owner>/<repo>[/<path>][#<ref>]`, or the same without `github:`.
 * @param url - what the user pasted
 * @returns owner, repo, ref and folder (with the other readings of a tree or blob URL), or null when it is not a
 * GitHub repository URL
 */
export function parseGitHubUrl(url: string): GitHubRepo | null {
  const text = url.trim()
  const short = /^(?:github:)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?((?:\/[^/#\s\\]*)*?)\/?(?:#(.+))?$/.exec(
    text,
  )
  if (short && !/^(https?:|github\.com$|www\.github\.com$)/.test(short[1])) {
    const path = short[3].slice(1)
    if (path && !safePath(path)) return null
    return { owner: short[1], repo: short[2], ref: short.at(4) ?? null, path }
  }
  let parsed: URL
  try {
    parsed = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if (!/^(www\.)?github\.com$/i.test(parsed.hostname)) return null
  const parts = parsed.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  if (parts.length < 2) return null
  const owner = parts[0]
  const repo = parts[1].replace(/\.git$/, '')
  if (!NAME.test(owner) || !NAME.test(repo)) return null
  if (parts.length === 2) return { owner, repo, ref: null, path: '' }
  if ((parts[2] === 'tree' || parts[2] === 'blob') && parts.length > 3) {
    // A blob URL points at a file: the extension is the folder it is in.
    const rest = parts[2] === 'blob' && parts.length > 4 ? parts.slice(3, -1) : parts.slice(3)
    if (!safePath(rest.join('/'))) return null
    const [first, ...alternatives] = rest.map((_, i) => ({
      ref: rest.slice(0, i + 1).join('/'),
      path: rest.slice(i + 1).join('/'),
    }))
    return { owner, repo, ...first, ...(alternatives.length ? { alternatives } : {}) }
  }
  return null
}

/**
 * Whether a path from `pxt.json` may go into a URL: relative, no `..`.
 * @param p - a path as pxt.json lists it
 * @returns true when it stays inside the extension
 */
const safePath = (p: string): boolean =>
  !!p && !p.startsWith('/') && !p.includes('\\') && p.split('/').every((s) => s && s !== '.' && s !== '..')
const encodePath = (p: string): string => p.split('/').map(encodeURIComponent).join('/')

/**
 * Fetch an extension's files from GitHub.
 * @param url - a GitHub repository URL (see parseGitHubUrl)
 * @param options - the fetch to use
 * @returns the files by path and what was fetched
 */
export async function fetchExtension(url: string, options: FetchOptions = {}): Promise<FetchedExtension> {
  const repo = parseGitHubUrl(url)
  if (!repo) {
    throw new FetchError(
      `"${url}" is not a GitHub repository address (https://github.com/<owner>/<repo>, or a folder in it).`,
      url,
    )
  }
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis)
  // The reading of the URL in use (see GitHubRepo's alternatives); the tree API may settle on another.
  let { ref, path } = repo
  // Every reading of a tree or blob URL joins into the same raw URL: GitHub's raw server finds the ref itself.
  const rawBase =
    `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/${encodePath(ref ?? 'HEAD')}/` +
    (path ? `${encodePath(path)}/` : '')
  // `owner/repo`, or `owner/repo/path` for an extension in a folder.
  const where = (): string => `${repo.owner}/${repo.repo}${path ? `/${path}` : ''}`
  const requests = { raw: 0, api: 0 }
  let rateLimit: FetchedExtension['rateLimit'] = null
  const notes: string[] = []

  const get = async (target: string, kind: 'raw' | 'api'): Promise<Response> => {
    requests[kind]++
    try {
      return await doFetch(target, kind === 'api' ? { headers: { Accept: 'application/vnd.github+json' } } : {})
    } catch (e) {
      throw new FetchError(`Could not reach GitHub (${target}): ${(e as Error).message}`, target)
    }
  }
  const failure = (response: Response, target: string, what: string): FetchError => {
    if (response.status === 404) {
      return new FetchError(
        `${what} was not found (${target}). Check the address: the repository may be private, or the branch ` +
          'may not exist.',
        target,
        404,
      )
    }
    if (response.status === 403 || response.status === 429) {
      return new FetchError(
        `GitHub refused the request for ${what} (HTTP ${response.status}): too many requests from this network. ` +
          'Wait a few minutes and try again.',
        target,
        response.status,
      )
    }
    return new FetchError(`Could not fetch ${what} (${target}): HTTP ${response.status}`, target, response.status)
  }
  const text = async (path: string): Promise<string> => {
    const target = rawBase + encodePath(path)
    const response = await get(target, 'raw')
    if (!response.ok) throw failure(response, target, path)
    const body = await response.text()
    if (body.length > MAX_FILE_BYTES) throw new FetchError(`${path} is larger than 2 MB.`, target)
    return body
  }

  const progress = (fields: Partial<Extract<ImportProgress, { stage: 'fetch' }>>): void =>
    options.onProgress?.({
      stage: 'fetch',
      repo: where(),
      ref,
      done: 0,
      total: 0,
      ...fields,
    })
  progress({})

  const files: ExtensionFiles = {}
  try {
    files['pxt.json'] = await text('pxt.json')
  } catch (e) {
    if (e instanceof FetchError && e.status === 404) {
      throw new FetchError(
        `No pxt.json in ${where()}${ref ? ` at ${ref}` : ''}: it is not a MakeCode ` +
          'extension, or the repository is private or does not exist.',
        e.url,
        404,
      )
    }
    throw e
  }
  const pxt = parsePxtJson(files['pxt.json'])
  const wanted = pxt.files.filter(
    (f) => safePath(f) && (f.endsWith('.ts') || CPP_FILE.test(f) || /^_locales\/.+\.json$/.test(f)),
  )
  const skipped = pxt.files.filter((f) => !wanted.includes(f))
  if (pxt.files.some((f) => !safePath(f))) notes.push('pxt.json lists paths outside the extension; they were skipped')

  let locales = wanted.filter((f) => f.startsWith('_locales/'))
  if (!locales.length && options.listLocales !== false) {
    // The tree is the ref's: a reading whose ref GitHub does not know (404, 422) moves on to the next one.
    const readings = [{ ref, path }, ...(repo.alternatives ?? [])]
    for (const [i, reading] of readings.entries()) {
      const target =
        `https://api.github.com/repos/${repo.owner}/${repo.repo}/git/trees/` +
        `${encodeURIComponent(reading.ref ?? 'HEAD')}?recursive=1`
      const response = await get(target, 'api')
      const limit = Number(response.headers.get('x-ratelimit-limit'))
      if (limit) {
        rateLimit = {
          limit,
          remaining: Number(response.headers.get('x-ratelimit-remaining')),
          reset: new Date(Number(response.headers.get('x-ratelimit-reset')) * 1000),
        }
      }
      if (response.ok) {
        ;({ ref, path } = reading)
        // The tree's paths are the repository's: the extension's are under its folder.
        const prefix = path ? `${path}/` : ''
        const tree = (await response.json()) as { tree?: { path?: unknown; type?: unknown }[] }
        locales = (tree.tree ?? [])
          .map((entry) => (entry.type === 'blob' && typeof entry.path === 'string' ? entry.path : ''))
          .filter((p) => p.startsWith(prefix))
          .map((p) => p.slice(prefix.length))
          .filter((p) => /^_locales\/[^/]+\/[^/]+-strings\.json$/.test(p) && safePath(p))
        break
      }
      if ((response.status !== 404 && response.status !== 422) || i === readings.length - 1) {
        notes.push(`translations not looked for: the GitHub API answered HTTP ${response.status}`)
        break
      }
    }
  }
  const all = [...new Set([...wanted, ...locales])]
  if (all.length > MAX_FILES) throw new FetchError(`pxt.json lists more than ${MAX_FILES} files.`, rawBase)
  const about = { total: all.length + 1, name: pxt.name, ...(pxt.version ? { version: pxt.version } : {}) }
  let done = 1
  progress({ ...about, done, path: 'pxt.json' })

  // A few at a time, to be gentle with GitHub.
  const queue = [...all]
  const worker = async (): Promise<void> => {
    for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
      try {
        files[path] = await text(path)
      } catch (e) {
        if (!(e instanceof FetchError) || e.status !== 404) throw e
        notes.push(`${path} is listed in pxt.json but not in the repository`)
      }
      progress({ ...about, done: ++done, path })
    }
  }
  await Promise.all([1, 2, 3, 4].map(worker))

  return {
    files,
    source: {
      url:
        `https://github.com/${repo.owner}/${repo.repo}` +
        (path ? `/tree/${ref ?? 'HEAD'}/${path}` : ref ? `/tree/${ref}` : ''),
      owner: repo.owner,
      repo: repo.repo,
      ref: ref ?? undefined,
      ...(path ? { path } : {}),
    },
    dependencies: dependenciesOf(pxt),
    requests,
    rateLimit,
    skipped,
    notes,
  }
}
