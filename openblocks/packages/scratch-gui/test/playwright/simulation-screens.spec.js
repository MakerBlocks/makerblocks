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
    const button = card(page, 'board/k1').getByRole('button', {name: 'K1', exact: true});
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
    const button = board.getByRole('button', {name: 'BOOT', exact: true});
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

test('the round box: a finger on its touch screen, flat and in 3D, and its battery', async ({page}) => {
    test.setTimeout(90000);
    const errors = await openEditor(page, server);
    await chooseBoard(page, 'spotpears3box');
    await typeProgram(page, [
        'from makerblocks import *',
        'import battery',
        'clear_screen(0x0000ff)',
        'was = 0',
        'while True:',
        '    pressed, x, y, gesture = touch_get()',
        '    if pressed != was:',
        '        was = pressed',
        '        print("down" if pressed else "up", x // 24, y // 24, battery.percent() if pressed else "")',
        '    if pressed:',
        '        draw_rectangle(x - 10, y - 10, 20, 20, 0xffff00)',
        '    time.sleep(0.02)'
    ]);
    await openTab(page, 'simulation');
    const board = card(page, 'board');
    const panel = board.getByRole('button', {name: 'Touch screen', exact: true});
    const said = page.getByTestId('simulation-console');
    await page.getByTestId('simulation-run').click();
    await expect.poll(() => colourAt(page, 60, 180).catch(() => null), {timeout: 30000}).toEqual([0, 0, 255, 255]);
    const {x, y, width, height} = await panel.boundingBox();
    await page.mouse.move(x + (width * 0.3), y + (height * 0.7));
    await page.mouse.down();
    await expect.poll(() => colourAt(page, 72, 168)).toEqual([255, 255, 0, 255]);
    await page.mouse.move(x + (width * 0.7), y + (height * 0.7), {steps: 4});
    await expect.poll(() => colourAt(page, 168, 168)).toEqual([255, 255, 0, 255]);
    await page.screenshot({path: test.info().outputPath('box-flat.png')});
    await page.mouse.up();
    await expect(said).toHaveText(/down [23] [67] (59|60)\s+up /);
    // what is in its case has controls of its own
    await expect(card(page, 'board/led')).toBeVisible();
    await card(page, 'board/battery').getByRole('slider')
        .fill('4.2');
    // a key touches the middle
    await panel.focus();
    await page.keyboard.down('Enter');
    await expect(said).toHaveText(/down 5 5 (99|100)\s*$/);
    await page.keyboard.up('Enter');
    await expect(said).toHaveText(/up \d+ \d+\s*$/);

    await page.getByTestId('simulation-3d').click();
    const world = page.getByTestId('simulation-world');
    await expect(world).toHaveAttribute('data-ready', 'true', {timeout: 20000});
    const canvas = await world.locator('canvas').boundingBox();
    const middle = [canvas.x + (canvas.width / 2), canvas.y + (canvas.height / 2)];
    await page.mouse.move(...middle);
    await expect(world).toHaveAttribute('data-over', 'board/touch:touch');
    const before = (await said.textContent()).match(/down/g).length;
    await page.mouse.down();
    await expect.poll(async () => (await said.textContent()).match(/down/g).length).toBe(before + 1);
    await page.screenshot({path: test.info().outputPath('box-3d.png')});
    await page.mouse.up();
    await expect(said).toHaveText(/up \d+ \d+\s*$/);
    expect(errors).toEqual([]);
});

test('a watch: its clock, its crown, how it is tilted and shaken', async ({page}) => {
    test.setTimeout(90000);
    const errors = await openEditor(page, server);
    await chooseBoard(page, 'lilygotwatchs3');
    await typeProgram(page, [
        'from makerblocks import *',
        'from makerblocks_motion import read',
        'import haptic',
        'clear_screen(0x00ff00)',
        'while read()[0] < 0.6:',
        '    time.sleep(0.02)',
        'print("tilted")',
        'while abs(read()[0]) < 1.5:',
        '    time.sleep(0.01)',
        'print("shaken")',
        'while not get_button(1, "pressed"):',
        '    time.sleep(0.02)',
        'haptic.vibrate(800, 100)',
        'time.sleep(1)',
        'raise SystemExit'
    ]);
    await openTab(page, 'simulation');
    const motion = card(page, 'board/motion');
    const said = page.getByTestId('simulation-console');
    await page.getByTestId('simulation-run').click();
    await expect.poll(() => colourAt(page, 10, 10).catch(() => null), {timeout: 30000}).toEqual([0, 255, 0, 255]);
    await expect(card(page, 'board/clock')).toContainText(String(new Date().getFullYear()));
    await motion.getByTestId('simulation-sensor-source').selectOption('hand');
    await motion.getByTestId('simulation-tilt-right').fill('45');
    await expect(said).toHaveText('tilted\n');
    await motion.getByTestId('simulation-shake').click();
    await expect(said).toHaveText('tilted\nshaken\n');
    await page.screenshot({path: test.info().outputPath('watch-flat.png'), fullPage: true});
    await card(page, 'board/crown').getByRole('button', {name: 'Crown and battery', exact: true})
        .focus();
    await page.keyboard.press('Enter', {delay: 100});
    await expect(card(page, 'board/vibration')).toContainText('Vibrates at');
    await expect(page.getByTestId('simulation-status')).toHaveText('The program is at its end');
    await expect(card(page, 'board/vibration')).toContainText('Does not vibrate');
    expect(errors).toEqual([]);
});
