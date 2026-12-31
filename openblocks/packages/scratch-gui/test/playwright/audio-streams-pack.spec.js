// MakerBlocks: the Audio streams pack (packs/audio-streams): its blocks and events make the calls of its driver, and what a
// board cannot do is greyed out.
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

const device = 'spotpears3box';

test('a program plays internet radio through effects and reacts to claps', async ({page}) => {
    const pageErrors = await open(page, device);
    await addPack(page, 'audio-streams');
    await addBlocks(page, `<block type="event_when${device}begin" x="40" y="40"><next>` +
        `<block type="${device}_audioStreams_openWeb"><field name="N">1</field>${text('URL', 'http://example.org/radio.mp3')}<next>` +
        `<block type="${device}_audioEffects_keepBetween"><value name="LOW"><shadow type="math_number"><field name="NUM">300</field>` +
        '</shadow></value><value name="HIGH"><shadow type="math_number"><field name="NUM">3400</field></shadow></value>' +
        `<field name="N">1</field><next><block type="${device}_audioStreams_play"><field name="N">1</field></block></next>` +
        '</block></next></block></next></block>' +
        '<block type="event_streams_ended" x="40" y="320"><field name="N">1</field></block>' +
        '<block type="event_streams_louder" id="loud" x="40" y="420"><field name="N">2</field><field name="LOUDNESS">70</field></block>' +
        '<block type="event_streams_clap" x="40" y="520"><field name="N">2</field></block>');
    const code = page.locator('.cm-content').first();
    await expect(code).toContainText('import streams');
    await expect(code).toContainText('streams.open_web(1, \'http://example.org/radio.mp3\')');
    await expect(code).toContainText('streams.keep_between(1, 300, 3400)');
    await expect(code).toContainText('streams.play(1)');
    await expect(code).toContainText('streams.ended(1)');
    await expect(code).toContainText('streams.louder(2, \'70\')');
    await expect(code).toContainText('streams.clap(2)');
    expect(pageErrors).toEqual([]);
});

test('its native modules for the board\'s processor are uploaded with the driver', async ({page}) => {
    const pageErrors = await open(page, device);
    await addPack(page, 'audio-streams');
    const drivers = await page.evaluate(() => window.__makerblocksTestHooks.vm.programDrivers('import streams\n')
        .map(driver => [driver.path, driver.bytes ? String.fromCharCode(driver.bytes[0]) : typeof driver.text]));
    expect(drivers).toEqual([
        ['/lib/streams.py', 'string'],
        ['/lib/makerblocks_dsp.mpy', 'M'],
        ['/lib/makerblocks_mp3.mpy', 'M']
    ]);
    expect(pageErrors).toEqual([]);
});
