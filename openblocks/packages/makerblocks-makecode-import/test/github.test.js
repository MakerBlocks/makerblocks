import path from 'node:path'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'
import { FetchError, fetchExtension, importExtension, parseGitHubUrl } from '../src/index'
import { readFixture, readFolder } from './helpers.js'

/**
 * A fetch that serves fixture folders as GitHub would: raw files and the git tree API. Like GitHub, a raw URL
 * `<owner>/<repo>/<ref>/<path>` finds its ref among the repository's refs, so a ref may hold a `/`.
 * @param {Record<string, Record<string, string>>} repos - `owner/repo` -> files by repository path
 * @param {object} [options] - `status`: a status to answer every request with; `anyRef`: serve the files at any
 * ref (the first segment of the raw path); `refs`: the refs that exist (default `['HEAD']`)
 * @returns {((url: string) => Promise<Response>) & {calls: string[]}} the fetch, with the URLs it was asked for
 */
const fakeGitHub = (repos, options = {}) => {
  const calls = []
  const refs = options.refs ?? ['HEAD']
  const fakeFetch = async (url) => {
    calls.push(url)
    if (options.status) return new Response('refused', { status: options.status })
    const raw = /^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/(.+)$/.exec(url)
    if (raw) {
      const files = repos[raw[1]]
      const ref = options.anyRef ? raw[2].split('/')[0] : refs.find((r) => raw[2].startsWith(`${r}/`))
      const body = files && ref ? files[decodeURIComponent(raw[2].slice(ref.length + 1))] : undefined
      return body === undefined ? new Response('404: Not Found', { status: 404 }) : new Response(body)
    }
    const tree = /^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)\/git\/trees\/([^?]+)\?recursive=1$/.exec(url)
    if (tree && repos[tree[1]] && (options.anyRef || refs.includes(decodeURIComponent(tree[2])))) {
      return new Response(
        JSON.stringify({ tree: Object.keys(repos[tree[1]]).map((path) => ({ path, type: 'blob' })) }),
        { headers: { 'x-ratelimit-limit': '60', 'x-ratelimit-remaining': '57', 'x-ratelimit-reset': '1800000000' } },
      )
    }
    return new Response('{"message":"Not Found"}', { status: 404 })
  }
  fakeFetch.calls = calls
  return fakeFetch
}

/**
 * Files under a folder of a repository.
 * @param {string} folder - the folder (`pxt/x`)
 * @param {Record<string, string>} files - the files by path relative to it
 * @returns {Record<string, string>} the files by repository path
 */
const inFolder = (folder, files) =>
  Object.fromEntries(Object.entries(files).map(([path, text]) => [`${folder}/${path}`, text]))

describe('parseGitHubUrl', () => {
  test.each([
    ['https://github.com/siyeenove/pxt_pybit', { owner: 'siyeenove', repo: 'pxt_pybit', ref: null, path: '' }],
    ['https://github.com/siyeenove/pxt_pybit/', { owner: 'siyeenove', repo: 'pxt_pybit', ref: null, path: '' }],
    ['github.com/siyeenove/pxt_pybit.git', { owner: 'siyeenove', repo: 'pxt_pybit', ref: null, path: '' }],
    ['https://github.com/a/b/tree/v1.0.2', { owner: 'a', repo: 'b', ref: 'v1.0.2', path: '' }],
    ['https://github.com/a/b/blob/master/pxt.json', { owner: 'a', repo: 'b', ref: 'master', path: '' }],
    ['github:a/b#v2', { owner: 'a', repo: 'b', ref: 'v2', path: '' }],
    ['a/b', { owner: 'a', repo: 'b', ref: null, path: '' }],
    // An extension in a folder of the repository, as MakeCode names it, and the short form.
    [
      'github:MakerBlocks/makerblocks/pxt/pca8574-pcf8574',
      { owner: 'MakerBlocks', repo: 'makerblocks', ref: null, path: 'pxt/pca8574-pcf8574' },
    ],
    ['github:a/b/libs/x#v2', { owner: 'a', repo: 'b', ref: 'v2', path: 'libs/x' }],
    ['a/b/libs/x', { owner: 'a', repo: 'b', ref: null, path: 'libs/x' }],
    ['a/b/libs/x/', { owner: 'a', repo: 'b', ref: null, path: 'libs/x' }],
    // A tree or blob URL does not say where the ref ends: the shortest ref first, then the others.
    [
      'https://github.com/a/b/tree/feature/x',
      { owner: 'a', repo: 'b', ref: 'feature', path: 'x', alternatives: [{ ref: 'feature/x', path: '' }] },
    ],
    [
      'https://github.com/a/b/tree/main/pxt/x',
      {
        owner: 'a',
        repo: 'b',
        ref: 'main',
        path: 'pxt/x',
        alternatives: [
          { ref: 'main/pxt', path: 'x' },
          { ref: 'main/pxt/x', path: '' },
        ],
      },
    ],
    [
      'https://github.com/a/b/blob/main/pxt/x/pxt.json',
      {
        owner: 'a',
        repo: 'b',
        ref: 'main',
        path: 'pxt/x',
        alternatives: [
          { ref: 'main/pxt', path: 'x' },
          { ref: 'main/pxt/x', path: '' },
        ],
      },
    ],
  ])('%s', (url, expected) => {
    expect(parseGitHubUrl(url)).toEqual(expected)
  })
  test.each([
    'https://gitlab.com/a/b',
    'https://github.com/a',
    'https://github.com/a/b/issues',
    'not a url',
    '',
    'github:a/b/../c',
    'a/b/./c',
    'a/b//c',
  ])('refuses %s', (url) => {
    expect(parseGitHubUrl(url)).toBeNull()
  })
})

describe('fetchExtension', () => {
  const pybit = readFixture('siyeenove_pxt_pybit')
  const tinker = readFixture('pisupply_pxt-tinker-kit')

  test('fetches pxt.json, the TypeScript, the C++ and the listed translations from raw.githubusercontent.com', async () => {
    const fetch = fakeGitHub({ 'siyeenove/pxt_pybit': pybit })
    const fetched = await fetchExtension('https://github.com/siyeenove/pxt_pybit', { fetch })
    expect(Object.keys(fetched.files).sort()).toEqual([
      'IR.cpp',
      '_locales/zh-cn/pxt-pybit-strings.json',
      'enums.d.ts',
      'main.ts',
      'pxt.json',
      'shims.d.ts',
    ])
    expect(fetched.files['IR.cpp']).toContain('namespace pybitInfrared')
    // README.md is not read by the importer, so not fetched.
    expect(fetched.skipped).toEqual(['README.md'])
    expect(fetched.requests).toEqual({ raw: 6, api: 0 })
    expect(fetched.rateLimit).toBeNull()
    expect(
      fetch.calls.every((u) => u.startsWith('https://raw.githubusercontent.com/siyeenove/pxt_pybit/HEAD/')),
    ).toBe(true)
    expect(fetched.source).toEqual({
      url: 'https://github.com/siyeenove/pxt_pybit',
      owner: 'siyeenove',
      repo: 'pxt_pybit',
    })

    const result = await importExtension(fetched.files, { typescript: ts, source: fetched.source })
    expect(result.report.blockCount).toBe(26)
    expect(result.report.source.url).toBe('https://github.com/siyeenove/pxt_pybit')
  })

  test('asks the GitHub API once for translations pxt.json does not list; dependencies are not fetched', async () => {
    const withLocale = { ...tinker, '_locales/de/TinkerKit-strings.json': '{"TinkerKit.LED|block":"LED an %p"}' }
    const fetch = fakeGitHub({ 'pisupply/pxt-tinker-kit': withLocale })
    const fetched = await fetchExtension('https://github.com/pisupply/pxt-tinker-kit', { fetch })
    expect(fetched.requests).toEqual({ raw: 3, api: 1 })
    expect(fetched.rateLimit).toEqual({ limit: 60, remaining: 57, reset: new Date(1800000000 * 1000) })
    expect(Object.keys(fetched.files)).toContain('_locales/de/TinkerKit-strings.json')
    expect(fetched.dependencies).toContainEqual({
      name: 'OLED',
      spec: 'github:PiSupply/pxt-oled-ssd1306',
      kind: 'github',
    })
    expect(fetch.calls.some((u) => /oled/i.test(u))).toBe(false)

    const quiet = fakeGitHub({ 'pisupply/pxt-tinker-kit': tinker })
    const noApi = await fetchExtension('pisupply/pxt-tinker-kit', { fetch: quiet, listLocales: false })
    expect(noApi.requests).toEqual({ raw: 2, api: 0 })
  })

  test('a repository without pxt.json, an unknown repository and a refusal are clear errors', async () => {
    const fetch = fakeGitHub({ 'a/not-makecode': { 'README.md': 'hello' } })
    await expect(fetchExtension('https://github.com/a/not-makecode', { fetch })).rejects.toThrow(
      /No pxt.json in a\/not-makecode: it is not a MakeCode extension/,
    )
    await expect(fetchExtension('https://github.com/a/missing/tree/dev', { fetch })).rejects.toMatchObject({
      name: 'FetchError',
      status: 404,
      message: expect.stringContaining('at dev'),
    })
    await expect(fetchExtension('https://gitlab.com/a/b', { fetch })).rejects.toThrow(FetchError)
    const limited = fakeGitHub({}, { status: 403 })
    await expect(fetchExtension('https://github.com/a/b', { fetch: limited })).rejects.toThrow(
      /refused the request for pxt.json \(HTTP 403\): too many requests/,
    )
    const offline = async () => {
      throw new TypeError('Failed to fetch')
    }
    await expect(fetchExtension('https://github.com/a/b', { fetch: offline })).rejects.toThrow(
      /Could not reach GitHub .*Failed to fetch/,
    )
  })

  test("reports its progress: pxt.json, then each file of the total, with the extension's name and version", async () => {
    const fetch = fakeGitHub({ 'siyeenove/pxt_pybit': pybit })
    const events = []
    await fetchExtension('https://github.com/siyeenove/pxt_pybit', { fetch, onProgress: (p) => events.push(p) })
    const repo = 'siyeenove/pxt_pybit'
    expect(events[0]).toEqual({ stage: 'fetch', repo, ref: null, done: 0, total: 0 })
    expect(events[1]).toEqual({
      stage: 'fetch',
      repo,
      ref: null,
      done: 1,
      total: 6,
      path: 'pxt.json',
      name: 'pxt-pybit',
      version: '1.0.2',
    })
    expect(events.map((e) => e.done)).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(
      events
        .slice(2)
        .map((e) => e.path)
        .sort(),
    ).toEqual(['IR.cpp', '_locales/zh-cn/pxt-pybit-strings.json', 'enums.d.ts', 'main.ts', 'shims.d.ts'])
    // A file listed but missing still counts as done.
    const pxt = { name: 'x', version: '0.1.0', files: ['main.ts', 'gone.ts'] }
    const gone = []
    await fetchExtension('https://github.com/a/b/tree/abc123', {
      fetch: fakeGitHub(
        { 'a/b': { 'pxt.json': JSON.stringify(pxt), 'main.ts': 'namespace x {}' } },
        { anyRef: true },
      ),
      listLocales: false,
      onProgress: (p) => gone.push(p),
    })
    expect(gone.at(-1)).toMatchObject({ repo: 'a/b', ref: 'abc123', done: 3, total: 3 })
  })

  test('a listed file that is missing is a note; paths out of the extension are never requested', async () => {
    const pxt = { name: 'x', files: ['main.ts', 'gone.ts', '../secret.ts', '/abs.ts'] }
    const fetch = fakeGitHub({ 'a/b': { 'pxt.json': JSON.stringify(pxt), 'main.ts': 'namespace x {}' } })
    const fetched = await fetchExtension('https://github.com/a/b', { fetch, listLocales: false })
    expect(Object.keys(fetched.files)).toEqual(['pxt.json', 'main.ts'])
    expect(fetched.notes).toContain('gone.ts is listed in pxt.json but not in the repository')
    expect(fetched.notes).toContain('pxt.json lists paths outside the extension; they were skipped')
    expect(fetch.calls.some((u) => u.includes('secret') || u.includes('abs.ts'))).toBe(false)
  })
})

describe('fetchExtension from a folder of a repository', () => {
  const tinker = readFixture('pisupply_pxt-tinker-kit')
  const pxtFolder = path.join(import.meta.dirname, '../../../../pxt/pca8574-pcf8574')

  test('github:<owner>/<repo>/<path>: pxt.json and its files from the folder, the source with the path', async () => {
    const expander = readFolder(pxtFolder)
    const repo = {
      'README.md': 'the repository',
      'pxt.json': '{"name":"not this one","files":[]}',
      ...inFolder('pxt/pca8574-pcf8574', expander),
    }
    const fetch = fakeGitHub({ 'MakerBlocks/makerblocks': repo })
    const events = []
    const fetched = await fetchExtension('github:MakerBlocks/makerblocks/pxt/pca8574-pcf8574', {
      fetch,
      onProgress: (p) => events.push(p),
    })
    expect(Object.keys(fetched.files).sort()).toEqual([
      '_locales/de/pca8574-pcf8574-strings.json',
      '_locales/es/pca8574-pcf8574-strings.json',
      '_locales/ja/pca8574-pcf8574-strings.json',
      '_locales/ko/pca8574-pcf8574-strings.json',
      '_locales/zh-CN/pca8574-pcf8574-strings.json',
      '_locales/zh-TW/pca8574-pcf8574-strings.json',
      'expander.ts',
      'pxt.json',
    ])
    expect(fetched.files['pxt.json']).toBe(expander['pxt.json'])
    expect(
      fetch.calls.every((u) =>
        u.startsWith('https://raw.githubusercontent.com/MakerBlocks/makerblocks/HEAD/pxt/pca8574-pcf8574/'),
      ),
    ).toBe(true)
    expect(fetched.requests).toEqual({ raw: 8, api: 0 })
    expect(fetched.source).toEqual({
      url: 'https://github.com/MakerBlocks/makerblocks/tree/HEAD/pxt/pca8574-pcf8574',
      owner: 'MakerBlocks',
      repo: 'makerblocks',
      path: 'pxt/pca8574-pcf8574',
    })
    expect(events[0]).toEqual({
      stage: 'fetch',
      repo: 'MakerBlocks/makerblocks/pxt/pca8574-pcf8574',
      ref: null,
      done: 0,
      total: 0,
    })

    const result = await importExtension(fetched.files, { typescript: ts, source: fetched.source })
    expect(result.report.blockCount).toBeGreaterThan(0)
    expect(result.report.source.url).toBe('https://github.com/MakerBlocks/makerblocks/tree/HEAD/pxt/pca8574-pcf8574')
  })

  test('translations pxt.json does not list are found under the folder through the tree API', async () => {
    const repo = {
      '_locales/fr/root-strings.json': '{}',
      'other/_locales/es/TinkerKit-strings.json': '{}',
      ...inFolder('ext/tinker', {
        ...tinker,
        '_locales/de/TinkerKit-strings.json': '{"TinkerKit.LED|block":"LED an %p"}',
      }),
    }
    const fetch = fakeGitHub({ 'pisupply/kits': repo }, { refs: ['main'] })
    const fetched = await fetchExtension('https://github.com/pisupply/kits/tree/main/ext/tinker', { fetch })
    expect(fetched.requests).toEqual({ raw: 3, api: 1 })
    expect(fetch.calls).toContain('https://api.github.com/repos/pisupply/kits/git/trees/main?recursive=1')
    expect(Object.keys(fetched.files).filter((f) => f.startsWith('_locales/'))).toEqual([
      '_locales/de/TinkerKit-strings.json',
    ])
    expect(fetched.files['_locales/de/TinkerKit-strings.json']).toContain('LED an')
    expect(fetched.source).toEqual({
      url: 'https://github.com/pisupply/kits/tree/main/ext/tinker',
      owner: 'pisupply',
      repo: 'kits',
      ref: 'main',
      path: 'ext/tinker',
    })
  })

  test.each([
    ['a/b/ext/x', null],
    ['github:a/b/ext/x#v1', 'v1'],
    ['https://github.com/a/b/blob/v1/ext/x/pxt.json', 'v1'],
    ['https://github.com/a/b/tree/v1/ext/x', 'v1'],
  ])('%s fetches the folder ext/x', async (url, ref) => {
    const pxt = { name: 'x', files: ['main.ts'] }
    const files = { 'pxt.json': JSON.stringify(pxt), 'main.ts': 'namespace x {}' }
    const fetch = fakeGitHub({ 'a/b': inFolder('ext/x', files) }, { refs: ['HEAD', 'v1'] })
    const fetched = await fetchExtension(url, { fetch, listLocales: false })
    expect(fetched.files).toEqual(files)
    expect(fetched.source).toMatchObject({ owner: 'a', repo: 'b', path: 'ext/x', ref: ref ?? undefined })
    expect(fetched.source.url).toBe(`https://github.com/a/b/tree/${ref ?? 'HEAD'}/ext/x`)
  })

  test('a tree URL whose ref holds a "/": the tree API finds the ref, so the folder is right', async () => {
    const pxt = { name: 'x', files: ['main.ts'] }
    const files = { 'pxt.json': JSON.stringify(pxt), 'main.ts': 'namespace x {}', '_locales/de/x-strings.json': '{}' }

    // The branch is feature/x and the extension at its root.
    const atRoot = fakeGitHub({ 'a/b': files }, { refs: ['feature/x'] })
    const branch = await fetchExtension('https://github.com/a/b/tree/feature/x', { fetch: atRoot })
    expect(Object.keys(branch.files).sort()).toEqual(['_locales/de/x-strings.json', 'main.ts', 'pxt.json'])
    expect(branch.requests).toEqual({ raw: 3, api: 2 })
    expect(atRoot.calls.filter((u) => u.startsWith('https://api.github.com/'))).toEqual([
      'https://api.github.com/repos/a/b/git/trees/feature?recursive=1',
      'https://api.github.com/repos/a/b/git/trees/feature%2Fx?recursive=1',
    ])
    expect(branch.source).toEqual({
      url: 'https://github.com/a/b/tree/feature/x',
      owner: 'a',
      repo: 'b',
      ref: 'feature/x',
    })

    // The branch is feature and the extension in its folder x: the first reading, one API request.
    const inX = fakeGitHub({ 'a/b': inFolder('x', files) }, { refs: ['feature'] })
    const folder = await fetchExtension('https://github.com/a/b/tree/feature/x', { fetch: inX })
    expect(Object.keys(folder.files).sort()).toEqual(['_locales/de/x-strings.json', 'main.ts', 'pxt.json'])
    expect(folder.requests).toEqual({ raw: 3, api: 1 })
    expect(folder.source).toEqual({
      url: 'https://github.com/a/b/tree/feature/x',
      owner: 'a',
      repo: 'b',
      ref: 'feature',
      path: 'x',
    })
  })

  test('a folder without pxt.json is a clear error that names the folder', async () => {
    const fetch = fakeGitHub({ 'a/b': { 'pxt.json': '{"name":"root","files":[]}' } })
    await expect(fetchExtension('github:a/b/pxt/missing', { fetch })).rejects.toMatchObject({
      name: 'FetchError',
      status: 404,
      message: expect.stringMatching(/^No pxt.json in a\/b\/pxt\/missing:/),
    })
  })
})
