// @ts-check
const {test, expect} = require('@playwright/test');
const {addBlocks, blocksOf, card, chooseBoard, openEditor, openTab, serveBuild} = require('../helpers/simulation-page');

/**
 * OpenBlock / MakerBlocks: the blocks of a colour screen with an ST7789 (packs/drv-st7789), and its picture in the
 * simulation.
 */

/** @type {import('http').Server} */
let server;
test.beforeAll(async () => {
    server = await serveBuild();
});
test.afterAll(() => new Promise(resolve => server.close(resolve)));

const D = 'esp32s3devkitc1';
const SCREEN = `${D}_colourScreen`;

const number = (name, value) =>
    `<value name="${name}"><shadow type="math_number"><field name="NUM">${value}</field></shadow></value>`;
const colour = value =>
    `<value name="COLOR"><shadow type="colour_picker"><field name="COLOUR">${value}</field></shadow></value>`;
/** The blocks given, one below the other. */
const chain = ([[type, inside], ...rest], at = '') =>
    `<block type="${type}"${at}>${inside}${rest.length ? `<next>${chain(rest)}</next>` : ''}</block>`;

/** The colours of a simulated screen at some places, as `#rrggbb`. */
const coloursAt = (screen, places) => screen.evaluate((canvas, all) => all.map(([x, y]) => `#${
    Array.from(canvas.getContext('2d').getImageData(x, y, 1, 1).data.slice(0, 3),
        part => part.toString(16).padStart(2, '0')).join('')}`), places);

test('its blocks place it wired and draw on it; the part follows the level that lights it', async ({page}, info) => {
    const errors = await openEditor(page, server);
    await chooseBoard(page);
    await page.getByTitle('Add Extension').click();
    await page.locator('button[data-pack-id="drv-st7789"]').click();
    await blocksOf(page, `${SCREEN}_setup`);
    const n = '<field name="N">1</field>';
    await addBlocks(page, chain([
        [`event_when${D}begin`, ''],
        [`${D}_engines_enableSpi`, `${n}<field name="CLK">12</field><field name="MOSI">11</field><field name="MISO">None</field>`],
        [`${SCREEN}_setup`, `${n}<field name="PANEL">2.25"</field><field name="SPI">1</field><field name="CS">7</field>` +
            '<field name="DC">4</field><field name="RST">5</field><field name="BL">6</field>'],
        [`${SCREEN}_clear`, n + colour('#0000ff')],
        [`${SCREEN}_rect`, `${n}<field name="FILLED">True</field>${number('X', 200)}${number('Y', 10)}${number('W', 40)}${
            number('H', 30)}${colour('#ff0000')}`],
        [`${SCREEN}_circle`, `${n}<field name="FILLED">True</field>${number('X', 262)}${number('Y', 38)}${number('R', 12)}${
            colour('#00ff00')}`],
        [`${SCREEN}_text`, `${n}<value name="TEXT"><shadow type="text"><field name="TEXT">Hello</field></shadow></value>${
            number('X', 10)}${number('Y', 14)}<field name="SIZE">48</field>${colour('#ffffff')}`]
    ], ' x="40" y="40"'));
    const part = () => page.evaluate(() => {
        const {parts, wires} = window.__makerblocksTestHooks.vm.runtime.wiring || {parts: [], wires: []};
        const {id} = parts.find(({part: name}) => name === 'st7789') || {id: null};
        return [id, wires.filter(({from, to}) => [from, to].some(end => end.startsWith(`${id}:`))).length];
    });
    await expect.poll(part).toEqual([expect.any(String), 8]);
    const [id] = await part();
    await expect(page.locator('.cm-content').first()).toContainText('colour_screen.Screen(');

    await openTab(page, 'simulation');
    const screen = card(page, id).getByTestId('simulated-screen');
    await expect(screen).toHaveCount(0);
    await page.getByTestId('simulation-run').click();
    await expect(screen).toBeVisible({timeout: 20000});
    await expect.poll(() => coloursAt(screen, [[1, 1], [220, 25], [262, 38], [283, 75]]))
        .toEqual(['#0000ff', '#ff0000', '#00ff00', '#0000ff']);
    // "H" of 48 pixels: its left stroke
    expect(await coloursAt(screen, [[16, 36]])).toEqual(['#ffffff']);
    await expect(page.getByTestId('simulation-circuit-note')).toHaveCount(0);
    await page.screenshot({path: info.outputPath('screen.png')});

    await openTab(page, 'code');
    await page.evaluate(screenBlocks => {
        const workspace = window.__makerblocksTestHooks.ScratchBlocks.getMainWorkspace();
        const block = name => workspace.getBlocksByType(`${screenBlocks}_${name}`, false)[0];
        block('setup').setFieldValue('HIGH', 'LIT');
        block('clear').getInputTargetBlock('COLOR')
            .setFieldValue('#ffff00', 'COLOUR');
    }, SCREEN);
    await expect.poll(() => page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.wiring.parts
        .find(({part: name}) => name === 'st7789').config.lit)).toBe('HIGH');
    await openTab(page, 'simulation');
    await page.getByTestId('simulation-run').click();
    await expect.poll(() => coloursAt(screen, [[1, 1]]), {timeout: 20000}).toEqual(['#ffff00']);
    expect(errors).toEqual([]);
});
