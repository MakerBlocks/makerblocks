// OpenBlock / MakerBlocks: the XIAO ESP32-S3 and the ESP32 DevKit (ESP32-WROOM-32E) in the editor: card, categories, the program's
// first lines, the LED blocks and the pins.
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

for (const {deviceId, name, pins, hasColour, says, isTried} of [
    {
        deviceId: 'xiaoesp32s3',
        name: 'XIAO ESP32-S3',
        pins: {digital: 11, adc: 9, touch: 9},
        hasColour: false,
        says: 'use_board("xiao-esp32s3")'
    },
    {
        deviceId: 'esp32wroom32e',
        name: 'ESP32 DevKit (ESP32-WROOM-32E)',
        pins: {digital: 20, adc: 6, touch: 10},
        hasColour: true,
        says: null
    },
    {
        deviceId: 'freenoveesp32wroom',
        name: 'Freenove ESP32 WROOM',
        pins: {digital: 20, adc: 6, touch: 10},
        hasColour: true,
        says: null,
        isTried: true
    }
]) {
    test(`the ${name}: its card, its categories, its program and its pins`, async ({page}) => {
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
        // the editor says so when nobody has tried a board yet
        if (!isTried) await page.getByTestId('untested-board-understood').click();
        await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
        const labels = page.locator('.blocklyToolboxCategoryLabel');
        for (const category of ['Pins', 'Engines', 'LED', 'Sensor', 'Network']) {
            await expect(labels.filter({hasText: new RegExp(`^${category}$`)})).toHaveCount(1);
        }
        for (const category of ['Display', 'Sprites', 'Touch', 'QR code', 'SD card']) {
            await expect(labels.filter({hasText: new RegExp(`^${category}$`)})).toHaveCount(0);
        }

        const found = await page.evaluate(id => {
            const {vm, ScratchBlocks} = window.__makerblocksTestHooks;
            const xml = '<xml xmlns="http://www.w3.org/1999/xhtml">' +
                `<block type="event_when${id}begin" x="40" y="40"><next><block type="${id}_pin_setDigitalOutput">` +
                '</block></next></block></xml>';
            ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(xml), ScratchBlocks.getMainWorkspace());
            const {manifest} = vm.runtime.boards.get(id);
            const can = what => manifest.pins.filter(pin => pin.capabilities.includes(what)).length;
            const opcodes = vm.extensionManager.loadedDeviceObject().getInfo()
                .flatMap(category => category.blocks)
                .map(block => block && block.opcode);
            return {
                pins: {digital: can('digital'), adc: can('adc'), touch: can('touch')},
                hasColour: opcodes.includes('setLEDColor')
            };
        }, deviceId);
        expect(found).toEqual({pins, hasColour});
        const code = page.locator('.cm-content').first();
        await expect(code).toContainText('set_pin(');
        if (says) await expect(code).toContainText(says);

        await page.locator(`#${deviceId}_pin.blocklyToolboxCategory`).click();
        await page.waitForTimeout(500);
        await page.screenshot({path: test.info().outputPath(`${deviceId}.png`)});
        expect(pageErrors).toEqual([]);
    });
}
