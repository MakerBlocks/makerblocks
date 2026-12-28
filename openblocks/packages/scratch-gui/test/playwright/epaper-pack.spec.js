// MakerBlocks: the e-paper pack (packs/drv-epaper) on a board: its setup block, the SPI bus's enable block and the
// e-Paper Driver HAT on the Wiring tab kept in step, both ways.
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

// Room for a board with 44 pins, its pads far enough apart to be clicked.
test.use({viewport: {width: 1600, height: 1300}});

const HAT = 'waveshare-epaper-driver-hat';

const openDevKit = async page => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    page.on('dialog', dialog => dialog.accept());
    await page.goto('index.html');
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator('button#esp32s3devkitc1').first()
        .click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
    return pageErrors;
};

const onWorkspace = (page, fn, arg) => page.evaluate(([source, value]) => {
    const {ScratchBlocks} = window.__makerblocksTestHooks;
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the step to run on the page's workspace
    return new Function('ScratchBlocks', 'ws', 'value', source)(ScratchBlocks, ScratchBlocks.getMainWorkspace(),
        value);
}, [fn, arg]);

const addBlocks = (page, xml) => onWorkspace(page,
    'ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(value), ws);',
    `<xml xmlns="http://www.w3.org/1999/xhtml">${xml}</xml>`);

// The HATs of the diagram: their setting, whether they have a setup block, and the board pad each pin is wired to.
const hats = page => page.evaluate(() => {
    const {wiring} = window.__makerblocksTestHooks.vm.runtime;
    if (!wiring) return [];
    return wiring.parts.filter(p => p.part.startsWith('waveshare-epaper')).map(p => {
        const pads = {};
        wiring.wires.forEach(w => {
            const [mine, other] = w.from.startsWith(`${p.id}:`) ? [w.from, w.to] : [w.to, w.from];
            if (mine.startsWith(`${p.id}:`) && other.startsWith('board:')) {
                pads[mine.split(':')[1]] = other.split(':')[1];
            }
        });
        return {id: p.id, panel: (p.config || {}).panel, block: p.block || null, pads};
    });
});

// Which revisions of the HAT the diagram has.
const kinds = page => page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.wiring.parts
    .map(p => p.part).filter(id => id.startsWith('waveshare-epaper')));

// A block's fields, wherever in the program it is; null when there is none of its type.
const fieldsOf = (page, type) => onWorkspace(page, `const b = ws.getBlocksByType(value, false)[0];
    if (!b) return null;
    const out = {under: b.getParent() && b.getParent().type};
    b.inputList.forEach(i => i.fieldRow.forEach(f => { if (f.name) out[f.name] = f.getValue(); }));
    return out;`, type);

const TABS = {code: 0, wiring: 3};
const tab = (page, which) => page.getByRole('tablist').getByRole('tab')
    .nth(TABS[which])
    .click();
const pad = (page, ref) => page.locator(`[data-pin="${ref}"]`);
// Draws a wire: one pad, then the other.
const wire = async (page, from, to) => {
    await page.locator('[data-tool="fit"]').click();
    await pad(page, from).click();
    await expect(pad(page, from).locator('xpath=..')).toHaveAttribute('data-pad-state', 'source');
    await pad(page, to).click();
};

const DEVICE = 'esp32s3devkitc1';
const SETUP = `${DEVICE}_epaper_setup`;
const ENABLE = `${DEVICE}_engines_enableSpi`;
const BEGIN = `event_when${DEVICE}begin`;

const openWiring = async page => {
    await tab(page, 'wiring');
    await expect(page.locator('[data-part="board"]').first()).toBeVisible();
};

const placeHat = async (page, part) => {
    await page.locator(`[data-catalogue-part="${part}"]`).click();
    await expect.poll(async () => (await hats(page)).map(h => h.id)).toEqual([`${part}-1`]);
    await page.locator('[data-tool="fit"]').click();
};

test.describe('The e-paper pack', () => {
    test('a HAT placed and wired on the Wiring tab gets its setup block and the enable block of its SPI bus',
        async ({page}) => {
            const pageErrors = await openDevKit(page);
            await addBlocks(page, `<block type="${BEGIN}" x="40" y="40"></block>`);
            await openWiring(page);
            await placeHat(page, HAT);
            await expect.poll(() => fieldsOf(page, SETUP)).toMatchObject({N: '1', PANEL: '–', under: BEGIN});
            await expect.poll(async () => Boolean((await hats(page))[0].block)).toBe(true);
            expect(await fieldsOf(page, ENABLE)).toBeNull();

            // The panel chosen in the part's details.
            await page.locator('select:has(option[value=\'7.5" V2\'])').selectOption('7.5" V2');
            await expect.poll(async () => (await fieldsOf(page, SETUP)).PANEL).toBe('7.5" V2');

            const hat = `${HAT}-1`;
            await wire(page, `${hat}:VCC`, 'board:3V3');
            await wire(page, `${hat}:GND`, 'board:GND');
            await wire(page, `${hat}:CLK`, 'board:IO12');
            expect(await fieldsOf(page, ENABLE)).toBeNull();
            await wire(page, `${hat}:DIN`, 'board:IO11');
            // Both of the bus's wires are there: SPI #1 is enabled on them, before the setup block.
            await expect.poll(() => fieldsOf(page, ENABLE)).toMatchObject({N: '1', CLK: '12', MOSI: '11', under: BEGIN});
            await expect.poll(() => fieldsOf(page, SETUP)).toMatchObject({SPI: '1', under: ENABLE});
            await wire(page, `${hat}:CS`, 'board:IO10');
            await wire(page, `${hat}:PWR`, 'board:IO6');
            await expect.poll(() => fieldsOf(page, SETUP)).toMatchObject({CS: '10', PWR: '6'});
            await wire(page, `${hat}:DC`, 'board:IO9');
            await wire(page, `${hat}:RST`, 'board:IO8');
            await wire(page, `${hat}:BUSY`, 'board:IO7');
            await expect.poll(() => fieldsOf(page, SETUP)).toMatchObject({DC: '9', RST: '8', BUSY: '7'});

            await tab(page, 'code');
            const code = page.locator('.cm-content').first();
            await expect(code).toContainText('enable_spi(1, 12, 11, None, 1000000)');
            await expect(code).toContainText('_epaper_1 = epaper.EPaper(\'7.5" V2\', spi(1), 10, 9, 8, 7, 6)');
            const text = await code.innerText();
            expect(text.indexOf('enable_spi(')).toBeLessThan(text.indexOf('epaper.EPaper('));

            // The bus moved in the enable block: the wires follow.
            await onWorkspace(page, 'ws.getBlocksByType(value, false)[0].setFieldValue("13", "CLK");', ENABLE);
            await expect.poll(async () => (await hats(page))[0].pads)
                .toMatchObject({CLK: 'IO13', DIN: 'IO11', CS: 'IO10', PWR: 'IO6'});
            // PWR without a pin: to the supply.
            await onWorkspace(page, 'ws.getBlocksByType(value, false)[0].setFieldValue("None", "PWR");', SETUP);
            await expect.poll(async () => (await hats(page))[0].pads.PWR).toBe('3V3');

            // Set up in the program, before the bus is enabled: placed, powered, and wired to the bus once there is one.
            await addBlocks(page, `<block type="${BEGIN}" x="400" y="40"><next><block type="${SETUP}" id="again">` +
                '<field name="N">2</field><field name="PANEL">2.9" V2</field><field name="SPI">2</field>' +
                '<field name="CS">7</field><field name="DC">4</field><field name="RST">3</field>' +
                '<field name="BUSY">1</field><field name="PWR">None</field></block></next></block>');
            await expect.poll(async () => (await hats(page)).slice(1)).toEqual([{
                id: expect.any(String),
                panel: '2.9" V2',
                block: 'again',
                pads: {VCC: '3V3', GND: 'GND', PWR: '3V3', CS: 'IO7', DC: 'IO4', RST: 'IO3', BUSY: 'IO1'}
            }]);
            await addBlocks(page, `<block type="${BEGIN}" x="800" y="40"><next><block type="${ENABLE}">` +
                '<field name="N">2</field><field name="CLK">14</field><field name="MOSI">15</field>' +
                '<field name="MISO">None</field></block></next></block>');
            await expect.poll(async () => (await hats(page))[1].pads).toMatchObject({CLK: 'IO14', DIN: 'IO15'});
            expect((await hats(page))[0].pads).toMatchObject({CLK: 'IO13', DIN: 'IO11'});

            // The first setup block removed: so is its HAT, and only that.
            await onWorkspace(page, 'ws.getBlocksByType(value, false).find(b => b.id !== "again").dispose(true);', SETUP);
            await expect.poll(async () => (await hats(page)).map(h => h.block)).toEqual(['again']);
            expect(pageErrors).toEqual([]);
        });

    test('the older HAT has no PWR pin and gets the same setup block', async ({page}) => {
        const pageErrors = await openDevKit(page);
        await openWiring(page);
        await placeHat(page, `${HAT}-rev2-2`);
        await expect.poll(() => fieldsOf(page, SETUP)).toMatchObject({N: '1', HAT: `${HAT}-rev2-2`, PWR: 'None'});
        await expect.poll(async () => Boolean((await hats(page))[0].block)).toBe(true);
        expect(pageErrors).toEqual([]);
    });

    test('the revision chosen in the setup block swaps the HAT on the diagram, and one undo brings it back',
        async ({page}) => {
            const pageErrors = await openDevKit(page);
            await addBlocks(page, `<block type="${BEGIN}" x="40" y="40"></block>`);
            await openWiring(page);
            await placeHat(page, HAT);
            // Both menus name a panel with its pixels.
            await expect(page.locator('option[value=\'5.65" (F)\']')).toHaveText('5.65" (F) 600×448');
            await page.locator('select:has(option[value=\'5.65" (F)\'])').selectOption('5.65" (F)');
            await expect.poll(() => fieldsOf(page, SETUP)).toMatchObject({HAT, PANEL: '5.65" (F)'});
            await tab(page, 'code');
            await onWorkspace(page, 'ws.getBlocksByType(value, false)[0].setFieldValue("6", "PWR");', SETUP);
            await expect.poll(async () => (await hats(page))[0].pads.PWR).toBe('IO6');
            expect(await onWorkspace(page, 'return ws.getBlocksByType(value, false)[0].getField("PANEL").getText();',
                SETUP)).toBe('5.65" (F) 600×448');

            await onWorkspace(page, `const b = ws.getBlocksByType(value, false)[0];
                ScratchBlocks.Events.setGroup(true);
                b.setFieldValue("${HAT}-rev2-2", "HAT");
                ScratchBlocks.Events.setGroup(false);`, SETUP);
            await expect.poll(async () => (await kinds(page))).toEqual([`${HAT}-rev2-2`]);
            await expect.poll(() => fieldsOf(page, SETUP)).toMatchObject({PANEL: '5.65" (F)', PWR: 'None'});
            expect((await hats(page))[0]).toMatchObject({panel: '5.65" (F)'});
            expect((await hats(page))[0].pads.PWR).toBeUndefined();

            await onWorkspace(page, 'ws.undo(false);');
            await expect.poll(async () => (await kinds(page))).toEqual([HAT]);
            await expect.poll(() => fieldsOf(page, SETUP)).toMatchObject({HAT, PWR: '6'});
            await expect.poll(async () => (await hats(page))[0].pads.PWR).toBe('IO6');
            expect(pageErrors).toEqual([]);
        });
});
