// OpenBlock / MakerBlocks: the siyeenove eArm in the editor: card, categories, a program for the arm and its joysticks, pins.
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

test('the siyeenove eArm: its card, its categories, an arm program, its pins', async ({page}) => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    page.on('dialog', dialog => dialog.accept());
    await page.goto('index.html');
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    const card = page.locator('button#siyeenoveearm');
    await card.scrollIntoViewIfNeeded();
    await expect(card).toContainText('eArm');
    await page.waitForTimeout(500);
    await page.screenshot({path: test.info().outputPath('siyeenoveearm-library.png')});
    await expect(card).toContainText('Use it at your own risk');
    await card.click();
    // nobody has tried this board yet: the editor says so
    await expect(page.getByTestId('untested-board')).toContainText('at your own risk');
    await page.screenshot({path: test.info().outputPath('siyeenoveearm-warning.png')});
    await page.getByTestId('untested-board-understood').click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
    const labels = page.locator('.blocklyToolboxCategoryLabel');
    for (const category of ['Robot arm', 'Joysticks', 'Pins', 'Engines', 'Wireless', 'Network']) {
        await expect(labels.filter({hasText: new RegExp(`^${category}$`)})).toHaveCount(1);
    }
    for (const category of ['Display', 'Touch', 'Microphone', 'Motion sensor', 'Clock', 'LED']) {
        await expect(labels.filter({hasText: new RegExp(`^${category}$`)})).toHaveCount(0);
    }

    await page.evaluate(() => {
        const {ScratchBlocks} = window.__makerblocksTestHooks;
        const xml = '<xml xmlns="http://www.w3.org/1999/xhtml">' +
            '<block type="event_whensiyeenoveearmbegin" x="40" y="40"><next>' +
            '<block type="siyeenoveearm_arm_steer"></block></next></block>' +
            '<block type="event_whensiyeenoveearmjoystickpressed" x="40" y="240"></block></xml>';
        ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(xml), ScratchBlocks.getMainWorkspace());
    });
    const code = page.locator('.cm-content').first();
    await expect(code).toContainText('steer_arm()');
    await expect(code).toContainText('get_button(1');

    const usable = await page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.boards.get('siyeenoveearm')
        .manifest.pins.filter(pin => pin.capabilities.includes('digital')).map(pin => pin.id));
    expect(usable.length).toBeGreaterThan(0);
    for (const category of ['arm', 'joysticks']) {
        await page.locator(`#siyeenoveearm_${category}.blocklyToolboxCategory`).click();
        await page.waitForTimeout(600);
        await page.screenshot({path: test.info().outputPath(`siyeenoveearm-${category}.png`)});
    }
    expect(pageErrors).toEqual([]);
});
