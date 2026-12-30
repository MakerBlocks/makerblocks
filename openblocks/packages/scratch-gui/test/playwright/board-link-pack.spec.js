// MakerBlocks: the Board link pack (packs/board-link): messages between boards. Its events take a typed name, start the
// program by themselves in the Python code, and a board without free pins for a UART greys the blocks that need one.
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

const open = async (page, device) => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    page.on('dialog', dialog => dialog.accept());
    await page.goto('index.html');
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator(`button#${device}`).first()
        .click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
    const overlay = page.locator('.ReactModal__Overlay');
    for (let attempt = 0; attempt < 5 && await overlay.count() > 0; attempt++) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(250);
    }
    return pageErrors;
};

const addPack = async (page, id) => {
    await page.getByTitle('Add Extension').click();
    await page.locator(`button[data-pack-id="${id}"]`).click();
    await expect(page.getByRole('dialog', {name: 'Block packs'})).toHaveCount(0);
};

const addBlocks = (page, xml) => page.evaluate(source => {
    const {ScratchBlocks} = window.__makerblocksTestHooks;
    ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(
        `<xml xmlns="http://www.w3.org/1999/xhtml">${source}</xml>`), ScratchBlocks.getMainWorkspace());
}, xml);

const text = (name, value) => `<value name="${name}"><shadow type="text"><field name="TEXT">${value}</field></shadow></value>`;

test('a program sends messages over two wires and starts when one arrives', async ({page}) => {
    const device = 'esp32s3devkitc1';
    const pageErrors = await open(page, device);
    await addPack(page, 'board-link');
    await addBlocks(page, `<block type="event_when${device}begin" x="40" y="40"><next>` +
        `<block type="${device}_boardLink_setupWire"><field name="N">1</field><field name="TX">17</field>` +
        `<field name="RX">18</field><next><block type="${device}_boardLink_send">${text('NAME', 'speed')}` +
        `${text('VALUE', '50')}<field name="N">1</field></block></next></block></next></block>` +
        '<block type="event_boardLink_message" id="arrives" x="40" y="320"><field name="NAME">speed</field>' +
        '<field name="N">1</field></block>' +
        '<block type="event_boardLink_message" x="40" y="480"><field name="NAME">stop</field>' +
        '<field name="N">1</field></block>');
    const code = page.locator('.cm-content').first();
    await expect(code).toContainText('board_link.setup_wire(1, 17, 18)');
    await expect(code).toContainText('board_link.send(1, \'speed\', \'50\')');
    await expect(code).toContainText('board_link.arrived(1, \'speed\')');

    await expect(code).toContainText('board_link.arrived(1, \'stop\')');
    // Two events of one link: two functions.
    expect((await code.innerText()).match(/def on_message_link_1\w*\(\)/g).filter((name, i, all) => all.indexOf(name) === i))
        .toHaveLength(2);

    // The name in the event is typed, like in a text block.
    await page.locator('[data-id="arrives"] .blocklyEditableField, [data-id="arrives"] .blocklyEditableText').first()
        .click();
    await page.locator('.blocklyHtmlInput').fill('light on');
    await page.keyboard.press('Enter');
    await expect(code).toContainText('board_link.arrived(1, \'light on\')');
    expect(pageErrors).toEqual([]);
});

test('a watch, without pins for a UART, still links by radio', async ({page}) => {
    const device = 'lilygotwatchs3';
    const pageErrors = await open(page, device);
    await addPack(page, 'board-link');
    await addBlocks(page, `<block type="event_when${device}begin" x="40" y="40"><next>` +
        `<block type="${device}_boardLink_setupRadio"><field name="N">1</field><value name="GROUP">` +
        '<shadow type="math_uint8_number"><field name="NUM">7</field></shadow></value></block></next></block>');
    await expect(page.locator('.cm-content').first()).toContainText('board_link.setup_radio(1, 7)');
    expect(pageErrors).toEqual([]);
});
