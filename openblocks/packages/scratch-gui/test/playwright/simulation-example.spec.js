// @ts-check
const fs = require('fs');
const path = require('path');
const {test, expect} = require('@playwright/test');
const {card, openEditor, openTab, pitchPlayed, recordSound, serveBuild} = require('../helpers/simulation-page');

/**
 * OpenBlock / MakerBlocks: the example projects of docs/examples/simulator (scripts/make-simulator-examples.js) open in a
 * fresh editor and do what they say.
 */
const EXAMPLES = path.resolve(__dirname, '../../../../../docs/examples/simulator');

/** @type {import('http').Server} */
let server;
test.beforeAll(async () => {
    server = await serveBuild();
});
test.afterAll(() => new Promise(resolve => server.close(resolve)));

const load = async (page, name) => {
    page.on('dialog', dialog => dialog.accept());
    await page.getByText('File', {exact: true}).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByText('Load from your computer').click();
    await (await chooser).setFiles(path.join(EXAMPLES, name));
    await page.keyboard.press('Escape');
};

test('talk to the DevKit: the loudness is a bar on the OLED, and a clap is answered with a melody', async ({page}) => {
    test.setTimeout(60000);
    await recordSound(page);
    const errors = await openEditor(page, server);
    await load(page, 'talk-to-the-devkit.sb3');
    await expect(page.locator('.cm-content').first()).toContainText('i2s_mic.clap()', {timeout: 20000});

    // the board, the wiring and the arrangement came with it
    const project = await page.evaluate(() => {
        const {runtime} = window.__makerblocksTestHooks.vm;
        return {
            device: runtime.getDevice().deviceId,
            parts: runtime.wiring.parts.map(({part}) => part),
            joined: runtime.assembly.items.filter(({place}) => place.to).map(({use}) => use),
            blocked: runtime.capabilities.uploadBlock().opcodes
        };
    });
    expect(project).toEqual({
        device: 'esp32s3devkitc1',
        parts: ['esp32-s3-devkitc-1', 'ssd1306', 'inmp441', 'buzzer'],
        joined: ['esp32-s3-devkitc-1', 'bracket', 'ssd1306', 'buzzer', 'inmp441'],
        blocked: []
    });

    await openTab(page, 'simulation');
    const microphone = card(page, 'inmp441-1').getByTestId('simulation-hears');
    await microphone.selectOption('quiet');
    await page.getByTestId('simulation-run').click();
    // the pixels of the screen between two rows: each run of lit ones is "M<x> <y>h<length>" in the drawing
    const lit = (top, bottom) => page.evaluate(([first, last]) => {
        const screen = document.querySelector('[data-testid="simulated-screen"]');
        const runs = Array.from((screen ? screen.getAttribute('d') : '').matchAll(/M(\d+) ([\d.]+)h(\d+)/g));
        return runs.filter(([, , y]) => y >= first && y < last).reduce((sum, [, , , length]) => sum + Number(length), 0);
    }, [top, bottom]);
    await expect.poll(() => lit(0, 8), {timeout: 20000}).toBeGreaterThan(100);
    await expect.poll(() => lit(24, 40)).toBe(0);
    await microphone.selectOption('tone');
    // the tone swells: more than half of the bar's 128 x 16 pixels, then less again
    await expect.poll(() => lit(24, 40), {intervals: [50]}).toBeGreaterThan(1200);
    await expect.poll(() => lit(24, 40), {intervals: [50]}).toBeLessThan(700);
    expect(await lit(52, 60)).toBe(0);
    expect(await pitchPlayed(page, 523)).toBe(0);

    await microphone.selectOption('quiet');
    await page.waitForTimeout(500);
    await card(page, 'inmp441-1').getByTestId('simulation-clap')
        .click();
    await expect.poll(() => lit(52, 60), {intervals: [50]}).toBeGreaterThan(30);
    await expect.poll(() => lit(52, 60), {intervals: [50]}).toBe(0);
    for (const pitch of [523, 659, 784, 1047]) expect(await pitchPlayed(page, pitch)).toBeGreaterThan(0.2);
    // once: its own melody is no clap
    const played = await page.evaluate(() => window.__played.length);
    await page.waitForTimeout(1000);
    expect(await page.evaluate(() => window.__played.length)).toBe(played);
    await expect(page.getByTestId('simulation-circuit-note')).toHaveCount(0);
    await expect(page.getByTestId('simulation-console')).toHaveText('');
    await page.getByTestId('simulation-stop').click();
    expect(errors).toEqual([]);
});

test('follow the line: a car with two line sensors drives along the oval of its mat', async ({page}) => {
    test.setTimeout(120000);
    const errors = await openEditor(page, server);
    await load(page, 'follow-the-line.sb3');
    await expect(page.locator('.cm-content').first()).toContainText('dcmotor.drive(40, 40)', {timeout: 20000});
    expect(await page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.capabilities.uploadBlock().opcodes))
        .toEqual([]);
    // the motor blocks are meant for the driver on their pins
    const notes = await page.evaluate(() => window.__makerblocksTestHooks.ScratchBlocks.getMainWorkspace()
        .getBlocksByType('esp32s3devkitc1_dcmotor_setup', false)
        .map(block => block.getField('A').getTooltip()));
    expect(notes).toHaveLength(2);
    expect(notes.join()).not.toContain('Check the pins');
    await openTab(page, 'simulation');
    await page.getByTestId('simulation-run').click();
    const eyes = ['tcrt5000-1', 'tcrt5000-2'].map(id => card(page, id).getByTestId('simulation-readout'));
    for (const eye of eyes) await expect(eye).toContainText('of the light comes back', {timeout: 20000});
    const motors = ['dc-motor-1', 'dc-motor-2'].map(id => card(page, id).getByTestId('simulation-readout'));
    const volts = async () => Promise.all(motors.map(async motor => parseFloat(await motor.textContent())));
    // straight on first; in the bend to the left the left wheel is slower. The wires of both motors are swapped.
    await expect.poll(volts, {timeout: 20000, intervals: [50]}).toEqual([-2.4, -2.4]);
    await expect.poll(volts, {timeout: 40000, intervals: [50]}).toEqual([-0.3, -2.7]);
    await expect(page.getByTestId('simulation-circuit-note')).toHaveCount(0);
    await page.getByTestId('simulation-stop').click();
    expect(errors).toEqual([]);
});

test('follow the line on another course: laid as a road, timed, turned into walls, and printed', async ({page}) => {
    test.setTimeout(120000);
    const errors = await openEditor(page, server);
    await load(page, 'follow-the-line.sb3');
    await expect(page.locator('.cm-content').first()).toContainText('dcmotor.drive(40, 40)', {timeout: 20000});
    await openTab(page, 'simulation');
    await page.getByTestId('simulation-3d').click();
    await page.locator('[data-testid=simulation-world][data-ready=true]').waitFor();
    await page.getByTestId('simulation-build-button').click();
    await page.getByTestId('simulation-tiles').click();
    await page.getByTestId('simulation-courses').click();
    const tiles = () => page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.assembly.items
        .filter(({id}) => id.startsWith('tile+')));
    await page.getByTestId('simulation-course').selectOption('eight');
    await page.getByTestId('simulation-course-look').selectOption('road');
    await page.getByTestId('simulation-lay').click();
    const road = await tiles();
    expect(road.every(({look}) => look === 'road')).toBe(true);
    expect(road.filter(({use}) => use.startsWith('tile-ramp.'))).toHaveLength(2);
    // the first tile is selected: the whole route becomes a line again, in blue
    await page.getByTestId('simulation-route').check();
    await page.getByTestId('simulation-look').selectOption('line');
    await page.getByRole('group', {name: 'Line color'}).getByRole('button', {name: 'Color #2f7de1'})
        .click();
    expect((await tiles()).every(({look, colors}) => look === 'line' && colors.line === '#2f7de1')).toBe(true);
    // the program follows it, up the ramp; the time runs since the car moves
    await page.getByTestId('simulation-run').click();
    await expect(page.getByTestId('simulation-race')).toHaveText(/^On the way for [3-9]\.\d sec · never left the line$/, {
        timeout: 60000
    });
    await page.getByTestId('simulation-stop').click();
    // walls on the same tiles, but not on the ramps and the bridge
    await page.getByTestId('simulation-build-button').click();
    await page.getByLabel('Selected').selectOption('tile+1');
    await page.getByTestId('simulation-route').check();
    await page.getByTestId('simulation-look').selectOption('walls');
    const walled = (await tiles()).filter(({use}) => use.includes('x80x'));
    expect(walled).toHaveLength(road.length - 3);
    // what goes to the printer: a section for each sheet
    await page.evaluate(() => {
        const append = document.body.append.bind(document.body);
        document.body.append = frame => {
            window.testPaper = frame.srcdoc;
            frame.srcdoc = '';
            append(frame);
        };
    });
    await page.getByTestId('simulation-tiles').click();
    await page.getByTestId('simulation-courses').click();
    const print = page.getByTestId('simulation-print');
    const [, count] = (await print.textContent()).match(/\((\d+) sheets\)/);
    await print.click();
    const paper = await page.evaluate(() => window.testPaper);
    expect(paper.match(/<section>/g)).toHaveLength(Number(count));
    expect(paper).toContain('Print at 100%: this line is 10 cm long.');
    expect(errors).toEqual([]);
});

test('walk the dog: the AI Dog walks on its legs and pushes a ball into a goal', async ({page}) => {
    test.setTimeout(120000);
    const errors = await openEditor(page, server);
    await load(page, 'walk-the-dog.sb3');
    await expect(page.locator('.cm-content').first()).toContainText("dog_walk('forward', 8, 50)", {timeout: 20000});
    expect(await page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.capabilities.uploadBlock().opcodes))
        .toEqual([]);
    await openTab(page, 'simulation');
    // the goals are told over the 3D view
    await page.getByTestId('simulation-3d').click();
    await expect(page.getByTestId('simulation-world')).toHaveAttribute('data-ready', 'true', {timeout: 20000});
    await page.getByTestId('simulation-run').click();
    await expect(page.getByText('Nothing in Goal (1)')).toBeVisible({timeout: 20000});
    await expect(page.getByText(/^In Goal \(1\): Ball \(1\) after [\d.]+ sec$/)).toBeVisible({timeout: 60000});
    await expect(page.getByTestId('simulation-status')).toHaveText('The program is at its end', {timeout: 40000});
    await expect(page.getByTestId('simulation-console')).toHaveText('');
    expect(errors).toEqual([]);
});

test('drive the Pybit: the car follows the line, and stops where something is in its way', async ({page}) => {
    test.setTimeout(120000);
    const errors = await openEditor(page, server);
    await load(page, 'drive-the-pybit.sb3');
    await expect(page.locator('.cm-content').first())
        .toContainText(/while not \(_?distance > 0 and _?distance < 12\):/, {timeout: 20000});
    const {parts, place} = await page.evaluate(() => {
        const {assembly, wiring} = window.__makerblocksTestHooks.vm.runtime;
        return {parts: wiring.parts.map(({part}) => part), place: assembly.items.find(({id}) => id === 'board').place};
    });
    expect(parts).toEqual(['bbc-microbit', 'siyeenove-pybit']);
    expect(place).toEqual({to: 'pybit', spot: 'socket', by: 'edge', roll: 180});
    await openTab(page, 'simulation');
    await page.getByTestId('simulation-speed').selectOption('2');
    await page.getByTestId('simulation-run').click();
    const distance = card(page, 'pybit/sonar').getByTestId('simulation-readout');
    await expect(page.getByTestId('simulation-status')).toHaveText('The program is at its end', {timeout: 90000});
    await expect(distance).toContainText(/1[0-2](\.\d)? ?cm|1[0-2]\d ?mm/);
    // only that the micro:bit's speaker is not heard at this speed
    await expect(page.getByTestId('simulation-circuit-note')).toHaveText([/1×/]);
    await expect(page.getByTestId('simulation-console')).toHaveText('');
    expect(errors).toEqual([]);
});

test('watch the ball: the display of the ESP32-P4 shows how the camera sees it roll', async ({page}) => {
    test.setTimeout(120000);
    const errors = await openEditor(page, server);
    await load(page, 'watch-the-ball.sb3');
    await expect(page.locator('.cm-content').first()).toContainText('camera_picture(1, 360, 640)', {timeout: 20000});
    expect(await page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.capabilities.uploadBlock().opcodes))
        .toEqual([]);
    await openTab(page, 'simulation');
    await page.getByTestId('simulation-run').click();
    // where the red of the ball is on the display, 0 to 1 from the left, or null
    const ball = () => card(page, 'display-1').getByTestId('simulated-screen')
        .evaluate(canvas => {
            const {width, height} = canvas;
            const {data} = canvas.getContext('2d').getImageData(0, 0, width, height);
            let count = 0;
            let sum = 0;
            for (let i = 0; i < data.length; i += 4) {
                if (data[i] < 120 || data[i] < 2 * data[i + 1] || data[i] < 2 * data[i + 2]) continue;
                count++;
                sum += (i / 4) % width;
            }
            return count > 50 ? sum / count / width : null;
        });
    // down the ramp to the right, until the block stops it
    await expect.poll(ball, {timeout: 60000, intervals: [100]}).toBeGreaterThan(0.6);
    await expect(page.getByTestId('simulation-circuit-note')).toHaveCount(0);
    await expect(page.getByTestId('simulation-console')).toHaveText('');
    await page.getByTestId('simulation-stop').click();
    expect(errors).toEqual([]);
});

/**
 * Three seconds of 500 Hz in place of the radio station of the examples.
 * @param {import('@playwright/test').Page} page - the editor page
 */
const fakeStation = async page => {
    const station = fs.readFileSync(path.resolve(EXAMPLES, '../../../board-firmware/tests/data/tone.mp3'));
    await page.route('http://stream.radioparadise.com/**', route => route.fulfill({
        status: 200,
        headers: {
            'access-control-allow-origin': '*',
            'access-control-expose-headers': 'icy-name',
            'content-type': 'audio/mpeg',
            'icy-name': 'Test station'
        },
        body: station
    }));
};

test('listen to the radio: the station plays, with its loudness on the OLED', async ({page}) => {
    test.setTimeout(60000);
    await recordSound(page);
    const errors = await openEditor(page, server);
    await fakeStation(page);
    await load(page, 'listen-to-the-radio.sb3');
    await expect(page.locator('.cm-content').first()).toContainText('streams.open_web(1, ', {timeout: 20000});
    await openTab(page, 'simulation');
    await page.getByTestId('simulation-run').click();
    await expect(card(page, 'max98357a-1')).toContainText('Plays a sound', {timeout: 20000});
    await expect.poll(() => pitchPlayed(page, 500), {timeout: 10000}).toBeGreaterThan(0.05);
    // the name and the bar
    await expect.poll(() => page.evaluate(() =>
        document.querySelector('[data-testid="simulated-screen"]').getAttribute('d').length)).toBeGreaterThan(200);
    await expect(page.getByTestId('simulation-circuit-note')).toHaveCount(0);
    await expect(page.getByTestId('simulation-console')).toHaveText('');
    await page.getByTestId('simulation-stop').click();
    expect(errors).toEqual([]);
});

test('radio on Bluetooth: the first speaker found plays it', async ({page}) => {
    test.setTimeout(90000);
    await recordSound(page);
    const errors = await openEditor(page, server);
    await fakeStation(page);
    await load(page, 'radio-on-bluetooth.sb3');
    await expect(page.locator('.cm-content').first()).toContainText('bluetooth_sound.setup(1, 5, 4, 6, 7, 15)',
        {timeout: 20000});
    await openTab(page, 'simulation');
    await page.getByTestId('simulation-run').click();
    const adapter = card(page, 'bluetooth-adapter-1');
    await expect(adapter).toContainText('Searches for speakers and headsets', {timeout: 20000});
    await expect(adapter).toContainText('Connected: Speaker, volume 50 %', {timeout: 30000});
    await expect(adapter).toContainText('Plays a sound', {timeout: 20000});
    await expect.poll(() => pitchPlayed(page, 500), {timeout: 10000}).toBeGreaterThan(0.05);
    await expect(page.getByTestId('simulation-circuit-note')).toHaveCount(0);
    await expect(page.getByTestId('simulation-console')).toHaveText('');
    await page.getByTestId('simulation-stop').click();
    expect(errors).toEqual([]);
});

test('music lights: more lights the louder it is', async ({page}) => {
    test.setTimeout(60000);
    const errors = await openEditor(page, server);
    await load(page, 'music-lights.sb3');
    await expect(page.locator('.cm-content').first()).toContainText('streams.open_microphone(1)', {timeout: 20000});
    await openTab(page, 'simulation');
    await page.getByTestId('simulation-run').click();
    const lit = () => card(page, 'neopixel-1').locator('[class*=glow]')
        .count();
    // the test tone swells and fades
    await expect.poll(lit, {timeout: 20000, intervals: [50]}).toBeGreaterThan(4);
    await expect.poll(lit, {timeout: 10000, intervals: [50]}).toBeLessThan(3);
    await expect(page.getByTestId('simulation-console')).toHaveText('');
    await page.getByTestId('simulation-stop').click();
    expect(errors).toEqual([]);
});

test('walkie-talkie: it listens until BOOT is held', async ({page}) => {
    test.setTimeout(60000);
    const errors = await openEditor(page, server);
    await load(page, 'walkie-talkie.sb3');
    await expect(page.locator('.cm-content').first()).toContainText('streams.to_link(2, 1, 20)', {timeout: 20000});
    expect(await page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.capabilities.uploadBlock().opcodes))
        .toEqual([]);
    await openTab(page, 'simulation');
    await page.getByTestId('simulation-run').click();
    await page.waitForTimeout(1500);
    await expect(page.getByTestId('simulation-console')).toHaveText('');
    await expect(page.getByTestId('simulation-stop')).toBeVisible();
    await page.getByTestId('simulation-stop').click();
    expect(errors).toEqual([]);
});
