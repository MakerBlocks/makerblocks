// @ts-check
const {test, expect} = require('@playwright/test');

// MakerBlocks: the code panel is hidden until shown (src/lib/makerblocks-code-panel.js); these tests use it
test.beforeEach(async ({page}) => {
    await page.addInitScript(() => {
        try {
            localStorage.setItem('makerblocks.codePanel', 'shown');
        } catch (e) {
            // a frame without storage
        }
    });
});

/**
 * OpenBlock / MakerBlocks: the About box (docs/design-repo-migration.md decision 12) and a browser that cannot reach
 * boards (TODO 24), both from the mock-ups approved on 2026-12-13.
 */

test.describe('About MakerBlocks', () => {
    test('the Settings menu opens the About box with the version, the boards and the links', async ({page}) => {
        const pageErrors = [];
        page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
        await page.goto('index.html');
        await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
        await page.getByText('Settings', {exact: true}).click();
        await page.getByTestId('makerblocks-about-item').click();
        const about = page.getByTestId('makerblocks-about');
        await expect(about).toBeVisible();
        await expect(about).toContainText('MakerBlocks');
        // the version from git: a release tag (v2.0.0), the changes after one (v2.0.0 + 3 · 5e1f0aa), or the commit
        await expect(about).toContainText(/Version v\d+\.\d+\.\d+|Development build [0-9a-f]{7}/);
        await expect(about).toContainText(/not affiliated/i);
        await expect(about.locator('a[href^="https://github.com/MakerBlocks/makerblocks"]').first())
            .toBeVisible();
        expect(pageErrors).toEqual([]);
    });
});

test.describe('A browser without Web Serial, WebUSB or Web Bluetooth', () => {
    test('the connect dialog says so; the header keeps a reminder', async ({page}) => {
        // Firefox and Safari, played in Chromium by removing the three APIs before the editor loads.
        await page.addInitScript(() => {
            for (const api of ['serial', 'usb', 'bluetooth']) {
                delete Navigator.prototype[api];
                delete navigator[api];
            }
        });
        const pageErrors = [];
        page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
        await page.goto('index.html');
        await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
        expect(await page.evaluate(() => 'serial' in navigator)).toBe(false);
        await page.getByText('No device selected').click();
        await page.getByTestId('choose-offline-board').click();
        await page.locator('button#makerblocks').first()
            .click();
        await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});

        await expect(page.getByTestId('browser-reminder')).toHaveText('Upload needs Chrome, Edge or Opera');
        await expect(page.getByTestId('upload-button')).toBeDisabled();
        await expect(page.getByTestId('upload-button')).toHaveAttribute('title', 'Upload needs Chrome, Edge or Opera');

        await page.getByTestId('connection-status').click();
        const note = page.getByTestId('connect-no-browser');
        await expect(note).toHaveAttribute('data-outcome', 'noBrowser');
        for (const way of ['cable', 'bluetooth', 'wifi']) {
            await expect(page.getByTestId(`connect-transport-${way}`)).toBeDisabled();
        }
        // a board can still be chosen
        await expect(page.getByTestId('choose-offline-board')).toBeEnabled();
        await expect(note.getByText('This browser cannot reach boards')).toBeVisible();
        await page.getByTestId('connect-cancel').click();
        await expect(note).toHaveCount(0);
        expect(pageErrors).toEqual([]);
    });

    test('a page without https in a Chrome: its address is named, not the browser', async ({page}) => {
        await page.addInitScript(() => {
            for (const api of ['serial', 'usb', 'bluetooth']) {
                delete Navigator.prototype[api];
                delete navigator[api];
            }
            Object.defineProperty(window, 'isSecureContext', {configurable: true, value: false});
            Object.defineProperty(navigator, 'userAgent', {configurable: true,
                value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/159.0.0.0 Safari/537.36'});
        });
        await page.goto('index.html');
        await page.getByText('No device selected').click();
        await page.getByTestId('choose-offline-board').click();
        await page.locator('button#makerblocks').first()
            .click();
        await expect(page.getByTestId('browser-reminder')).toHaveText('Boards need an https address');
        await page.getByTestId('connection-status').click();
        const note = page.getByTestId('connect-no-browser');
        await expect(note).toHaveAttribute('data-outcome', 'insecurePage');
        await expect(page.getByText('Your browser is fine.')).toBeVisible();
        await expect(note.getByText('This browser cannot reach boards')).toHaveCount(0);
        await page.getByTestId('connect-cancel').click();
        await expect(note).toHaveCount(0);
    });
});
