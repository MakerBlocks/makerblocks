// @ts-check
const {test, expect} = require('@playwright/test');
const {
    addBlocks, blocksOf, card, chooseBoard, openEditor, openTab, serveBuild, typeProgram, wire
} = require('../helpers/simulation-page');

/**
 * OpenBlock / MakerBlocks: the simulated board pressed in other ways than with one mouse: with keys of the computer,
 * with two fingers, and with the gestures of a touch screen (docs/design-simulation.md).
 */
test.describe.configure({timeout: 180000});

let server = null;
test.beforeAll(async () => {
    server = await serveBuild();
});
test.afterAll(() => server.close());

const print = (text, device = 'makerblocks') => `<block type="${device}_console_consolePrint"><value name="TEXT"><shadow type="text">` +
    `<field name="TEXT">${text}</field></shadow></value></block>`;
const hat = (event, field, value, text, y) => `<block type="${event}" x="400" y="${y}">` +
    `<field name="${field}">${value}</field><next>${print(text, /when(.*?)(button|gesture)/.exec(event)[1])}</next>` +
    '</block>';

const run = async page => {
    await openTab(page, 'simulation');
    await page.getByTestId('simulation-run').click();
    await expect(page.getByTestId('simulation-stop')).toBeVisible();
    await expect(page.getByTestId('simulation-status')).toHaveText('', {timeout: 30000});
    // the program is past its start
    await page.waitForTimeout(1500);
};
/** How often the console says each of the texts. */
const said = async (page, texts) => {
    const lines = (await page.getByTestId('simulation-console').innerText()).split('\n');
    return texts.map(text => lines.filter(line => line.trim() === text).length);
};
const keyOf = (page, id) => page.getByTestId(`simulation-key-${id}`);
const isPressed = (page, id) => card(page, id).getByRole('button', {exact: true, name: id.slice(-2).toUpperCase()})
    .getAttribute('aria-pressed');

test('keys press K1 and K2 together, get changed, and are saved with the project', async ({page}) => {
    const errors = await openEditor(page, server);
    await chooseBoard(page, 'makerblocks');
    const event = 'event_whenmakerblocksbuttonpressed';
    await blocksOf(page, event);
    await addBlocks(page, hat(event, 'KEY_OPTION', 'a', 'one', 50) + hat(event, 'KEY_OPTION', 'b', 'two', 200) +
        hat(event, 'KEY_OPTION', 'ab', 'both', 350));
    await run(page);
    await expect(keyOf(page, 'board/k1')).toHaveText('Key1');
    await expect(keyOf(page, 'board/k2')).toHaveText('Key2');

    await page.keyboard.down('1');
    await page.waitForTimeout(150);
    await page.keyboard.down('2');
    await expect.poll(() => Promise.all(['board/k1', 'board/k2'].map(id => isPressed(page, id))))
        .toEqual(['true', 'true']);
    await expect.poll(() => said(page, ['one', 'two', 'both'])).toEqual([1, 1, 1]);
    await page.keyboard.up('1');
    await page.keyboard.up('2');
    await expect.poll(() => Promise.all(['board/k1', 'board/k2'].map(id => isPressed(page, id))))
        .toEqual(['false', 'false']);

    // a key that is taken asks first
    await keyOf(page, 'board/k1').click();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('alert')).toContainText('needs that key');
    await page.keyboard.press('2');
    await expect(page.getByRole('alert')).toContainText('2 already presses K2.');
    await page.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(keyOf(page, 'board/k1')).toHaveText('Key1');
    await keyOf(page, 'board/k1').click();
    await page.keyboard.press('2');
    await page.getByRole('button', {name: 'Move it here'}).click();
    await expect(keyOf(page, 'board/k1')).toHaveText('Key2');
    await expect(keyOf(page, 'board/k2')).toHaveText('Key–');
    await keyOf(page, 'board/k2').click();
    await page.keyboard.press('q');
    await expect(keyOf(page, 'board/k2')).toHaveText('KeyQ');
    // choosing keys pressed nothing, and did not stop the program
    expect(await said(page, ['one', 'two', 'both'])).toEqual([1, 1, 1]);
    await page.keyboard.down('q');
    await expect.poll(() => said(page, ['one', 'two', 'both'])).toEqual([1, 2, 1]);
    await page.keyboard.up('q');

    const kept = await page.evaluate(async () => {
        const {vm} = window.__makerblocksTestHooks;
        const json = vm.toJSON();
        await vm.loadProject(json);
        return json;
    });
    expect(kept).toContain('"board/k2":"KeyQ"');
    await openTab(page, 'simulation');
    await expect(keyOf(page, 'board/k1')).toHaveText('Key2');
    await expect(keyOf(page, 'board/k2')).toHaveText('KeyQ');
    expect(errors).toEqual([]);
});

test('a joystick leans while its key is held', async ({page}) => {
    const errors = await openEditor(page, server);
    await chooseBoard(page);
    await wire(page, ['joystick-module'], {
        'joystick-module-1:VRX': 'IO4',
        'joystick-module-1:VRY': 'IO5',
        'joystick-module-1:SW': 'IO6',
        'joystick-module-1:VCC': '3V3',
        'joystick-module-1:GND': 'GND'
    });
    await typeProgram(page, [
        'from machine import ADC, Pin', 'import time', 'x = ADC(Pin(4), atten=ADC.ATTN_11DB)', 'while True:',
        '    print("low" if x.read_u16() < 9000 else "high" if x.read_u16() > 56000 else "mid")', '    time.sleep(0.05)'
    ]);
    await run(page);
    const last = async () => (await page.getByTestId('simulation-console').innerText()).trim().split('\n')
        .pop();
    await expect.poll(last).toBe('mid');
    await card(page, 'joystick-module-1').getByText('Keys', {exact: true})
        .click();
    for (const [way, key] of [['left', 'a'], ['right', 'd']]) {
        await keyOf(page, `joystick-module-1:${way}`).click();
        await page.keyboard.press(key);
    }
    await page.keyboard.down('a');
    const left = await expect.poll(last).not.toBe('mid').then(last);
    await page.keyboard.up('a');
    await expect.poll(last).toBe('mid');
    await page.keyboard.down('d');
    await expect.poll(last).toBe(left === 'low' ? 'high' : 'low');
    await page.keyboard.up('d');
    await expect.poll(last).toBe('mid');
    expect(errors).toEqual([]);
});

test('"Do it" makes a gesture that the program hears once', async ({page}) => {
    const errors = await openEditor(page, server);
    await chooseBoard(page, 'spotpears3box');
    const event = 'event_whenspotpears3boxgesture';
    await blocksOf(page, event);
    // the start hat starts the screen, and the touch chip with it
    await addBlocks(page, [
        '<block type="event_whenspotpears3boxbegin" x="40" y="50"></block>',
        hat(event, 'GESTURE_OPTION', '1', 'up', 50),
        hat(event, 'GESTURE_OPTION', '3', 'left', 200),
        hat(event, 'GESTURE_OPTION', '11', 'double', 350)
    ].join(''));
    await run(page);
    const words = ['up', 'left', 'double'];
    const doIt = page.getByTestId('simulation-do-gesture');
    await doIt.click();
    await expect.poll(() => said(page, words)).toEqual([1, 0, 0]);
    await page.getByTestId('simulation-gesture').selectOption('swipe-left');
    await doIt.click();
    await expect.poll(() => said(page, words)).toEqual([1, 1, 0]);
    await page.getByTestId('simulation-gesture').selectOption('double-tap');
    await keyOf(page, 'board/touch:double-tap').click();
    await page.keyboard.press('t');
    await page.keyboard.press('t');
    await expect.poll(() => said(page, words)).toEqual([1, 1, 1]);
    await page.waitForTimeout(1000);
    expect(await said(page, words)).toEqual([1, 1, 1]);
    expect(errors).toEqual([]);
});

test('the name of a part turns the board to it, and two fingers press two buttons in 3D', async ({browser, browserName}) => {
    const context = await browser.newContext({hasTouch: true, viewport: {width: 1360, height: 800}});
    const page = await context.newPage();
    const errors = await openEditor(page, server);
    await chooseBoard(page, 'makerblocks');
    await typeProgram(page, [
        'from machine import Pin', 'import time', 'k1, k2 = [Pin(p, Pin.IN, Pin.PULL_UP) for p in (8, 10)]',
        'was = None', 'while True:', '    now = "down:%d%d" % (1 - k1.value(), 1 - k2.value())', '    if now != was:',
        '        print(now)', '    was = now', '    time.sleep(0.02)'
    ]);
    await run(page);
    await page.getByTestId('simulation-3d').click();
    const world = page.getByTestId('simulation-world');
    await expect(world).toHaveAttribute('data-ready', 'true', {timeout: 60000});
    await page.waitForTimeout(1000);
    /** Where each of the buttons is seen, by moving the mouse over the board. */
    const look = async () => {
        const area = await world.boundingBox();
        const found = {};
        for (let y = area.y + (area.height * 0.2); y < area.y + (area.height * 0.9); y += 9) {
            for (let x = area.x + (area.width * 0.2); x < area.x + (area.width * 0.8); x += 14) {
                await page.mouse.move(x, y);
                await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(null))));
                const over = await world.getAttribute('data-over');
                if (over && !found[over]) found[over] = {x, y};
                if (found['board/k1:button'] && found['board/k2:button']) return found;
            }
        }
        return found;
    };
    await page.getByRole('button', {name: 'K1', exact: true}).first()
        .click();
    await page.waitForTimeout(1000);
    if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/turned-${browserName}.png`});
    const places = await look();
    expect(Object.keys(places)).toEqual(expect.arrayContaining(['board/k1:button', 'board/k2:button']));

    // only Chromium lets a test touch with two fingers
    if (browserName === 'chromium') {
        const last = async () => (await page.getByTestId('simulation-console').innerText()).trim().split('\n')
            .pop();
        const touch = await context.newCDPSession(page);
        const fingers = ['board/k1:button', 'board/k2:button'].map((spot, id) => Object.assign({id}, places[spot]));
        const send = (type, touchPoints) => touch.send('Input.dispatchTouchEvent', {type, touchPoints});
        await send('touchStart', [fingers[0]]);
        await expect.poll(last).toBe('down:10');
        await send('touchStart', fingers);
        await expect.poll(last).toBe('down:11');
        await send('touchEnd', []);
        await expect.poll(last).toBe('down:00');
    }
    expect(errors).toEqual([]);
    await context.close();
});
