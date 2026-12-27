// OpenBlock / MakerBlocks: the ESP32-C3 0.42" OLED board in the editor: its card, its categories, blocks that start with
// sizes for a 72x40 screen, and the two pins that only I2C can use.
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

test('the ESP32-C3 0.42" OLED: its card, its screen and its pins', async ({page}) => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    page.on('dialog', dialog => dialog.accept());
    await page.goto('index.html');
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    const card = page.locator('button#esp32c3oled042');
    await card.scrollIntoViewIfNeeded();
    await expect(card).toContainText('ESP32-C3 0.42" OLED');
    await page.waitForTimeout(500);
    await page.screenshot({path: test.info().outputPath('c3-oled-library.png')});
    await card.click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
    const labels = page.locator('.blocklyToolboxCategoryLabel');
    for (const name of ['Pins', 'Display', 'Sprites', 'Animation', 'LED', 'Sensor', 'Network']) {
        await expect(labels.filter({hasText: new RegExp(`^${name}$`)})).toHaveCount(1);
    }
    for (const name of ['Touch', 'Microphone', 'QR code', 'Images', 'SD card']) {
        await expect(labels.filter({hasText: new RegExp(`^${name}$`)})).toHaveCount(0);
    }

    await page.evaluate(() => {
        const {ScratchBlocks} = window.__makerblocksTestHooks;
        const text = '<shadow type="text"><field name="TEXT">Hello</field></shadow>';
        const number = value => `<shadow type="math_number"><field name="NUM">${value}</field></shadow>`;
        const colour = '<shadow type="colour_picker"><field name="COLOUR">#ffffff</field></shadow>';
        const xml = '<xml xmlns="http://www.w3.org/1999/xhtml">' +
            '<block type="event_whenesp32c3oled042begin" x="40" y="40"><next>' +
            `<block type="esp32c3oled042_display_show"><value name="TEXT">${text}</value><value name="X">${number(0)}` +
            `</value><value name="Y">${number(10)}</value><value name="COLOR">${colour}</value>` +
            '</block></next></block></xml>';
        ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(xml), ScratchBlocks.getMainWorkspace());
    });
    const code = page.locator('.cm-content').first();
    await expect(code).toContainText('init_display()');
    await expect(code).toContainText('display_text_at_position(');

    const {digital, i2c} = await page.evaluate(() => {
        const {vm} = window.__makerblocksTestHooks;
        const {manifest} = vm.runtime.boards.get('esp32c3oled042');
        const can = what => manifest.pins.filter(pin => pin.capabilities.includes(what)).map(pin => pin.name);
        return {digital: can('digital'), i2c: can('i2c')};
    });
    expect(digital).not.toContain('IO5');
    expect(digital).not.toContain('IO6');
    expect(digital).toHaveLength(11);
    expect(i2c).toHaveLength(13);
    await page.locator('#esp32c3oled042_pin.blocklyToolboxCategory').click();
    await page.waitForTimeout(500);
    await page.screenshot({path: test.info().outputPath('c3-oled.png')});
    expect(pageErrors).toEqual([]);
});
