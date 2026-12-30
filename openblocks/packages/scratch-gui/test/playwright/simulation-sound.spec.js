// @ts-check
const {test, expect} = require('@playwright/test');
const {
    addBlocks, blocksOf, card, chooseBoard, openEditor, openTab, pitchPlayed, recordSound, serveBuild, typeProgram, wire
} = require('../helpers/simulation-page');

/**
 * OpenBlock / MakerBlocks: what a simulated ESP32-S3-DevKitC-1 shows on a small OLED and plays on a buzzer or loudspeaker
 * (docs/design-simulation.md).
 */

/** @type {import('http').Server} */
let server;
test.beforeAll(async () => {
    server = await serveBuild();
});
test.afterAll(() => new Promise(resolve => server.close(resolve)));

const D = 'esp32s3devkitc1';
const BEGIN = `event_when${D}begin`;
const text = value => `<shadow type="text"><field name="TEXT">${value}</field></shadow>`;
const number = value => `<shadow type="math_number"><field name="NUM">${value}</field></shadow>`;

test.describe('MakerBlocks: an OLED on the simulated DevKitC-1', () => {
    const SHOW_HI = `<block type="${D}_ssd1306_text" id="hi" x="400" y="40"><field name="ENGINE">1</field>` +
        `<value name="TEXT">${text('Hi')}</value><value name="X">${number(0)}</value>` +
        `<value name="Y">${number(0)}</value></block>`;

    test('placed on the Wiring tab it brings its blocks and its setup, and shows a text', async ({page}) => {
        const errors = await openEditor(page, server);
        await chooseBoard(page);
        await addBlocks(page, `<block type="${BEGIN}" id="begin" x="40" y="40"></block>`);
        await openTab(page, 'wiring');
        await page.locator('[data-catalogue-part="ssd1306"]').click();
        await blocksOf(page, `${D}_ssd1306_text`);
        // joined to the board by hand, as any part placed there
        await page.evaluate(() => {
            const {vm} = window.__makerblocksTestHooks;
            const {id} = vm.runtime.wiring.parts.find(({part}) => part === 'ssd1306');
            const pads = {VCC: '3V3', GND: 'GND', SDA: 'IO8', SCL: 'IO9'};
            vm.replaceWiring(Object.assign({}, vm.runtime.wiring, {
                wires: Object.entries(pads).map(([pin, pad], i) => (
                    {id: `w${i}`, from: `${id}:${pin}`, to: `board:${pad}`}))
            }));
        });

        // no block that needs the drawing blocks of a board with a screen; what is there may be uploaded
        const palette = await page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.getBlocksXML()
            .map(({xml}) => xml)
            .join(''));
        expect(palette).toContain('_ssd1306_text"');
        expect(palette).not.toContain('_ssd1306_useOled"');
        await openTab(page, 'code');
        await expect(page.locator('.cm-content').first()).toContainText('makerblocks_screens.Screen(');
        await addBlocks(page, SHOW_HI);
        await page.evaluate(() => {
            const ws = window.__makerblocksTestHooks.ScratchBlocks.getMainWorkspace();
            let last = ws.getBlockById('begin');
            while (last.getNextBlock()) last = last.getNextBlock();
            last.nextConnection.connect(ws.getBlockById('hi').previousConnection);
        });
        await expect(page.locator('.cm-content').first()).toContainText('.text(\'Hi\'');
        expect(await page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.capabilities.uploadBlock().opcodes))
            .toEqual([]);

        await openTab(page, 'simulation');
        await page.getByTestId('simulation-run').click();
        await expect(page.getByTestId('simulated-screen')).toHaveAttribute('d', /^M\d/, {timeout: 20000});
        await expect(page.getByTestId('simulation-circuit-note')).toHaveCount(0);
        await expect(page.getByTestId('simulation-console')).toHaveText('');
        expect(errors).toEqual([]);
    });

    test('a dark screen says why', async ({page}) => {
        const errors = await openEditor(page, server);
        await chooseBoard(page);
        const power = {'ssd1306-1:VCC': '3V3', 'ssd1306-1:GND': 'GND'};
        await wire(page, ['ssd1306'], {...power, 'ssd1306-1:SDA': 'IO9', 'ssd1306-1:SCL': 'IO8'});
        await blocksOf(page, `${D}_ssd1306_setup`);
        // by hand: a setup block and the wires of its part keep each other right
        await typeProgram(page, [
            'from makerblocks import *',
            'import ssd1306',
            'ssd1306.SSD1306_I2C(128, 64, i2c(1))'
        ]);
        await openTab(page, 'simulation');
        await page.getByTestId('simulation-run').click();
        const note = page.getByTestId('simulation-circuit-note');
        await expect(note).toHaveText('ssd1306 1 stays dark: SDA and SCL are the wrong way round.', {timeout: 20000});
        await expect(card(page, 'ssd1306-1').getByTestId('simulated-screen')).toHaveCount(0);
        await wire(page, ['ssd1306'], {'ssd1306-1:SDA': 'IO8', 'ssd1306-1:SCL': 'IO9', 'ssd1306-1:GND': 'GND'});
        await page.getByTestId('simulation-run').click();
        await expect(note).toHaveText('ssd1306 1 stays dark: it has no power. Connect VCC to 3V3 and GND to GND.');
        expect(errors).toEqual([]);
    });
});

test.describe('MakerBlocks: the sound of the simulated DevKitC-1', () => {
    test('a buzzer’s blocks are heard; mute, pause and stop', async ({page}) => {
        await recordSound(page);
        const errors = await openEditor(page, server);
        await chooseBoard(page);
        await wire(page, ['buzzer'], {'buzzer-1:SIG': 'IO5', 'buzzer-1:GND': 'GND'});
        await blocksOf(page, `${D}_buzzer_tone`);
        const sounds = page.getByTestId('simulation-sound');
        await typeProgram(page, [
            'from makerblocks import *',
            'import buzzer',
            'buzzer.buzz_tone(5, 440, 300)',
            'print("first")',
            'buzzer.buzz_start(5, 1000)'
        ]);
        await openTab(page, 'simulation');
        await expect(sounds).toHaveText('Silent');
        await page.getByTestId('simulation-run').click();
        await expect(page.getByTestId('simulation-console')).toContainText('first', {timeout: 20000});
        await expect(sounds).toHaveText('1000 Hz');
        await expect.poll(() => pitchPlayed(page, 1000)).toBeGreaterThan(0.3);
        expect(await pitchPlayed(page, 440)).toBeGreaterThan(0.3);
        expect(await pitchPlayed(page, 700)).toBeLessThan(0.1);

        // the picture of the sound is not a flat line
        const isWave = () => card(page, 'buzzer-1').locator('canvas')
            .evaluate(canvas => {
                const {data} = canvas.getContext('2d').getImageData(0, 0, canvas.width, 8);
                return data.some(value => value > 0);
            });
        await expect.poll(isWave).toBe(true);
        const mute = card(page, 'buzzer-1').getByTestId('simulation-mute');
        await mute.click();
        await expect(mute).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByTestId('simulation-mute').first()).toHaveAttribute('aria-pressed', 'true');

        const count = () => page.evaluate(() => window.__played.length);
        await page.getByTestId('simulation-pause').click();
        await expect.poll(isWave).toBe(false);
        const paused = await count();
        await page.waitForTimeout(200);
        expect(await count()).toBe(paused);
        await page.getByTestId('simulation-pause').click();
        await expect.poll(count).toBeGreaterThan(paused);
        await expect(page.getByTestId('simulation-circuit-note')).toHaveCount(0);
        await page.getByTestId('simulation-speed').selectOption('2');
        await expect(page.getByTestId('simulation-circuit-note')).toHaveText('There is sound at the speed 1× only.');
        // the tone goes on after the last line, as on a board, until Stop
        await page.getByTestId('simulation-stop').click();
        await expect(page.getByTestId('simulation-run')).toBeVisible();
        expect(errors).toEqual([]);
    });

    test('a loudspeaker plays a sound of the project', async ({page}) => {
        await recordSound(page);
        const errors = await openEditor(page, server);
        await chooseBoard(page);
        await wire(page, ['speaker'], {'speaker-1:P': 'IO5', 'speaker-1:N': 'GND'});
        const name = await page.evaluate(() =>
            window.__makerblocksTestHooks.vm.runtime.targets.find(target => !target.isStage).sprite.sounds[0].name);
        await typeProgram(page, [
            'from makerblocks import *',
            'enable_pdm(1, 5)',
            `sound_play('${name}', True)`,
            'print("done", time.ticks_ms() > 300)'
        ]);
        await openTab(page, 'simulation');
        await page.getByTestId('simulation-run').click();
        await expect(page.getByTestId('simulation-sound')).toHaveText('Plays a sound', {timeout: 20000});
        await expect(page.getByTestId('simulation-circuit-note')).toContainText('takes more current than a pin can give');
        await expect(page.getByTestId('simulation-console')).toHaveText('done True\n', {timeout: 20000});
        const loudest = await page.evaluate(() => Math.max(...window.__played.map(({samples}) => Math.max(...samples))));
        expect(loudest).toBeGreaterThan(0.05);
        expect(errors).toEqual([]);
    });

    test('an I2S speaker on the XIAO: only blocks, wired by its setup block, and heard', async ({page}) => {
        const X = 'xiaoesp32s3';
        await recordSound(page);
        const errors = await openEditor(page, server);
        await chooseBoard(page, X);
        await page.getByTitle('Add Extension').click();
        await page.locator('button[data-pack-id="drv-i2s-speaker"]').click();
        await blocksOf(page, `${X}_speaker_setup`);
        // the blocks as the palette has them, under "when board starts"
        await page.evaluate(([begin, types]) => {
            const {ScratchBlocks} = window.__makerblocksTestHooks;
            const {save, append} = ScratchBlocks.serialization.blocks;
            const ws = ScratchBlocks.getMainWorkspace();
            const palette = ws.getFlyout().getWorkspace()
                .getTopBlocks(false);
            let last = append({type: begin, x: 40, y: 40}, ws);
            types.forEach(type => {
                const block = append(save(palette.find(shown => shown.type === type)), ws);
                // D6, which is the XIAO's alone: the console's on the other boards with its firmware
                if (type.endsWith('_speaker_setup')) block.setFieldValue('43', 'DIN');
                last.nextConnection.connect(block.previousConnection);
                last = block;
            });
        }, [`event_when${X}begin`, [`${X}_speaker_setup`, `${X}_sound_playTone`]]);
        await expect.poll(() => page.evaluate(() => (window.__makerblocksTestHooks.vm.runtime.wiring || {wires: []}).wires
            .map(({from, to}) => [from, to].sort().join(' ')).sort())).toHaveLength(5);
        await expect(page.locator('.cm-content').first()).toContainText('makerblocks_i2s.setup(1, 43, ');
        expect(await page.evaluate(() => window.__makerblocksTestHooks.vm.runtime.capabilities.uploadBlock().opcodes))
            .toEqual([]);
        const hertz = Number((await page.locator('.cm-content').first()
            .innerText()).match(/play_tone\((\d+)/)[1]);

        await openTab(page, 'simulation');
        await page.getByTestId('simulation-run').click();
        await expect.poll(() => pitchPlayed(page, hertz), {timeout: 20000}).toBeGreaterThan(0.2);
        await expect(page.getByTestId('simulation-console')).toHaveText('');
        await expect(page.getByTestId('simulation-circuit-note')).toHaveCount(0);
        expect(errors).toEqual([]);
    });
});
