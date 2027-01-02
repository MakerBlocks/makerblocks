// @ts-check
const {test, expect} = require('@playwright/test');
const {
    addBlocks, blocksOf, card, chooseBoard, openEditor, openTab, pitchPlayed, recordSound, serveBuild, typeProgram, wire
} = require('../helpers/simulation-page');

/**
 * OpenBlock / MakerBlocks: what a simulated INMP441 microphone hears (docs/design-simulation.md). The computer's own
 * microphone is Chromium's pretend one, which beeps.
 */

/** @type {import('http').Server} */
let server;
test.beforeAll(async () => {
    server = await serveBuild();
});
test.afterAll(() => new Promise(resolve => server.close(resolve)));

test.use({launchOptions: {args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']}});

const D = 'esp32s3devkitc1';
const BEGIN = `event_when${D}begin`;
const MIC = Object.fromEntries(Object.entries({VDD: '3V3', GND: 'GND', LR: 'GND', SD: 'IO6', SCK: 'IO5', WS: 'IO4'})
    .map(([pin, pad]) => [`inmp441-1:${pin}`, pad]));
const PROGRAM = [
    'from makerblocks import *',
    'import i2s_mic',
    'i2s_mic.setup(6, 5, 4)',
    'last = -1',
    'while True:',
    '    now = i2s_mic.loudness() // 30',
    '    if now != last:',
    '        print("loud", now)',
    '        last = now',
    '    if i2s_mic.clap():',
    '        print("clap")'
];

/**
 * A second of a tone as a WAV file.
 * @returns {Buffer} the file
 */
const toneFile = () => {
    const samples = Int16Array.from({length: 8000}, (_, i) => 12000 * Math.sin((2 * Math.PI * 500 * i) / 8000));
    const head = Buffer.alloc(44);
    head.write('RIFF', 0);
    head.writeUInt32LE(36 + samples.byteLength, 4);
    head.write('WAVEfmt ', 8);
    [[16, 4], [1, 2], [1, 2], [8000, 4], [16000, 4], [2, 2], [16, 2]].reduce(
        (at, [value, bytes]) => head.writeUIntLE(value, at, bytes), 16);
    head.write('data', 36);
    head.writeUInt32LE(samples.byteLength, 40);
    return Buffer.concat([head, Buffer.from(samples.buffer)]);
};

test('its setup block places it wired; the test tone, quiet and a clap', async ({page}) => {
    const errors = await openEditor(page, server);
    await chooseBoard(page);
    await addBlocks(page, `<block type="${BEGIN}" x="40" y="40"></block>`);
    // placed on the Wiring tab it brings its setup block; a new one places it wired
    await openTab(page, 'wiring');
    await page.locator('[data-catalogue-part="inmp441"]').click();
    const setups = () => page.evaluate(type => window.__makerblocksTestHooks.ScratchBlocks.getMainWorkspace()
        .getBlocksByType(type, false).length, `${D}_mic_setup`);
    await blocksOf(page, `${D}_mic_setup`);
    await expect.poll(setups).toBe(1);
    await openTab(page, 'code');
    await page.evaluate(type => {
        const {ScratchBlocks} = window.__makerblocksTestHooks;
        const workspace = ScratchBlocks.getMainWorkspace();
        const [old] = workspace.getBlocksByType(type, false);
        const xml = ScratchBlocks.Xml.blockToDom(old, true);
        const hat = old.getPreviousBlock();
        old.dispose(true);
        hat.nextConnection.connect(ScratchBlocks.Xml.domToBlock(xml, workspace).previousConnection);
    }, `${D}_mic_setup`);
    const wires = () => page.evaluate(() => (window.__makerblocksTestHooks.vm.runtime.wiring || {wires: []})
        .wires.map(({from, to}) => [from, to].sort().join(' ')));
    await expect.poll(async () => (await wires()).length).toBe(6);
    expect((await wires()).some(pair => /^board:GND .*:LR$/.test(pair))).toBe(true);
    expect(await page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.capabilities.uploadBlock().opcodes))
        .toEqual([]);

    await expect(page.locator('.cm-content').first()).toContainText('i2s_mic.setup(6, 5, 4)');

    await typeProgram(page, PROGRAM);
    await openTab(page, 'simulation');
    await page.getByTestId('simulation-run').click();
    const console = page.getByTestId('simulation-console');
    await expect(console).toContainText('loud 2', {timeout: 20000});
    await expect(console).not.toContainText('clap');
    await page.getByTestId('simulation-hears').selectOption('quiet');
    await expect(console).toHaveText(/loud 0\n$/);
    await expect(page.getByTestId('simulation-level')).toHaveAttribute('value', '0');
    await page.waitForTimeout(300);
    await page.getByTestId('simulation-clap').click();
    await expect(console).toContainText('clap\n');
    await expect(page.getByTestId('simulation-circuit-note')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('a microphone with an analog output: "when it gets loud" starts a script, for a MAX9814 and for a sound sensor', async ({page}) => {
    const errors = await openEditor(page, server);
    await chooseBoard(page);
    // a sound sensor that is there already gets the setup block with its number; the other block brings a MAX9814, wired
    await page.getByTitle('Add Extension').click();
    await page.locator('button[data-pack-id="drv-analog-mic"]').click();
    await blocksOf(page, `${D}_soundLevel_setup`);
    await wire(page, ['sound-sensor'], {
        'sound-sensor-1:VCC': '3V3',
        'sound-sensor-1:GND': 'GND',
        'sound-sensor-1:AO': 'IO2'
    });
    const say = text => `<block type="${D}_console_consolePrint"><value name="TEXT">` +
        `<shadow type="text"><field name="TEXT">${text}</field></shadow></value></block>`;
    const setup = (n, pin, next = '') => `<block type="${D}_soundLevel_setup"><field name="N">${n}</field>` +
        `<field name="PIN">${pin}</field>${next}</block>`;
    await addBlocks(page, `<block type="${BEGIN}" x="40" y="40"><next>${
        setup(1, 2, `<next>${setup(2, 1, `<next>${say('ready')}</next>`)}</next>`)}</next></block>`);
    const parts = () => page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.wiring.parts.map(({part}) => part));
    await expect.poll(parts).toEqual(['esp32-s3-devkitc-1', 'sound-sensor', 'max9814']);
    const hat = (n, y) => `<block type="event_analogMic_loud" x="400" y="${y}"><field name="N">${n}</field>` +
        `<field name="LEVEL">80</field><next>${say(`heard ${n}`)}</next></block>`;
    await addBlocks(page, hat(1, 40) + hat(2, 200));
    const code = page.locator('.cm-content').first();
    for (const line of ['analog_mic.setup(1, 2)', 'analog_mic.setup(2, 1)', "analog_mic.is_louder(1, '80')",
        "analog_mic.is_louder(2, '80')"]) {
        await expect(code).toContainText(line);
    }
    await openTab(page, 'simulation');
    const amplifier = await page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.wiring.parts
        .find(({part}) => part === 'max9814').id);
    for (const id of [amplifier, 'sound-sensor-1']) {
        await card(page, id).getByTestId('simulation-hears')
            .selectOption('quiet');
    }
    await page.getByTestId('simulation-run').click();
    const console = page.getByTestId('simulation-console');
    await expect(console).toContainText('ready', {timeout: 20000});
    await page.waitForTimeout(500);
    await expect(console).not.toContainText('heard');
    await card(page, 'sound-sensor-1').getByTestId('simulation-clap')
        .click();
    await expect(console).toContainText('heard 1');
    await expect(console).not.toContainText('heard 2');
    await card(page, amplifier).getByTestId('simulation-clap')
        .click();
    await expect(console).toContainText('heard 2');
    await expect(page.getByTestId('simulation-circuit-note')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('a sound file is heard; a recording of it is played', async ({page}) => {
    await recordSound(page);
    const errors = await openEditor(page, server);
    await chooseBoard(page);
    await wire(page, ['inmp441', 'speaker'], {...MIC, 'speaker-1:P': 'IO7', 'speaker-1:N': 'GND'});
    await blocksOf(page, `${D}_mic_setup`);
    await typeProgram(page, [
        ...PROGRAM.slice(0, 2), 'enable_pdm(1, 7)', PROGRAM[2], 'i2s_mic.record(0.6)', 'i2s_mic.play()', 'print("done")'
    ]);
    await openTab(page, 'simulation');
    const microphone = card(page, 'inmp441-1');
    await microphone.getByTestId('simulation-hears').selectOption('file');
    await microphone.getByTestId('simulation-sound-file')
        .setInputFiles({name: 'no.wav', mimeType: 'audio/wav', buffer: Buffer.from('nothing')});
    await expect(microphone.getByRole('alert')).toContainText('not a sound');
    await microphone.getByTestId('simulation-sound-file')
        .setInputFiles({name: 'tone.wav', mimeType: 'audio/wav', buffer: toneFile()});
    await expect(microphone.getByRole('button', {name: 'tone.wav'})).toBeVisible();
    await expect(microphone.getByRole('alert')).toHaveCount(0);
    await page.getByTestId('simulation-run').click();
    await expect(page.getByTestId('simulation-console')).toHaveText('done\n', {timeout: 20000});
    expect(await pitchPlayed(page, 500)).toBeGreaterThan(0.05);
    expect(await pitchPlayed(page, 800)).toBeLessThan(0.02);
    // what it hears is no part of the project
    const project = await page.evaluate(() => window.__makerblocksTestHooks.vm.toJSON());
    expect(project).not.toContain('tone.wav');
    expect(errors).toEqual([]);
});

test('the microphone of the computer: a sign while it is on, off with Stop', async ({browserName, page}) => {
    test.skip(browserName !== 'chromium', 'only Chromium has a pretend microphone');
    await page.addInitScript(() => {
        window.__tracks = [];
        const {mediaDevices} = navigator;
        const open = mediaDevices.getUserMedia.bind(mediaDevices);
        mediaDevices.getUserMedia = async constraints => {
            const stream = await open(constraints);
            window.__tracks.push(...stream.getTracks());
            return stream;
        };
    });
    const errors = await openEditor(page, server);
    await chooseBoard(page);
    await wire(page, ['inmp441'], MIC);
    await blocksOf(page, `${D}_mic_setup`);
    await typeProgram(page, PROGRAM);
    await openTab(page, 'simulation');
    const tracks = () => page.evaluate(() => window.__tracks.map(({readyState}) => readyState));
    const notes = page.getByTestId('simulation-circuit-note');
    await page.getByTestId('simulation-hears').selectOption('live');
    expect(await tracks()).toEqual([]);
    await page.getByTestId('simulation-run').click();
    await expect(notes).toHaveText(/^Your microphone is on\./, {timeout: 20000});
    // Chromium's pretend microphone beeps
    await expect(page.getByTestId('simulation-console')).toContainText(/loud [23]/, {timeout: 20000});
    expect(await tracks()).toEqual(['live']);
    await page.getByTestId('simulation-stop').click();
    await expect(notes).toHaveCount(0);
    expect(await tracks()).toEqual(['ended']);
    expect(errors).toEqual([]);
});
