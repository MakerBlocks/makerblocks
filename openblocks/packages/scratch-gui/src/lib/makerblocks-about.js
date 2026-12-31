/**
 * OpenBlock / MakerBlocks: what the About box shows (docs/design-repo-migration.md decision 12, the mock-up approved on
 * 2026-12-13): the editor's version, the board software it carries, the links (the source, which the AGPL asks the
 * site to offer, the release notes, the guide, issues). The Settings menu opens it through `openAbout()`.
 */
const REPO = 'https://github.com/MakerBlocks/makerblocks';
const OPEN_EVENT = 'makerblocks-open-about';

/**
 * What this editor was built from, read from git by the build (scripts/makerblocks-build-version.js, through
 * webpack's DefinePlugin): the newest `vX.Y.Z` tag, the commits since it and the short commit. Outside a build
 * (unit tests) nothing is known.
 */
export const EDITOR_BUILD = process.env.MAKERBLOCKS_BUILD || {tag: null, ahead: 0, commit: null};

/**
 * The editor's version as the About box shows it, matching the release tags on GitHub.
 * @param {{tag: ?string, ahead: number, commit: ?string}} build - what the editor was built from
 * @returns {{kind: string, version: string, notes: string}} `release` (built at a tag: the tag), `after` (commits
 *     after a release: the tag, how many and the commit) or `development` (before the first release: the commit),
 *     with the page saying what is in it
 */
export const editorVersion = build => {
    if (build.tag && build.ahead === 0) {
        return {kind: 'release', version: build.tag, notes: `${REPO}/releases/tag/${build.tag}`};
    }
    if (build.tag) {
        return {
            kind: 'after',
            version: `${build.tag} + ${build.ahead} · ${build.commit}`,
            notes: `${REPO}/compare/${build.tag}...${build.commit}`
        };
    }
    return {kind: 'development', version: build.commit || '?', notes: `${REPO}/commits/${build.commit || 'main'}`};
};

/** The guide, page by page. */
export const GUIDE = 'https://github.com/MakerBlocks/makerblocks.github.io/wiki';

/**
 * The About box's links for a build of the editor.
 * @param {{tag: ?string, ahead: number, commit: ?string}} build - what the editor was built from
 * @returns {{source: string, releaseNotes: string, guide: string, issues: string}} the URLs
 */
export const aboutLinks = build => ({
    source: REPO,
    releaseNotes: editorVersion(build).notes,
    guide: GUIDE,
    issues: `${REPO}/issues/new/choose`
});

/**
 * The firmware each registered board carries in this editor.
 * @param {?object} vm - the VM (its board registry)
 * @returns {Array<{name: string, version: string, apiVersion: ?string}>} one entry per board with firmware
 */
export const boardSoftware = vm => {
    const boards = vm && vm.runtime && vm.runtime.boards ? vm.runtime.boards.list() : [];
    return boards
        .filter(board => board.manifest && board.manifest.firmware && board.manifest.firmware.version)
        .map(board => ({
            name: board.manifest.name,
            version: board.manifest.firmware.version,
            apiVersion: board.manifest.firmware.apiVersion || null
        }));
};

/** Ask the About box (mounted once in the menu bar) to open. */
export const openAbout = () => window.dispatchEvent(new CustomEvent(OPEN_EVENT));

/**
 * Listen for `openAbout()`.
 * @param {Function} handler - called on each request
 * @returns {Function} removes the listener
 */
export const onOpenAbout = handler => {
    window.addEventListener(OPEN_EVENT, handler);
    return () => window.removeEventListener(OPEN_EVENT, handler);
};
