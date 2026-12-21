/**
 * Import an extension from GitHub with the GitHub extensions it depends on. Each dependency becomes a draft pack of
 * its own, imported before the extension that needs it, and the extension's driver calls its driver. A `file:`
 * dependency names another folder of the extension's own repository (`file:../core`): it is fetched from there, at
 * the same ref. Parts of MakeCode (core, radio...) and the extensions the translator maps to MicroPython's own
 * modules (neopixel) are not fetched. A limit on depth and on the number of packs keeps the GitHub requests few.
 */
import { FetchError, fetchExtension, parseGitHubUrl } from './github'
import type { FetchedExtension, FetchOptions, GitHubRepo } from './github'
import { ImportError, importExtension, loadTypeScript } from './import-extension'
import type { DependencyPack, ExtensionDependency, ExtensionSource, ImportResult, TypeScriptModule } from './types'

export interface ImportFromGitHubOptions extends FetchOptions {
  /** The TypeScript compiler; loaded with `import('typescript')` when not given. */
  typescript?: TypeScriptModule
  /** How many levels of dependencies are fetched: 1 is the extension's own. Default 2. */
  maxDepth?: number
  /** How many dependencies are imported in all. Default 5. */
  maxPackages?: number
}

export interface ImportedFromGitHub {
  /** The extension the URL names. */
  main: ImportResult & { fetched: FetchedExtension }
  /** Its dependencies' draft packs, each before the packs that need it. */
  dependencies: (ImportResult & { fetched: FetchedExtension })[]
  /** Requests made in all: to raw.githubusercontent.com and to api.github.com. */
  requests: { raw: number; api: number }
}

/**
 * Fetch and import an extension and the GitHub extensions it depends on.
 * @param url - a GitHub repository URL (see parseGitHubUrl)
 * @param options - fetch, TypeScript and the limits
 * @returns the extension's import, its dependencies' imports and the requests made
 */
export async function importFromGitHub(
  url: string,
  options: ImportFromGitHubOptions = {},
): Promise<ImportedFromGitHub> {
  const maxDepth = options.maxDepth ?? 2
  const maxPackages = options.maxPackages ?? 5
  const ts = options.typescript ?? (await loadTypeScript())
  const requests = { raw: 0, api: 0 }
  const dependencies: ImportedFromGitHub['dependencies'] = []
  /** Extensions being imported (null) or imported, by `keyOf`. */
  const seen = new Map<string, (ImportResult & { fetched: FetchedExtension }) | null>()
  let fetchedPackages = 0

  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis)
  const countingFetch: typeof fetch = (input, init) => {
    const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    requests[target.startsWith('https://api.github.com/') ? 'api' : 'raw']++
    return doFetch(input, init)
  }
  const onProgress = options.onProgress
  const fetchCounted = (target: string, dependency: boolean): Promise<FetchedExtension> =>
    fetchExtension(target, {
      ...options,
      fetch: countingFetch,
      onProgress: onProgress && dependency ? (p) => onProgress({ ...p, dependency }) : onProgress,
    })

  const visit = async (fetched: FetchedExtension, depth: number): Promise<ImportResult> => {
    const packs: DependencyPack[] = []
    const notes: Record<string, string> = {}
    for (const dep of fetched.dependencies) {
      const spec = gitHubSpecOf(dep, fetched.source)
      if (!spec) continue
      const repo = parseGitHubUrl(spec)
      if (!repo) {
        notes[dep.name] = 'not a GitHub address the importer can read'
        continue
      }
      const key = keyOf(repo)
      const known = seen.get(key)
      if (known === null) {
        notes[dep.name] = 'it depends on this extension in turn (a loop)'
        continue
      }
      if (known) {
        packs.push(packOf(dep.name, known))
        continue
      }
      if (depth >= maxDepth) {
        notes[dep.name] = `more than ${maxDepth} levels deep: not fetched`
        continue
      }
      if (fetchedPackages >= maxPackages) {
        notes[dep.name] = `more than ${maxPackages} dependencies: not fetched`
        continue
      }
      fetchedPackages++
      seen.set(key, null)
      try {
        const depFetched = await fetchCounted(spec, true)
        const result = { ...(await visit(depFetched, depth + 1)), fetched: depFetched }
        seen.set(key, result)
        dependencies.push(result)
        packs.push(packOf(dep.name, result))
      } catch (e) {
        seen.delete(key)
        if (!(e instanceof FetchError) && !(e instanceof ImportError)) throw e
        notes[dep.name] = `could not be imported: ${e.message}`
      }
    }
    onProgress?.({
      stage: 'translate',
      repo: `${fetched.source.owner}/${fetched.source.repo}${fetched.source.path ? `/${fetched.source.path}` : ''}`,
      ref: fetched.source.ref ?? null,
      ...(depth > 0 ? { dependency: true } : {}),
    })
    return importExtension(fetched.files, {
      typescript: ts,
      source: fetched.source,
      dependencies: packs,
      dependencyNotes: notes,
    })
  }

  const fetched = await fetchCounted(url, false)
  const { owner, repo, ref, path } = fetched.source
  if (owner && repo) seen.set(keyOf({ owner, repo, ref: ref ?? null, path: path ?? '' }), null)
  const main = { ...(await visit(fetched, 0)), fetched }
  return { main, dependencies, requests }
}

/**
 * The key an extension is known by while importing: `owner/repo/path#ref` (owner and repository in lower case,
 * as GitHub matches them).
 * @param repo - the extension's repository, folder and ref
 * @returns `owner/repo/path#ref`
 */
const keyOf = (repo: Omit<GitHubRepo, 'alternatives'>): string =>
  `${`${repo.owner}/${repo.repo}`.toLowerCase()}/${repo.path}#${repo.ref ?? ''}`

/**
 * The GitHub address of a dependency to fetch: a `github:` one's own; a `file:` path relative to the extension's
 * folder, as a folder of the same repository at the same ref when it stays inside the repository.
 * @param dep - the dependency
 * @param source - where the extension that names it came from
 * @returns the address (`github:owner/repo/path#ref`), or null when it is not fetched
 */
const gitHubSpecOf = (dep: ExtensionDependency, source: ExtensionSource): string | null => {
  if (dep.kind === 'github') return dep.spec
  if (dep.kind !== 'other' || !dep.spec.startsWith('file:') || !source.owner || !source.repo) return null
  const folder = source.path ? source.path.split('/') : []
  for (const segment of dep.spec.slice('file:'.length).split('/')) {
    if (segment === '..') {
      if (!folder.length) return null
      folder.pop()
    } else if (segment && segment !== '.') {
      folder.push(segment)
    }
  }
  const path = folder.length ? `/${folder.join('/')}` : ''
  return `github:${source.owner}/${source.repo}${path}${source.ref ? `#${source.ref}` : ''}`
}

const packOf = (name: string, result: ImportResult): DependencyPack => ({
  name,
  namespace: result.report.namespace,
  module: result.report.module,
  pack: result.pack.id,
})
