// @ts-check
const {test, expect} = require('@playwright/test');

/**
 * MakerBlocks: programming a board without its cable. The Board settings keep the network on this computer and send
 * it with an upload, never with the project; blocks that take the link away say so; the connection dialog asks for the
 * board's address and code, and a board that refuses the code is told apart from no board at all.
 */

const BOX = 'spotpears3box';
const C3 = 'makerblocks';

/**
 * Open the editor with the code panel shown and a board selected.
 * @param {import('@playwright/test').Page} page - the editor page
 * @param {string} deviceId - the board's card
 * @returns {Promise<Array<string>>} page errors collected so far
 */
const openWith = async (page, deviceId) => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    page.on('dialog', dialog => dialog.accept());
    await page.addInitScript(() => {
        try {
            localStorage.setItem('makerblocks.codePanel', 'shown');
        } catch (e) {
            // a frame without storage
        }
        // Headless Chromium on Linux may lack Bluetooth
        if (!('bluetooth' in navigator)) {
            Object.defineProperty(Navigator.prototype, 'bluetooth', {configurable: true, get: () => ({})});
        }
        // A board at 192.168.1.57 that answers every code with "wrong code"; nobody anywhere else.
        window.WebSocket = class {
            constructor (url) {
                this.bufferedAmount = 0;
                setTimeout(() => {
                    if (url.includes('192.168.1.57')) {
                        this.onmessage({data: '{"makerblocks": 1, "name": "makerblocks-1a2b", "nonce": "00112233"}'});
                    } else {
                        this.onerror({});
                    }
                }, 20);
            }
            send () {
                setTimeout(() => this.onmessage({data: 'wrong code'}), 20);
            }
            close () {}
        };
    });
    await page.goto('index.html');
    await page.getByText('No device selected').click();
    await page.locator(`button#${deviceId}`).first()
        .click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
    return pageErrors;
};

const setNetwork = async (page, name, password) => {
    await page.getByText('Settings', {exact: true}).click();
    await page.getByTestId('board-settings-item').click();
    const wifi = page.getByTestId('board-setting-ota-wifi');
    await expect(page.getByTestId('board-setting-text-ota-ssid')).toHaveCount(0);
    await wifi.getByLabel(/^On/).check();
    await page.getByTestId('board-setting-text-ota-ssid').fill(name);
    await page.getByTestId('board-setting-text-ota-password').fill(password);
    await expect(page.getByTestId('board-setting-text-ota-password')).toHaveAttribute('type', 'password');
    await page.getByRole('button', {name: 'Done'}).click();
};

// block by block, as from the palette: a whole project that loads is not commented on with toasts
const place = (page, xml) => page.evaluate(source => {
    const {ScratchBlocks} = window.__makerblocksTestHooks;
    const dom = ScratchBlocks.utils.xml.textToDom(`<xml xmlns="http://www.w3.org/1999/xhtml">${source}</xml>`);
    ScratchBlocks.Xml.domToBlock(dom.firstElementChild, ScratchBlocks.getMainWorkspace());
}, xml);

const text = (name, value) =>
    `<value name="${name}"><shadow type="text"><field name="TEXT">${value}</field></shadow></value>`;

const adviceOf = (page, type) => page.evaluate(wanted => {
    const block = window.__makerblocksTestHooks.ScratchBlocks.getMainWorkspace().getAllBlocks(false)
        .find(one => one.type === wanted);
    return typeof block.tooltip === 'function' ? String(block.tooltip()) : String(block.tooltip);
}, type);

test('the network of the Board settings stays on this computer; joining another one is warned about', async ({page}) => {
    const pageErrors = await openWith(page, BOX);
    await setNetwork(page, 'Home Net', 'my secret');
    const kept = await page.evaluate(() => ({
        project: window.__makerblocksTestHooks.vm.toJSON(),
        computer: JSON.stringify(Object.assign({}, localStorage))
    }));
    expect(kept.project).not.toContain('my secret');
    expect(kept.project).not.toContain('Home Net');
    expect(kept.computer).toContain('my secret');

    await place(page, `<block type="event_when${BOX}begin" x="40" y="40"><next><block type="${BOX}_network_join">${
        text('SSID', 'School')}${text('PASSWORD', 'pw')}</block></next></block>`);
    const code = page.locator('.cm-content').first();
    await expect(code).toContainText('import makerblocks_net');
    await expect(code).toContainText("makerblocks_net.join('School', 'pw')");
    await expect(page.getByTestId('pin-advice-toast')).toContainText('another Wi-Fi network');
    expect(await adviceOf(page, `${BOX}_network_join`)).toContain('another Wi-Fi network');
    expect(pageErrors).toEqual([]);
});

test('a board with memory for one radio warns that Bluetooth messages end programming over Wi-Fi', async ({page}) => {
    const pageErrors = await openWith(page, C3);
    await setNetwork(page, 'Home Net', 'my secret');
    await place(page, `<block type="event_when${C3}begin" x="40" y="40"><next><block type="${C3}_messages_send">` +
        `<field name="BY">bluetooth</field>${text('TEXT', 'hello')}</block></next></block>`);
    await expect(page.locator('.cm-content').first()).toContainText("makerblocks_msg.send('hello', 'bluetooth')");
    await expect(page.getByTestId('pin-advice-toast')).toContainText('not for both');
    expect(pageErrors).toEqual([]);
});

test('connecting by Wi-Fi: a refused code and no board at all are told apart', async ({page}) => {
    const pageErrors = await openWith(page, BOX);
    await page.getByTestId('connection-status').click();
    const attempt = async address => {
        await page.getByTestId('connect-transport-wifi').click();
        await page.getByTestId('wifi-address').fill(address);
        await page.getByTestId('wifi-code').fill('12345678');
        await page.getByTestId('connect-transport-go').click();
        await expect(page.getByTestId('wifi-problem')).toBeVisible({timeout: 20000});
        return page.getByTestId('wifi-problem').textContent();
    };
    await expect(page.getByTestId('connect-outcome')).toHaveAttribute('data-outcome', 'transport');
    const refused = await attempt('192.168.1.57');
    const nobody = await attempt('192.168.1.99');
    expect(refused).toMatch(/code/i);
    expect(nobody).not.toBe(refused);
    expect(pageErrors).toEqual([]);
});

test('a board without Bluetooth programming goes straight to the cable until it was seen on Wi-Fi', async ({page}) => {
    await openWith(page, C3);
    const outcome = page.getByTestId('connect-outcome');
    // no port is chosen (there is none here)
    await page.getByTestId('connection-status').click();
    await page.getByTestId('connect-other-way').click({timeout: 20000});
    await expect(page.getByTestId('connect-transport-wifi')).toBeVisible();
    await expect(page.getByTestId('connect-transport-bluetooth')).toHaveCount(0);
    await page.locator('.ReactModal__Content').getByRole('button', {name: 'Close'})
        .click();

    await page.evaluate(() => localStorage.setItem('makerblocks.wifiBoards', JSON.stringify([
        {name: 'makerblocks-1a2b', address: '192.168.1.57', code: '12345678', boardId: 'spotpear-c3-minitv-144'}])));
    await page.getByTestId('connection-status').click();
    await expect(outcome).toHaveAttribute('data-outcome', 'transport');
});
