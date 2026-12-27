// @ts-check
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

/**
 * OpenBlock / MakerBlocks: the I/O expander (pxt/pca8574-pcf8574 for MakeCode, the pack pxt-pca8574-pcf8574 here).
 * Placing its module on the wiring diagram loads the pack, so the "I/O expander" blocks are in the palette; the
 * blocks, the "when pin changes" and "when an input changes" hats with them, make the Python the driver expects.
 */

const XML = '<xml xmlns="http://www.w3.org/1999/xhtml">' +
    '<block type="event_whenmakerblocksbegin" x="40" y="40"><next>' +
    '<block type="makerblocks_ioExpander_setup"><field name="N">2</field>' +
    '<value name="ADDRESS"><shadow type="makerblocks_ioExpander_menu_addresses"><field name="addresses">0x20</field>' +
    '</shadow><block type="makerblocks_ioExpander_address"><field name="CHIP">0x38</field><field name="A2">0</field>' +
    '<field name="A1">0</field><field name="A0">1</field></block></value><field name="ENGINE">1</field><next>' +
    '<block type="makerblocks_ioExpander_setMode"><field name="N">2</field><field name="PIN">5</field>' +
    '<field name="MODE">in</field><next>' +
    '<block type="makerblocks_ioExpander_interrupt"><field name="N">2</field><value name="INT">' +
    '<shadow type="makerblocks_ioExpander_menu_boardPins"><field name="boardPins">4</field></shadow></value><next>' +
    '<block type="makerblocks_ioExpander_writePin"><field name="N">2</field><field name="PIN">0</field>' +
    '<value name="LEVEL"><shadow type="makerblocks_ioExpander_menu_levels"><field name="levels">0</field></shadow>' +
    '</value></block></next></block></next></block></next></block></next></block>' +
    '<block type="event_ioExpander_pinChanges" x="40" y="300"><field name="N">2</field><field name="PIN">5</field>' +
    '<next><block type="makerblocks_ioExpander_togglePin"><field name="N">2</field><field name="PIN">0</field>' +
    '</block></next></block>' +
    '<block type="event_ioExpander_inputChanges" x="40" y="500"><field name="N">2</field>' +
    '<next><block type="makerblocks_ioExpander_writeAll"><field name="N">2</field><value name="VALUE">' +
    '<shadow type="math_uint8_number"><field name="NUM">255</field></shadow></value></block></next></block></xml>';

test.describe('I/O expander (PCF8574, PCA8574)', () => {
    test('placing the module brings its blocks, and they make the driver\'s Python', async ({page}) => {
        const pageErrors = [];
        page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
        await page.goto('index.html');
        await page.getByText('No device selected').click();
        await page.getByTestId('choose-offline-board').click();
        await page.locator('button#makerblocks').first()
            .click();
        await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});

        // no expander blocks before the part is placed
        await expect(page.getByRole('treeitem', {name: 'I/O expander'})).toHaveCount(0);
        await page.evaluate(() => {
            window.__makerblocksTestHooks.vm.replaceWiring({
                version: 1,
                parts: [
                    {id: 'board', part: 'spotpear-c3-minitv-144', name: 'C3', x: 0, y: 0},
                    {id: 'exp-1', part: 'pcf8574-module', name: 'Expander 1', x: 40, y: 0}
                ],
                wires: []
            });
        });
        await expect.poll(() => page.evaluate(() =>
            window.__makerblocksTestHooks.vm.runtime.packs.has('pxt-pca8574-pcf8574')), {timeout: 10000}).toBe(true);
        await expect(page.getByRole('treeitem', {name: 'I/O expander'})).toHaveCount(1);

        await page.evaluate(xml => {
            const {ScratchBlocks} = window.__makerblocksTestHooks;
            const ws = ScratchBlocks.getMainWorkspace();
            ws.clear();
            ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(xml), ws);
        }, XML);
        const code = page.locator('.cm-content').first();
        await expect(code).toContainText('import pcf8574');
        await expect(code).toContainText('pcf8574.setup(2, pcf8574.address(0x38, 0, 0, 1), 1)');
        await expect(code).toContainText('pcf8574.mode(2, 5, \'in\')');
        await expect(code).toContainText('pcf8574.write_pin(2, 0, 0)');
        await expect(code).toContainText('def on_expander_2_pin_5_changes():');
        await expect(code).toContainText('pcf8574.toggle_pin(2, 0)');
        await expect(code).toContainText('if pcf8574.changed(2, 5):');
        await expect(code).toContainText('pcf8574.interrupt(2, 4)');
        await expect(code).toContainText('def on_expander_2_input_changes():');
        await expect(code).toContainText('if pcf8574.input_changed(2):');
        expect(pageErrors).toEqual([]);
    });

    test('a wired expander\'s pins are in "set digital pin", and the program sets the expander up', async ({page}) => {
        const pageErrors = [];
        page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
        await page.goto('index.html');
        await page.getByText('No device selected').click();
        await page.getByTestId('choose-offline-board').click();
        await page.locator('button#makerblocks').first()
            .click();
        await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
        await page.evaluate(() => {
            const wire = (id, from, to) => ({id, from, to});
            window.__makerblocksTestHooks.vm.replaceWiring({
                version: 1,
                parts: [
                    {id: 'board', part: 'spotpear-c3-minitv-144', name: 'C3', x: 0, y: 0},
                    {
                        id: 'exp-1',
                        part: 'pcf8574-module',
                        name: 'Expander 1',
                        x: 40,
                        y: 0,
                        config: {chip: 'PCF8574A, PCA8574A', a0: true}
                    }
                ],
                wires: [wire('w1', 'exp-1:SDA', 'board:IO6'), wire('w2', 'exp-1:SCL', 'board:IO7'),
                    wire('w3', 'exp-1:VCC', 'board:3V3'), wire('w4', 'exp-1:GND', 'board:GND')]
            });
        });
        await expect.poll(() => page.evaluate(() =>
            window.__makerblocksTestHooks.vm.runtime.packs.has('pxt-pca8574-pcf8574')), {timeout: 10000}).toBe(true);
        // the pin menu of the board's blocks offers the expander's pins; the address menu its address
        const menus = await page.evaluate(() => {
            const device = window.__makerblocksTestHooks.vm.extensionManager.loadedDeviceObject();
            const info = device.getInfo();
            const items = (category, menu) => device[info.find(c => c.id === category).menus[menu].items]();
            return {
                pins: items('pin', 'pins').map(item => (typeof item === 'string' ? item : item.text)),
                address: items('ioExpander', 'addresses')[0]
            };
        });
        expect(menus.pins).toContain('Expander 1.P3');
        expect(menus.address).toEqual({text: '0x39 (Expander 1)', value: '0x39'});

        await page.evaluate(xml => {
            const {ScratchBlocks} = window.__makerblocksTestHooks;
            const ws = ScratchBlocks.getMainWorkspace();
            ws.clear();
            ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(xml), ws);
        }, '<xml xmlns="http://www.w3.org/1999/xhtml">' +
            '<block type="event_whenmakerblocksbegin" x="40" y="40"><next>' +
            // The expander's setup block (it takes Expander 1 on the diagram), then a board pin block on its P3.
            '<block type="makerblocks_ioExpander_setup"><field name="N">1</field><value name="ADDRESS">' +
            '<shadow type="makerblocks_ioExpander_menu_addresses"><field name="addresses">0x39</field></shadow>' +
            '</value><field name="ENGINE">1</field><next>' +
            '<block type="makerblocks_pin_setDigitalOutput"><value name="PIN"><shadow type="makerblocks_pin_menu_pins">' +
            '<field name="pins">@exp-1:P3</field></shadow></value><value name="LEVEL">' +
            '<shadow type="makerblocks_pin_menu_level"><field name="level">0</field></shadow></value></block>' +
            '</next></block></next></block></xml>');
        const code = page.locator('.cm-content').first();
        await expect(code).toContainText('import pcf8574');
        await expect(code).toContainText('pcf8574.setup(1, 0x39, 1)');
        await expect(code).toContainText('pcf8574.write_pin(1, 3, 0)');
        // the setup block took the part on the diagram, rather than placing another
        expect(await page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.wiring.parts
            .filter(p => p.part === 'pcf8574-module').map(p => p.id))).toEqual(['exp-1']);
        expect(pageErrors).toEqual([]);
    });
});
