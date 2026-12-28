// @ts-check
const fs = require('fs');
const {test, expect} = require('@playwright/test');

/**
 * MakerBlocks: saving the project or the Python code to the computer asks for the file's name, offering the last
 * name used. Where the browser has a save dialog (showSaveFilePicker: Chrome, Edge) it opens on that name; elsewhere
 * (Firefox) a prompt asks. The project takes the name chosen as its title; the Python code keeps the name it was
 * last saved or loaded under.
 */

const titleField = page => page.locator('input[class*="title-field"]').first();
const openFileMenu = page => page.getByRole('button', {name: 'File menu'}).click();

/**
 * Open the editor on the C3 with the code panel shown.
 * @param {import('@playwright/test').Page} page - the page
 */
const selectC3 = async page => {
    await page.goto('index.html');
    await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator('button#makerblocks').first()
        .click();
    await expect(page.getByTestId('code-panel-button')).toBeVisible({timeout: 15000});
    const overlay = page.locator('.ReactModal__Overlay');
    for (let attempt = 0; attempt < 5 && await overlay.count() > 0; attempt++) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(250);
    }
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
};

/**
 * Click a File menu item that asks for the name with a prompt, answer it and return what was offered.
 * @param {import('@playwright/test').Page} page - the page
 * @param {string} item - the menu item's text
 * @param {?string} answer - the name typed, null to cancel
 * @returns {Promise<{offered: string, download: ?import('@playwright/test').Download}>} the name offered, the file
 */
const saveWithPrompt = async (page, item, answer) => {
    let offered = null;
    page.once('dialog', dialog => {
        offered = dialog.defaultValue();
        if (answer === null) dialog.dismiss();
        else dialog.accept(answer);
    });
    await openFileMenu(page);
    const downloading = answer === null ? null : page.waitForEvent('download');
    await page.getByText(item, {exact: true}).click();
    const download = downloading && await downloading;
    await expect.poll(() => offered).not.toBeNull();
    return {offered, download};
};

test.beforeEach(async ({page}) => {
    await page.addInitScript(() => {
        try {
            localStorage.setItem('makerblocks.codePanel', 'shown');
        } catch (e) {
            // a frame without storage
        }
    });
});

test('without a save dialog: the name is asked, and the last name used is offered next time', async ({page}) => {
    // as Firefox: no showSaveFilePicker
    await page.addInitScript(() => Object.defineProperty(window, 'showSaveFilePicker', {value: void 0}));
    await selectC3(page);

    const title = await titleField(page).inputValue();
    const first = await saveWithPrompt(page, 'Save to your computer', 'robot');
    expect(first.offered).toBe(`${title}.sb3`);
    expect(first.download.suggestedFilename()).toBe('robot.sb3');
    expect(fs.readFileSync(await first.download.path()).subarray(0, 2)
        .toString()).toBe('PK');
    await expect(titleField(page)).toHaveValue('robot');
    const cancelled = await saveWithPrompt(page, 'Save to your computer', null);
    expect(cancelled.offered).toBe('robot.sb3');

    const python = await saveWithPrompt(page, 'Save Python code to your computer', 'drive');
    expect(python.offered).toBe('robot.py');
    expect(python.download.suggestedFilename()).toBe('drive.py');
    expect((await saveWithPrompt(page, 'Save Python code to your computer', null)).offered).toBe('drive.py');

    await openFileMenu(page);
    const choosing = page.waitForEvent('filechooser');
    await page.getByText('Load Python code from your computer').click();
    await (await choosing).setFiles({name: 'blink.py', mimeType: 'text/x-python', buffer: Buffer.from('print(1)\n')});
    await expect.poll(() => page.evaluate(() => window.__makerblocksTestHooks.codeEditorView.state.doc.toString()))
        .toBe('print(1)\n');
    expect((await saveWithPrompt(page, 'Save Python code to your computer', null)).offered).toBe('blink.py');
});

test('with a save dialog: it opens on the last name used, the file is written there', async ({page, browserName}) => {
    test.skip(browserName !== 'chromium', 'the save dialog is Chrome\'s');
    await page.addInitScript(() => {
        window.__saves = [];
        window.showSaveFilePicker = options => {
            const name = options.suggestedName.endsWith('.py') ? 'drive.py' : 'car.sb3';
            const save = {offered: options.suggestedName, types: options.types, name, bytes: null};
            window.__saves.push(save);
            return Promise.resolve({
                name,
                createWritable: () => Promise.resolve({
                    write: async blob => {
                        save.bytes = Array.from(new Uint8Array(await new Response(blob).arrayBuffer()).slice(0, 2));
                    },
                    close: () => Promise.resolve()
                })
            });
        };
    });
    let prompted = false;
    page.on('dialog', dialog => {
        prompted = true;
        dialog.dismiss();
    });
    await selectC3(page);
    const title = await titleField(page).inputValue();
    const saves = () => page.evaluate(() => window.__saves);

    await openFileMenu(page);
    await page.getByText('Save to your computer', {exact: true}).click();
    await expect.poll(async () => (await saves()).length).toBe(1);
    await expect(titleField(page)).toHaveValue('car');
    await openFileMenu(page);
    await page.getByText('Save Python code to your computer').click();
    await openFileMenu(page);
    await page.getByText('Save to your computer', {exact: true}).click();
    await expect.poll(async () => (await saves()).length).toBe(3);
    await openFileMenu(page);
    await page.getByText('Save Python code to your computer').click();
    await expect.poll(async () => (await saves()).length).toBe(4);

    const [project, python, again, pythonAgain] = await saves();
    expect(project.offered).toBe(`${title}.sb3`);
    expect(project.types).toEqual([{description: 'MakerBlocks project', accept: {'application/x.scratch.sb3': ['.sb3']}}]);
    expect(String.fromCharCode(...project.bytes)).toBe('PK');
    expect(python.offered).toBe('car.py');
    expect(again.offered).toBe('car.sb3');
    expect(pythonAgain.offered).toBe('drive.py');
    expect(prompted).toBe(false);
});
