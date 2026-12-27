// OpenBlock / MakerBlocks: the AI Dog in the editor: its tail, lights, touch button, fan and microphone blocks make the
// firmware's calls, and which screen and fan it has are board settings.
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

test('the AI Dog: its blocks make the Python, and the board settings ask for the screen and the fan', async ({page}) => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    page.on('dialog', dialog => dialog.accept());
    await page.goto('index.html');
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await expect(page.locator('[data-board-wip="spotpears3aidog"]')).toBeVisible();
    await page.locator('button#spotpears3aidog').click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
    const labels = page.locator('.blocklyToolboxCategoryLabel');
    for (const name of ['Legs', 'Lights', 'Microphone', 'Board']) {
        await expect(labels.filter({hasText: new RegExp(`^${name}$`)})).toHaveCount(1);
    }

    await page.evaluate(() => {
        const {ScratchBlocks} = window.__makerblocksTestHooks;
        const d = 'spotpears3aidog';
        const block = (type, inside, next) => `<block type="${d}_${type}">${inside}${
            next ? `<next>${next}</next>` : ''}</block>`;
        const colour = '<value name="COLOR"><shadow type="colour_picker"><field name="COLOUR">#ff0000</field></shadow></value>';
        const number = (name, n) => `<value name="${name}"><shadow type="math_number"><field name="NUM">${n}</field></shadow></value>`;
        const xml = `<xml xmlns="http://www.w3.org/1999/xhtml"><block type="event_whenspotpears3aidogbegin" x="40" y="40"><next>${
            block('legs_wagTail', number('TIMES', 3),
                block('legs_setTail', number('ANGLE', 45),
                    block('lights_setLamp', colour,
                        block('lights_setLight', number('LIGHT', 2) + colour,
                            block('lights_lampOff', '',
                                block('board_setFan', number('PERCENT', 50),
                                    `<block type="control_if"><value name="CONDITION">${block('board_touchButtonWas', '')}</value></block>`))))))
        }</next></block></xml>`;
        ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(xml), ScratchBlocks.getMainWorkspace());
    });
    const code = page.locator('.cm-content').first();
    for (const line of ['wag_tail(3)', 'set_tail(45)', 'set_lamp(0xff0000)', 'set_lamp(0xff0000, 2)', 'set_lamp(0)',
        'set_fan(50)', 'if touch_button(1) == 1:']) {
        await expect(code).toContainText(line);
    }
    await page.screenshot({path: test.info().outputPath('ai-dog.png')});

    // which screen (found by itself unless chosen), which way up, which fan
    await page.getByText('Settings', {exact: true}).click();
    await page.getByTestId('board-menu').click();
    await page.getByTestId('board-settings-item').click();
    await expect(page.getByTestId('board-setting-dog-screen').getByRole('radio')).toHaveCount(3);
    await expect(page.getByTestId('board-setting-dog-screen').getByLabel('Automatic')).toBeChecked();
    await expect(page.getByTestId('board-setting-dog-flip').getByLabel('Normal')).toBeChecked();
    await expect(page.getByTestId('board-setting-dog-fan').getByLabel('No fan')).toBeChecked();
    await page.getByTestId('board-setting-dog-screen').getByText('0.96 inch (SSD1306)')
        .click();
    await expect(page.getByTestId('board-setting-dog-screen').getByLabel('0.96 inch (SSD1306)')).toBeChecked();
    await page.screenshot({path: test.info().outputPath('ai-dog-settings.png')});
    expect(pageErrors).toEqual([]);
});
