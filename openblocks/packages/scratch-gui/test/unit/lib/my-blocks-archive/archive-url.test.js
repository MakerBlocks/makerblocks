import {
    ADDRESSES_KEPT, SIZE_LIMIT, archiveUrl, fetchArchive, recentAddresses, rememberAddress
} from '../../../../src/lib/my-blocks-archive/archive-url';

/**
 * An answer to `fetch` that streams its chunks.
 * @param {Array.<Uint8Array>} chunks - the body
 * @param {object} [rest] - `ok`, `status`, `length` (the content-length header) and `cancel`
 * @returns {object} the answer
 */
const answer = (chunks, {ok = true, status = 200, length = null, cancel = () => {}} = {}) => {
    const waiting = chunks.slice();
    return {
        ok,
        status,
        headers: {get: name => (name === 'content-length' ? length : null)},
        body: {
            getReader: () => ({
                read: () => Promise.resolve(waiting.length ? {done: false, value: waiting.shift()} : {done: true}),
                cancel: () => Promise.resolve(cancel())
            })
        }
    };
};

describe('archiveUrl', () => {
    test('an address is taken as typed, without the spaces around it', () => {
        expect(archiveUrl('  https://example.com/a.sb3 ')).toBe('https://example.com/a.sb3');
        expect(archiveUrl('http://192.168.1.4:8000/a.sb3')).toBe('http://192.168.1.4:8000/a.sb3');
    });

    test('an address without its scheme is read over https', () => {
        expect(archiveUrl('example.com/a.sb3')).toBe('https://example.com/a.sb3');
        expect(archiveUrl('localhost:8000/a.sb3')).toBe('https://localhost:8000/a.sb3');
    });

    test('a file shown on GitHub is read from its raw address', () => {
        const raw = 'https://raw.githubusercontent.com/someone/blocks/main/more/my%20blocks.sb3';
        expect(archiveUrl('https://github.com/someone/blocks/blob/main/more/my%20blocks.sb3')).toBe(raw);
        expect(archiveUrl('https://github.com/someone/blocks/blob/main/more/my%20blocks.sb3?raw=true#x')).toBe(raw);
        expect(archiveUrl('https://www.github.com/someone/blocks/raw/main/more/my%20blocks.sb3')).toBe(raw);
        expect(archiveUrl('https://github.com/someone/blocks')).toBe('https://github.com/someone/blocks');
    });

    test('only web addresses, and none with a password in it', () => {
        ['', '   ', 'my blocks', 'file:///home/a.sb3', 'mailto:me@example.com', 'data:text/plain,a', 'blob:https://a.b/c',
            'ftp://example.com/a.sb3', 'https://me:secret@example.com/a.sb3', 'https://'].forEach(typed => {
            expect(() => archiveUrl(typed)).toThrow(expect.objectContaining({code: 'address'}));
        });
    });
});

describe('fetchArchive', () => {
    test('gives the file, and sends nothing about the project or the person', async () => {
        const fetch = jest.fn(() => Promise.resolve(answer([Uint8Array.of(1, 2), Uint8Array.of(3)])));
        const signal = new AbortController().signal;
        const data = await fetchArchive('example.com/a.sb3', {fetch, signal});
        expect(Array.from(new Uint8Array(data))).toEqual([1, 2, 3]);
        expect(fetch).toHaveBeenCalledWith('https://example.com/a.sb3', {
            mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal
        });
    });

    test('a site that cannot be read from here', async () => {
        const fetch = () => Promise.reject(new TypeError('Failed to fetch'));
        await expect(fetchArchive('https://example.com/a.sb3', {fetch}))
            .rejects.toMatchObject({code: 'unreachable'});
    });

    test('a request the person stopped is not an error of the site', async () => {
        const stopped = Object.assign(new Error('stopped'), {name: 'AbortError'});
        await expect(fetchArchive('https://example.com/a.sb3', {fetch: () => Promise.reject(stopped)}))
            .rejects.toBe(stopped);
    });

    test('an answer that is no file', async () => {
        const fetch = () => Promise.resolve(answer([], {ok: false, status: 404}));
        await expect(fetchArchive('https://example.com/a.sb3', {fetch}))
            .rejects.toMatchObject({code: 'status', status: 404});
    });

    test('a file over the limit is not read, whether its size is announced or not', async () => {
        const announced = () => Promise.resolve(answer([Uint8Array.of(1)], {length: String(SIZE_LIMIT + 1)}));
        await expect(fetchArchive('https://example.com/a.sb3', {fetch: announced}))
            .rejects.toMatchObject({code: 'too-big'});

        const cancel = jest.fn();
        const chunk = {byteLength: SIZE_LIMIT};
        const silent = () => Promise.resolve(answer([chunk, chunk, chunk], {cancel}));
        await expect(fetchArchive('https://example.com/a.sb3', {fetch: silent}))
            .rejects.toMatchObject({code: 'too-big'});
        expect(cancel).toHaveBeenCalledTimes(1);
    });
});

describe('the addresses used before', () => {
    beforeEach(() => window.localStorage.clear());

    test('the newest first, each once, and only the last few', () => {
        expect(recentAddresses(window.localStorage)).toEqual([]);
        ['a', 'b', 'c', 'd', 'e', 'f', 'b'].forEach(name => rememberAddress(window.localStorage, `${name}.org/x.sb3`));
        expect(recentAddresses(window.localStorage)).toEqual(['b', 'f', 'e', 'd', 'c'].map(name => `${name}.org/x.sb3`));
        expect(ADDRESSES_KEPT).toBe(5);
    });

    test('a browser that keeps nothing, or something else under the name', () => {
        const refusing = {
            getItem: () => {
                throw new Error('refused');
            },
            setItem: () => {
                throw new Error('refused');
            }
        };
        expect(recentAddresses(refusing)).toEqual([]);
        expect(rememberAddress(refusing, 'a.org/x.sb3')).toEqual(['a.org/x.sb3']);
        window.localStorage.setItem('makerblocks.myBlocksArchives', '{"a": 1}');
        expect(recentAddresses(window.localStorage)).toEqual([]);
        window.localStorage.setItem('makerblocks.myBlocksArchives', '[1, "a.org/x.sb3"');
        expect(recentAddresses(window.localStorage)).toEqual([]);
    });
});
