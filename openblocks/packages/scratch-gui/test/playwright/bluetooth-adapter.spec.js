// @ts-check
const {test, expect} = require('@playwright/test');

/**
 * MakerBlocks: a board with an ESP32 as a Bluetooth adapter for another board (bluetooth-adapter/ in the repository). The
 * Firmware window makes it one; connecting to an adapter says what it is and offers the board's own firmware again.
 * The flasher needs a real chip: here the fake board becomes what would be written.
 */

const BOARD = 'esp32-wroom-32e';

/**
 * Open the editor over a fake ESP32 board.
 * @param {import('@playwright/test').Page} page - the editor page
 * @param {?string} adapter - the version of the adapter's firmware on it, null for MakerBlocks firmware
 * @returns {Promise<{pageErrors: Array<string>, deviceId: string}>} the page's errors so far, and the device
 */
const openWith = async (page, adapter) => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    page.on('dialog', dialog => dialog.accept());
    await page.goto('index.html');
    await page.waitForFunction(() => window.__makerblocksTestHooks && window.__makerblocksTestHooks.useFakeSerialPort);
    const deviceId = await page.evaluate(([boardId, version]) => {
        const hooks = window.__makerblocksTestHooks;
        const {vm} = hooks;
        const {deviceId: id, manifest} = vm.runtime.boards.list().find(board => board.id === boardId);
        const api = hooks.bundledBoardApi(boardId);
        hooks.useFakeSerialPort({
            bluetoothAdapter: version,
            boardInfo: {
                board: boardId,
                machine: `ESP32-WROOM-32E board (version ${manifest.firmware.version})`,
                version: manifest.firmware.version,
                micropython: '1.30.0',
                api: api.apiVersion,
                features: manifest.features
            },
            boardApi: api
        });
        window.__installed = [];
        vm.uploadFirmwareToPeripheral = (device, files, descriptor) => {
            const {board} = hooks.fakePort;
            window.__installed.push(descriptor ? descriptor.version : 'own');
            if (descriptor) board.installBluetoothAdapter(descriptor.version.split('_')[0]);
            else board.installMicropython();
            setTimeout(() => {
                vm.emit('PERIPHERAL_UPLOAD_SUCCESS', false);
                if (!descriptor) vm.scanForPeripheral(device, false, {reusePort: true});
            }, 100);
        };
        return id;
    }, [BOARD, adapter]);
    return {pageErrors, deviceId};
};

const chooseBoard = async (page, deviceId) => {
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator(`button#${deviceId}`).first()
        .click();
    // nobody has tried this board yet: the editor says so
    await page.getByTestId('untested-board-understood').click();
    await expect(page.getByTestId('code-panel-button')).toBeVisible({timeout: 15000});
};
const connect = async page => {
    await page.getByTestId('connection-status').click();
    await page.getByTestId('connect-transport-cable').click();
};

test.describe('a board as a Bluetooth adapter', () => {
    test('the Firmware window makes it one, and says how to wire it', async ({page}) => {
        const {pageErrors, deviceId} = await openWith(page, null);
        await chooseBoard(page, deviceId);
        await connect(page);
        await expect(page.getByTestId('connection-status')).toHaveAttribute('data-connected', 'true', {timeout: 20000});
        await page.getByText('Settings', {exact: true}).click();
        await page.getByTestId('board-menu').click();
        await page.getByTestId('firmware-item').click();
        await page.waitForTimeout(400);
        await page.screenshot({path: test.info().outputPath('window.png')});
        await page.getByTestId('install-bluetooth-adapter').click();
        const verdict = page.getByTestId('connect-outcome');
        await expect(verdict).toHaveAttribute('data-outcome', 'installed', {timeout: 20000});
        await expect(verdict).toHaveText('This board is now a Bluetooth adapter');
        await expect(page.getByTestId('adapter-wires').locator('tbody tr')).toHaveCount(6);
        expect(await page.evaluate(() => window.__installed)).toEqual([expect.stringMatching(/_bluetooth$/)]);
        await page.screenshot({path: test.info().outputPath('installed.png')});
        await page.getByTestId('upload-close').click();
        await expect(page.getByTestId('connection-status')).toHaveAttribute('data-connected', 'false');
        expect(pageErrors).toEqual([]);
    });

    test('connecting to an adapter says what it is, updates it, and turns it back', async ({page}) => {
        const {pageErrors, deviceId} = await openWith(page, '0.1');
        await chooseBoard(page, deviceId);
        await connect(page);
        const step = page.getByTestId('connect-outcome');
        await expect(step).toHaveAttribute('data-outcome', 'bluetoothAdapter', {timeout: 20000});
        await expect(step).toHaveText('This board is a Bluetooth adapter');
        await expect(page.getByTestId('adapter-wires')).toBeVisible();
        await expect(page.getByTestId('connect-update-adapter')).toBeVisible();
        await page.screenshot({path: test.info().outputPath('adapter.png')});
        await page.getByTestId('connect-flash').click();
        await expect(page.getByTestId('connection-status')).toHaveAttribute('data-connected', 'true', {timeout: 20000});
        expect(await page.evaluate(() => window.__installed)).toEqual(['own']);
        expect(pageErrors).toEqual([]);
    });

    test('with no board chosen, the panel says that it is an adapter and offers the firmware', async ({page}) => {
        const {pageErrors} = await openWith(page, '0.2');
        await connect(page);
        const failure = page.getByTestId('connect-failure');
        await expect(failure).toHaveAttribute('data-cause', 'adapter', {timeout: 20000});
        await expect(failure).toContainText('Bluetooth adapter for another board');
        await expect(page.getByTestId('connect-reflash')).toBeVisible();
        expect(pageErrors).toEqual([]);
    });
});
