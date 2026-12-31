// @ts-check
const {test, expect} = require('@playwright/test');
const {addBlocks, blocksOf, card, chooseBoard, openEditor, openTab, serveBuild} = require('../helpers/simulation-page');

/**
 * OpenBlock / MakerBlocks: what a person makes of blocks does on the simulated C3 MiniTV what they expect of it: digits
 * typed as a text, colours that variables hold, a script of the stage left in the project, a press while it starts.
 */
let server = null;
test.beforeAll(async () => {
    server = await serveBuild();
});
test.afterAll(() => server.close());

const field = name => `<field name="VARIABLE" id="v-${name}" variabletype="">${name}</field>`;
const text = (name, of) => `<value name="${name}"><shadow type="text"><field name="TEXT">${of}</field></shadow></value>`;
const number = (name, of) => `<value name="${name}"><shadow type="math_number"><field name="NUM">${of}</field></shadow></value>`;
const variable = name => `<block type="data_variable">${field(name)}</block>`;
const value = (name, block) => `<value name="${name}">${block}</value>`;
/** A stack of blocks, each `[type, inside]`. */
const stack = blocks => blocks.reduceRight((next, [type, inside]) =>
    `<block type="${type}">${inside}${next && `<next>${next}</next>`}</block>`, '');
const program = blocks => `<block type="event_whenmakerblocksbegin" x="40" y="40"><next>${stack(blocks)}</next></block>`;
const print = block => ['makerblocks_console_consolePrint', value('TEXT', block)];
const set = (name, of) => ['data_setvariableto', field(name) + of];
const start = page => page.getByTestId('simulation-run').click();

test('digits stay as they were typed, and are numbers where a block calculates', async ({page}) => {
    await openEditor(page, server);
    await chooseBoard(page, 'makerblocks');
    await blocksOf(page, 'makerblocks_console_consolePrint');
    await addBlocks(page, program([
        set('agent', text('VALUE', '007')),
        set('map', text('VALUE', '11100111')),
        print(`<block type="operator_join">${text('STRING1', 'Agent ')}${value('STRING2', variable('agent'))}</block>`),
        print(`<block type="operator_length">${value('STRING', variable('agent'))}</block>`),
        print(`<block type="operator_letter_of">${number('LETTER', 4)}${value('STRING', variable('map'))}</block>`),
        ['data_changevariableby', field('agent') + number('VALUE', 1)],
        print(`<block type="operator_join">${text('STRING1', 'then ')}${value('STRING2', variable('agent'))}</block>`)
    ]));
    await openTab(page, 'simulation');
    await start(page);
    await expect(page.getByTestId('simulation-console')).toContainText('Agent 007\n3\n0\nthen 8', {timeout: 30000});
});

test('a script of the stage does not stop the program, and colours of variables draw', async ({page}) => {
    await openEditor(page, server);
    await chooseBoard(page, 'makerblocks');
    await blocksOf(page, 'makerblocks_console_consolePrint');
    const draw = colour => ['makerblocks_display_drawPixel', number('X', 1) + number('Y', 1) + value('COLOR', colour)];
    await addBlocks(page, `<block type="event_whenflagclicked" x="500" y="40"></block>${program([
        set('ink', text('VALUE', '#ff0000')),
        set('red', text('VALUE', '255')),
        draw(variable('ink')),
        draw(`<block type="makerblocks_display_rgb">${value('RED', variable('red'))}${
            number('GREEN', 0)}${number('BLUE', 0)}</block>`),
        print('<shadow type="text"><field name="TEXT">drawn</field></shadow>')
    ])}`);
    const code = page.locator('.cm-content').first();
    await expect(code).toContainText('# ✗ event_whenflagclicked: This block only works on the stage. A board leaves it out.');
    await expect(code).toContainText('draw_pixel(1, 1, to_color(ink))');
    await expect(code).toContainText('draw_pixel(1, 1, rgb_color(red, 0, 0))');
    await openTab(page, 'simulation');
    await start(page);
    await expect(page.getByTestId('simulation-console')).toContainText('drawn', {timeout: 30000});
});

test('a press while the program starts is heard', async ({page}) => {
    await openEditor(page, server);
    await chooseBoard(page, 'makerblocks');
    const event = 'event_whenmakerblocksbuttonpressed';
    await blocksOf(page, event);
    await addBlocks(page, `<block type="${event}" x="40" y="40"><field name="KEY_OPTION">a</field><next>${
        stack([print('<shadow type="text"><field name="TEXT">heard</field></shadow>')])}</next></block>`);
    await openTab(page, 'simulation');
    const button = card(page, 'board/k1').getByRole('button', {exact: true, name: 'K1'});
    await start(page);
    // at once: the simulator still loads
    await button.click({delay: 100});
    await expect(page.getByTestId('simulation-status')).toHaveText('', {timeout: 30000});
    const console = page.getByTestId('simulation-console');
    await expect(console).toContainText('heard', {timeout: 15000});
    await page.waitForTimeout(1000);
    expect((await console.innerText()).split('heard')).toHaveLength(2);
});
