// OpenBlock / MakerBlocks: the Arrays pack in the editor: its sockets take arrays and variables only, and a program with
// an array generates Python that indexes it.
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

const packLibrary = page => page.getByRole('dialog', {name: 'Block packs'});

const openPackLibrary = async page => {
    await page.getByTitle('Add Extension').click();
    await expect(packLibrary(page)).toBeVisible();
};

test('array sockets take an array or a variable, not a number; the program indexes it', async ({page}) => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    page.on('dialog', dialog => dialog.accept());
    await page.goto('index.html');
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator('button#makerblocks').first()
        .click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
    await openPackLibrary(page);
    await page.locator('button[data-pack-id="arrays"]').click();
    await expect.poll(() => page.evaluate(() =>
        Boolean(window.__makerblocksTestHooks.ScratchBlocks.Blocks.makerblocks_arrays_get2)), {timeout: 10000}).toBe(true);

    const fits = await page.evaluate(() => {
        const {ScratchBlocks} = window.__makerblocksTestHooks;
        const ws = ScratchBlocks.getMainWorkspace();
        const make = type => ws.newBlock(type);
        const checker = ws.connectionChecker;
        const get2 = make('makerblocks_arrays_get2');
        const socket = get2.getInput('ARRAY').connection;
        const result = {};
        ['makerblocks_arrays_make2', 'makerblocks_arrays_row', 'data_variable', 'operator_add', 'operator_join',
            'makerblocks_arrays_get1'].forEach(type => {
            const block = make(type);
            result[type] = checker.doTypeChecks(block.outputConnection, socket);
            block.dispose();
        });
        // an item is an ordinary value: it goes where a number goes
        const add = make('operator_add');
        result.itemInSum = checker.doTypeChecks(get2.outputConnection, add.getInput('NUM1').connection);
        add.dispose();
        get2.dispose();
        return result;
    });
    expect(fits).toEqual({
        makerblocks_arrays_make2: true,
        makerblocks_arrays_row: true,
        data_variable: true,
        operator_add: false,
        operator_join: false,
        makerblocks_arrays_get1: false,
        itemInSum: true
    });

    await page.evaluate(() => {
        const {ScratchBlocks} = window.__makerblocksTestHooks;
        const xml = '<xml xmlns="http://www.w3.org/1999/xhtml"><variables><variable id="v1" type="">grid</variable>' +
            '</variables><block type="event_whenmakerblocksbegin" x="40" y="40"><next><block type="data_setvariableto">' +
            '<field name="VARIABLE" id="v1">grid</field><value name="VALUE"><shadow type="text"><field name="TEXT">0' +
            '</field></shadow><block type="makerblocks_arrays_make2"></block></value><next>' +
            '<block type="makerblocks_arrays_set2"><value name="ARRAY"><block type="data_variable">' +
            '<field name="VARIABLE" id="v1">grid</field></block></value></block></next></block></next></block></xml>';
        ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(xml), ScratchBlocks.getMainWorkspace());
    });
    const code = page.locator('.cm-content').first();
    await expect(code).toContainText('grid = arrays.make2(8, 8, 0)');
    await expect(code).toContainText('arrays.set2(grid, 1, 1, 0)');
    expect(pageErrors).toEqual([]);
});
