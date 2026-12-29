// @ts-check
const fs = require('fs');
const os = require('os');
const path = require('path');
const {test, expect} = require('@playwright/test');
const {addBlocks, blocksOf, card, chooseBoard, openEditor, openTab, serveBuild} = require('../helpers/simulation-page');

/**
 * OpenBlock / MakerBlocks: the C++ of an imported MakeCode extension in the simulator (docs/design-simulation.md): the
 * Pybit's infrared receiver is read by IR.cpp, which is compiled in the page and runs on the simulated micro:bit. The
 * compiler is not in the repository: without a local one (toolchain/clang-wasm-wasm.json) the test is skipped.
 */
const TOOLCHAIN = process.env.MAKERBLOCKS_TOOLCHAIN_DIR_WASM ||
    path.join(os.homedir(), '.cache', 'makerblocks', 'clang-wasm-wasm', 'out');
const FIXTURE = path.resolve(__dirname, '../../../makerblocks-makecode-import/test/fixtures/siyeenove_pxt_pybit');

/** @type {import('http').Server} */
let server;
test.beforeAll(async () => {
    server = await serveBuild();
});
test.afterAll(() => new Promise(resolve => server.close(resolve)));

const serveFolder = (page, pattern, folder) => page.route(pattern, route => {
    const file = path.join(folder, path.basename(new URL(route.request().url()).pathname));
    const headers = {'access-control-allow-origin': '*'};
    return route.fulfill(fs.existsSync(file) ? {status: 200, headers, path: file} : {status: 404, headers, body: ''});
});

const HAT = 'event_mcpybit_irCallBack';

/**
 * Import the Pybit's extension for a micro:bit that sits in a Pybit, and make a program that prints the code of a key.
 * @param {object} page - the page
 * @param {function(string): string} [change] - changes IR.cpp
 * @returns {Promise<{errors: Array<string>, report: string}>} the page's errors, and what the import's report says
 * about the simulation
 */
const importPybit = async (page, change) => {
    const errors = await openEditor(page, server);
    await serveFolder(page, /raw\.githubusercontent\.com\/siyeenove\/pxt_pybit\/HEAD\//, FIXTURE);
    if (change) {
        await page.route(/\/pxt_pybit\/HEAD\/IR\.cpp/, route => route.fulfill({
            headers: {'access-control-allow-origin': '*'},
            body: change(fs.readFileSync(path.join(FIXTURE, 'IR.cpp'), 'utf8'))
        }));
    }
    await serveFolder(page, /\/static\/toolchain\/clang\//, TOOLCHAIN);
    await chooseBoard(page, 'bbcmicrobit');
    await page.getByTitle('Add Extension').click();
    await page.locator('button#addPackFromUrl').click();
    await page.locator('input#addPackUrl').fill('https://github.com/siyeenove/pxt_pybit');
    await page.locator('button#addPackSubmit').click();
    await expect(page.locator('#makecodeReport')).toBeVisible({timeout: 60000});
    const report = await page.locator('#makecodeReport [data-section="simulated"]').textContent();
    await page.locator('button#addPackSubmit').click();
    await page.getByTestId('part-choice-later').click();
    await page.getByRole('dialog', {name: 'Block packs'}).getByRole('button', {name: 'Back'})
        .click();
    await blocksOf(page, HAT);
    await page.evaluate(() => window.__makerblocksTestHooks.vm.replaceWiring({
        version: 1,
        parts: [
            {id: 'board', part: 'bbc-microbit', name: 'micro:bit', x: 0, y: 0},
            {id: 'pybit', part: 'siyeenove-pybit', name: 'Pybit', x: 0, y: 0}
        ],
        wires: [],
        plugs: [{part: 'board', header: 'edge', into: {part: 'pybit', header: 'socket'}}]
    }));
    await addBlocks(page, `<block type="${HAT}" id="hat" x="40" y="40"><next>` +
        '<block type="bbcmicrobit_console_consolePrint" id="print"><value name="TEXT">' +
        '<block type="bbcmicrobit_mcpybit_irValue" id="value"></block></value></block></next></block>');
    return {errors, report};
};

/**
 * What a block of the program says about itself.
 * @param {object} page - the page
 * @param {string} id - the block
 * @returns {Promise<string>} its tooltip
 */
const tooltipOf = (page, id) => page.evaluate(block => String(
    window.__makerblocksTestHooks.ScratchBlocks.getMainWorkspace().getBlockById(block)
        .getTooltip()), id);

test.describe('MakerBlocks: the C++ of a MakeCode extension on the simulated board', () => {
    test.skip(!fs.existsSync(path.join(TOOLCHAIN, 'clang.wasm.gz')), 'no C++ compiler here');
    test.setTimeout(90000);

    test('the Pybit hears the remote control', async ({page}) => {
        const {errors, report} = await importPybit(page);
        expect(report).toContain('nothing is known that keeps its blocks from working');
        expect(await tooltipOf(page, 'hat')).not.toContain('simulation');
        await openTab(page, 'simulation');
        await expect(page.getByTestId('simulation-doubts')).toHaveCount(0);
        await page.getByTestId('simulation-run').click();
        const key = card(page, 'pybit/infrared').getByTitle('Code 0x45');
        const output = page.getByTestId('simulation-console');
        await expect(async () => {
            await key.click({delay: 200});
            await expect(output).toContainText('69', {timeout: 1000});
        }).toPass({timeout: 30000});
        await expect(page.getByText('was not built for this simulation')).toHaveCount(0);
        expect(errors).toEqual([]);
    });

    test('C++ that uses what the simulator lacks: said by the import, the block and the tab, then by the run', async ({page}) => {
        const {report} = await importPybit(page, cpp =>
            cpp.replace('int irCode(){', 'int irCode(){\n    create_fiber(pulse_deal);'));
        const why = 'uses create_fiber, which the simulator does not have';
        expect(report).toContain('on IR receiving');
        expect(report).toContain(why);
        await expect.poll(() => tooltipOf(page, 'hat')).toContain(why);
        // its C++ was not built for a board either: both are said
        expect(await tooltipOf(page, 'hat')).toContain('Needs the MakerBlocks micro:bit firmware');
        expect(await tooltipOf(page, 'value')).not.toContain('simulator');
        await openTab(page, 'simulation');
        await expect(page.getByTestId('simulation-doubts')).toContainText('on IR receiving');
        await expect(page.getByTestId('simulation-doubts')).toContainText(why);
        await page.getByTestId('simulation-run').click();
        await expect(page.getByTestId('simulation-console'))
            .toContainText('calls create_fiber, which the simulator does not have', {timeout: 20000});
    });
});
