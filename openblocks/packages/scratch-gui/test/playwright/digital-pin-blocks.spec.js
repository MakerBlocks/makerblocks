// @ts-check
const {test, expect} = require('@playwright/test');

/**
 * The digital pin blocks of the C3 (the common pin set): "read digital pin [PIN]" is a round reporter (0 or 1)
 * and "digital pin [PIN] reads [LEVEL]" the condition (high/low, or any reporter). A project saved before, with
 * "read digital pin" as an `if` condition, opens with "digital pin reads high" in its place (the board's upgrade
 * step 2 -> 3) and generates the same test.
 */

const code = page => page.evaluate(() => window.__makerblocksTestHooks.codeEditorView.state.doc.toString());

test.beforeEach(async ({page}) => {
    // the code panel is hidden until it is first shown; these tests read it
    await page.addInitScript(() => {
        try {
            localStorage.setItem('makerblocks.codePanel', 'shown');
        } catch (e) {
            // a frame without storage
        }
    });
});

test('read digital pin is a round reporter, digital pin reads a condition with a high/low slot', async ({page}) => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    await page.goto('index.html');
    await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
    await page.getByText('No device selected').first()
        .click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator('button#makerblocks').first()
        .click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});

    // the code panel can be there before the board's blocks are in the palette
    await page.waitForFunction(() => {
        const flyout = window.__makerblocksTestHooks.ScratchBlocks.getMainWorkspace().getFlyout();
        const types = flyout.getWorkspace().getTopBlocks(false)
            .map(block => block.type);
        return ['readDigitalPin', 'digitalPinReads', 'readAnalogPin', 'pinTouched']
            .every(name => types.includes(`makerblocks_pin_${name}`));
    });

    const shapes = await page.evaluate(() => {
        const {ScratchBlocks} = window.__makerblocksTestHooks;
        const flyout = ScratchBlocks.getMainWorkspace().getFlyout()
            .getWorkspace();
        const of = type => {
            const block = flyout.getTopBlocks(false).find(b => b.type === type);
            return block && {
                shape: block.getOutputShape(),
                check: block.outputConnection.getCheck(),
                level: type.endsWith('digitalPinReads') ?
                    block.getInputTargetBlock('LEVEL').type :
                    null
            };
        };
        return {
            read: of('makerblocks_pin_readDigitalPin'),
            reads: of('makerblocks_pin_digitalPinReads'),
            analog: of('makerblocks_pin_readAnalogPin'),
            touched: of('makerblocks_pin_pinTouched')
        };
    });
    expect(shapes.read.shape, 'shaped as read analog pin').toBe(shapes.analog.shape);
    expect(shapes.read.check).not.toContain('Boolean');
    expect(shapes.reads.shape, 'shaped as pin is touched').toBe(shapes.touched.shape);
    expect(shapes.reads.check).toEqual(['Boolean']);
    expect(shapes.reads.shape).not.toBe(shapes.read.shape);
    expect(shapes.reads.level).toBe('makerblocks_pin_menu_level');
    expect(pageErrors).toEqual([]);
});

test('a project with read digital pin as a condition opens with digital pin reads high', async ({page}) => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    await page.goto('index.html');
    await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
    await page.getByText('No device selected').first()
        .click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator('button#makerblocks').first()
        .click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});

    const upgrade = await page.evaluate(async () => {
        const {vm} = window.__makerblocksTestHooks;
        const json = JSON.parse(vm.toJSON());
        json.device.blocksVersion = 2;
        const block = (opcode, extra) => ({
            opcode, next: null, parent: null, inputs: {}, fields: {}, shadow: false, topLevel: false, ...extra
        });
        Object.assign(json.targets.find(t => !t.isStage).blocks, {
            hat: block('event_whenmakerblocksbegin', {topLevel: true, x: 40, y: 40, next: 'if'}),
            if: block('control_if', {parent: 'hat', inputs: {CONDITION: [2, 'read']}}),
            read: block('makerblocks_pin_readDigitalPin', {parent: 'if', inputs: {PIN: [1, 'pin']}}),
            pin: block('makerblocks_pin_menu_pins', {parent: 'read', shadow: true, fields: {pins: ['1', null]}})
        });
        await vm.loadProject(JSON.stringify(json));
        return vm.lastProjectUpgrade.applied.map(a => `${a.scope} ${a.from}->${a.to} ${a.changes}`);
    });
    expect(upgrade).toEqual(['board 2->3 1']);
    await expect.poll(() => page.evaluate(() => {
        const {ScratchBlocks} = window.__makerblocksTestHooks;
        const ifBlock = ScratchBlocks.getMainWorkspace().getAllBlocks(false)
            .find(b => b.type === 'control_if');
        const condition = ifBlock && ifBlock.getInputTargetBlock('CONDITION');
        return condition && condition.type;
    })).toBe('makerblocks_pin_digitalPinReads');
    await expect.poll(() => code(page)).toContain('if read_pin(1) == 1:');
    expect(pageErrors).toEqual([]);
});
