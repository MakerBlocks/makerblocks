// @ts-check
const {test, expect} = require('@playwright/test');
const {
    addBlocks, blocksOf, card, chooseDevKit, openEditor, openTab, serveBuild, wire
} = require('../helpers/simulation-page');

/**
 * OpenBlock / MakerBlocks: what a simulated ESP32-S3-DevKitC-1 shows on a small OLED (docs/design-simulation.md).
 */

/** @type {import('http').Server} */
let server;
test.beforeAll(async () => {
    server = await serveBuild();
});
test.afterAll(() => new Promise(resolve => server.close(resolve)));

const D = 'esp32s3devkitc1';
const BEGIN = `event_when${D}begin`;
const text = value => `<shadow type="text"><field name="TEXT">${value}</field></shadow>`;
const number = value => `<shadow type="math_number"><field name="NUM">${value}</field></shadow>`;

test.describe('MakerBlocks: an OLED on the simulated DevKitC-1', () => {
    const SHOW_HI = `<block type="${D}_ssd1306_text" id="hi" x="400" y="40"><field name="ENGINE">1</field>` +
        `<value name="TEXT">${text('Hi')}</value><value name="X">${number(0)}</value>` +
        `<value name="Y">${number(0)}</value></block>`;

    test('placed on the Wiring tab it brings its blocks and its setup, and shows a text', async ({page}) => {
        const errors = await openEditor(page, server);
        await chooseDevKit(page);
        await addBlocks(page, `<block type="${BEGIN}" id="begin" x="40" y="40"></block>`);
        await openTab(page, 'wiring');
        await page.locator('[data-catalogue-part="ssd1306"]').click();
        await blocksOf(page, `${D}_ssd1306_text`);
        // joined to the board by hand, as any part placed there
        await page.evaluate(() => {
            const {vm} = window.__makerblocksTestHooks;
            const {id} = vm.runtime.wiring.parts.find(({part}) => part === 'ssd1306');
            const pads = {VCC: '3V3', GND: 'GND', SDA: 'IO8', SCL: 'IO9'};
            vm.replaceWiring(Object.assign({}, vm.runtime.wiring, {
                wires: Object.entries(pads).map(([pin, pad], i) => (
                    {id: `w${i}`, from: `${id}:${pin}`, to: `board:${pad}`}))
            }));
        });

        // no block that needs the drawing blocks of a board with a screen; what is there may be uploaded
        const palette = await page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.getBlocksXML()
            .map(({xml}) => xml)
            .join(''));
        expect(palette).toContain('_ssd1306_text"');
        expect(palette).not.toContain('_ssd1306_useOled"');
        await openTab(page, 'code');
        await expect(page.locator('.cm-content').first()).toContainText('makerblocks_screens.Screen(');
        await addBlocks(page, SHOW_HI);
        await page.evaluate(() => {
            const ws = window.__makerblocksTestHooks.ScratchBlocks.getMainWorkspace();
            let last = ws.getBlockById('begin');
            while (last.getNextBlock()) last = last.getNextBlock();
            last.nextConnection.connect(ws.getBlockById('hi').previousConnection);
        });
        await expect(page.locator('.cm-content').first()).toContainText('.text(\'Hi\'');
        expect(await page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.capabilities.uploadBlock().opcodes))
            .toEqual([]);

        await openTab(page, 'simulation');
        await page.getByTestId('simulation-run').click();
        await expect(page.getByTestId('simulated-screen')).toHaveAttribute('d', /^M\d/, {timeout: 20000});
        await expect(page.getByTestId('simulation-circuit-note')).toHaveCount(0);
        await expect(page.getByTestId('simulation-console')).toHaveText('');
        expect(errors).toEqual([]);
    });

    test('a dark screen says why', async ({page}) => {
        const errors = await openEditor(page, server);
        await chooseDevKit(page);
        const power = {'ssd1306-1:VCC': '3V3', 'ssd1306-1:GND': 'GND'};
        await wire(page, ['ssd1306'], {...power, 'ssd1306-1:SDA': 'IO9', 'ssd1306-1:SCL': 'IO8'});
        await blocksOf(page, `${D}_ssd1306_setup`);
        await addBlocks(page, `<block type="${BEGIN}" x="40" y="40"><next><block type="${D}_ssd1306_setup">` +
            '<field name="ENGINE">1</field></block></next></block>');
        await openTab(page, 'simulation');
        await page.getByTestId('simulation-run').click();
        const note = page.getByTestId('simulation-circuit-note');
        await expect(note).toHaveText('ssd1306 1 stays dark: SDA and SCL are the wrong way round.', {timeout: 20000});
        await expect(card(page, 'ssd1306-1').getByTestId('simulated-screen')).toHaveCount(0);
        await wire(page, ['ssd1306'], {'ssd1306-1:SDA': 'IO8', 'ssd1306-1:SCL': 'IO9', 'ssd1306-1:GND': 'GND'});
        await page.getByTestId('simulation-run').click();
        await expect(note).toHaveText('ssd1306 1 stays dark: it has no power. Connect VCC to 3V3 and GND to GND.');
        expect(errors).toEqual([]);
    });
});
