// @ts-check
const fs = require('fs');
const {test, expect} = require('@playwright/test');

/**
 * MakerBlocks: the code panel in upload mode. It is hidden until the code button next to the program mode switch
 * shows it (the browser remembers the choice); Tab indents in the code editor; locking the editor after an edit
 * asks first; the File menu loads and saves Python code while the panel shows. With a board connected, going to
 * another tab and back, or loading a project for the same board, leaves it connected and running.
 */

const BUNDLED_VERSION = '__bundled__';
const INFO = {
    source: 'makerblocks_board',
    board: 'spotpear-c3-minitv-144',
    machine: `Spotpear C3-1.44 MiniTV (version ${BUNDLED_VERSION})`,
    version: BUNDLED_VERSION,
    micropython: '1.24.1',
    api: '__bundled_api__',
    features: ['display-128x128', 'buttons-2', 'led', 'pins-4', 'pwm', 'adc', 'i2c', 'onewire', 'wifi', 'espnow', 'ble']
};

const codePanel = page => page.getByTestId('hardware-panel');
const codeButton = page => page.getByTestId('code-panel-button');
const editorText = page => page.evaluate(() => window.__makerblocksTestHooks.codeEditorView.state.doc.toString());
const lockButton = page => page.locator('[data-testid="hardware-panel"] button:has(img[alt="Lock"])');

/**
 * Open the editor and select the C3 (upload mode).
 * @param {import('@playwright/test').Page} page - the page
 */
const selectC3 = async page => {
    await page.goto('index.html');
    await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator('button#makerblocks').first()
        .click();
    await expect(codeButton(page)).toBeVisible({timeout: 15000});
    const overlay = page.locator('.ReactModal__Overlay');
    for (let attempt = 0; attempt < 5 && await overlay.count() > 0; attempt++) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(250);
    }
};

/**
 * Open the editor with a compatible fake board on the fake port, select the C3 and connect.
 * @param {import('@playwright/test').Page} page - the page
 */
const connectFakeBoard = async page => {
    await page.goto('index.html');
    await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
    await page.waitForFunction(() => window.__makerblocksTestHooks && window.__makerblocksTestHooks.useFakeSerialPort);
    await page.evaluate(info => {
        const hooks = window.__makerblocksTestHooks;
        const manifest = hooks.vm.runtime.boards.get('makerblocks').manifest;
        const text = JSON.stringify(info)
            .split('__bundled_api__')
            .join(manifest.firmware.apiVersion)
            .split('__bundled__')
            .join(manifest.firmware.version);
        const api = JSON.parse(JSON.stringify(hooks.bundledBoardApi('spotpear-c3-minitv-144')));
        api.apiVersion = manifest.firmware.apiVersion;
        hooks.useFakeSerialPort({boardInfo: JSON.parse(text), boardApi: api});
    }, INFO);
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator('button#makerblocks').first()
        .click();
    await page.getByTestId('connection-status').click();
    await page.getByTestId('connect-transport-cable').click();
    await expect(page.getByTestId('connection-status')).toHaveAttribute('data-connected', 'true', {timeout: 15000});
    await expect(page.getByTestId('connected-toast')).toBeVisible();
};

/**
 * Put a small program on the workspace.
 * @param {import('@playwright/test').Page} page - the page
 */
const loadProgram = page => page.evaluate(() => {
    const {ScratchBlocks} = window.__makerblocksTestHooks;
    const ws = ScratchBlocks.getMainWorkspace();
    ws.clear();
    const xml = '<xml xmlns="http://www.w3.org/1999/xhtml"><block type="event_whenmakerblocksbegin" x="40" y="40">' +
        '<next><block type="makerblocks_console_consolePrint"><value name="TEXT"><shadow type="text">' +
        '<field name="TEXT">hello</field></shadow></value></block></next></block></xml>';
    ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(xml), ws);
});

const openFileMenu = page => page.getByRole('button', {name: 'File menu'}).click();

test.describe('code panel', () => {
    test('hidden until the code button shows it; the choice is remembered', async ({page}) => {
        await selectC3(page);
        await expect(codePanel(page)).toHaveCount(0);
        await expect(page.getByTestId('upload-button')).toBeVisible();
        await expect(codeButton(page)).toHaveAttribute('aria-pressed', 'false');
        await codeButton(page).click();
        await expect(codePanel(page)).toBeVisible();
        await expect(codeButton(page)).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('.cm-editor').first()).toBeVisible();

        await page.reload();
        await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
        await page.getByText('No device selected').click();
        await page.getByTestId('choose-offline-board').click();
        await page.locator('button#makerblocks').first()
            .click();
        await expect(codePanel(page)).toBeVisible({timeout: 15000});
        await codeButton(page).click();
        await expect(codePanel(page)).toHaveCount(0);
    });

    test('hiding or showing the panel, after resizing it too, gives the blocks the space', async ({page}) => {
        // The main workspace's SVG fills the blocks area; a stale size leaves a grey band where the panel was.
        const gap = () => page.evaluate(() => {
            const svg = window.__makerblocksTestHooks.ScratchBlocks.getMainWorkspace().getParentSvg();
            const area = svg.parentElement.getBoundingClientRect();
            return Math.round(area.width - svg.getBoundingClientRect().width);
        });
        await selectC3(page);
        await codeButton(page).click();
        await expect(codePanel(page)).toBeVisible();
        await expect.poll(gap).toBe(0);
        await codeButton(page).click();
        await expect(codePanel(page)).toHaveCount(0);
        await expect.poll(gap).toBe(0);

        await codeButton(page).click();
        const handle = await page.getByTestId('hardware-panel-splitter').boundingBox();
        const x = handle.x + (handle.width / 2);
        const y = handle.y + (handle.height / 2);
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x - 150, y, {steps: 5});
        await page.mouse.up();
        await expect.poll(gap).toBe(0);
        await codeButton(page).click();
        await expect(codePanel(page)).toHaveCount(0);
        await expect.poll(gap).toBe(0);
        await codeButton(page).click();
        await expect(codePanel(page)).toBeVisible();
        await expect.poll(gap).toBe(0);
    });

    test('Tab and Shift-Tab indent in the unlocked editor; locking after an edit asks first', async ({page}) => {
        await selectC3(page);
        await codeButton(page).click();
        await loadProgram(page);
        await expect.poll(() => editorText(page)).toContain('hello');
        const generated = await editorText(page);

        await lockButton(page).click(); // unlock
        await page.locator('.cm-content').click();
        await page.keyboard.press('ControlOrMeta+End');
        await page.keyboard.press('Enter');
        await page.keyboard.type('x = 1');
        await page.keyboard.press('Home');
        await page.keyboard.press('Tab');
        expect(await editorText(page)).toMatch(/\n {2}x = 1$/); // the generator's indent
        await expect(page.locator('.cm-content')).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        expect(await editorText(page)).toMatch(/\nx = 1$/);

        // Locking would throw the edit away: the dialog asks, "Cancel" keeps it.
        const messages = [];
        page.once('dialog', dialog => {
            messages.push(dialog.message());
            dialog.dismiss();
        });
        await lockButton(page).click();
        await expect.poll(() => messages.length).toBe(1);
        expect(messages[0]).toContain('Your changes to the code will be lost');
        expect(await editorText(page)).toMatch(/\nx = 1$/);

        // "OK" locks it and the code is the blocks' again.
        page.once('dialog', dialog => dialog.accept());
        await lockButton(page).click();
        await expect.poll(() => editorText(page)).toBe(generated);

        // No edit since unlocking: locking does not ask.
        let asked = false;
        page.once('dialog', dialog => {
            asked = true;
            dialog.dismiss();
        });
        await lockButton(page).click();
        await lockButton(page).click();
        await page.waitForTimeout(300);
        expect(asked).toBe(false);
    });

    test('the File menu loads and saves Python code while the code panel shows', async ({page}) => {
        // the name is asked with a prompt here (as in Firefox); the save dialog: save-as.spec.js
        await page.addInitScript(() => Object.defineProperty(window, 'showSaveFilePicker', {value: void 0}));
        await selectC3(page);
        await openFileMenu(page);
        await expect(page.getByText('Save Python code to your computer')).toHaveCount(0);
        await page.keyboard.press('Escape');

        await codeButton(page).click();
        await loadProgram(page);
        await expect.poll(() => editorText(page)).toContain('hello');

        await openFileMenu(page);
        const downloading = page.waitForEvent('download');
        page.once('dialog', dialog => dialog.accept(dialog.defaultValue()));
        await page.getByText('Save Python code to your computer').click();
        const download = await downloading;
        expect(download.suggestedFilename()).toMatch(/\.py$/);
        expect(fs.readFileSync(await download.path(), 'utf8')).toBe(await editorText(page));

        await openFileMenu(page);
        const choosing = page.waitForEvent('filechooser');
        await page.getByText('Load Python code from your computer').click();
        const chooser = await choosing;
        await chooser.setFiles({name: 'blink.py', mimeType: 'text/x-python', buffer: Buffer.from('print("loaded")\n')});
        await expect.poll(() => editorText(page)).toBe('print("loaded")\n');
        // unlocked, so that the loaded code stays: locking now asks before replacing it
        let asked = '';
        page.once('dialog', dialog => {
            asked = dialog.message();
            dialog.dismiss();
        });
        await lockButton(page).click();
        await expect.poll(() => asked).toContain('Your changes to the code will be lost');
        expect(await editorText(page)).toBe('print("loaded")\n');
    });
});

test.describe('code panel with a board connected', () => {
    test('another tab and back, or a project for the same board, keeps the board connected', async ({page}) => {
        await connectFakeBoard(page);
        await codeButton(page).click();
        await expect(page.locator('.cm-editor').first()).toBeVisible();
        const opens = () => page.evaluate(() => window.__makerblocksTestHooks.fakePort.openCount);
        const before = await opens();

        // The console comes and goes with the Code tab: it asks for the rate the port already has.
        await page.getByRole('tab', {name: 'Costumes'}).click();
        await expect(codePanel(page)).toHaveCount(0);
        await page.getByRole('tab', {name: 'Code'}).click();
        await expect(codePanel(page)).toBeVisible();
        await page.waitForTimeout(500);
        expect(await opens()).toBe(before);

        // A project for the same board: still connected, the port never closed, no connect dialog.
        await page.evaluate(async () => {
            const {vm} = window.__makerblocksTestHooks;
            const blob = await vm.saveProjectSb3();
            await vm.loadProject(await blob.arrayBuffer());
        });
        await page.waitForTimeout(1000);
        await expect(page.getByTestId('connection-status')).toHaveAttribute('data-connected', 'true');
        await expect(page.locator('.ReactModal__Overlay')).toHaveCount(0);
        expect(await opens()).toBe(before);
        expect(await page.evaluate(() => window.__makerblocksTestHooks.vm.getPeripheralIsConnected('makerblocks')))
            .toBe(true);
    });
});
