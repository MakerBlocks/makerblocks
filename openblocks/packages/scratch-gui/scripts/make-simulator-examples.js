/* global window */
/**
 * Makes the example projects of docs/examples/simulator with the editor itself: chooses the board, loads the packs,
 * puts the blocks down (their setup blocks place and wire the parts), says where everything sits, and saves.
 *
 * node scripts/make-simulator-examples.js      after BUILD_TYPE=dev npx webpack
 */
const fs = require('fs');
const path = require('path');
const {chromium} = require('@playwright/test');
const {MODULES, bestJoin, jointsOf, posesOf} = require('@makerblocks/simulator');

const {addBlocks, blocksOf, chooseDevKit, openEditor, serveBuild} = require('../test/helpers/simulation-page');

const OUT = path.resolve(__dirname, '../../../../docs/examples/simulator');
const D = 'esp32s3devkitc1';

const number = value => `<shadow type="math_number"><field name="NUM">${value}</field></shadow>`;
const text = value => `<shadow type="text"><field name="TEXT">${value}</field></shadow>`;
const value = (name, inside) => `<value name="${name}">${inside}</value>`;
const field = (name, inside) => `<field name="${name}">${inside}</field>`;
/** Blocks one under the other, each given as [type, what is inside]. */
const stack = ([[type, inside], ...rest]) =>
    `<block type="${type}">${inside}${rest.length ? `<next>${stack(rest)}</next>` : ''}</block>`;

const BAR = {y: 24, height: 16};
const loudness = '<block type="data_variable"><field name="VARIABLE" id="loudness">loudness</field></block>';
/** The bar's end: 100 is the whole width of 128 pixels. */
const end = `<block type="operator_multiply">${value('NUM1', number(0) + loudness)}${value('NUM2', number(1.28))
}</block>`;
const rect = (x, y, width, height, isLit) => [`${D}_ssd1306_rect`, field('ENGINE', 1) + value('X', number(0) + x) +
    value('Y', number(y)) + value('W', number(128) + width) + value('H', number(height)) +
    field('COLOUR', isLit ? '16777215' : '0')];
const say = (words, y) => [`${D}_ssd1306_text`,
    field('ENGINE', 1) + value('TEXT', text(words)) + value('X', number(0)) + value('Y', number(y))];

const EXAMPLES = {
    'talk-to-the-devkit': {
        packs: ['drv-ssd1306', 'drv-inmp441', 'c3-header-buzzer'],
        blocks: `<variables><variable type="" id="loudness">loudness</variable></variables>${stack([
            [`event_when${D}begin`, ''],
            [`${D}_ssd1306_setup`, field('ENGINE', 1)],
            [`${D}_mic_setup`, field('SD', 6) + field('SCK', 5) + field('WS', 4)],
            [`${D}_buzzer_setup`, field('N', 1) + value('PIN',
                `<shadow type="${D}_buzzer_menu_pins"><field name="pins">7</field></shadow>`)],
            say('Clap your hands!', 0),
            ['control_forever', `<statement name="SUBSTACK">${stack([
                ['data_setvariableto', field('VARIABLE', 'loudness').replace('>', ' id="loudness">') +
                    value('VALUE', `${text(0)}<block type="${D}_mic_loudness"></block>`)],
                // the lit part and the dark part of the bar: nothing is cleared, so nothing flickers
                rect('', BAR.y, end, BAR.height, true),
                rect(end, BAR.y, '', BAR.height, false),
                ['control_if', `${value('CONDITION', `<block type="${D}_mic_clap"></block>`)
                }<statement name="SUBSTACK">${stack([
                    say('Hello!', 52),
                    [`${D}_buzzer_melody`, field('N', 1) + value('MELODY', text('C5:1 E5:1 G5:1 C6:2')) +
                        value('BPM', number(300))],
                    rect('', 52, '', 8, false)
                ])}</statement>`]
            ])}</statement>`]
        ]).replace('<block ', '<block x="40" y="40" ')}`,
        // [item, module, what it sits on, the spot there, the way it faces]
        build: [
            ['plate-15x9+1', 'plate-15x9'],
            ['board', 'esp32-s3-devkitc-1', 'plate-15x9+1', 'top5.4'],
            ['bracket+1', 'bracket', 'plate-15x9+1', 'top3.11', [0, Math.SQRT1_2, 0, Math.SQRT1_2]],
            ['ssd1306', 'ssd1306', 'bracket+1', 'side.2', [Math.SQRT1_2, 0, 0, Math.SQRT1_2]],
            ['buzzer', 'buzzer', 'plate-15x9+1', 'top8.9'],
            ['inmp441', 'inmp441', 'plate-15x9+1', 'top8.13']
        ]
    }
};

/**
 * Where everything sits.
 * @param {Array<Array>} build - of an example
 * @param {function(string): string} idOf - the id of a wired part in the diagram, by its part
 * @returns {object} an assembly
 */
const assemblyOf = (build, idOf) => {
    const items = [];
    build.forEach(([name, use, on, spot, turn = [0, 0, 0, 1]]) => {
        const id = name.includes('+') || name === 'board' ? name : idOf(name);
        let place = {at: [0, 0, 0], turn};
        if (on) {
            const host = items.find(item => item.id === on);
            const joint = jointsOf(MODULES[host.use]).find(one => one.name === spot);
            const pose = posesOf({version: 1, items}, module => MODULES[module]).get(on);
            place = Object.assign({to: on, spot}, bestJoin(MODULES[use], turn, [0, 0, 0], pose, joint));
        }
        items.push({id, use, place});
    });
    return {version: 1, items};
};

const make = async (page, server, {packs, blocks, build}) => {
    const errors = await openEditor(page, server);
    await chooseDevKit(page);
    for (const pack of packs) {
        await page.evaluate(async id => {
            const {vm} = window.__makerblocksTestHooks;
            const found = await vm.runtime.packResolver({id, source: 'bundled'});
            vm.addBlockPack(found.pack, found.blocks, Object.assign({source: 'bundled'}, found));
        }, pack);
    }
    await blocksOf(page, `${D}_ssd1306_setup`);
    await blocksOf(page, `${D}_mic_setup`);
    await blocksOf(page, `${D}_buzzer_setup`);
    await addBlocks(page, blocks);
    await page.waitForFunction(count => {
        const {wiring} = window.__makerblocksTestHooks.vm.runtime;
        return wiring && wiring.parts.length === count;
    }, packs.length + 1);
    const parts = await page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.wiring.parts);
    const assembly = assemblyOf(build, part => parts.find(one => one.part === part).id);
    const bytes = await page.evaluate(async items => {
        const {vm} = window.__makerblocksTestHooks;
        vm.setAssembly(items);
        return Array.from(new Uint8Array(await (await vm.saveProjectSb3()).arrayBuffer()));
    }, assembly);
    if (errors.length) throw new Error(errors.join('\n'));
    return Buffer.from(bytes);
};

const main = async () => {
    const server = await serveBuild();
    const browser = await chromium.launch();
    try {
        fs.mkdirSync(OUT, {recursive: true});
        for (const [name, example] of Object.entries(EXAMPLES)) {
            const page = await browser.newPage();
            const file = path.join(OUT, `${name}.sb3`);
            fs.writeFileSync(file, await make(page, server, example));
            console.log(`wrote ${path.relative(process.cwd(), file)}`); // eslint-disable-line no-console
            await page.close();
        }
    } finally {
        await browser.close();
        server.close();
    }
};

main().catch(error => {
    console.error(error); // eslint-disable-line no-console
    process.exitCode = 1;
});
