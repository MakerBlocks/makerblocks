// @ts-check
const {test, expect} = require('@playwright/test');
const {card, chooseBoard, openEditor, openTab, serveBuild, typeProgram} = require('../helpers/simulation-page.js');

/**
 * OpenBlock / MakerBlocks: a simulated board with a colour screen (docs/design-simulation.md): the C3 MiniTV, whose own
 * firmware fills the pretend screen and reads the side buttons, flat and in 3D.
 */

/** @type {import('http').Server} */
let server;
test.beforeAll(async () => {
    server = await serveBuild();
});
test.afterAll(() => new Promise(resolve => server.close(resolve)));

const PROGRAM = [
    'from makerblocks import *',
    'clear_screen(0x0000ff)',
    'draw_rectangle(0, 0, 40, 40, 0xffff00)',
    'while not get_button(1, "pressed"):',
    '    time.sleep(0.02)',
    'draw_rectangle(88, 88, 40, 40, 0xff0000)',
    'time.sleep(0.2)',
    'raise SystemExit'
];

const colourAt = (page, x, y) => page.locator('canvas[data-testid="simulated-screen"]').evaluate(
    (canvas, at) => Array.from(canvas.getContext('2d').getImageData(at.x, at.y, 1, 1).data), {x, y});

test('the C3 MiniTV: its screen shows what is drawn, and a side button is pressed', async ({page}) => {
    test.setTimeout(90000);
    const errors = await openEditor(page, server);
    await chooseBoard(page, 'makerblocks');
    await typeProgram(page, PROGRAM);
    await openTab(page, 'simulation');
    // the buttons at its underside have controls of their own
    const button = card(page, 'board/k1').getByRole('button', {name: 'K1'});
    await expect(card(page, 'board/boot')).toBeVisible();
    await page.getByTestId('simulation-run').click();
    await expect.poll(() => colourAt(page, 10, 10).catch(() => null), {timeout: 30000}).toEqual([255, 255, 0, 255]);
    expect(await colourAt(page, 120, 120)).toEqual([0, 0, 255, 255]);
    await button.focus();
    await page.keyboard.down(' ');
    await expect.poll(() => colourAt(page, 120, 120)).toEqual([255, 0, 0, 255]);
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.up(' ');
    await expect(page.getByTestId('simulation-status')).toHaveText('The program is at its end');
    await expect(page.getByTestId('simulation-console')).toHaveText('');
    await page.screenshot({path: test.info().outputPath('minitv-flat.png')});
    // the same board in 3D
    await page.getByTestId('simulation-3d').click();
    await expect(page.getByTestId('simulation-world')).toHaveAttribute('data-ready', 'true', {timeout: 20000});
    await page.screenshot({path: test.info().outputPath('minitv-3d.png')});
    expect(errors).toEqual([]);
});

test('the C3 board with an OLED: its screen, its BOOT button and its blue LED', async ({page}) => {
    test.setTimeout(90000);
    const errors = await openEditor(page, server);
    await chooseBoard(page, 'esp32c3oled042');
    await typeProgram(page, [
        'from makerblocks import *',
        'set_led(1)',
        'display_text_at_position("Hi", 4, 4, 0xffffff)',
        'while not get_button(1, "pressed"):',
        '    time.sleep(0.02)',
        'clear_screen(0xffffff)',
        'time.sleep(0.2)',
        'raise SystemExit'
    ]);
    await openTab(page, 'simulation');
    const board = page.locator('[data-module="esp32-c3-oled-042"]').first();
    const lit = () => board.locator('[data-testid="simulated-screen"]').evaluate(
        path => (path.getAttribute('d').match(/h(\d+)/g) || []).reduce((sum, run) => sum + Number(run.slice(1)), 0));
    await page.getByTestId('simulation-run').click();
    await expect.poll(() => lit().catch(() => 0), {timeout: 30000}).toBeGreaterThan(20);
    expect(await lit()).toBeLessThan(400);
    // the light of its LED is blue
    await expect(board.locator('circle[fill="#3f8cff"]')).toHaveCount(2);
    await page.screenshot({path: test.info().outputPath('oled-flat.png')});
    const button = board.getByRole('button', {name: 'BOOT'});
    await button.focus();
    await page.keyboard.down(' ');
    await expect.poll(lit).toBe(72 * 40);
    await page.keyboard.up(' ');
    await expect(page.getByTestId('simulation-status')).toHaveText('The program is at its end');
    await page.getByTestId('simulation-3d').click();
    await expect(page.getByTestId('simulation-world')).toHaveAttribute('data-ready', 'true', {timeout: 20000});
    await page.screenshot({path: test.info().outputPath('oled-3d.png')});
    expect(errors).toEqual([]);
});
