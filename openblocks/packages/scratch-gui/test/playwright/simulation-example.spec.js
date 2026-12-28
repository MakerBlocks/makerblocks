// @ts-check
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

test('talk to the DevKit: the loudness is a bar on the OLED, and a clap is answered with a melody', async ({page}) => {
    test.setTimeout(60000);
    await recordSound(page);
    const errors = await openEditor(page, server);
    page.on('dialog', dialog => dialog.accept());
    await page.getByText('File', {exact: true}).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByText('Load from your computer').click();
    await (await chooser).setFiles(path.join(EXAMPLES, 'talk-to-the-devkit.sb3'));
    await page.keyboard.press('Escape');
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
