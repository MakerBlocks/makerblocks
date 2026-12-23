// @ts-check
const {test, expect} = require('@playwright/test');

/**
 * MakerBlocks: programming a board without its cable. The Board settings keep the network on this computer and send
 * it with an upload, never with the project; blocks that take the link away say so; the connection dialog asks for the
 * board's address and code, and a board that refuses the code is told apart from no board at all. A Bluetooth board
 * that asks for its code gets it from the person; the Board settings say where the board is found.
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

test('the Board settings say where the board will be found: SSID, name, and no code when that is chosen', async ({page}) => {
    await openWith(page, BOX);
    await page.getByText('Settings', {exact: true}).click();
    await page.getByTestId('board-settings-item').click();
    await page.getByTestId('board-setting-ota-wifi').getByLabel(/^On/)
        .check();
    await expect(page.getByTestId('board-setting-ota-ssid')).toContainText('Wi-Fi SSID');
    await expect(page.getByTestId('board-setting-ota-password')).toContainText('Wi-Fi Password');
    await page.getByTestId('board-setting-text-ota-ssid').fill('Home Net');
    await expect(page.getByTestId('board-link-wifi')).toHaveText('Home Netmakerblocks-xxxx.local');
    // a board that is connected says its own names
    await page.evaluate(() => {
        const {vm} = window.__makerblocksTestHooks;
        vm.runtime.capabilities.compatibility = {boardId: 'spotpear-s3-lcd-128-box', modules: {makerblocks_net: true}};
        vm.runtime.emit('BOARD_LINK', {
            name: 'makerblocks-1a2b',
            ssid: '',
            address: '',
            wifi: false,
            bluetooth: true,
            code: 'K7MR4X',
            bluetoothName: 'MakerBlocks-BOX128-1A2B',
            hotspot: ['MakerBlocks-1A2B', 'MAKEK7MR4X']
        });
    });
    await expect(page.getByTestId('board-link-wifi')).toHaveText('Home Netmakerblocks-1a2b.local');
    await expect(page.getByTestId('board-link-bluetooth')).toHaveText('MakerBlocks-BOX128-1A2B');
    await expect(page.getByTestId('board-link-code')).toHaveText('K7MR4X');
    await page.getByTestId('board-settings-reach').scrollIntoViewIfNeeded();
    if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/settings.png`});
    await page.getByTestId('board-setting-ota-code').getByLabel(/^No code/)
        .check();
    await expect(page.getByTestId('board-link-code')).toContainText('anyone');
});

test('a Bluetooth board that asks for its code gets the one typed in', async ({page}) => {
    await openWith(page, BOX);
    // the browser's list and the radio are not under test: the VM hears what the board answered
    await page.evaluate(() => {
        const {vm} = window.__makerblocksTestHooks;
        window.__scans = [];
        vm.scanForPeripheral = (extensionId, listAll, options) => {
            window.__scans.push(options);
            const {code} = options.bluetooth;
            if (code === 'K7MR4X') return;
            setTimeout(() => vm.runtime.emit('BLUETOOTH_CODE_NEEDED',
                {reason: code ? 'wrong' : 'missing', name: 'MakerBlocks-BOX128-1A2B'}), 20);
        };
    });
    await page.getByTestId('connection-status').click();
    await page.getByTestId('connect-transport-bluetooth').click();
    await expect(page.getByTestId('bluetooth-code')).toHaveCount(0);
    await page.getByTestId('connect-transport-go').click();
    await expect(page.getByTestId('bluetooth-code-problem')).toHaveText('MakerBlocks-BOX128-1A2B asks for its code.');
    if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/bluetooth-code.png`});
    await page.getByTestId('bluetooth-code').fill('AAAAAA');
    await page.getByTestId('connect-transport-go').click();
    await expect(page.getByTestId('bluetooth-code-problem')).toContainText('refused');
    await page.getByTestId('bluetooth-code').fill('K7MR4X');
    await page.getByTestId('connect-transport-go').click();
    await expect(page.getByTestId('bluetooth-code-problem')).toHaveCount(0);
    expect(await page.evaluate(() => window.__scans.map(({transport, bluetooth}) => [transport, bluetooth.code])))
        .toEqual([['ble', null], ['ble', 'AAAAAA'], ['ble', 'K7MR4X']]);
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

    // after a firmware install the board says its name; Wi-Fi is still off on it
    const sayName = wifi => page.evaluate(
        ([deviceId, on]) => window.__makerblocksTestHooks.vm.runtime.emit('BOARD_LINK', {
            deviceId, name: 'makerblocks-1a2b', address: '', code: 'K7MR4X', wifi: on
        }), [C3, wifi]);
    await sayName(false);
    await page.getByTestId('connection-status').click();
    await page.getByTestId('connect-other-way').click({timeout: 20000});
    await page.getByTestId('connect-transport-wifi').click();
    await page.getByTestId('wifi-board-makerblocks-1a2b').check();
    await expect(page.getByTestId('wifi-off')).toContainText('makerblocks-1a2b');
    await page.locator('.ReactModal__Content').getByRole('button', {name: 'Close'})
        .click();

    await sayName(true);
    await page.getByTestId('connection-status').click();
    await expect(outcome).toHaveAttribute('data-outcome', 'transport');
});
