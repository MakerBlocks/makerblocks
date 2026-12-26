// @ts-check
const {test, expect} = require('@playwright/test');

/**
 * MakerBlocks: programming a board without its cable. The Board settings keep the network on this computer, never in
 * the project, and write what the board keeps to the connected board at once; blocks that take the link away say so; the connection dialog asks for the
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
    await page.getByTestId('board-menu').click();
    await page.getByTestId('board-settings-item').click();
    // no board is connected: only the network can be filled in
    await expect(page.getByTestId('board-setting-ota-wifi').getByLabel(/^On/)).toBeDisabled();
    await page.getByTestId('board-setting-text-ota-ssid').fill(name);
    await page.getByTestId('board-setting-text-ota-password').fill(password);
    await expect(page.getByTestId('board-setting-text-ota-password')).toHaveAttribute('type', 'password');
    await page.getByTestId('board-settings-save').click();
    await page.getByTestId('board-settings-close').click();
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

const shot = async (page, name) => {
    if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/${name}.png`});
};

test('connecting by Wi-Fi: the code is asked for afterwards; a wrong one and no board at all are told apart', async ({page}) => {
    const pageErrors = await openWith(page, BOX);
    await page.getByTestId('connection-status').click();
    await expect(page.getByTestId('connect-outcome')).toHaveAttribute('data-outcome', 'transport');
    await page.getByTestId('connect-transport-wifi').click();
    // nothing is known yet: the list has its last entry only
    await expect(page.getByTestId('wifi-board')).toHaveText('Provide my own name…');
    await expect(page.getByTestId('wifi-code')).toHaveCount(0);
    await page.getByTestId('wifi-address').fill('192.168.1.57');
    await page.getByTestId('connect-transport-go').click();
    const problem = page.getByTestId('wifi-code-problem');
    await expect(problem).toContainText('192.168.1.57 needs its access code', {timeout: 20000});
    await expect(page.getByTestId('connect-transport-go')).toBeDisabled();
    await shot(page, '03-code-needed');
    await page.getByTestId('wifi-code').fill('AAAAAA');
    await page.getByTestId('wifi-code').press('Enter');
    await expect(problem).toContainText('Wrong code', {timeout: 20000});
    await expect(page.getByTestId('wifi-code')).toHaveValue('');
    await shot(page, '04-code-wrong');
    await page.getByTestId('wifi-address').fill('192.168.1.99');
    await expect(page.getByTestId('wifi-code')).toHaveCount(0);
    await page.getByTestId('connect-transport-go').click();
    await expect(page.getByTestId('wifi-problem')).toContainText('did not answer', {timeout: 20000});
    expect(pageErrors).toEqual([]);
});

test('the boards on the network are a list; the recovery mode is folded away', async ({page}) => {
    const pageErrors = await openWith(page, BOX);
    await page.evaluate(() => localStorage.setItem('makerblocks.wifiBoards', JSON.stringify([
        {name: 'makerblocks-3f07', code: 'CCCCCC', wifi: false}, {name: 'makerblocks-1a2b', code: 'K7MR4X', wifi: true}
    ])));
    await page.getByTestId('connection-status').click();
    await page.getByTestId('connect-transport-wifi').click();
    const list = page.getByTestId('wifi-board');
    await expect(list).toHaveValue('makerblocks-1a2b');
    await expect(list.locator('option')).toHaveCount(3);
    await expect(list.locator('option').last()).toHaveText('Provide my own name…');
    await expect(page.getByTestId('wifi-address')).toHaveCount(0);
    await shot(page, '01-board-list');
    await list.selectOption('');
    await page.getByTestId('wifi-address').fill('makerblocks-9f9f');
    await expect(page.getByTestId('connect-transport-go')).toBeEnabled();
    await shot(page, '02-own-name');
    await list.selectOption('makerblocks-1a2b');
    await expect(page.getByTestId('recovery-mode-text')).toHaveCount(0);
    await page.getByTestId('recovery-mode').click();
    await expect(page.getByTestId('recovery-mode-text')).toContainText('192.168.4.1');
    await page.getByTestId('recovery-mode-text').scrollIntoViewIfNeeded();
    await shot(page, '05-recovery-mode');
    expect(pageErrors).toEqual([]);
});

/**
 * A board that is connected, as the VM hears of it, with what `makerblocks_net.info()` says. Its settings are written
 * by hand: `window.__save()` lets the board answer, `window.__stored` is what it got.
 */
const connectBoard = page => page.evaluate(() => {
    const {vm} = window.__makerblocksTestHooks;
    const box = vm.runtime.peripheralExtensions.spotpears3box;
    let link = {
        deviceId: 'spotpears3box',
        name: 'makerblocks-1a2b',
        ssid: '',
        address: '',
        wifi: false,
        bluetooth: true,
        code: '57646548',
        codeAsked: true,
        bluetoothName: 'MakerBlocks-BOX128-1A2B',
        hotspot: ['MakerBlocks-1A2B', '57646548']
    };
    const say = change => {
        link = Object.assign({}, link, change);
        vm.runtime.emit('BOARD_LINK', link);
    };
    window.__stored = [];
    box.storeSettings = settings => new Promise(resolve => {
        window.__save = () => {
            window.__stored.push(settings.map(({id, value}) => `${id}=${value}`).join(' '));
            settings.forEach(({id, value}) => {
                if (id === 'ota-wifi') say({wifi: value === 'on'});
                if (id === 'ota-ssid') say({ssid: value});
                if (id === 'ota-bluetooth') say({bluetooth: value === 'on'});
                if (id === 'ota-code' && value === 'new') {
                    say({code: 'K7MR4X', hotspot: ['MakerBlocks-1A2B', 'MAKEK7MR4X']});
                }
                if (id === 'ota-code' && value === 'off') say({code: '', codeAsked: false, hotspot: ['MakerBlocks-1A2B', '']});
            });
            resolve({stored: true});
        };
    });
    // what the board sees changes from look to look: window.__networks
    window.__networks = [['Home Net', -48, true], ['DuckPond', -61, true], ['Cafe', -72, false], ['Far away', -86, true]];
    window.__looks = 0;
    box.scanWifi = () => new Promise(resolve => setTimeout(() => {
        window.__looks++;
        resolve({result: 'found', networks: window.__networks.map(([ssid, rssi, secured]) => ({ssid, rssi, secured}))});
    }, window.__lookMs || 50));
    window.__resumed = 0;
    box.resumeProgram = () => Promise.resolve(window.__resumed++);
    box.testWifi = ({ssid, password}) => new Promise(resolve => {
        window.__answer = () => {
            if (password !== 'right') return resolve({result: 'password'});
            say({ssid, address: '192.168.1.57', wifi: true});
            resolve({result: 'joined', address: '192.168.1.57'});
        };
    });
    vm.runtime.capabilities.compatibility = {boardId: 'spotpear-s3-lcd-128-box', modules: {makerblocks_net: true}};
    say({});
});

test('the Board settings show what the board has and write a change to it at once', async ({page}) => {
    const pageErrors = await openWith(page, BOX);
    await page.getByText('Settings', {exact: true}).click();
    await page.getByTestId('board-menu').click();
    await page.getByTestId('board-settings-item').click();
    const code = page.getByTestId('board-setting-ota-code');
    await expect(code.getByLabel(/^Ask for a code/)).not.toBeChecked();
    await expect(code).toContainText('to see and change this');
    await code.scrollIntoViewIfNeeded();
    await shot(page, '20-settings-no-board');

    await connectBoard(page);
    await expect(code.getByRole('radio')).toHaveCount(2);
    await expect(code.getByLabel(/^Ask for a code/)).toBeChecked();
    await expect(page.getByTestId('board-settings-close')).toBeInViewport();
    await shot(page, '21-settings-as-on-the-board');

    // a new, short code for the eight digits of an earlier firmware
    await code.getByTestId('board-setting-button').click();
    await expect(page.getByTestId('board-settings-save')).toHaveText('Save to board');
    await expect(page.getByTestId('board-settings-save')).toBeInViewport();
    await shot(page, '22-settings-new-code');
    await page.getByTestId('board-settings-save').click();
    await expect(page.getByTestId('board-settings-note')).toContainText('Saving on the');
    await page.evaluate(() => window.__save());
    await expect(page.getByTestId('board-settings-note')).toContainText('Saved on the');
    await expect(page.getByTestId('board-link-code')).toHaveText('K7MR4X');
    await expect(page.getByTestId('board-settings-close')).toBeVisible();
    await page.getByTestId('board-settings-reach').scrollIntoViewIfNeeded();
    await shot(page, '23-settings-saved');

    // Wi-Fi goes to the board with its network, and nothing else does
    await page.getByTestId('board-setting-ota-wifi').getByLabel(/^On/)
        .check();
    await expect(page.getByTestId('board-settings-save')).toBeDisabled();
    await shot(page, '24-settings-no-network-name');
    await page.getByTestId('network-picker').click();
    await page.getByTestId('network').filter({hasText: 'Home Net'})
        .click();
    await page.getByTestId('board-setting-text-ota-password').fill('my secret');
    await page.getByTestId('board-settings-save').click();
    await page.evaluate(() => window.__save());
    await expect(page.getByTestId('board-link-wifi')).toHaveText('Home Netmakerblocks-1a2b.local');
    expect(await page.evaluate(() => window.__stored))
        .toEqual(['ota-code=new', 'ota-wifi=on ota-ssid=Home Net ota-password=my secret']);

    // cancelled: the board keeps what it has
    await code.getByLabel(/^No code/).check();
    await page.getByTestId('board-settings-cancel').click();
    await expect(page.getByTestId('board-settings')).toHaveCount(0);
    await page.getByText('Settings', {exact: true}).click();
    await page.getByTestId('board-menu').click();
    await page.getByTestId('board-settings-item').click();
    await expect(code.getByLabel(/^Ask for a code/)).toBeChecked();
    // connected over Wi-Fi, switching that off is warned about
    await page.evaluate(() => {
        window.__makerblocksTestHooks.vm.runtime.capabilities.compatibility.connection = {transport: 'wifi', wifi: {}};
    });
    await page.getByTestId('board-setting-ota-wifi').getByLabel(/^Off/)
        .check();
    await expect(page.getByTestId('board-settings-note')).toContainText('the connection ends');
    await shot(page, '25-settings-cuts-the-connection');
    expect(pageErrors).toEqual([]);
});

test('the Wi-Fi network is chosen from those the board sees, kept up to date while the list is open', async ({page}) => {
    test.setTimeout(60000);
    const pageErrors = await openWith(page, BOX);
    await setNetwork(page, 'duckpond', 'my secret');
    await connectBoard(page);
    await page.getByText('Settings', {exact: true}).click();
    await page.getByTestId('board-menu').click();
    await page.getByTestId('board-settings-item').click();
    await page.getByTestId('board-setting-ota-wifi').getByLabel(/^On/)
        .check();
    const field = page.getByTestId('network-picker');
    await expect(field).toHaveText('duckpond');
    await field.scrollIntoViewIfNeeded();
    await shot(page, '30-network-closed');
    await page.evaluate(() => {
        window.__lookMs = 1500;
    });
    await field.click();
    await expect(page.getByTestId('network-status')).toHaveText('Looking for networks…');
    await shot(page, '31-network-looking');
    const rows = page.getByTestId('network');
    await expect(rows).toHaveText(['duckpondNot found', 'Home Net', 'DuckPond', 'Cafe', 'Far away']);
    await expect(rows.first().getByTestId('wifi-symbol')).toHaveAttribute('data-gone', 'true');
    await expect(page.getByTestId('network-list')).toBeInViewport({ratio: 1});
    await shot(page, '32-network-not-found');
    await rows.nth(2).click();
    await expect(field).toHaveText('DuckPond');
    await field.click();
    await expect(rows).toHaveText(['DuckPond', 'Home Net', 'Cafe', 'Far away']);
    await shot(page, '33-network-list');
    // a new network comes last, by itself
    await page.evaluate(() => window.__networks.unshift(['New here', -40, true]));
    await expect(rows).toHaveText(['DuckPond', 'Home Net', 'Cafe', 'Far away', 'New here'], {timeout: 9000});
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('network-list')).toHaveCount(0);
    const looks = await page.evaluate(() => window.__looks);
    await field.click();
    await page.getByTestId('network-type').click();
    await page.getByTestId('board-setting-text-ota-ssid').fill('Hidden one');
    await shot(page, '34-network-typed');
    await page.getByTestId('board-settings-cancel').click();
    expect(await page.evaluate(() => window.__resumed)).toBe(1);
    expect(looks).toBeLessThan(5);
    expect(pageErrors).toEqual([]);
});

test('the Board settings test Wi-Fi and Bluetooth at once, without an upload', async ({page}) => {
    const pageErrors = await openWith(page, BOX);
    await page.route('**/info', route => route.fulfill({
        headers: {'access-control-allow-origin': '*'}, json: {makerblocks: 1, name: 'makerblocks-1a2b', board: 'box'}
    }));
    await page.getByText('Settings', {exact: true}).click();
    await page.getByTestId('board-menu').click();
    await page.getByTestId('board-settings-item').click();
    const wifi = page.getByTestId('wifi-test');
    await page.getByTestId('board-setting-text-ota-ssid').fill('Home Net');
    await expect(wifi).toBeDisabled(); // no board yet
    await connectBoard(page);
    await page.getByTestId('board-setting-ota-wifi').getByLabel(/^On/)
        .check();
    await page.getByTestId('board-setting-text-ota-password').fill('wrong');
    await page.evaluate(() => {
        // the browser's list: closed without a choice
        const requestDevice = () => Promise.reject(new DOMException('User cancelled', 'NotFoundError'));
        Object.defineProperty(navigator, 'bluetooth', {configurable: true, value: {requestDevice}});
    });
    const result = page.getByTestId('wifi-test-result');
    await wifi.click();
    await expect(result).toContainText('The board joins Home Net');
    await wifi.scrollIntoViewIfNeeded();
    await shot(page, '10-settings-wifi-testing');
    await page.evaluate(() => window.__answer());
    await expect(result).toHaveAttribute('data-outcome', 'password');
    await shot(page, '11-settings-wifi-wrong-password');
    await page.getByTestId('board-setting-text-ota-password').fill('right');
    await wifi.click();
    await page.evaluate(() => window.__answer());
    await expect(result).toHaveAttribute('data-outcome', 'works', {timeout: 15000});
    await shot(page, '12-settings-wifi-works');
    // it is on the board: nothing waits to be saved
    await expect(page.getByTestId('board-settings-close')).toBeVisible();
    await expect(page.getByTestId('board-link-wifi')).toHaveText('Home Netmakerblocks-1a2b.local192.168.1.57');
    await expect(page.getByTestId('board-link-later')).toHaveCount(0);
    await page.getByTestId('bluetooth-test').click();
    await expect(page.getByTestId('bluetooth-test-result')).toHaveAttribute('data-outcome', 'cancelled');
    await page.getByTestId('bluetooth-test-result').scrollIntoViewIfNeeded();
    await shot(page, '13-settings-bluetooth');
    expect(pageErrors).toEqual([]);
});

test('the Board settings say where the board will be found: SSID, name, and no code when that is chosen', async ({page}) => {
    await openWith(page, BOX);
    await page.getByText('Settings', {exact: true}).click();
    await page.getByTestId('board-menu').click();
    await page.getByTestId('board-settings-item').click();
    await expect(page.getByTestId('board-setting-ota-ssid')).toContainText('Wi-Fi SSID');
    await expect(page.getByTestId('board-setting-ota-password')).toContainText('Wi-Fi Password');
    await page.getByTestId('board-setting-text-ota-ssid').fill('Home Net');
    await expect(page.getByTestId('board-link-wifi')).toHaveText('Home Netmakerblocks-xxxx.local');
    // a board that is connected says its own names
    await connectBoard(page);
    await expect(page.getByTestId('board-link-wifi')).toHaveCount(0);
    await page.getByTestId('board-setting-ota-wifi').getByLabel(/^On/)
        .check();
    await expect(page.getByTestId('board-link-wifi')).toHaveText('Home Netmakerblocks-1a2b.local');
    await expect(page.getByTestId('board-link-bluetooth')).toHaveText('MakerBlocks-BOX128-1A2B');
    await expect(page.getByTestId('board-link-code')).toHaveText('57646548');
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
    await expect(page.getByTestId('bluetooth-code-problem')).toContainText('MakerBlocks-BOX128-1A2B needs its access code.');
    if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/bluetooth-code.png`});
    await page.getByTestId('bluetooth-code').fill('AAAAAA');
    await page.getByTestId('connect-transport-go').click();
    await expect(page.getByTestId('bluetooth-code-problem')).toContainText('Wrong code');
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
    await expect(page.getByTestId('wifi-board')).toHaveValue('makerblocks-1a2b');
    await expect(page.getByTestId('wifi-off')).toContainText('makerblocks-1a2b');
    await page.locator('.ReactModal__Content').getByRole('button', {name: 'Close'})
        .click();

    await sayName(true);
    await page.getByTestId('connection-status').click();
    await expect(outcome).toHaveAttribute('data-outcome', 'transport');
});
