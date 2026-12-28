// MakerBlocks: the distance sensor, colour sensor and motor packs on an ESP32-S3 board: their blocks appear, make their
// Python, and the two sensors' setup blocks and parts come together.
const {test, expect} = require('@playwright/test');

test.use({viewport: {width: 1600, height: 1300}});

test.beforeEach(async ({page}) => {
    await page.addInitScript(() => {
        try {
            localStorage.setItem('makerblocks.codePanel', 'shown');
        } catch (e) {
            // a frame without storage
        }
    });
});

const DEVICE = 'esp32s3devkitc1';
const BEGIN = `event_when${DEVICE}begin`;

const openDevKit = async page => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    page.on('dialog', dialog => dialog.accept());
    await page.goto('index.html');
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator(`button#${DEVICE}`).first()
        .click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
    const overlay = page.locator('.ReactModal__Overlay');
    for (let attempt = 0; attempt < 5 && await overlay.count() > 0; attempt++) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(250);
    }
    return pageErrors;
};

const addPack = async (page, id) => {
    await page.getByTitle('Add Extension').click();
    await page.locator(`button[data-pack-id="${id}"]`).click();
    await expect(page.getByRole('dialog', {name: 'Block packs'})).toHaveCount(0);
};

// A script under "when board starts" of the palette's own blocks, each as it comes; values are printed.
const useBlocks = (page, types) => page.evaluate(([device, begin, list]) => {
    const {ScratchBlocks} = window.__makerblocksTestHooks;
    const ws = ScratchBlocks.getMainWorkspace();
    const palette = ws.getFlyout().getWorkspace();
    const make = type => {
        const shown = palette.getTopBlocks(false).find(b => b.type === `${device}_${type}`);
        if (!shown) throw new Error(`${type} is not in the palette`);
        return ScratchBlocks.serialization.blocks.append(ScratchBlocks.serialization.blocks.save(shown), ws);
    };
    let last = ws.getBlocksByType(begin, false)[0] ||
        ScratchBlocks.serialization.blocks.append({type: begin, x: 40, y: 40}, ws);
    list.forEach(type => {
        let block = make(type);
        if (block.outputConnection) {
            const print = make('console_consolePrint');
            print.getInput('TEXT').connection.connect(block.outputConnection);
            block = print;
        }
        last.nextConnection.connect(block.previousConnection);
        last = block;
    });
}, [DEVICE, BEGIN, types]);

const code = page => page.evaluate(() => {
    const {codeEditorView} = window.__makerblocksTestHooks;
    return codeEditorView ? codeEditorView.state.doc.toString() : '';
});

// The placed parts but the board, each with the board pad each of its pins is wired to.
const placed = page => page.evaluate(() => {
    const {wiring} = window.__makerblocksTestHooks.vm.runtime;
    return Object.fromEntries((wiring ? wiring.parts : []).filter(p => p.id !== 'board').map(p => {
        const pads = {};
        wiring.wires.forEach(w => [[w.from, w.to], [w.to, w.from]].forEach(([mine, other]) => {
            if (mine.startsWith(`${p.id}:`) && other.startsWith('board:')) pads[mine.split(':')[1]] = other.split(':')[1];
        }));
        return [p.part, pads];
    }));
});

test('the distance and colour sensors: their blocks, their Python, and the parts they place', async ({page}) => {
    const pageErrors = await openDevKit(page);
    await addPack(page, 'drv-hcsr04');
    await addPack(page, 'drv-tcs34725');
    await useBlocks(page, ['sonar_setup', 'colour_setup', 'sonar_distance', 'sonar_isNearer', 'colour_white', 'colour_sees',
        'colour_value']);
    await expect.poll(() => placed(page)).toEqual({
        'hc-sr04': {VCC: '3V3', TRIG: 'IO1', ECHO: 'IO4', GND: 'GND'},
        'tcs34725': {VIN: '3V3', GND: 'GND', SCL: 'IO9', SDA: 'IO8'}
    });
    for (const line of [
        '_hcsr04_1 = hcsr04.HCSR04(1, 4)', '_colour_1 = tcs34725.TCS34725(i2c(1))', 'print(_hcsr04_1.distance())',
        'print(_hcsr04_1.is_nearer(20))', '_colour_1.white()', "print(_colour_1.sees('red'))", "print(_colour_1.value('red'))"
    ]) await expect.poll(() => code(page)).toContain(line);
    expect(pageErrors).toEqual([]);
});

test('the VL53L0X, whose driver is fetched, is among the packs for the board', async ({page}) => {
    await openDevKit(page);
    await page.getByTitle('Add Extension').click();
    await expect(page.locator('button[data-pack-id="drv-vl53l0x"]')).toBeVisible();
});

test('the motors: their blocks and Python, and pin menus that name what is wired to a pin', async ({page}) => {
    const pageErrors = await openDevKit(page);
    await addPack(page, 'drv-dc-motor');
    await useBlocks(page, ['dcmotor_setup', 'dcmotor_otherWay', 'dcmotor_turn', 'dcmotor_stop', 'dcmotor_drive',
        'dcmotor_steer', 'dcmotor_stopDriving']);
    for (const line of [
        'dcmotor.setup(1, 5, 10)', 'dcmotor.other_way(2)', 'dcmotor.turn(1, 50)', "dcmotor.stop(1, 'brake')",
        'dcmotor.drive(50, 50)', "dcmotor.steer('forward', 50)", 'dcmotor.stop_driving()'
    ]) await expect.poll(() => code(page)).toContain(line);

    await page.getByRole('tablist').getByRole('tab')
        .nth(3)
        .click();
    await page.locator('[data-catalogue-part="drv8833"]').click();
    await page.locator('[data-catalogue-part="l298n"]').click();
    for (const [from, to] of [['drv8833-1:AIN1', 'board:IO5'], ['l298n-1:IN1', 'board:IO10']]) {
        await page.locator('[data-tool="fit"]').click();
        await page.locator(`[data-pin="${from}"]`).click();
        await page.locator(`[data-pin="${to}"]`).click();
    }
    await expect.poll(async () => (await placed(page)).l298n).toEqual({IN1: 'IO10'});
    await page.getByRole('tablist').getByRole('tab')
        .nth(0)
        .click();
    const options = await page.evaluate(type => window.__makerblocksTestHooks.ScratchBlocks.getMainWorkspace()
        .getBlocksByType(type, false)[0].getField('A')
        .getOptions(false)
        .map(([text]) => text), `${DEVICE}_dcmotor_setup`);
    expect(options).toEqual(expect.arrayContaining([
        expect.stringMatching(/^IO5 : AIN1@DRV8833/), expect.stringMatching(/^IO10 : IN1@L298N/)
    ]));
    expect(pageErrors).toEqual([]);
});
