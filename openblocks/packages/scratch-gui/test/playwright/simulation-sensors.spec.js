// @ts-check
const {test, expect} = require('@playwright/test');
const {
    card, chooseDevKit, openEditor, openTab, serveBuild, typeProgram, wire
} = require('../helpers/simulation-page');

/**
 * OpenBlock / MakerBlocks: sensors on the Simulation tab (docs/design-simulation.md): what they measure in the 3D
 * world, what the person sets instead, and the lamps and mats they see.
 */
test.describe('Simulated sensors', () => {
    let server;
    test.beforeAll(async () => {
        server = await serveBuild();
    });
    test.afterAll(() => server.close());

    const setAssembly = (page, assembly) => page.evaluate(made => {
        const {vm} = window.__makerblocksTestHooks;
        vm.setAssembly(made);
        vm.emit('ASSEMBLY_LOADED', made);
    }, assembly);
    const readAssembly = page => page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.assembly);
    const at = (x, y, z) => ({at: [x, y, z], turn: [0, 0, 0, 1]});
    const free = (id, use, place, more = {}) => Object.assign({id, use, place}, more);

    test('a light sensor: the lamp of the world, and a brightness set by hand', async ({page}) => {
        test.setTimeout(60000);
        const errors = await openEditor(page, server);
        await chooseDevKit(page);
        await wire(page, ['photoresistor'], {
            'photoresistor-1:VCC': '3V3', 'photoresistor-1:GND': 'GND', 'photoresistor-1:S': 'IO4'
        });
        await typeProgram(page, [
            'from machine import ADC, Pin',
            'from time import sleep',
            'light = ADC(Pin(4), atten=ADC.ATTN_11DB)',
            'before = None',
            'while True:',
            '    volts = round(light.read_uv() / 1000000, 1)',
            '    if volts != before:',
            '        print(volts)',
            '        before = volts',
            '    sleep(0.1)'
        ]);
        await setAssembly(page, {
            version: 1,
            light: 0,
            items: [
                free('board', 'esp32-s3-devkitc-1', at(-100, 0, 0)),
                free('photoresistor-1', 'photoresistor', at(0, 0, 0)),
                free('bulb+1', 'bulb.30x48x30', at(60, 0, 0), {brightness: 100})
            ]
        });
        await openTab(page, 'simulation');
        await page.getByTestId('simulation-run').click();
        const readout = card(page, 'photoresistor-1').getByTestId('simulation-readout');
        await expect(readout).toContainText(/[1-9][\d,]* lx/);
        const output = page.getByTestId('simulation-console');
        await expect(output).toHaveText(/^[0-2]\.\d\s*$/);
        // set by hand: dark, and then as bright as the sun
        await readout.getByTestId('simulation-sensor-source').selectOption('hand');
        const slider = readout.getByRole('slider', {name: 'Reading of photoresistor 1'});
        await slider.fill('0');
        await expect(readout).toContainText('0 lx');
        await expect(output).toHaveText(/3\.\d\s*$/);
        await slider.fill('4');
        await expect(readout).toContainText('10,000 lx');
        await expect(output).toHaveText(/0\.\d\s*$/);
        // once each: the lamp, the dark, the sun
        expect((await output.textContent()).trim().split(/\s+/)).toHaveLength(3);
        await expect(page.getByText('Nothing gives these pins a level')).toHaveCount(0);
        await page.getByTestId('simulation-stop').click();
        expect(errors).toEqual([]);
    });

    test('a mat with a picture of one’s own, seen by a line sensor, and a random start', async ({page}) => {
        test.setTimeout(90000);
        const errors = await openEditor(page, server);
        await chooseDevKit(page);
        await wire(page, ['tcrt5000'], {
            'tcrt5000-1:VCC': '3V3', 'tcrt5000-1:GND': 'GND', 'tcrt5000-1:DO': 'IO5'
        });
        await typeProgram(page, [
            'from machine import Pin',
            'print("dark" if Pin(5, Pin.IN).value() else "light")'
        ]);
        await setAssembly(page, {
            version: 1,
            items: [
                free('board', 'esp32-s3-devkitc-1', at(-150, 0, 0)),
                // its eye looks down from above the mat
                free('tcrt5000-1', 'tcrt5000', at(0, 6, 0), {fixed: true}),
                free('mat+1', 'mat.200x1x200', at(0, 0, 0), {picture: 'plain'}),
                free('sphere+1', 'sphere.30x30x30', at(150, 0, 0))
            ]
        });
        await openTab(page, 'simulation');
        await page.getByTestId('simulation-3d').click();
        await page.locator('[data-testid=simulation-world][data-ready=true]').waitFor();
        const output = page.getByTestId('simulation-console');
        const status = page.getByTestId('simulation-status');
        await page.getByTestId('simulation-run').click();
        await expect(status).toHaveText('The program is at its end');
        await expect(output).toHaveText(/light\s*$/);

        await page.getByTestId('simulation-build-button').click();
        const chosen = page.getByTestId('simulation-build').getByRole('combobox')
            .first();
        await chosen.selectOption('mat+1');
        // black all over
        const black = await page.evaluate(() => {
            const canvas = document.createElement('canvas');
            Object.assign(canvas, {width: 700, height: 700});
            canvas.getContext('2d').fillRect(0, 0, 700, 700);
            return canvas.toDataURL('image/png').split(',')[1];
        });
        await page.getByTestId('simulation-picture-file').setInputFiles(
            {name: 'black.png', mimeType: 'image/png', buffer: Buffer.from(black, 'base64')});
        await expect.poll(async () => (await readAssembly(page)).items[2].picture).toMatch(/^own\./);
        const {items, pictures} = await readAssembly(page);
        expect(pictures[items[2].picture.split('.')[1]]).toMatch(/^data:image\/(webp|png);base64,/);
        await chosen.selectOption('sphere+1');
        await page.getByTestId('simulation-scatter').fill('100');
        await page.getByTestId('simulation-run').click();
        await expect(output).toHaveText(/dark\s*$/);
        // where it is built stays the same
        expect((await readAssembly(page)).items[3]).toMatchObject({scatter: 100, place: {at: [150, 0, 0]}});
        expect(errors).toEqual([]);
    });
});
