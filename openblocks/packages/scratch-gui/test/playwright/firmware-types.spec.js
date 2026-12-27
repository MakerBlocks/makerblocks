// @ts-check
const {test, expect} = require('@playwright/test');

/**
 * MakerBlocks: a board with two firmware types (the ESP32-C3 SuperMini). The connected board says which it runs; blocks
 * that need what that type lacks are refused, and "Change firmware version" says what each type can do.
 */

const BOARD = 'makergo-esp32c3-supermini';

/**
 * Open the editor, arm a fake SuperMini that runs a firmware type, and select the board.
 * @param {import('@playwright/test').Page} page - the editor page
 * @param {string} type - the type the board reports
 * @returns {Promise<{pageErrors: Array<string>, deviceId: string}>} the page's errors so far, and the device
 */
const openWith = async (page, type) => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    page.on('dialog', dialog => dialog.accept());
    await page.goto('index.html');
    await page.waitForFunction(() => window.__makerblocksTestHooks && window.__makerblocksTestHooks.useFakeSerialPort);
    const deviceId = await page.evaluate(([boardId, firmwareType]) => {
        const hooks = window.__makerblocksTestHooks;
        const {deviceId: id, manifest} = hooks.vm.runtime.boards.list().find(board => board.id === boardId);
        const api = hooks.bundledBoardApi(boardId);
        const {version} = manifest.firmware;
        const wireless = firmwareType === 'wireless';
        hooks.useFakeSerialPort({
            boardInfo: {
                board: boardId,
                type: firmwareType,
                machine: `MakerGO ESP32-C3 SuperMini${wireless ? ' Wireless' : ''} (version ${version})`,
                version,
                micropython: '1.30.0',
                api: api.apiVersion,
                features: manifest.features.filter(feature => !['lvgl', 'ota'].includes(feature))
                    .concat(wireless ? 'ota' : 'lvgl')
            },
            boardApi: api
        });
        return id;
    }, [BOARD, type]);
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator(`button#${deviceId}`).first()
        .click();
    await expect(page.getByTestId('code-panel-button')).toBeVisible({timeout: 15000});
    return {pageErrors, deviceId};
};

/** Open Settings > Board settings; the firmware line says the type. */
const openBoardMenu = async page => {
    await page.getByText('Settings', {exact: true}).click();
    await page.getByTestId('board-menu').click();
    return page.getByTestId('firmware-item');
};
const closeMenus = async page => {
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('firmware-item')).toBeHidden();
};

const connect = async page => {
    await page.getByTestId('connection-status').click();
    await page.getByTestId('connect-transport-cable').click();
    const useAsItIs = page.getByTestId('connect-ok');
    await expect.poll(async () => {
        if (await useAsItIs.isVisible()) await useAsItIs.click();
        return page.getByTestId('connection-status').getAttribute('data-connected');
    }, {timeout: 20000}).toBe('true');
};

const addScreenPack = page => page.evaluate(boardId => {
    window.__makerblocksTestHooks.vm.addBlockPack({
        packVersion: 1,
        id: 'screen',
        name: 'Screen',
        version: '1.0.0',
        boards: [boardId],
        blocks: 'blocks.json',
        driver: 'screen.py'
    }, {categories: [{
        id: 'screen',
        name: 'Screen',
        color1: '#5CB1D6',
        color2: '#47A8D1',
        color3: '#2E8EB8',
        blocks: [{opcode: 'show', blockType: 'command', text: 'show', python: {code: 'screen.show()\n'}}]
    }],
    hats: []}, {driver: 'import lvgl as lv\n\ndef show():\n    lv.init()\n'});
}, BOARD);

const place = (page, deviceId) => page.evaluate(id => {
    const {ScratchBlocks} = window.__makerblocksTestHooks;
    ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(
        `<xml xmlns="http://www.w3.org/1999/xhtml"><block type="event_when${id}begin" x="40" y="40"><next>` +
        `<block type="${id}_screen_show"></block></next></block></xml>`), ScratchBlocks.getMainWorkspace());
}, deviceId);

const stateOf = (page, opcode) => page.evaluate(name =>
    window.__makerblocksTestHooks.vm.runtime.capabilities.stateOf(name), opcode);

test('the board says its type at connect; an extension it cannot run is refused', async ({page}) => {
    const {pageErrors, deviceId} = await openWith(page, 'wireless');
    await expect(await openBoardMenu(page)).toHaveText('Firmware: Standard…');
    await closeMenus(page);
    await addScreenPack(page);
    await place(page, deviceId);
    await expect.poll(() => stateOf(page, `${deviceId}_screen_show`)).toBe('ok');

    await connect(page);
    await expect.poll(() => stateOf(page, `${deviceId}_screen_show`)).toBe('missing');
    const block = await page.evaluate(() => (window.__makerblocksTestHooks.vm.runtime.capabilities.uploadBlock ?
        window.__makerblocksTestHooks.vm.runtime.capabilities.uploadBlock() : null));
    expect(block.blocked).toBe(true);
    expect(JSON.stringify(block)).toContain('_screen_show');

    const item = await openBoardMenu(page);
    await expect(item).toContainText('Firmware: Wireless updates…');
    await item.click();
    await expect(page.getByTestId('change-firmware')).toContainText('On your board');
    await expect(page.getByTestId('change-firmware-wireless')).toBeChecked();
    await expect(page.getByTestId('change-firmware-install')).toHaveCount(0);
    await expect(page.getByTestId('firmware-reinstall')).toBeVisible();
    await page.getByTestId('change-firmware-standard').check();
    await expect(page.locator('[data-note="erases"]')).toBeVisible();
    await expect(page.getByTestId('change-firmware-install')).toBeEnabled();
    expect(pageErrors).toEqual([]);
});

test('on the Standard firmware the same extension is fine', async ({page}) => {
    const {pageErrors, deviceId} = await openWith(page, 'standard');
    await addScreenPack(page);
    await place(page, deviceId);
    await connect(page);
    await expect(await openBoardMenu(page)).toContainText('Firmware: Standard…');
    await expect.poll(() => stateOf(page, `${deviceId}_screen_show`)).toBe('ok');
    // the board's information and its general settings offer the change too
    await page.getByTestId('board-info-item').click();
    await page.getByTestId('board-info-firmware').click();
    await expect(page.getByTestId('change-firmware')).toBeVisible();
    await page.keyboard.press('Escape');
    await openBoardMenu(page);
    await page.getByTestId('board-settings-item').click();
    await page.getByTestId('change-firmware-button').click();
    await expect(page.getByTestId('change-firmware')).toBeVisible();
    expect(pageErrors).toEqual([]);
});
