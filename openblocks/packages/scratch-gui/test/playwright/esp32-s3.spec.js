// OpenBlock / MakerBlocks: the ESP32-S3 development boards in the editor. They have the same blocks; each has
// a card and a wiring part of its own. The one with an N8R2 module has a firmware of its own and three pins more.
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

for (const [deviceId, name, digital = 29] of [
    ['esp32s3devkitc1', 'ESP32-S3-DevKitC-1'],
    ['freenoveesp32s3lite', 'Freenove ESP32-S3 WROOM Lite'],
    ['ydesp32s3', 'YD-ESP32-S3 (N16R8)'],
    ['esp32s3n8r2', 'ESP32-S3 N8R2', 32]
]) {
    test(`the ${name}: its card, its categories and its pins`, async ({page}) => {
        const pageErrors = [];
        page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
        page.on('dialog', dialog => dialog.accept());
        await page.goto('index.html');
        await page.getByText('No device selected').click();
        await page.getByTestId('choose-offline-board').click();
        const card = page.locator(`button#${deviceId}`);
        await card.scrollIntoViewIfNeeded();
        await expect(card).toContainText(name);
        await page.waitForTimeout(500);
        await page.screenshot({path: test.info().outputPath(`${deviceId}-library.png`)});
        await card.click();
        await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
        const labels = page.locator('.blocklyToolboxCategoryLabel');
        for (const category of ['Pins', 'Engines', 'LED', 'Sensor', 'Network']) {
            await expect(labels.filter({hasText: new RegExp(`^${category}$`)})).toHaveCount(1);
        }
        for (const category of ['Display', 'Sprites', 'Touch', 'QR code', 'SD card']) {
            await expect(labels.filter({hasText: new RegExp(`^${category}$`)})).toHaveCount(0);
        }

        await page.evaluate(id => {
            const {ScratchBlocks} = window.__makerblocksTestHooks;
            const colour = '<shadow type="colour_picker"><field name="COLOUR">#102030</field></shadow>';
            const xml = '<xml xmlns="http://www.w3.org/1999/xhtml">' +
                `<block type="event_when${id}begin" x="40" y="40"><next>` +
                `<block type="${id}_led_setLEDColor"><value name="COLOR">${colour}</value></block></next></block></xml>`;
            ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(xml), ScratchBlocks.getMainWorkspace());
        }, deviceId);
        await expect(page.locator('.cm-content').first()).toContainText('set_led_color(');

        const pins = await page.evaluate(id => {
            const {manifest} = window.__makerblocksTestHooks.vm.runtime.boards.get(id);
            const can = what => manifest.pins.filter(pin => pin.capabilities.includes(what)).length;
            return {digital: can('digital'), adc: can('adc'), touch: can('touch')};
        }, deviceId);
        expect(pins).toEqual({digital, adc: 10, touch: 14});
        await page.locator(`#${deviceId}_pin.blocklyToolboxCategory`).click();
        await page.waitForTimeout(500);
        await page.screenshot({path: test.info().outputPath(`${deviceId}.png`)});
        const analog = page.locator('.blocklyFlyout .blocklyBlockCanvas').getByText('IO1', {exact: true});
        expect(await analog.count()).toBeGreaterThan(1); // read analog pin and pin is touched start with a pin that can
        expect(pageErrors).toEqual([]);
    });
}
