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
 * OpenBlock / MakerBlocks: the Board settings dialog (the micro:bit's Bluetooth security) over device-link's fake
 * micro:bit V2. A board whose firmware has the `makerblocks_ble` module gets the setting at every upload, before the
 * restart; one without it still takes the program, and the upload says the setting was not stored.
 */

const V2 = {
    flat: true,
    machine: 'micro:bit with nRF52833',
    release: '2.1.2',
    version: 'micro:bit v2.1.2+0697c6d on 2023-10-30; MicroPython v1.18 on 2023-10-30',
    files: {'/main.py': 'print("old")\n'}
};
const V2_WITH_BLE = Object.assign({}, V2, {modules: ['makerblocks_ble']});

/**
 * Open the editor, arm the fake port and select the micro:bit (offline).
 * @param {import('@playwright/test').Page} page - the editor page
 * @param {object} board - FakeBoard options
 * @returns {Promise<Array<string>>} page errors collected so far
 */
const openWithMicrobit = async (page, board) => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    await page.goto('index.html');
    await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
    await page.waitForFunction(() => window.__makerblocksTestHooks && window.__makerblocksTestHooks.useFakeSerialPort);
    await page.evaluate(options => window.__makerblocksTestHooks.useFakeSerialPort(options), board);
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator('button#bbcmicrobit').first()
        .click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
    return pageErrors;
};

const connect = async page => {
    await page.getByTestId('connection-status').click();
    await page.getByTestId('connect-transport-cable').click();
    await expect(page.getByTestId('connection-status')).toHaveAttribute('data-connected', 'true', {timeout: 20000});
};

const openSettings = async page => {
    await page.getByText('Settings', {exact: true}).click();
    await page.getByTestId('board-menu').click();
    await page.getByTestId('board-settings-item').click();
    await expect(page.getByTestId('board-settings')).toBeVisible();
};

const saveSettings = async page => {
    await page.getByTestId('board-settings-save').click();
    await expect(page.getByTestId('board-setting-source')).toHaveText('Set by you');
    await page.getByTestId('board-settings-close').click();
};

const loadProgram = page => page.evaluate(() => {
    const {ScratchBlocks} = window.__makerblocksTestHooks;
    const ws = ScratchBlocks.getMainWorkspace();
    ws.clear();
    const xml = '<xml xmlns="http://www.w3.org/1999/xhtml"><block type="event_whenbbcmicrobitbegin" x="40" y="40">' +
        '<next><block type="bbcmicrobit_display_showIcon"><field name="ICON">Image.HEART</field></block></next>' +
        '</block></xml>';
    ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(xml), ws);
});

const upload = async page => {
    await loadProgram(page);
    await page.waitForFunction(() =>
        window.__makerblocksTestHooks.codeEditorView.state.doc.toString().includes('Image.HEART'));
    await expect(page.getByTestId('upload-button')).toBeEnabled();
    await page.getByTestId('upload-button').click();
    await expect.poll(() => page.evaluate(() => window.__makerblocksTestHooks.fakePort.board.mainRuns),
        {timeout: 20000}).toBe(1);
};

const bleCalls = page => page.evaluate(() => window.__makerblocksTestHooks.fakePort.board.calls
    .filter(call => call.module === 'makerblocks_ble'));

test.describe('Board settings', () => {
    test('Settings > Board settings offers it once a board is chosen', async ({page}) => {
        await page.goto('index.html');
        await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
        await page.getByText('Settings', {exact: true}).click();
        await expect(page.getByText('Color Mode')).toBeVisible();
        await page.getByTestId('board-menu').click();
        const item = page.getByTestId('board-settings-item');
        await expect(item).toHaveAttribute('aria-disabled', 'true');
        await expect(item).toContainText('Choose a board first');
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
        await expect(item).toBeHidden();

        await openWithMicrobit(page, V2);
        await openSettings(page);
        await expect(page.getByTestId('board-setting-source')).toHaveText('Default');
        await expect(page.getByLabel(/Just Works pairing/)).toBeChecked();
    });

    test('the chosen value is stored on the board at every upload, before the restart', async ({page}) => {
        const pageErrors = await openWithMicrobit(page, V2_WITH_BLE);
        await connect(page);
        await openSettings(page);
        await expect(page.getByTestId('board-setting-firmware')).toHaveCount(0);
        await page.getByLabel(/Passkey pairing/).check();
        await expect(page.getByTestId('board-setting-source')).toHaveText('Not saved yet');
        await saveSettings(page);

        await upload(page);
        expect(await bleCalls(page)).toEqual([{module: 'makerblocks_ble', name: 'set_security', args: [3]}]);
        await expect(page.getByTestId('upload-warnings')).toHaveCount(0);
        expect(pageErrors).toEqual([]);
    });

    test('an extension\'s value shows its source; Advanced shows the CODAL and MakeCode names', async ({page}) => {
        await openWithMicrobit(page, V2);
        await page.evaluate(() => {
            const {vm} = window.__makerblocksTestHooks;
            vm.addBlockPack({
                packVersion: 2,
                id: 'makecode-ble-uart',
                name: 'Bluetooth UART (imported from MakeCode)',
                boards: ['bbc-microbit'],
                blocks: 'blocks.json',
                targets: {'bbc-microbit': {settings: {'ble-security': 'open'}}}
            }, {categories: [{
                id: 'mcbleuart',
                name: 'Bluetooth UART',
                color1: '#0fBD8C',
                color2: '#0DA57A',
                color3: '#0B8E69',
                blocks: [{opcode: 'ping', blockType: 'command', text: 'ping', python: {code: 'pass\n'}}]
            }]}, {source: 'makecode'});
        });
        await openSettings(page);
        await expect(page.getByTestId('board-setting-source'))
            .toHaveText('Set by extension Bluetooth UART (imported from MakeCode)');
        await expect(page.getByLabel(/No pairing required/)).toBeChecked();
        await page.getByTestId('board-settings-advanced').check();
        await expect(page.getByTestId('board-setting-raw')).toContainText('MICROBIT_BLE_OPEN');
        await expect(page.getByTestId('board-setting-raw')).toContainText('microbit-dal.bluetooth.open');
        await page.getByTestId('board-setting-reset').click();
        await page.getByTestId('board-settings-save').click();
        await expect(page.getByTestId('board-setting-source')).toHaveText('Set by you');
        await expect(page.getByLabel(/Just Works pairing/)).toBeChecked();
    });

    test('a firmware without the module: the dialog says so, the upload succeeds with a warning', async ({page}) => {
        const pageErrors = await openWithMicrobit(page, V2);
        await connect(page);
        await openSettings(page);
        await expect(page.getByTestId('board-setting-firmware')).toContainText('needs newer');
        await page.getByLabel(/Passkey pairing/).check();
        await saveSettings(page);

        await upload(page);
        await expect(page.getByTestId('upload-warnings'))
            .toContainText('Bluetooth security was not set on the board: it needs a newer firmware');
        expect(await bleCalls(page)).toEqual([]);
        expect(pageErrors).toEqual([]);
    });
});
