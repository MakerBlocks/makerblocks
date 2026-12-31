// @ts-check
const fs = require('fs');
const http = require('http');
const path = require('path');
const {test, expect} = require('@playwright/test');

/**
 * OpenBlock / MakerBlocks: the Simulation tab (docs/design-simulation.md): a program for the ESP32-S3-DevKitC-1 or the
 * AI Dog runs in MicroPython as WebAssembly, in a Web Worker, with the wiring diagram's parts as pretend hardware, flat
 * or in 3D. A browser starts no worker from a file, so the build is served over HTTP here.
 */
const BUILD = path.resolve(__dirname, '../../build');
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.wasm': 'application/wasm'};

/** @type {http.Server} */
let server;
test.beforeAll(async () => {
    server = http.createServer((request, response) => {
        const file = path.join(BUILD, path.normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)));
        fs.readFile(file, (error, bytes) => {
            response.writeHead(error ? 404 : 200, {
                'content-type': TYPES[path.extname(file)] || 'application/octet-stream'
            });
            response.end(bytes);
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(null)));
});
test.afterAll(() => new Promise(resolve => server.close(resolve)));

test.beforeEach(async ({page}) => {
    await page.addInitScript(() => {
        try {
            localStorage.setItem('makerblocks.codePanel', 'shown');
            // each part as a flat control; the 3D view has a test of its own
            localStorage.setItem('makerblocks.wiring.simulation3d', 'false');
        } catch (e) {
            // a frame without storage
        }
    });
});

const useThe3dView = () => {
    try {
        localStorage.setItem('makerblocks.wiring.simulation3d', 'true');
    } catch (e) {
        // a frame without storage
    }
};

const TABS = {code: 0, simulation: 4};
const openTab = (page, tab) => page.getByRole('tablist').getByRole('tab')
    .nth(TABS[tab])
    .click();
const device = (page, id) => page.locator(`[data-device="${id}"]`);

const part = (id, name, x, y) => ({id: `${id}-1`, part: id, name: `${name} 1`, x, y});
const DIAGRAM = {
    version: 1,
    parts: [
        {id: 'board', part: 'esp32-s3-devkitc-1', name: 'Board', x: 0, y: 0},
        part('potentiometer', 'Potentiometer', 40, 0),
        part('servo', 'Servo', 40, 10),
        part('ssd1306', 'OLED SSD1306', 40, 20),
        part('led', 'LED', 40, 30),
        part('relay', 'Relay', 40, 40)
    ],
    wires: [
        ['potentiometer-1:A', 'board:GND'], ['potentiometer-1:W', 'board:IO4'], ['potentiometer-1:B', 'board:3V3'],
        ['servo-1:SIG', 'board:IO5'], ['servo-1:V+', 'board:5V'], ['servo-1:GND', 'board:GND'],
        ['ssd1306-1:SDA', 'board:IO8'], ['ssd1306-1:SCL', 'board:IO9'], ['ssd1306-1:VCC', 'board:3V3'],
        ['ssd1306-1:GND', 'board:GND'],
        ['led-1:A', 'board:IO6'], ['led-1:K', 'board:GND']
    ].map(([from, to], i) => ({id: `w${i}`, from, to}))
};

/**
 * Open the editor with a board chosen.
 * @param {import('@playwright/test').Page} page - the editor page
 * @param {string} [deviceId] - the board's device
 * @returns {Promise<Array<string>>} page errors collected so far
 */
const openWithBoard = async (page, deviceId = 'esp32s3devkitc1') => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
    await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator(`button#${deviceId}`).first()
        .click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
    return pageErrors;
};

/**
 * Open the editor with the board, the parts above wired to it, and a program typed in.
 * @param {import('@playwright/test').Page} page - the editor page
 * @param {string} program - the program
 * @returns {Promise<Array<string>>} page errors collected so far
 */
const openWithProgram = async (page, program) => {
    const pageErrors = await openWithBoard(page);
    await page.evaluate(diagram => window.__makerblocksTestHooks.vm.replaceWiring(diagram), DIAGRAM);
    await page.getByAltText('Lock', {exact: true}).click();
    await page.locator('.cm-content').first()
        .fill(program);
    await openTab(page, 'simulation');
    return pageErrors;
};

test.describe('MakerBlocks: the Simulation tab', () => {
    test('the parts do what the program says, and the program sees the button and the knob', async ({page}) => {
        const errors = await openWithProgram(page, [
            'from makerblocks import *',
            'from machine import I2C, PWM, Pin',
            'import led',
            'servo = PWM(Pin(5), freq=50)',
            'i2c = I2C(0, scl=Pin(9), sda=Pin(8))',
            'for c in (0x20, 0, 0x21, 0, 127, 0x22, 0, 7, 0xaf):',
            '    i2c.writeto(60, bytes((0x80, c)))',
            'i2c.writeto(60, b"\\x40" + b"\\xff" * 16)',
            'print("ready")',
            'while True:',
            '    servo.duty_ns(500000 + read_analog(4) * 2000000 // 4095)',
            '    if get_button(1): print("pressed")',
            '    set_pin(6, 1)',
            '    sleep(20)'
        ].join('\n'));
        await expect(device(page, 'servo-1')).toBeVisible();
        await expect(device(page, 'relay-1')).toContainText('COM is connected to NC');
        // on a small screen the parts scroll, the buttons stay
        await page.setViewportSize({width: 1024, height: 600});
        await device(page, 'led-1').scrollIntoViewIfNeeded();
        await expect(page.getByTestId('simulation-run')).toBeInViewport();
        await expect(page.getByRole('tablist')).toBeInViewport();
        await page.getByTestId('simulation-run').click();
        const printed = page.getByTestId('simulation-console');
        await expect(printed).toContainText('ready', {timeout: 20000});
        await expect(page.getByTestId('simulated-screen')).toHaveAttribute('d', /^M0 0\.5h16M0 1\.5h16/);
        await expect(device(page, 'servo-1').getByTestId('simulation-readout')).toHaveText('90°');
        await device(page, 'potentiometer-1').getByRole('slider')
            .fill('100');
        await expect(device(page, 'servo-1').getByTestId('simulation-readout')).toHaveText('180°');
        await expect(device(page, 'led-1')).toContainText('Put a resistor in its line');
        await page.getByRole('button', {name: 'BOOT', exact: true}).click({delay: 100});
        await expect(printed).toContainText('pressed');
        // paused, the time stands still
        await page.getByTestId('simulation-pause').click();
        const time = await page.getByTestId('simulation-time').textContent();
        await page.waitForTimeout(400);
        await expect(page.getByTestId('simulation-time')).toHaveText(time);
        await page.getByTestId('simulation-pause').click();
        await expect(page.getByTestId('simulation-time')).not.toHaveText(time);
        await page.getByTestId('simulation-stop').click();
        await expect(page.getByTestId('simulation-run')).toBeVisible();
        expect(errors).toEqual([]);
    });

    test('an error is shown with its line, and leaving the tab ends the run', async ({page}) => {
        const errors = await openWithProgram(page, 'print("one")\nnope()');
        await page.getByTestId('simulation-run').click();
        const printed = page.getByTestId('simulation-console');
        await expect(printed).toContainText('main.py", line 2', {timeout: 20000});
        await expect(printed).toContainText('NameError');
        await expect(page.getByTestId('simulation-status')).toHaveText('The program stopped with an error');
        await openTab(page, 'code');
        await openTab(page, 'simulation');
        await expect(page.getByTestId('simulation-console')).toHaveText('');
        expect(errors).toEqual([]);
    });

    test('blocks run: the colour light on the board takes its colour from the program', async ({page}) => {
        const errors = await openWithBoard(page);
        await page.evaluate(() => {
            const {ScratchBlocks} = window.__makerblocksTestHooks;
            const colour = '<shadow type="colour_picker"><field name="COLOUR">#ff0000</field></shadow>';
            const xml = '<xml xmlns="http://www.w3.org/1999/xhtml">' +
                '<block type="event_whenesp32s3devkitc1begin" x="40" y="40"><next>' +
                `<block type="esp32s3devkitc1_led_setLEDColor"><value name="COLOR">${colour}</value></block>` +
                '</next></block></xml>';
            ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(xml), ScratchBlocks.getMainWorkspace());
        });
        await expect(page.locator('.cm-content').first()).toContainText('set_led_color(');
        await openTab(page, 'simulation');
        await page.getByTestId('simulation-run').click();
        await expect(device(page, 'board').locator('[data-module="rgb-led-3535"] circle[fill="rgb(255,0,0)"]')
            .first())
            .toBeVisible({timeout: 20000});
        await expect(page.getByTestId('simulation-console')).toHaveText('');
        expect(errors).toEqual([]);
    });

    test('the AI Dog, a board that draws with LVGL: its blocks write on the screen and move a leg', async ({page}) => {
        test.setTimeout(90000);
        const errors = await openWithBoard(page, 'spotpears3aidog');
        await page.evaluate(() => {
            const {ScratchBlocks} = window.__makerblocksTestHooks;
            const number = (name, n) =>
                `<value name="${name}"><shadow type="math_number"><field name="NUM">${n}</field></shadow></value>`;
            const text = '<value name="TEXT"><shadow type="text"><field name="TEXT">Woof</field></shadow></value>';
            const colour = '<value name="COLOR"><shadow type="colour_picker">' +
                '<field name="COLOUR">#ffffff</field></shadow></value>';
            const xml = '<xml xmlns="http://www.w3.org/1999/xhtml">' +
                '<block type="event_whenspotpears3aidogbegin" x="40" y="40"><next>' +
                `<block type="spotpears3aidog_display_show">${text}${number('X', 10)}${number('Y', 20)}${colour}<next>` +
                `<block type="spotpears3aidog_legs_setLeg">${number('ANGLE', 120)}</block>` +
                '</next></block></next></block></xml>';
            ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(xml), ScratchBlocks.getMainWorkspace());
        });
        await expect(page.locator('.cm-content').first()).toContainText('set_leg(1, 120)');
        await openTab(page, 'simulation');
        const leg = device(page, 'board/leg-front-left');
        await expect(leg).toContainText('Front left leg');
        await page.getByTestId('simulation-run').click();
        // the leg's servo is turned the other way round on this side
        await expect(leg.getByTestId('simulation-readout')).toHaveText('60°', {timeout: 30000});
        // the f is the tallest letter of the word; its first one begins at x 10, with a pixel of space
        await expect(device(page, 'board').getByTestId('simulated-screen'))
            .toHaveAttribute('d', /^M42 22\.5h2M11 23\.5h1/);
        await expect(page.getByTestId('simulation-status')).toHaveText('The program is at its end');
        await expect(page.getByTestId('simulation-console')).toHaveText('');
        await page.screenshot({path: test.info().outputPath('ai-dog-flat.png')});
        // the same dog in 3D
        await page.getByTestId('simulation-3d').click();
        await expect(page.getByTestId('simulation-world')).toHaveAttribute('data-ready', 'true', {timeout: 20000});
        await page.getByRole('button', {name: 'Battery', exact: true}).click();
        await expect(device(page, 'board/battery').getByRole('slider')).toBeVisible();
        await page.screenshot({path: test.info().outputPath('ai-dog-3d.png')});
        expect(errors).toEqual([]);
    });

    test('a servo without its signal wire: Run says so, and runs once it is wired', async ({page}) => {
        const errors = await openWithBoard(page);
        const wire = withSignal => page.evaluate(diagram => window.__makerblocksTestHooks.vm.replaceWiring(diagram), {
            version: 1,
            parts: DIAGRAM.parts.filter(({id}) => id === 'board' || id === 'servo-1'),
            wires: DIAGRAM.wires.filter(({from}) => from.startsWith('servo-1:') &&
                (withSignal || from !== 'servo-1:SIG'))
        });
        await wire(false);
        // a servo in the diagram brings its blocks
        await page.waitForFunction(() =>
            window.__makerblocksTestHooks.ScratchBlocks.Blocks.esp32s3devkitc1_servo_setup);
        await page.evaluate(() => {
            const {ScratchBlocks} = window.__makerblocksTestHooks;
            const pin = '<shadow type="esp32s3devkitc1_servo_menu_pins"><field name="pins">@servo-1:SIG</field></shadow>';
            const angle = '<shadow type="math_number"><field name="NUM">30</field></shadow>';
            const xml = '<xml xmlns="http://www.w3.org/1999/xhtml">' +
                '<block type="event_whenesp32s3devkitc1begin" x="40" y="40"><next>' +
                `<block type="esp32s3devkitc1_servo_setup"><value name="PIN">${pin}</value><next>` +
                `<block type="esp32s3devkitc1_servo_angle"><value name="ANGLE">${angle}</value></block>` +
                '</next></block></next></block></xml>';
            ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(xml), ScratchBlocks.getMainWorkspace());
        });
        await expect(page.locator('.cm-content').first()).toContainText('None');
        await openTab(page, 'simulation');
        await page.getByTestId('simulation-run').click();
        const problems = page.getByTestId('simulation-problems');
        await expect(problems).toContainText('Servo 1 is not wired to a pin of the board');
        await expect(page.getByTestId('simulation-stop')).toHaveCount(0);
        await wire(true);
        await expect(problems).toHaveCount(0);
        await page.getByTestId('simulation-run').click();
        await expect(device(page, 'servo-1').getByTestId('simulation-readout')).toContainText('30', {timeout: 20000});
        await expect(problems).toHaveCount(0);
        expect(errors).toEqual([]);
    });

    test('in 3D: a button is pressed and a knob is turned on the parts', async ({page}) => {
        test.setTimeout(90000);
        await page.addInitScript(useThe3dView);
        const errors = await openWithProgram(page, [
            'from makerblocks import *',
            'print("ready")',
            'last = 0',
            'while True:',
            '    if get_button(1): print("pressed")',
            '    value = read_analog(4) * 100 // 4095',
            '    if value > last + 10: print("turned")',
            '    last = value',
            '    sleep(20)'
        ].join('\n'));
        const world = page.getByTestId('simulation-world');
        await expect(world).toHaveAttribute('data-ready', 'true', {timeout: 20000});
        await page.getByTestId('simulation-run').click();
        const printed = page.getByTestId('simulation-console');
        await expect(printed).toContainText('ready', {timeout: 20000});
        const find = async wanted => {
            const {x, y, width, height} = await world.boundingBox();
            for (let down = 0.2; down < 0.85; down += 12 / height) {
                for (let right = 0.15; right < 0.85; right += 12 / width) {
                    await page.mouse.move(x + (right * width), y + (down * height));
                    if (await world.getAttribute('data-over') === wanted) return;
                }
            }
            throw new Error(`nothing in the world is ${wanted}`);
        };
        await find('board/boot:button');
        await page.mouse.down();
        await expect(printed).toContainText('pressed');
        await page.mouse.up();
        await find('potentiometer-1:knob');
        await page.mouse.down();
        await page.mouse.move(700, 300);
        await page.mouse.move(1000, 300);
        await page.mouse.up();
        await expect(printed).toContainText('turned');
        expect(errors).toEqual([]);
    });

    test('in 3D: a piece snaps to the servo and is saved with the project', async ({page}) => {
        test.setTimeout(90000);
        await page.addInitScript(useThe3dView);
        const errors = await openWithProgram(page, 'print("ready")');
        const world = page.getByTestId('simulation-world');
        await expect(world).toHaveAttribute('data-ready', 'true', {timeout: 20000});
        const items = () => page.evaluate(() => {
            const {assembly} = window.__makerblocksTestHooks.vm.runtime;
            return assembly && assembly.items.map(({id, place}) => [id, place.to || null, place.spot || null]);
        });
        // a part opens as a flat control
        await page.getByRole('button', {name: 'Potentiometer 1', exact: true}).click();
        await expect(device(page, 'potentiometer-1').getByRole('slider')).toBeVisible();
        await page.getByRole('button', {name: 'Close Potentiometer 1'}).click();
        await expect(device(page, 'potentiometer-1')).toHaveCount(0);
        // drag a ball about until it sits on the servo's spindle
        await page.getByTestId('simulation-build-button').click();
        const {x, y, width, height} = await world.boundingBox();
        await page.locator('[data-piece="ball"]').scrollIntoViewIfNeeded();
        await page.locator('[data-piece="ball"]').hover();
        await page.mouse.down();
        let joined = null;
        for (let down = 0.25; down < 0.85 && joined !== 'servo-1:spindle'; down += 36 / height) {
            for (let right = 230 / width; right < 0.85 && joined !== 'servo-1:spindle'; right += 36 / width) {
                await page.mouse.move(x + (right * width), y + (down * height));
                joined = await world.getAttribute('data-joined');
            }
        }
        expect(joined).toBe('servo-1:spindle');
        await page.mouse.up();
        expect(await items()).toContainEqual(['ball+1', 'servo-1', 'spindle']);
        // a click adds a piece beside the others; undo takes it back
        const selected = page.getByTestId('simulation-build').getByRole('combobox');
        await expect(selected).toHaveValue('ball+1');
        await page.locator('[data-piece="post"]').click();
        await expect(selected).toHaveValue('post+1');
        await page.getByRole('button', {name: 'Undo', exact: true}).click();
        expect((await items()).some(([id]) => id === 'post+1')).toBe(false);
        // it comes back with the project
        await page.evaluate(async () => {
            const {vm} = window.__makerblocksTestHooks;
            await vm.loadProject(vm.toJSON());
        });
        await openTab(page, 'simulation');
        await page.locator('[data-testid="simulation-build-button"][aria-pressed="false"]').click();
        await expect(selected.locator('option')).toContainText(['–', 'ESP32-S3-DevKitC-1', 'Ball (1)']);
        expect(await items()).toContainEqual(['ball+1', 'servo-1', 'spindle']);
        expect(errors).toEqual([]);
    });

    test('in 3D: the handles of a box turn it, lift it and make it larger; Shift moves it along one side', async ({page}) => {
        test.setTimeout(90000);
        await page.addInitScript(useThe3dView);
        const errors = await openWithProgram(page, 'print("ready")');
        await page.evaluate(assembly => {
            const {vm} = window.__makerblocksTestHooks;
            vm.setAssembly(assembly);
            vm.emit('ASSEMBLY_LOADED', assembly);
        }, {
            version: 1,
            items: [
                {id: 'board', use: 'esp32-s3-devkitc-1', place: {at: [-90, 0, 0], turn: [0, 0, 0, 1]}},
                {id: 'block+1', use: 'block.40x40x40', place: {at: [20, 0, 0], turn: [0, 0, 0, 1]}}
            ]
        });
        await expect(page.getByTestId('simulation-world')).toHaveAttribute('data-ready', 'true', {timeout: 20000});
        await page.getByTestId('simulation-build-button').click();
        const panel = page.getByTestId('simulation-build');
        await panel.getByRole('combobox').selectOption('block+1');
        await page.getByRole('button', {name: 'Show everything'}).click();
        const block = () => page.evaluate(() => (
            window.__makerblocksTestHooks.vm.runtime.assembly.items.find(({id}) => id === 'block+1')));
        const handle = name => page.locator(`[data-handle="${name}"]`);
        const guide = page.getByTestId('simulation-guide');
        /**
         * Drag from the middle of a handle.
         * @param {string} name - the handle
         * @param {number} right - pixels
         * @param {number} down - pixels
         * @returns {Promise<string>} what is said about it before it is let go
         */
        const drag = async (name, right, down) => {
            const {x, y, width, height} = await handle(name).locator('circle')
                .boundingBox();
            await page.mouse.move(x + (width / 2), y + (height / 2));
            await page.mouse.down();
            await page.mouse.move(x + (width / 2) + right, y + (height / 2) + down, {steps: 8});
            const said = await guide.textContent();
            await expect(page.locator('[data-handle]')).toHaveCount(1);
            await page.mouse.up();
            await expect(guide).toHaveCount(0);
            return said;
        };
        // up: it keeps its height, and the panel says it
        expect(await drag('lift', 0, -60)).toMatch(/^\d+ mm$/);
        const {place: {at: [, height]}, raised} = await block();
        expect(raised).toBe(true);
        expect(height).toBeGreaterThan(8);
        await expect(page.getByLabel('Above the table (mm)')).toHaveValue(String(Math.round(height)));
        // D puts it down
        await page.keyboard.press('d');
        expect(await block()).toEqual({
            id: 'block+1', use: 'block.40x40x40', place: {at: [20, expect.closeTo(0, 5), 0], turn: [0, 0, 0, 1]}
        });
        // around: whole degrees, and Escape leaves it as it was
        expect(await drag('turn:y', 70, -20)).toMatch(/^-?\d+°$/);
        const {place: {turn}} = await block();
        expect(Math.abs(turn[1])).toBeGreaterThan(0.1);
        const {x, y} = await handle('turn:y').boundingBox();
        await page.mouse.move(x + 16, y + 16);
        await page.mouse.down();
        await page.mouse.move(x + 90, y, {steps: 5});
        await page.keyboard.press('Escape');
        await page.mouse.up();
        expect((await block()).place.turn).toEqual(turn);
        await page.getByRole('button', {name: 'Undo', exact: true}).click();
        expect((await block()).place.turn).toEqual([0, 0, 0, 1]);
        // larger by its top
        expect(await drag('size:0,1,0', 0, -50)).toMatch(/^40 mm × \d+ mm × 40 mm$/);
        expect(Number((await block()).use.split('x')[1])).toBeGreaterThan(45);
        // over the table along one side only
        const box = await handle('size:0,1,0').boundingBox();
        await page.keyboard.down('Shift');
        await page.mouse.move(box.x + 5, box.y + 30);
        await page.mouse.down();
        await page.mouse.move(box.x + 95, box.y + 45, {steps: 8});
        await expect(guide).toHaveText(/^\d+ mm$/);
        await page.mouse.up();
        await page.keyboard.up('Shift');
        const {place: {at}} = await block();
        expect([at[0] === 20, at[2] === 0].filter(Boolean)).toHaveLength(1);
        expect(errors).toEqual([]);
    });

    test('in 3D: an arm pushes a box into the goal, and everything goes back', async ({page}) => {
        test.setTimeout(90000);
        await page.addInitScript(useThe3dView);
        const errors = await openWithProgram(page, [
            'from machine import PWM, Pin',
            'from time import sleep',
            'servo = PWM(Pin(5), freq=50)',
            'for angle in (0, 180):',
            '    servo.duty_ns(500000 + angle * 2000000 // 180)',
            '    sleep(1)'
        ].join('\n'));
        const free = (id, use, at) => ({id, use, place: {at, turn: [0, 0, 0, 1]}});
        await page.evaluate(assembly => {
            const {vm} = window.__makerblocksTestHooks;
            vm.setAssembly(assembly);
            vm.emit('ASSEMBLY_LOADED', assembly);
        }, {
            version: 1,
            items: [
                free('board', 'esp32-s3-devkitc-1', [-120, 0, 0]),
                free('base+1', 'base.160x6x160', [0, 0, 0]),
                {id: 'servo-1', use: 'servo', place: {to: 'base+1', spot: 'top10.10', by: 'bottom', roll: 0}},
                {id: 'beam-9+1', use: 'beam-9', place: {to: 'servo-1', spot: 'spindle', by: 'bottom.1', roll: 0}},
                free('block+1', 'block.20x60x20', [20, 6, -40]),
                free('goal+1', 'goal.80x60x160', [-60, 6, 0])
            ]
        });
        const goals = page.getByTestId('simulation-goals');
        await page.getByTestId('simulation-run').click();
        await expect(goals).toHaveText(/^In Goal \(1\): Box \(1\) after [\d.]+ sec$/, {timeout: 20000});
        await expect(page.getByTestId('simulation-status')).toHaveText('The program is at its end', {timeout: 20000});
        await page.getByTestId('simulation-back').click();
        await expect(goals).toHaveCount(0);
        // an object of the world is made larger and heavier
        await page.getByTestId('simulation-build-button').click();
        await page.getByTestId('simulation-objects').click();
        await page.locator('[data-piece="block.30x30x30"]').click();
        await page.getByLabel('Width (mm)').fill('100');
        await page.getByTestId('simulation-material').selectOption('steel');
        await expect(page.getByTestId('simulation-weight')).toHaveText('Weighs 700 g');
        expect(await page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.assembly.items.pop()))
            .toMatchObject({id: 'block+2', use: 'block.100x30x30', material: 'steel'});
        expect(errors).toEqual([]);
    });

    test('in 3D: another board takes the place of the first one, also one without pads to wire to', async ({page}) => {
        test.setTimeout(90000);
        await page.addInitScript(useThe3dView);
        const errors = await openWithProgram(page, 'print("ready")');
        await expect(page.getByTestId('simulation-world')).toHaveAttribute('data-ready', 'true', {timeout: 20000});
        await page.getByTestId('simulation-build-button').click();
        const uses = () => page.evaluate(() => Object.fromEntries(window.__makerblocksTestHooks.vm.runtime.assembly.items
            .map(({id, use}) => [id, use])));
        await page.locator('[data-piece="beam-3"]').click();
        expect(await uses()).toMatchObject({'board': 'esp32-s3-devkitc-1', 'beam-3+1': 'beam-3'});
        const parts = Object.keys(await uses());
        await page.getByText('ESP32-S3-DevKitC-1', {exact: true}).first()
            .click();
        await page.getByTestId('choose-offline-board').click();
        await page.locator('button#spotpears3aidog').first()
            .click();
        // the dog is there, and the DevKitC-1 is not
        await expect(page.getByRole('button', {name: 'Front left leg'})).toBeVisible();
        await expect(page.getByText('ESP32-S3-DevKitC-1', {exact: true})).toHaveCount(0);
        await page.locator('[data-piece="beam-5"]').click();
        expect(await uses()).toMatchObject({'board': 'spotpear-s3-ai-dog', 'beam-3+1': 'beam-3', 'beam-5+1': 'beam-5'});
        expect(Object.keys(await uses())).toEqual([...parts, 'beam-5+1']);
        expect(errors).toEqual([]);
    });

    test('in 3D: tiles with a line go on from each other by clicks, snap when dragged, and move together', async ({page}) => {
        test.setTimeout(90000);
        await page.addInitScript(useThe3dView);
        const errors = await openWithProgram(page, 'print("ready")');
        await expect(page.getByTestId('simulation-world')).toHaveAttribute('data-ready', 'true', {timeout: 20000});
        await page.getByTestId('simulation-build-button').click();
        await page.getByTestId('simulation-tiles').click();
        const piece = kind => page.locator(`[data-piece^="tile-${kind}."]`);
        const tiles = () => page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.assembly.items
            .filter(({id}) => id.startsWith('tile+'))
            .map(({use, place: {at}}) => [use.split('.')[0], ...at.map(n => Math.round(n))]));
        for (const kind of ['start', 'curve-right', 'straight']) await piece(kind).click();
        const [[, x, , z], ...rest] = await tiles();
        expect(rest).toEqual([['tile-curve-right', x, 0, z - 300], ['tile-straight', x + 300, 0, z - 300]]);
        // dragged from the panel to the end of the route
        await page.getByRole('button', {name: 'Show everything'}).click();
        await page.mouse.move(0, 0);
        const world = page.getByTestId('simulation-world');
        const {x: left, y: top, width, height} = await world.locator('canvas').first()
            .boundingBox();
        await piece('finish').scrollIntoViewIfNeeded();
        const button = await piece('finish').boundingBox();
        await page.mouse.move(button.x + 10, button.y + 10);
        await page.mouse.down();
        let isJoined = false;
        // over the picture, until it snaps to the last tile
        for (let place = 0; place < 120 && !isJoined; place++) {
            const [across, down] = [0.95 - ((place % 12) * 0.05), 0.2 + (Math.floor(place / 12) * 0.07)];
            await page.mouse.move(left + (width * across), top + (height * down));
            isJoined = await world.getAttribute('data-joined') === 'tile+3';
        }
        expect(isJoined).toBe(true);
        await page.mouse.up();
        const [, , , [kind, ...at]] = await tiles();
        expect(kind).toBe('tile-finish');
        expect([[x + 600, 0, z - 300], [x + 300, 0, z - 600], [x + 300, 0, z]]).toContainEqual(at);
        // the whole route turns around the selected tile
        await page.getByTestId('simulation-route').check();
        await page.getByRole('button', {name: 'Turn', exact: true}).click();
        const turned = await tiles();
        expect(turned[3]).toEqual(['tile-finish', ...at]);
        expect(turned[0].slice(1)).not.toEqual([x, 0, z]);
        await page.getByRole('button', {name: 'Remove'}).click();
        expect(await tiles()).toEqual([]);
        expect(errors).toEqual([]);
    });

    test('in 3D: a robot arm from a project file puts the ball in the box', async ({page}) => {
        test.setTimeout(90000);
        await page.addInitScript(useThe3dView);
        const errors = [];
        page.on('pageerror', error => errors.push(String(error)));
        await page.goto(`http://127.0.0.1:${/** @type {any} */ (server.address()).port}/index.html`);
        await page.getByText('Backpack', {exact: true}).waitFor();
        const file = fs.readFileSync(path.resolve(__dirname, '../fixtures/robot-arm.sb3'));
        await page.evaluate(bytes => window.__makerblocksTestHooks.vm.loadProject(new Uint8Array(bytes).buffer), [...file]);
        await expect(page.getByText('ESP32-S3-DevKitC-1').first()).toBeVisible();
        await openTab(page, 'simulation');
        await page.locator('[data-testid=simulation-world][data-ready=true]').waitFor();
        await page.getByTestId('simulation-run').click();
        await expect(page.getByTestId('simulation-status')).toHaveText('The program is at its end', {timeout: 60000});
        await expect(page.getByTestId('simulation-goals')).toHaveText(/^In Goal \(1\): Ball \(1\) after [\d.]+ sec$/);
        expect(errors).toEqual([]);
    });
});
