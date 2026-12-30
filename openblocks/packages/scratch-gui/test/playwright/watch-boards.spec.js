// OpenBlock / MakerBlocks: the boards with a watch-like screen in the editor: card, categories, the motion and clock blocks, pins.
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

for (const {deviceId, name, pins} of [
    {deviceId: 'lilygotwatch2020v3', name: 'LilyGO T-Watch 2020 V3', pins: null},
    {deviceId: 'lilygotwatchs3', name: 'LilyGO T-Watch S3', pins: null},
    {deviceId: 'wavesharetouchlcd169', name: 'Waveshare ESP32-S3-Touch-LCD-1.69', pins: {digital: 6, adc: 2, touch: 2, i2c: 8}}
]) {
    test(`the ${name}: its card, its categories, a clock and motion program, its pins`, async ({page}) => {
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
        // nobody has tried these boards yet: the editor says so
        await page.getByTestId('untested-board-understood').click();
        await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
        const labels = page.locator('.blocklyToolboxCategoryLabel');
        for (const category of ['Display', 'Touch', 'Motion sensor', 'Clock', 'Power', 'Board', 'Network']) {
            await expect(labels.filter({hasText: new RegExp(`^${category}$`)})).toHaveCount(1);
        }
        for (const category of ['Pins', 'Engines']) {
            await expect(labels.filter({hasText: new RegExp(`^${category}$`)})).toHaveCount(pins ? 1 : 0);
        }
        for (const category of ['Microphone', 'SD card', 'LED']) {
            await expect(labels.filter({hasText: new RegExp(`^${category}$`)})).toHaveCount(0);
        }

        await page.evaluate(id => {
            const {ScratchBlocks} = window.__makerblocksTestHooks;
            const xml = '<xml xmlns="http://www.w3.org/1999/xhtml">' +
                `<block type="event_when${id}begin" x="40" y="40"><next><block type="${id}_console_consolePrint">` +
                `<value name="TEXT"><block type="${id}_clock_text"></block></value></block></next></block>` +
                `<block type="event_when${id}tilted" x="40" y="240"><field name="STATE_OPTION">right</field></block></xml>`;
            ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(xml), ScratchBlocks.getMainWorkspace());
        }, deviceId);
        const code = page.locator('.cm-content').first();
        await expect(code).toContainText('print(makerblocks_clock.text(\'time\'))');
        await expect(code).toContainText('makerblocks_motion.tilted(\'right\')');

        const counts = await page.evaluate(id => {
            const {manifest} = window.__makerblocksTestHooks.vm.runtime.boards.get(id);
            if (!manifest.pins) return null;
            const can = what => manifest.pins.filter(pin => pin.capabilities.includes(what)).length;
            return {digital: can('digital'), adc: can('adc'), touch: can('touch'), i2c: can('i2c')};
        }, deviceId);
        expect(counts).toEqual(pins);
        for (const category of ['movement', 'clock']) {
            await page.locator(`#${deviceId}_${category}.blocklyToolboxCategory`).click();
            await page.waitForTimeout(600);
            await page.screenshot({path: test.info().outputPath(`${deviceId}-${category}.png`)});
        }
        expect(pageErrors).toEqual([]);
    });
}
