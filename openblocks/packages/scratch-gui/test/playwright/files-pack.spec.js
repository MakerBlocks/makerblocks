// MakerBlocks: the Files and folders pack (packs/files): its blocks make the calls of its driver, a value read from a file goes into the
// Audio streams pack's blocks, and a board says in the app's language why it takes no card module.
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

test('a program reads an MP3 file piece by piece from a card module and plays the pieces', async ({page}) => {
    const device = 'esp32s3devkitc1';
    const pageErrors = await open(page, device);
    await addPack(page, 'files');
    await addPack(page, 'audio-streams');
    const input = (name, block) => `<value name="${name}">${block}</value>`;
    await addBlocks(page, `<block type="event_when${device}begin" x="40" y="40"><next>` +
        `<block type="${device}_files_setupCard"><field name="SCK">12</field><field name="MOSI">11</field>` +
        `<field name="MISO">13</field><field name="CS">10</field><next><block type="${device}_fileContents_open">` +
        `<field name="N">1</field>${text('PATH', '/sd/song.mp3')}<field name="MODE">rb</field><next>` +
        `<block type="control_repeat_until">${input('CONDITION', `<block type="${device}_fileContents_atEnd"><field name="N">1</field></block>`)}` +
        `<statement name="SUBSTACK"><block type="${device}_audioListening_playPiece">${input('PIECE',
            `<block type="${device}_audioListening_decode">${input('BYTES',
                `<block type="${device}_fileContents_read"><value name="COUNT"><shadow type="math_number"><field name="NUM">1024</field>` +
                '</shadow></value><field name="N">1</field></block>')}</block>`)}</block></statement>` +
        '</block></next></block></next></block></next></block>');
    const code = page.locator('.cm-content').first();
    await expect(code).toContainText('files.setup_card(12, 11, 13, 10)');
    await expect(code).toContainText('files.open_file(1, \'/sd/song.mp3\', "rb")');
    await expect(code).toContainText('files.at_end(1)');
    await expect(code).toContainText('streams.play_piece(streams.decode(files.read(1, 1024)))');
    expect(pageErrors).toEqual([]);
});

test('a board with a slot of its own greys the card module, with the reason in the app\'s language', async ({page}) => {
    const pageErrors = await open(page, 'spotpears3box');
    await addPack(page, 'files');
    const reason = () => page.evaluate(() => {
        const {vm} = window.__makerblocksTestHooks;
        const {state, reasons} = vm.runtime.capabilities.report.blocks.spotpears3box_files_setupCard;
        return [state, vm.runtime.sayText ? vm.runtime.sayText(reasons[0].text) : reasons[0].text];
    });
    expect(await reason()).toEqual(['missing', 'Not on this board: This board has a slot of its own: put the card in there.']);
    expect(pageErrors).toEqual([]);
});
