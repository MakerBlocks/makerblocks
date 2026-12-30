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
 * OpenBlock / MakerBlocks: the connection panel (docs/design-connect-flow.md decisions 35-46): the menu bar's one button
 * opens it; a card chooses a board without connecting, the others connect by Bluetooth, Wi-Fi or USB. The card reaches
 * the port chooser as the transport and is marked next time. Without a board the one that answers is selected; one that
 * cannot say what it is can be reflashed. A board reached straight over Bluetooth cannot be updated: the dialog says the
 * cable is needed.
 *
 * Headless Chromium on Linux may lack `navigator.bluetooth`: the init script adds a stand-in, so the browser has
 * both routes. The fake port plays a board's own Bluetooth serial service (`getBridgeInfo()` in NUS mode).
 */

const AMOLED = {deviceId: 'spotpears3amoled', boardId: 'spotpear-s3-amoled-143', name: 'SpotPear S3-1.43 AMOLED'};
const C3 = {deviceId: 'makerblocks', boardId: 'spotpear-c3-minitv-144'};
const BLUETOOTH_NAME = 'MakerBlocks-AMOLED-1C07';

/**
 * Open the editor with both routes, arm a fake AMOLED (an older API: the update is recommended) and pick a board.
 * @param {import('@playwright/test').Page} page - the editor page
 * @param {object} options - `deviceId` (the card; none: no board is chosen), `bluetooth` (the port is a board's own Bluetooth service),
 * `storage` (local storage entries to set before the editor loads)
 * @returns {Promise<Array<string>>} page errors collected so far
 */
const openWith = async (page, {deviceId, bluetooth = false, storage = {}}) => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    await page.addInitScript(entries => {
        if (!('bluetooth' in navigator)) {
            Object.defineProperty(Navigator.prototype, 'bluetooth', {configurable: true, get: () => ({})});
        }
        // the editor's own page only (a sandboxed frame has no local storage)
        if (window.top !== window) return;
        for (const [key, value] of Object.entries(entries)) window.localStorage.setItem(key, value);
    }, storage);
    await page.goto('index.html');
    await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
    await page.waitForFunction(() => window.__makerblocksTestHooks && window.__makerblocksTestHooks.useFakeSerialPort);
    await page.evaluate(({boardId, bluetoothName, overBluetooth}) => {
        const hooks = window.__makerblocksTestHooks;
        const manifest = hooks.vm.runtime.boards.list().find(board => board.id === boardId).manifest;
        const api = JSON.parse(JSON.stringify(hooks.bundledBoardApi(boardId)));
        api.apiVersion = '1.0.0';
        hooks.useFakeSerialPort({
            boardInfo: {
                board: boardId,
                machine: `${manifest.name} (version ${manifest.firmware.version})`,
                version: manifest.firmware.version,
                micropython: '1.24.1',
                api: '1.0.0',
                features: manifest.features
            },
            boardApi: api,
            bridgeInfo: overBluetooth ? {mode: 'nus', deviceName: bluetoothName, maxPayload: 180, info: null} : null
        });
    }, {boardId: AMOLED.boardId, bluetoothName: BLUETOOTH_NAME, overBluetooth: bluetooth});
    if (!deviceId) return pageErrors;
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator(`button#${deviceId}`).first()
        .click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
    return pageErrors;
};

const outcome = page => page.getByTestId('connect-outcome');
const portRequests = page => page.evaluate(() => window.__makerblocksTestHooks.portRequests);

const button = page => page.getByTestId('connection-status');
const card = (page, kind) => page.getByTestId(`connect-transport-${kind}`);
const title = page => page.locator('.ReactModal__Content [class*="header-item-title"]').first();
const selectedDevice = page => page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.getDevice().deviceId);
/** The port chooser answers in turn: an error message (`null`: the list is closed), or the fake board (`'port'`). */
const chooserAnswers = (page, answers) => page.evaluate(list => {
    const hooks = window.__makerblocksTestHooks;
    const port = hooks.fakePort;
    hooks.vm.runtime.getScratchLinkSocket('WSERIALPORT').constructor.setPortProviderForTests(request => {
        hooks.portRequests.push(request || {});
        const answer = list.length > 1 ? list.shift() : list[0];
        if (answer === 'port') return Promise.resolve(port);
        return new Promise((resolve, reject) => setTimeout(() => reject(answer ?
            new Error(answer) : new DOMException('No port selected by the user.', 'NotFoundError')), 1000));
    });
}, answers);
const shot = async (page, name) => {
    if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/${name}.png`});
};

test.describe('The connection panel (decisions 35-46)', () => {
    test('Bluetooth and back: the card is marked, the button shows the way, no update without the cable', async ({page}) => {
        const pageErrors = await openWith(page, {deviceId: AMOLED.deviceId, bluetooth: true});
        await expect(button(page)).toHaveText(AMOLED.name);
        await expect(button(page)).toHaveAttribute('data-state', 'offline');
        await button(page).click();
        await expect(title(page)).toHaveText(`${AMOLED.name}: Offline`);
        await expect(page.getByText('Last used')).toHaveCount(0);
        await expect(page.getByTestId('connect-disconnect')).toBeDisabled();
        await shot(page, 'panel-offline');
        await card(page, 'bluetooth').click();

        // the chooser was asked for Bluetooth; the board answers with an older API
        await expect(outcome(page)).toHaveAttribute('data-outcome', 'version', {timeout: 20000});
        expect(await portRequests(page)).toEqual([{transport: 'ble'}]);
        await expect(outcome(page)).toHaveText('Update recommended');
        await expect(page.getByTestId('connect-needs-cable')).toContainText('needs the USB cable');
        await expect(page.getByTestId('connect-flash')).toBeDisabled();
        await expect(page.getByTestId('connect-ok')).toHaveAttribute('data-primary', 'true');
        const connection = await page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.capabilities.compatibility
            .connection);
        expect(connection).toEqual({transport: 'ble',
            bluetooth: {via: 'direct', name: BLUETOOTH_NAME},
            wifi: null});

        await page.getByTestId('connect-ok').click();
        await expect(button(page)).toHaveAttribute('data-connected', 'true', {timeout: 20000});
        await expect(button(page)).toHaveAttribute('data-state', 'bluetooth');
        await shot(page, 'button-bluetooth');
        await button(page).click();
        await expect(title(page)).toHaveText(`${AMOLED.name}: Connected by Bluetooth`);
        await expect(card(page, 'bluetooth')).toHaveAttribute('data-chip', 'connected');
        await shot(page, 'panel-connected');

        // Disconnect: the board stays chosen and the panel stays open
        await page.getByTestId('connect-disconnect').click();
        await expect(title(page)).toHaveText(`${AMOLED.name}: Offline`);
        await expect(card(page, 'bluetooth')).toHaveAttribute('data-chip', 'last');
        await expect(page.getByTestId('connect-disconnect')).toBeDisabled();
        await page.getByTestId('connect-cancel').click();
        await expect(page.locator('.ReactModal__Content')).toHaveCount(0);
        await expect(button(page)).toHaveAttribute('data-state', 'offline');
        await expect(button(page)).toHaveText(AMOLED.name);
        expect(pageErrors).toEqual([]);
    });

    test('a closed list is no failure; a busy port is; the cable then works', async ({page}) => {
        const pageErrors = await openWith(page, {deviceId: AMOLED.deviceId});
        await chooserAnswers(page, [null, 'Failed to execute \'open\' on \'SerialPort\': Failed to open serial port.', 'port']);
        await button(page).click();
        await card(page, 'bluetooth').click();
        await expect(title(page)).toHaveText(`${AMOLED.name}: Connecting by Bluetooth…`);
        await expect(button(page)).toHaveAttribute('data-state', 'connecting');
        await expect(page.getByText('Pick the board in the browser\'s list')).toBeVisible();
        await expect(page.getByTestId('bluetooth-tips')).toContainText('Board not in the list?');
        await expect(page.getByTestId('connect-panel')).toBeVisible({timeout: 10000});
        await expect(page.getByTestId('connect-failure')).toHaveCount(0);
        await expect(title(page)).toHaveText(`${AMOLED.name}: Offline`);

        await card(page, 'cable').click();
        await expect(page.getByTestId('connect-failure')).toHaveAttribute('data-cause', 'busy', {timeout: 10000});
        await expect(card(page, 'cable')).toHaveAttribute('data-chip', 'failed');
        await expect(title(page)).toHaveText(`${AMOLED.name}: USB failed`);
        await expect(page.getByTestId('connect-reflash')).toHaveCount(0); // another program has it: no reflash
        await shot(page, 'panel-failed');

        await card(page, 'cable').click();
        await expect(outcome(page)).toHaveAttribute('data-outcome', 'version', {timeout: 20000});
        expect(await portRequests(page)).toEqual([{transport: 'ble'}, {transport: 'serial'}, {transport: 'serial'}]);
        // over the cable the update is offered as usual
        await expect(page.getByTestId('connect-needs-cable')).toHaveCount(0);
        await expect(page.getByTestId('connect-flash')).toBeEnabled();
        expect(pageErrors).toEqual([]);
    });

    test('Bluetooth is grey for a board without it, until the person uses a bridge', async ({page}) => {
        const pageErrors = await openWith(page, {deviceId: C3.deviceId});
        await button(page).click();
        await expect(card(page, 'bluetooth')).toBeDisabled();
        await expect(card(page, 'bluetooth')).toContainText('needs a Bluetooth bridge');
        // the fake board is an AMOLED: another board than the one chosen
        await card(page, 'cable').click();
        await expect(outcome(page)).toHaveAttribute('data-outcome', 'switchBoard', {timeout: 20000});
        await page.keyboard.press('Escape');
        await expect(page.locator('.ReactModal__Content')).toHaveCount(0);

        // Settings > Board settings > Bluetooth bridge > I use a Bluetooth bridge
        await page.getByText('Settings', {exact: true}).click();
        await page.getByTestId('board-menu').click();
        await page.getByText('Bluetooth bridge', {exact: true}).click();
        await page.getByText('I use a Bluetooth bridge').click();
        expect(await page.evaluate(() => window.localStorage.getItem('makerblocks.connect.bleBridge'))).toBe('true');
        await page.keyboard.press('Escape');

        await button(page).click();
        await expect(card(page, 'bluetooth')).toBeEnabled();
        await expect(card(page, 'bluetooth')).toContainText('Through a bridge');
        expect(pageErrors).toEqual([]);
    });
});

test.describe('No board selected (decisions 42-44)', () => {
    for (const [way, bluetooth] of [['cable', false], ['bluetooth', true]]) {
        test(`by ${way}: the board that answers is selected and goes on on the same port`, async ({page}) => {
            const pageErrors = await openWith(page, {bluetooth});
            await expect(button(page)).toHaveAttribute('data-state', 'none');
            await button(page).click();
            await expect(title(page)).toHaveText('No Selected Board');
            await shot(page, 'panel-no-board');
            await card(page, way).click();
            await expect(outcome(page)).toHaveAttribute('data-outcome', 'version', {timeout: 20000});
            expect(await selectedDevice(page)).toBe(AMOLED.deviceId);
            await page.getByTestId('connect-ok').click();
            await expect(button(page)).toHaveAttribute('data-state', way, {timeout: 20000});
            await expect(button(page)).toHaveText(AMOLED.name);
            await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
            expect(pageErrors).toEqual([]);
        });
    }

    test('other software: Reflash board asks which one it is, then installs on the same port', async ({page}) => {
        const pageErrors = await openWith(page, {});
        await page.evaluate(() => {
            const hooks = window.__makerblocksTestHooks;
            hooks.useFakeSerialPort({}); // MicroPython without makerblocks_board
            hooks.installs = [];
            hooks.vm.uploadFirmwareToPeripheral = deviceId => {
                hooks.installs.push(deviceId);
                setTimeout(() => hooks.vm.emit('PERIPHERAL_UPLOAD_STDOUT', {message: 'Writing app: 42%\n'}), 50);
            };
        });
        await button(page).click();
        await card(page, 'cable').click();
        const failure = page.getByTestId('connect-failure');
        await expect(failure).toHaveAttribute('data-cause', 'noFirmware', {timeout: 20000});
        await expect(failure).toContainText('cannot say which board it is');
        await shot(page, 'panel-no-firmware');
        await page.getByTestId('connect-reflash').click();
        await expect(page.getByTestId(`hardware-${AMOLED.deviceId}`)).toBeVisible();
        await expect(page.getByTestId(`hardware-${C3.deviceId}`)).toBeVisible();
        await expect(page.getByTestId('hardware-spotpears3aidog')).toBeVisible();
        // examples are not offered
        await expect(page.locator('[data-testid^="hardware-"]').filter({hasText: /Example/i})).toHaveCount(0);
        // a board nobody has tried yet is offered with a warning, the others without
        await page.getByTestId('hardware-wavesharetouchlcd169').click();
        await expect(page.getByTestId('hardware-untested')).toBeVisible();
        await page.getByTestId('hardware-back').click();
        await shot(page, 'reflash-choose');
        // one step back and again
        await page.getByTestId('hardware-back').click();
        await expect(failure).toBeVisible();
        await page.getByTestId('connect-reflash').click();
        await page.getByTestId(`hardware-${C3.deviceId}`).click();
        await expect(page.getByTestId('hardware-chosen')).toContainText('SpotPear C3-1.44');
        await expect(page.getByTestId('hardware-untested')).toHaveCount(0);
        await shot(page, 'reflash-confirm');
        expect(await selectedDevice(page)).toBeNull(); // nothing happens before the answer
        await page.getByTestId('hardware-confirm').click();
        await expect(outcome(page)).toHaveAttribute('data-outcome', 'flashing', {timeout: 20000});
        expect(await selectedDevice(page)).toBe(C3.deviceId);
        await expect.poll(() => page.evaluate(() => window.__makerblocksTestHooks.installs)).toEqual([C3.deviceId]);
        await expect(title(page)).toHaveText('SpotPear C3-1.44: Installing…');
        expect(pageErrors).toEqual([]);
    });
});
