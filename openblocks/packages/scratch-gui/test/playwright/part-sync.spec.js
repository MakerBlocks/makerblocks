// OpenBlock / MakerBlocks: setup blocks and their parts on the Wiring tab kept in step (lib/wiring/part-sync.js).
const {test, expect} = require('@playwright/test');

// MakerBlocks: the code panel is hidden until shown (src/lib/makerblocks-code-panel.js); these tests use it
test.beforeEach(async ({page}) => {
    await page.addInitScript(() => {
        try {
            localStorage.setItem('makerblocks.codePanel', 'shown');
        } catch (e) {
            // a frame without storage
        }
    });
});

const BOARD = {id: 'board', part: 'spotpear-c3-minitv-144', name: 'C3', x: 0, y: 0};
const GREY = 'makerblocks-unused';

const XML = '<xml xmlns="http://www.w3.org/1999/xhtml">' +
    '<block type="event_whenmakerblocksbegin" x="40" y="40"><next>' +
    '<block type="makerblocks_ioExpander_setup" id="setup2"><field name="N">2</field>' +
    '<value name="ADDRESS"><shadow type="makerblocks_ioExpander_menu_addresses">' +
    '<field name="addresses">0x21</field></shadow></value><field name="ENGINE">1</field><next>' +
    '<block type="makerblocks_ioExpander_writePin" id="write2"><field name="N">2</field><field name="PIN">0</field>' +
    '<value name="LEVEL"><shadow type="makerblocks_ioExpander_menu_levels"><field name="levels">0</field></shadow>' +
    '</value></block></next></block></next></block>' +
    '<block type="event_whenmakerblocksbegin" x="40" y="400"><next>' +
    '<block type="makerblocks_ioExpander_writePin" id="write3"><field name="N">3</field><field name="PIN">1</field>' +
    '<value name="LEVEL"><shadow type="makerblocks_ioExpander_menu_levels"><field name="levels">1</field></shadow>' +
    '</value></block></next></block></xml>';

const openC3 = async page => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    page.on('dialog', dialog => dialog.accept());
    await page.goto('index.html');
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator('button#makerblocks').first()
        .click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
    return pageErrors;
};

// The saved diagram's parts of a kind, with their setup block, settings and the board pads they are wired to.
const expanders = page => page.evaluate(() => {
    const wiring = window.__makerblocksTestHooks.vm.runtime.wiring;
    if (!wiring) return [];
    return wiring.parts.filter(p => p.part === 'pcf8574-module').map(p => ({
        id: p.id,
        block: p.block || null,
        config: p.config || {},
        pads: wiring.wires
            .filter(w => w.from.startsWith(`${p.id}:`) || w.to.startsWith(`${p.id}:`))
            .map(w => (w.from.startsWith('board:') ? w.from : w.to))
            .filter(end => end.startsWith('board:'))
            .sort()
    }));
});

const greyed = (page, id) => page.evaluate(([blockId, reason]) => {
    const block = window.__makerblocksTestHooks.ScratchBlocks.getMainWorkspace().getBlockById(blockId);
    return block ? block.hasDisabledReason(reason) : null;
}, [id, GREY]);

const onWorkspace = (page, fn, arg) => page.evaluate(([source, value]) => {
    const {ScratchBlocks} = window.__makerblocksTestHooks;
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the step to run on the page's workspace
    return new Function('ScratchBlocks', 'ws', 'value', source)(ScratchBlocks, ScratchBlocks.getMainWorkspace(),
        value);
}, [fn, arg]);

// A block's tooltip as it would show.
const tooltipOf = (page, id) => onWorkspace(page, 'const b = ws.getBlockById(value);' +
    'return b ? (typeof b.tooltip === "function" ? b.tooltip() : b.tooltip) : null;', id);

// What the VM runs a greyed block as: null for a skipped statement, false or 0 for a value; undefined when not greyed.
const runsAs = (page, id) => page.evaluate(blockId => {
    const {greyedBlocks} = window.__makerblocksTestHooks.vm.runtime;
    return greyedBlocks.has(blockId) ? {value: greyedBlocks.get(blockId)} : 'runs';
}, id);

// The "when board starts" scripts from the top, each as the types of its blocks.
const beginScripts = page => onWorkspace(page, 'return ws.getTopBlocks(true)' +
    '.filter(h => h.type === "event_whenmakerblocksbegin").map(h => {' +
    'const out = []; for (let b = h.getNextBlock(); b; b = b.getNextBlock()) out.push(b.type); return out; });');

test.describe('Setup blocks and their parts', () => {
    test('a setup block places its part; its address, unplugging and removing it follow; undo brings it back',
        async ({page}) => {
            const pageErrors = await openC3(page);
            // Expander 1 is on the diagram already (a kit, say), which brings the pack.
            await page.evaluate(board => {
                window.__makerblocksTestHooks.vm.replaceWiring({
                    version: 1,
                    parts: [board, {id: 'exp-1', part: 'pcf8574-module', name: 'Expander 1', x: 40, y: 0}],
                    wires: []
                });
            }, BOARD);
            await expect.poll(() => page.evaluate(() =>
                window.__makerblocksTestHooks.vm.runtime.packs.has('pxt-pca8574-pcf8574')), {timeout: 10000})
                .toBe(true);

            await onWorkspace(page, 'ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(value), ws);',
                XML);
            // The setup block of expander 2 placed its module: numbered 2, jumpers for 0x21, on I2C 1, powered.
            await expect.poll(() => expanders(page)).toEqual([
                {id: 'exp-1', block: null, config: {}, pads: []},
                {
                    id: 'pcf8574-module-1',
                    block: 'setup2',
                    config: {expander: 2, chip: 'PCF8574, PCA8574', a2: false, a1: false, a0: true},
                    pads: ['board:3V3', 'board:GND', 'board:IO6', 'board:IO7']
                }
            ]);
            // Expander 3 is set up nowhere: its block is greyed out, says why, and does nothing, uploaded or live.
            await expect.poll(() => greyed(page, 'write3')).toBe(true);
            expect(await greyed(page, 'write2')).toBe(false);
            expect(await tooltipOf(page, 'write3')).toContain(
                'Greyed out: no setup block in a script sets up what this block uses.\n' +
                'A greyed-out block does nothing');
            expect(await tooltipOf(page, 'write2')).not.toContain('Greyed out');
            expect(await runsAs(page, 'write3')).toEqual({value: null});
            expect(await runsAs(page, 'write2')).toBe('runs');
            const code = page.locator('.cm-content').first();
            await expect(code).toContainText('pcf8574.setup(2, 0x21, 1)');
            await expect(code).toContainText('pcf8574.write_pin(2, 0, 0)');
            await expect(code).not.toContainText('pcf8574.write_pin(3');

            // A new address moves the jumpers.
            await onWorkspace(page, 'ws.getBlockById("setup2").getInputTargetBlock("ADDRESS")' +
                '.setFieldValue("0x27", "addresses");');
            await expect.poll(async () => (await expanders(page))[1].config)
                .toEqual({expander: 2, chip: 'PCF8574, PCA8574', a2: true, a1: true, a0: true});

            // Unplugged from its hat, the setup block and the blocks of expander 2 are greyed out, and so is the part.
            await onWorkspace(page, 'const b = ws.getBlockById("setup2"); b.unplug(false); b.moveBy(400, 0);');
            await expect.poll(() => greyed(page, 'setup2')).toBe(true);
            await expect.poll(() => greyed(page, 'write2')).toBe(true);
            expect(await tooltipOf(page, 'setup2')).toContain('this setup block is not in a script');
            expect(await runsAs(page, 'write2')).toEqual({value: null});
            await expect(code).not.toContainText('pcf8574.setup(2');
            await page.getByRole('tablist').getByRole('tab')
                .nth(3)
                .click();
            await expect(page.locator('[data-part="pcf8574-module-1"][data-unused="true"]')).toHaveCount(1);
            // Expander 1 has no setup block: greyed out too.
            await expect(page.locator('[data-part="exp-1"][data-unused="true"]')).toHaveCount(1);
            await page.getByRole('tablist').getByRole('tab')
                .first()
                .click();

            // Removing the setup block removes its part; undo brings both back.
            await onWorkspace(page, 'ws.getBlockById("setup2").dispose(true);');
            await expect.poll(async () => (await expanders(page)).map(e => e.id)).toEqual(['exp-1']);
            await onWorkspace(page, 'ws.undo(false);');
            await expect.poll(async () => (await expanders(page)).map(e => [e.id, e.block])).toEqual([
                ['exp-1', null], ['pcf8574-module-1', 'setup2']
            ]);
            expect((await expanders(page))[1].pads).toEqual(['board:3V3', 'board:GND', 'board:IO6', 'board:IO7']);
            expect(pageErrors).toEqual([]);
        });

    test('a part placed on the Wiring tab gets its setup block; removing the part removes the block', async ({page}) => {
        const pageErrors = await openC3(page);
        await page.evaluate(board => {
            window.__makerblocksTestHooks.vm.replaceWiring({version: 1, parts: [board], wires: []});
        }, BOARD);
        await onWorkspace(page, 'ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(value), ws);',
            '<xml xmlns="http://www.w3.org/1999/xhtml"><block type="event_whenmakerblocksbegin" x="40" y="40">' +
            '</block></xml>');
        await page.getByRole('tablist').getByRole('tab')
            .nth(3)
            .click();
        await expect(page.locator('[data-part="board"]').first()).toBeVisible();
        await page.locator('[data-catalogue-part="pcf8574-module"]').click();
        await expect.poll(async () => (await expanders(page)).map(e => e.id)).toEqual(['pcf8574-module-1']);
        // Its setup block, under "when board starts", for expander 1 at 0x20.
        const setupOf = () => onWorkspace(page, 'const b = ws.getBlocksByType("makerblocks_ioExpander_setup", false)[0];' +
            'return b ? {id: b.id, n: b.getFieldValue("N"), parent: b.getParent() && b.getParent().type, ' +
            'address: b.getInputTargetBlock("ADDRESS").getFieldValue("addresses")} : null;');
        await expect.poll(setupOf).toMatchObject({n: '1', parent: 'event_whenmakerblocksbegin', address: '0x20'});
        const {id} = await setupOf();
        await expect.poll(async () => (await expanders(page))[0].block).toBe(id);
        await expect(page.locator('[data-part="pcf8574-module-1"][data-unused="true"]')).toHaveCount(0);

        // Removed on the Wiring tab (it is still selected): its block goes too.
        await page.getByRole('complementary', {name: 'Details'}).getByRole('button', {name: 'Delete'})
            .click();
        await expect.poll(async () => (await expanders(page)).length).toBe(0);
        await expect.poll(setupOf).toBeNull();
        expect(pageErrors).toEqual([]);
    });

    test('a part placed on the Wiring tab puts its setup block before a loop, after the other setup blocks',
        async ({page}) => {
            const pageErrors = await openC3(page);
            await page.evaluate(board => {
                window.__makerblocksTestHooks.vm.replaceWiring({version: 1, parts: [board], wires: []});
            }, BOARD);
            const addScripts = xml => onWorkspace(page,
                'ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(value), ws);',
                `<xml xmlns="http://www.w3.org/1999/xhtml">${xml}</xml>`);
            await addScripts('<block type="event_whenmakerblocksbegin" x="40" y="40"><next>' +
                '<block type="control_forever"></block></next></block>' +
                '<block type="event_whenmakerblocksbegin" x="40" y="400"></block>');
            const tabs = page.getByRole('tablist').getByRole('tab');
            const placeExpander = async count => {
                await tabs.nth(3).click();
                await expect(page.locator('[data-part="board"]').first()).toBeVisible();
                await page.locator('[data-catalogue-part="pcf8574-module"]').click();
                await expect.poll(async () => (await expanders(page)).length).toBe(count);
                await tabs.first().click();
            };

            // No setup block yet: under the top script's hat, before its loop that never ends.
            await placeExpander(1);
            await expect.poll(() => beginScripts(page)).toEqual([
                ['makerblocks_ioExpander_setup', 'control_forever'],
                []
            ]);

            // A newer script on top does not take the next one: it goes after the other setup blocks.
            await addScripts('<block type="event_whenmakerblocksbegin" x="40" y="-300"></block>');
            await placeExpander(2);
            await expect.poll(() => beginScripts(page)).toEqual([
                [],
                ['makerblocks_ioExpander_setup', 'makerblocks_ioExpander_setup', 'control_forever'],
                []
            ]);
            // Both run: nothing greyed out.
            const setups = await onWorkspace(page,
                'return ws.getBlocksByType("makerblocks_ioExpander_setup", false).map(b => b.id);');
            for (const id of setups) expect(await greyed(page, id)).toBe(false);
            expect(pageErrors).toEqual([]);
        });

    test('a sensor and a NeoPixel strip on the diagram are taken and wired by their setup blocks', async ({page}) => {
        const pageErrors = await openC3(page);
        await page.evaluate(board => {
            window.__makerblocksTestHooks.vm.replaceWiring({
                version: 1,
                parts: [board, {id: 'bme-1', part: 'bme280', name: 'BME280', x: 40, y: 0},
                    {id: 'strip-1', part: 'neopixel', name: 'NeoPixel', x: 80, y: 0}],
                wires: []
            });
        }, BOARD);
        await expect.poll(() => page.evaluate(() => ['drv-bme280', 'c3-header-neopixel']
            .every(id => window.__makerblocksTestHooks.vm.runtime.packs.has(id))), {timeout: 10000}).toBe(true);
        await onWorkspace(page, 'ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(value), ws);',
            '<xml xmlns="http://www.w3.org/1999/xhtml"><block type="event_whenmakerblocksbegin" x="40" y="40"><next>' +
            '<block type="makerblocks_bme280_setup" id="bme"><field name="ENGINE">1</field><next>' +
            '<block type="makerblocks_pixels_init" id="pix"><field name="N">1</field><value name="PIN">' +
            '<shadow type="makerblocks_pixels_menu_pins"><field name="pins">2</field></shadow></value>' +
            '<value name="COUNT"><shadow type="math_number"><field name="NUM">8</field></shadow></value><next>' +
            '<block type="makerblocks_pixels_show" id="show"><field name="N">1</field></block></next></block>' +
            '</next></block></next></block>' +
            '<block type="makerblocks_pixels_clear" id="clear" x="400" y="40"><field name="N">2</field></block></xml>');
        const parts = () => page.evaluate(() => {
            const wiring = window.__makerblocksTestHooks.vm.runtime.wiring;
            return wiring.parts.filter(p => p.id !== 'board').map(p => [p.id, p.block || null,
                wiring.wires.filter(w => w.from.startsWith(`${p.id}:`) || w.to.startsWith(`${p.id}:`)).length]);
        });
        // Taken rather than placed again: the sensor wired to power and bus 1, the strip to power and its pin.
        await expect.poll(parts).toEqual([['bme-1', 'bme', 4], ['strip-1', 'pix', 3]]);
        expect(await greyed(page, 'show')).toBe(false);
        // strip 2 is set up nowhere
        expect(await greyed(page, 'clear')).toBe(true);
        const code = page.locator('.cm-content').first();
        await expect(code).toContainText('_adafruitBme280I2c_1 = ');
        await expect(code).toContainText('_pixels_1 = pixels.Strip(2, 8)');

        // The strip's setup block taken off its hat: the other NeoPixel blocks do nothing.
        await onWorkspace(page, 'const b = ws.getBlockById("pix"); b.unplug(true); b.moveBy(0, 400);');
        await expect.poll(() => greyed(page, 'show')).toBe(true);
        await expect(code).not.toContainText('_pixels_1');
        expect(pageErrors).toEqual([]);
    });
});
