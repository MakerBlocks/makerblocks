// OpenBlock / MakerBlocks: the ESP32-P4 board in the editor: work in progress on its card, and a camera program whose
// picture goes from block to block; an image socket takes an image or a variable only.
const {test, expect} = require('@playwright/test');

// MakerBlocks: the code panel is hidden until shown (src/lib/makerblocks-code-panel.js); this test reads it
test.beforeEach(async ({page}) => {
    await page.addInitScript(() => {
        try {
            localStorage.setItem('makerblocks.codePanel', 'shown');
        } catch (e) {
            // a frame without storage
        }
    });
});

test('the ESP32-P4 board: a picture from the camera is shown and searched for a colour', async ({page}) => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    page.on('dialog', dialog => dialog.accept());
    await page.goto('index.html');
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await expect(page.locator('[data-board-wip="wavesharep4"]')).toBeVisible();
    await page.locator('button#wavesharep4').click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
    const labels = page.locator('.blocklyToolboxCategoryLabel');
    for (const name of ['Camera', 'Images', 'AI vision', 'Touch', 'Microphone', 'SD card']) {
        await expect(labels.filter({hasText: new RegExp(`^${name}$`)})).toHaveCount(1);
    }

    const fits = await page.evaluate(() => {
        const {ScratchBlocks} = window.__makerblocksTestHooks;
        const ws = ScratchBlocks.getMainWorkspace();
        const show = ws.newBlock('wavesharep4_image_show');
        const socket = show.getInput('IMAGE').connection;
        const result = {};
        ['camera_picture', 'image_gray', 'image_findColour', 'touch_allFingers'].forEach(name => {
            const block = ws.newBlock(`wavesharep4_${name}`);
            result[name] = ws.connectionChecker.doTypeChecks(block.outputConnection, socket);
            block.dispose();
        });
        show.dispose();
        return result;
    });
    expect(fits).toEqual({camera_picture: true, image_gray: true, image_findColour: false, touch_allFingers: false});

    await page.evaluate(() => {
        const {ScratchBlocks} = window.__makerblocksTestHooks;
        const variable = '<block type="data_variable"><field name="VARIABLE" id="v1">photo</field></block>';
        const set = (value, next) => `<block type="data_setvariableto"><field name="VARIABLE" id="v1">photo</field>` +
            `<value name="VALUE"><shadow type="text"><field name="TEXT">0</field></shadow>${value}</value>` +
            `<next>${next}</next></block>`;
        const xml = `<xml xmlns="http://www.w3.org/1999/xhtml"><variables><variable id="v1" type="">photo</variable>` +
            `</variables><block type="event_whenwavesharep4begin" x="40" y="40"><next>` +
            `<block type="wavesharep4_camera_setup"><next>${
                set('<block type="wavesharep4_camera_picture"></block>',
                    `<block type="wavesharep4_image_showFull"><value name="IMAGE">${variable}</value><next>` +
                `<block type="wavesharep4_console_consolePrint"><value name="TEXT">` +
                `<block type="wavesharep4_image_findColour"><value name="COLOR"><shadow type="colour_picker">` +
                `<field name="COLOUR">#ff0000</field></shadow></value><value name="IMAGE">${variable}</value></block>` +
                `</value></block></next></block>`)
            }</next></block></next></block></xml>`;
        ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(xml), ScratchBlocks.getMainWorkspace());
    });
    const code = page.locator('.cm-content').first();
    await expect(code).toContainText('camera_setup(1, 0, \'CAMERA\')');
    await expect(code).toContainText('photo = camera_picture(1, 320, 240)');
    await expect(code).toContainText('show_image_full(photo)');
    await expect(code).toContainText('print(image_find_colour(photo, 0xff0000))');
    await page.screenshot({path: test.info().outputPath('p4-camera.png')});
    expect(pageErrors).toEqual([]);
});
