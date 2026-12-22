/**
 * OpenBlock / MakerBlocks: TODO 24, a browser that cannot reach boards.
 */
import {canReachBoards, copyEditorAddress, needsSecurePage} from '../../../src/lib/makerblocks-browser';

describe('canReachBoards', () => {
    test('any of Web Serial, WebUSB or Web Bluetooth is enough', () => {
        expect(canReachBoards({serial: {}})).toBe(true);
        expect(canReachBoards({usb: {}})).toBe(true);
        expect(canReachBoards({bluetooth: {}})).toBe(true);
    });
    test('Firefox and Safari have none; no navigator at all is no browser', () => {
        expect(canReachBoards({userAgent: 'Firefox'})).toBe(false);
        expect(canReachBoards(null)).toBe(false);
    });
});

describe('needsSecurePage', () => {
    const chrome = {userAgent: 'Mozilla/5.0 AppleWebKit/537.36 Chrome/159.0.0.0 Safari/537.36'};
    const plain = {isSecureContext: false};
    test('a Chrome at an address without https', () => {
        expect(needsSecurePage(chrome, plain)).toBe(true);
        ['HeadlessChrome/159.0', 'Chromium/159.0', 'Chrome/159.0 Edg/159.0', 'Chrome/159.0 OPR/140.0'].forEach(userAgent =>
            expect(needsSecurePage({userAgent}, plain)).toBe(true));
        expect(needsSecurePage(chrome, {isSecureContext: true})).toBe(false);
        expect(needsSecurePage(Object.assign({serial: {}}, chrome), plain)).toBe(false);
    });
    test('not Firefox or Safari: https would not help them', () => {
        expect(needsSecurePage({userAgent: 'Mozilla/5.0 Gecko/20100101 Firefox/150.0'}, plain)).toBe(false);
        expect(needsSecurePage({userAgent: 'Version/19.0 Safari/605.1.15'}, plain)).toBe(false);
        expect(needsSecurePage(null, plain)).toBe(false);
    });
});

describe('copyEditorAddress', () => {
    test('writes the address to the clipboard', async () => {
        const writeText = jest.fn(() => Promise.resolve());
        expect(await copyEditorAddress({clipboard: {writeText}}, 'https://x.test/')).toBe(true);
        expect(writeText).toHaveBeenCalledWith('https://x.test/');
    });
    test('no clipboard, or a refusal, is false', async () => {
        expect(await copyEditorAddress({}, 'a')).toBe(false);
        expect(await copyEditorAddress({clipboard: {writeText: () => Promise.reject(new Error('no'))}}, 'a')).toBe(false);
    });
});
