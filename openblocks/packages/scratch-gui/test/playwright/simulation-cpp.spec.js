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

test.describe('MakerBlocks: the C++ of a MakeCode extension on the simulated board', () => {
    test.skip(!fs.existsSync(path.join(TOOLCHAIN, 'clang.wasm.gz')), 'no C++ compiler here');

    test('the Pybit hears the remote control', async ({page}) => {
        test.setTimeout(90000);
        const errors = await openEditor(page, server);
        await serveFolder(page, /raw\.githubusercontent\.com\/siyeenove\/pxt_pybit\/HEAD\//, FIXTURE);
        await serveFolder(page, /\/static\/toolchain\/clang\//, TOOLCHAIN);
        await chooseBoard(page, 'bbcmicrobit');
        await page.getByTitle('Add Extension').click();
        await page.locator('button#addPackFromUrl').click();
        await page.locator('input#addPackUrl').fill('https://github.com/siyeenove/pxt_pybit');
        await page.locator('button#addPackSubmit').click();
        await expect(page.locator('#makecodeReport')).toBeVisible({timeout: 60000});
        await page.locator('button#addPackSubmit').click();
        await page.getByTestId('part-choice-later').click();
        await page.getByRole('dialog', {name: 'Block packs'}).getByRole('button', {name: 'Back'})
            .click();
        const HAT = 'event_mcpybit_irCallBack';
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
        await openTab(page, 'simulation');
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
});
