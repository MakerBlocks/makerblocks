/**
 * OpenBlock / MakerBlocks: an archive of My Blocks read from a web address (docs/design-my-blocks-archive.md). The
 * request carries nothing about the person or the project: no cookies, no referrer. The addresses that worked are kept
 * in this browser only.
 */

/** The largest file that is read. */
const SIZE_LIMIT = 50 * 1024 * 1024;
/** How many addresses are remembered. */
const ADDRESSES_KEPT = 5;
const STORAGE_KEY = 'makerblocks.myBlocksArchives';

/**
 * A file that could not be read from its address, with a `code` the dialog has words for: `address` (not a web
 * address), `unreachable` (no such site, no connection, or the site does not let other pages read it: a browser does
 * not tell these apart), `status` (the site's answer is in `status`) or `too-big`.
 */
class AddressError extends Error {
    constructor (code, details) {
        super(`My Blocks archive: ${code}`);
        this.name = 'AddressError';
        this.code = code;
        Object.assign(this, details);
    }
}

/**
 * The address a file is read from.
 * @param {string} typed - what was typed: a web address, with or without `https://`, or a file's page on GitHub
 * @returns {string} the address
 * @throws {AddressError} `address`
 */
const archiveUrl = typed => {
    const text = typed.trim();
    // `localhost:8000` has a port, `mailto:someone` a scheme.
    const hasScheme = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text);
    let url;
    try {
        url = new URL(hasScheme ? text : `https://${text}`);
    } catch {
        throw new AddressError('address');
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new AddressError('address');
    if (/^(www\.)?github\.com$/.test(url.hostname)) {
        const file = url.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/);
        if (file) return `https://raw.githubusercontent.com/${file.slice(1).join('/')}`;
    }
    return url.href;
};

/**
 * Read a file from the web.
 * @param {string} typed - its address, as typed
 * @param {object} [options] - options
 * @param {AbortSignal} [options.signal] - stops the request
 * @param {function} [options.fetch] - `window.fetch` (tests give their own)
 * @returns {Promise<ArrayBuffer>} the file
 * @throws {AddressError} when it cannot be read
 */
const fetchArchive = async (typed, {signal, fetch = window.fetch.bind(window)} = {}) => {
    const url = archiveUrl(typed);
    const unlessStopped = error => {
        throw error && error.name === 'AbortError' ? error : new AddressError('unreachable');
    };
    const response = await fetch(url, {mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal})
        .catch(unlessStopped);
    if (!response.ok) throw new AddressError('status', {status: response.status});
    if (Number(response.headers.get('content-length')) > SIZE_LIMIT) throw new AddressError('too-big');

    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
        const {done, value} = await reader.read().catch(unlessStopped);
        if (done) break;
        size += value.byteLength;
        if (size > SIZE_LIMIT) {
            await reader.cancel();
            throw new AddressError('too-big');
        }
        chunks.push(value);
    }
    const data = new Uint8Array(size);
    let at = 0;
    chunks.forEach(chunk => {
        data.set(chunk, at);
        at += chunk.byteLength;
    });
    return data.buffer;
};

/**
 * @param {Storage} storage - the browser's storage
 * @returns {Array.<string>} the addresses that worked, as they were typed, the newest first
 */
const recentAddresses = storage => {
    try {
        const kept = JSON.parse(storage.getItem(STORAGE_KEY));
        return Array.isArray(kept) ? kept.filter(address => typeof address === 'string') : [];
    } catch {
        return [];
    }
};

/**
 * Keep an address that worked.
 * @param {Storage} storage - the browser's storage
 * @param {string} address - the address, as typed
 * @returns {Array.<string>} the addresses now kept
 */
const rememberAddress = (storage, address) => {
    const kept = [address, ...recentAddresses(storage).filter(other => other !== address)].slice(0, ADDRESSES_KEPT);
    try {
        storage.setItem(STORAGE_KEY, JSON.stringify(kept));
    } catch {
        // A browser that keeps nothing: they are offered until the dialog closes.
    }
    return kept;
};

export {
    ADDRESSES_KEPT,
    AddressError,
    SIZE_LIMIT,
    archiveUrl,
    fetchArchive,
    recentAddresses,
    rememberAddress
};
