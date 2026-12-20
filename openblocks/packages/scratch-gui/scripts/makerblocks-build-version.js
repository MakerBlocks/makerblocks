/**
 * OpenBlock / MakerBlocks: the editor's version, read from git when the editor is built (webpack.config.js puts it in
 * `process.env.MAKERBLOCKS_BUILD`; the About box shows it). The version is the newest `vX.Y.Z` tag the commit has, so
 * a release build (made at its tag by .github/workflows/release.yml) shows exactly that tag, a later build shows the
 * commits since it, and a build before the first release shows its commit. Tags of other releases (`fw-*`,
 * `toolchain-*`) are not versions of the editor and are skipped.
 */
const {execFileSync} = require('child_process');

const TAG_PATTERN = 'v[0-9]*.[0-9]*.[0-9]*';
const DESCRIBED = /^(v\d+\.\d+\.\d+)-(\d+)-g([0-9a-f]+)$/;

/**
 * Read `git describe --long` output.
 * @param {string} text - e.g. `v2.0.0-3-g5e1f0aa`
 * @returns {?{tag: string, ahead: number, commit: string}} the tag, the commits since it and the commit, or null
 */
const parseDescribe = text => {
    const match = DESCRIBED.exec(String(text).trim());
    return match ? {tag: match[1], ahead: Number(match[2]), commit: match[3]} : null;
};

/**
 * Run git in this package's folder.
 * @param {Array<string>} args - git's arguments
 * @returns {string} what git printed
 */
const runGit = args => execFileSync('git', args, {
    cwd: __dirname,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore']
});

/**
 * The version of the editor being built.
 * @param {function(Array<string>): string} git - runs git and returns its output (throws when git fails)
 * @returns {{tag: ?string, ahead: number, commit: ?string}} the newest release tag (null before the first one or in
 *     a clone without tags), the commits since it, and the short commit (null outside a git checkout)
 */
const buildVersion = (git = runGit) => {
    try {
        const described = parseDescribe(git(['describe', '--tags', '--long', '--abbrev=7', '--match', TAG_PATTERN]));
        if (described) return described;
    } catch {
        // no release tag yet, or no tags in this clone: the commit alone names the build
    }
    try {
        return {tag: null, ahead: 0, commit: git(['rev-parse', '--short=7', 'HEAD']).trim()};
    } catch {
        return {tag: null, ahead: 0, commit: null};
    }
};

module.exports = {buildVersion, parseDescribe};
