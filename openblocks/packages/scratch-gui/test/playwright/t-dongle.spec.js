// OpenBlock / MakerBlocks: the LilyGO T-Dongle S3 in the editor: one board with three versions, of which the one without a
// screen marks the blocks that draw; its colour LED; what its small screen's blocks start with.
const {test, expect} = require('@playwright/test');

test.beforeEach(async ({page}) => {
    await page.addInitScript(() => {
        try {
            localStorage.setItem('makerblocks.codePanel', 'shown');
        } catch (e) {
            // a frame without storage
        }
    });
});

test('the T-Dongle S3: its versions, its LED and its screen', async ({page}) => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    page.on('dialog', dialog => dialog.accept());
    await page.goto('index.html');
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator('button#lilygotdongles3').scrollIntoViewIfNeeded();
    await page.screenshot({path: test.info().outputPath('t-dongle-library.png')});
    await page.locator('button#lilygotdongles3').click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
    const labels = page.locator('.blocklyToolboxCategoryLabel');
    for (const name of ['Display', 'Sprites', 'SD card', 'Board', 'Network']) {
        await expect(labels.filter({hasText: new RegExp(`^${name}$`)})).toHaveCount(1);
    }
    for (const name of ['Touch', 'Microphone', 'Power', 'Sensors']) {
        await expect(labels.filter({hasText: new RegExp(`^${name}$`)})).toHaveCount(0);
    }

    await page.evaluate(() => {
        const {ScratchBlocks} = window.__makerblocksTestHooks;
        const text = '<shadow type="text"><field name="TEXT">Hello</field></shadow>';
        const number = value => `<shadow type="math_number"><field name="NUM">${value}</field></shadow>`;
        const colour = '<shadow type="colour_picker"><field name="COLOUR">#00ff00</field></shadow>';
        const xml = '<xml xmlns="http://www.w3.org/1999/xhtml">' +
            '<block type="event_whenlilygotdongles3begin" x="40" y="40"><next>' +
            `<block type="lilygotdongles3_board_setLEDColor"><value name="COLOR">${colour}</value><next>` +
            `<block type="lilygotdongles3_display_show"><value name="TEXT">${text}</value><value name="X">${number(10)}` +
            `</value><value name="Y">${number(30)}</value><value name="COLOR">${colour}</value>` +
            '</block></next></block></next></block></xml>';
        ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(xml), ScratchBlocks.getMainWorkspace());
    });
    const code = page.locator('.cm-content').first();
    await expect(code).toContainText('set_led_color(0x00ff00)');
    await expect(code).toContainText('display_text_at_position(');

    const missing = () => page.evaluate(() => {
        const {blocks} = window.__makerblocksTestHooks.vm.runtime.capabilities.report;
        return ['display_show', 'sprites_createSprite', 'qr_draw', 'board_setLEDColor', 'sdcard_addLine', 'image_gray']
            .filter(name => blocks[`lilygotdongles3_${name}`].state === 'missing');
    });
    const versions = page.getByTestId('board-variant-switch').first();
    await expect(versions.locator('button[aria-pressed=true]')).toHaveText('Screen');
    expect(await missing()).toEqual([]);
    await page.screenshot({path: test.info().outputPath('t-dongle.png')});
    await versions.getByRole('button', {name: 'No screen'}).click();
    await expect.poll(missing).toEqual(['display_show', 'sprites_createSprite', 'qr_draw']);
    await page.screenshot({path: test.info().outputPath('t-dongle-no-screen.png')});
    await versions.getByRole('button', {name: 'Plus'}).click();
    await expect.poll(missing).toEqual([]);
    await page.getByTestId('board-variant-compare').first()
        .click();
    await page.waitForTimeout(500);
    await page.screenshot({path: test.info().outputPath('t-dongle-versions.png')});
    expect(pageErrors).toEqual([]);
});
