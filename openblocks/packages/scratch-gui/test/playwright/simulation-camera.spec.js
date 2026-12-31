// @ts-check
const {test, expect} = require('@playwright/test');
const {card, chooseBoard, openEditor, openTab, serveBuild, typeProgram, wire} = require('../helpers/simulation-page');

/**
 * OpenBlock / MakerBlocks: the simulated ESP32-P4 board with a display and a camera on its ribbon cables
 * (docs/design-simulation.md): the camera sees the 3D world, a picture, a video, or the computer's own camera, which is
 * Chromium's pretend one here.
 */

/** @type {import('http').Server} */
let server;
test.beforeAll(async () => {
    server = await serveBuild();
});
test.afterAll(() => new Promise(resolve => server.close(resolve)));
// drawing the 3D world without a graphics card takes its time
test.beforeEach(() => test.setTimeout(90000));

test.use({launchOptions: {args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']}});

const P4 = 'waveshare-esp32-p4-wifi6-dev-kit';
const DISPLAY = 'waveshare-7-dsi-touch-a';
const CAMERA = 'raspberry-pi-camera';
/** "MakerBlocks" as a QR code, a row of 21 squares per number (board-firmware/hw-tests/device/media.py). */
const QR = [
    0x1fcb7f, 0x104e41, 0x175b5d, 0x174a5d, 0x17455d, 0x104141, 0x1fd57f, 0x001b00, 0x1dfec4, 0x19b07b, 0x1cc5bf,
    0x0d9c20, 0x03d122, 0x001abe, 0x1fdebb, 0x105731, 0x175210, 0x174ae2, 0x1751bd, 0x105932, 0x1fd59b
];

/**
 * A green video, made by the browser before the program takes its time.
 * @param {import('@playwright/test').Page} page - the editor page
 * @returns {Promise<Array<number>>} the bytes of a WebM file
 */
const recordGreen = page => page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), {width: 320, height: 240});
    const context = canvas.getContext('2d');
    const recorder = new MediaRecorder(canvas.captureStream(30), {mimeType: 'video/webm'});
    const pieces = [];
    recorder.ondataavailable = ({data}) => data.size && pieces.push(data);
    const isOver = new Promise(resolve => {
        recorder.onstop = resolve;
    });
    recorder.start(40);
    for (let i = 0; i < 12 || pieces.length < 8; i++) {
        context.fillStyle = i % 2 ? '#00ff00' : '#00fe00';
        context.fillRect(0, 0, 320, 240);
        await new Promise(resolve => setTimeout(resolve, 40));
    }
    recorder.stop();
    await isOver;
    return Array.from(new Uint8Array(await new Blob(pieces).arrayBuffer()));
});

const start = async (page, parts = [CAMERA]) => {
    const errors = await openEditor(page, server);
    await chooseBoard(page, 'wavesharep4');
    const wires = {[`${CAMERA}-1:RIBBON`]: 'CAMERA'};
    if (parts.includes(DISPLAY)) {
        Object.assign(wires, {
            [`${DISPLAY}-1:RIBBON`]: 'DISPLAY', [`${DISPLAY}-1:5V`]: '5V', [`${DISPLAY}-1:GND`]: 'GND'
        });
    }
    await wire(page, parts, wires, P4);
    return errors;
};

test('it sees the 3D world, and the display shows that', async ({page}) => {
    const errors = await start(page, [DISPLAY, CAMERA]);
    const place = (id, use, at, more = {}) => ({id, use, ...more, place: {at, turn: [0, 0, 0, 1]}});
    await page.evaluate(assembly => {
        const {vm} = window.__makerblocksTestHooks;
        vm.setAssembly(assembly);
        vm.emit('ASSEMBLY_LOADED', assembly);
    }, {
        version: 1,
        items: [
            place('board', P4, [-300, 0, 0]),
            place(`${DISPLAY}-1`, DISPLAY, [-150, 0, 0]),
            place(`${CAMERA}-1`, CAMERA, [0, 0, 0]),
            // it fills the middle of what the camera sees
            place('block+1', 'block.60x60x20', [0, 0, 200], {color: '#e0201a'})
        ]
    });
    await typeProgram(page, [
        'from makerblocks import *',
        'print("model", camera_setup())',
        'picture = camera_picture(1, 360, 640)',
        'show_image_full(picture)',
        'c = image_colour(picture, 180, 300)',
        'print("red" if (c >> 16) - (c >> 8 & 255) > 80 else hex(c))',
        'c = image_colour(picture, 180, 20)',
        'print("light" if c & 255 > 150 else hex(c))'
    ]);
    await openTab(page, 'simulation');
    await page.getByTestId('simulation-run').click();
    await expect(page.getByTestId('simulation-console')).toHaveText('model 2\nred\nlight\n', {timeout: 30000});
    const middleOf = (locator, down) => locator.evaluate((canvas, y) => Array.from(canvas.getContext('2d')
        .getImageData(canvas.width / 2, canvas.height * y, 1, 1).data), down);
    const screen = card(page, `${DISPLAY}-1`).getByTestId('simulated-screen');
    const [red, green] = await middleOf(screen, 0.47);
    expect(red - green).toBeGreaterThan(80);
    // the card shows it too
    await expect.poll(async () => {
        const [r, g] = await middleOf(page.getByTestId('simulation-camera-picture'), 0.47);
        return r - g;
    }).toBeGreaterThan(80);
    await expect(page.getByTestId('simulation-circuit-note')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('a picture that stands in the world, and a video in its place', async ({page}) => {
    const errors = await start(page);
    const items = {
        version: 1,
        items: [
            {id: 'board', use: P4, place: {at: [-300, 0, 0], turn: [0, 0, 0, 1]}},
            {id: `${CAMERA}-1`, use: CAMERA, place: {at: [0, 0, 0], turn: [0, 0, 0, 1]}},
            // turned to the camera
            {id: 'picture+1', use: 'picture.200x150x6', picture: 'face', place: {at: [0, 0, 250], turn: [0, 1, 0, 0]}}
        ]
    };
    await page.evaluate(assembly => {
        const {vm} = window.__makerblocksTestHooks;
        vm.setAssembly(assembly);
        vm.emit('ASSEMBLY_LOADED', assembly);
    }, items);
    await typeProgram(page, [
        'from makerblocks import *',
        'camera_setup()',
        'last = None',
        'while True:',
        '    c = image_colour(camera_picture(1, 320, 240), 160, 50)',
        '    r, g, b = c >> 16, c >> 8 & 255, c & 255',
        '    now = "yellow" if r > 130 and g > 110 and b < 90 else "green" if g > 180 and r < 90 else "other"',
        '    if now != last:',
        '        print(now)',
        '        last = now'
    ]);
    await openTab(page, 'simulation');
    const video = await recordGreen(page);
    await page.getByTestId('simulation-run').click();
    const console = page.getByTestId('simulation-console');
    await expect(console).toHaveText('yellow\n', {timeout: 30000});
    await page.getByTestId('simulation-stop').click();
    await page.getByTestId('simulation-back').click();
    // the person's own video on the same frame
    await page.getByTestId('simulation-3d').click();
    await expect(page.getByTestId('simulation-world')).toHaveAttribute('data-ready', 'true', {timeout: 20000});
    await page.getByTestId('simulation-build-button').click();
    await page.getByTestId('simulation-build').getByRole('combobox')
        .first()
        .selectOption('picture+1');
    const file = page.getByTestId('simulation-video-file');
    await file.setInputFiles({name: 'no.webm', mimeType: 'video/webm', buffer: Buffer.from('nothing')});
    await expect(page.getByRole('alert')).toContainText('This video cannot be used');
    await file.setInputFiles({name: 'green.webm', mimeType: 'video/webm', buffer: Buffer.from(video)});
    await expect.poll(() => page.evaluate(() => {
        const {assembly} = window.__makerblocksTestHooks.vm.runtime;
        return [assembly.items[2].picture, Object.keys(assembly.videos || {})];
    })).toEqual(['video.video1', ['video1']]);
    await page.getByTestId('simulation-run').click();
    await expect(console).toHaveText(/green\n$/, {timeout: 30000});
    expect(errors).toEqual([]);
});

test('a picture with a QR code, a face put into it, and a video', async ({page}) => {
    const errors = await start(page);
    const squares = QR.flatMap((row, y) => Array.from({length: 21}, (_, x) => x)
        .filter(x => (row >> (20 - x)) & 1)
        .map(x => `M${x + 4} ${y + 4}h1v1h-1z`)).join('');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="580" height="580" viewBox="0 0 29 29">' +
        `<path fill="#fff" d="M0 0h29v29H0z"/><path d="${squares}"/></svg>`;
    await typeProgram(page, [
        'from makerblocks import *',
        'camera_setup()',
        'last = None',
        'while True:',
        '    p = camera_picture(1, 320, 240)',
        '    c = image_colour(p, 160, 120)',
        '    now = (image_qr(p), len(image_faces(p)), image_gesture(p), c >> 8 & 255 > 200 and c >> 16 < 80)',
        '    if now != last:',
        '        print(*now)',
        '        last = now'
    ]);
    await openTab(page, 'simulation');
    const video = await recordGreen(page);
    const camera = card(page, `${CAMERA}-1`);
    const file = camera.getByTestId('simulation-picture-file');
    await camera.getByTestId('simulation-sees').selectOption('picture');
    await file.setInputFiles({name: 'no.png', mimeType: 'image/png', buffer: Buffer.from('nothing')});
    await expect(camera.getByRole('alert')).toContainText('cannot open this file');
    await file.setInputFiles({name: 'code.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg)});
    await expect(camera.getByRole('button', {name: 'code.svg'})).toBeVisible();
    await expect(camera.getByRole('alert')).toHaveCount(0);
    await page.getByTestId('simulation-run').click();
    const console = page.getByTestId('simulation-console');
    await expect(console).toContainText('MakerBlocks 0  False\n', {timeout: 20000});
    await camera.getByTestId('simulation-add-face').click();
    await expect(console).toContainText('MakerBlocks 1  False\n');
    await camera.getByTestId('simulation-add-hand').click();
    await camera.getByTestId('simulation-gesture').selectOption('thumb up');
    await expect(console).toContainText('MakerBlocks 1 thumb up False\n');
    // the hand is on top: dragged to the corner
    const hand = camera.getByTestId('simulation-seen-frame').nth(1);
    const box = await camera.getByTestId('simulation-camera-picture').boundingBox();
    await hand.hover();
    await page.mouse.down();
    await page.mouse.move(box.x + 4, box.y + 4, {steps: 4});
    await page.mouse.up();
    await expect.poll(async () => (await hand.boundingBox()).x).toBeLessThan(box.x);
    await camera.getByRole('button', {name: 'Remove'}).click();
    await expect(camera.getByTestId('simulation-seen-frame')).toHaveCount(1);

    await camera.getByTestId('simulation-sees').selectOption('video');
    await file.setInputFiles({name: 'green.webm', mimeType: 'video/webm', buffer: Buffer.from(video)});
    await expect(camera.getByRole('button', {name: 'green.webm'})).toBeVisible();
    await expect(console).toContainText('\n 1  True\n');
    // what it sees is no part of the project
    const project = await page.evaluate(() => window.__makerblocksTestHooks.vm.toJSON());
    expect(project).not.toMatch(/green\.webm|code\.svg/);
    expect(errors).toEqual([]);
});

test('the camera of the computer: a sign while it is on, off with Stop', async ({browserName, page}) => {
    test.skip(browserName !== 'chromium', 'only Chromium has a pretend camera');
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
    const errors = await start(page);
    await typeProgram(page, [
        'from makerblocks import *',
        'camera_setup()',
        'print("seen" if image_brightness(camera_picture(1, 160, 120)) > 5 else "black")',
        'while True:',
        '    camera_picture(1, 160, 120)'
    ]);
    await openTab(page, 'simulation');
    const tracks = () => page.evaluate(() => window.__tracks.map(({kind, readyState}) => `${kind} ${readyState}`));
    const notes = page.getByTestId('simulation-circuit-note');
    await page.getByTestId('simulation-sees').selectOption('live');
    expect(await tracks()).toEqual([]);
    await page.getByTestId('simulation-run').click();
    await expect(notes).toHaveText(/^Your camera is on\./, {timeout: 20000});
    await expect(page.getByTestId('simulation-console')).toHaveText('seen\n', {timeout: 20000});
    expect(await tracks()).toEqual(['video live']);
    await page.getByTestId('simulation-stop').click();
    await expect(notes).toHaveCount(0);
    expect(await tracks()).toEqual(['video ended']);
    expect(errors).toEqual([]);
});

test('its memory card is taken out, and a missing display is named', async ({page}) => {
    const errors = await start(page);
    await typeProgram(page, [
        'from makerblocks import *',
        'print(sd_mount())',
        'sd_unmount()',
        'while sd_mount():',
        '    sd_unmount()',
        '    time.sleep(0.01)',
        'print("out")',
        'clear_screen(0)'
    ]);
    await openTab(page, 'simulation');
    await page.getByTestId('simulation-run').click();
    const console = page.getByTestId('simulation-console');
    await expect(console).toHaveText('True\n', {timeout: 20000});
    await card(page, 'board/card').getByTestId('simulation-card-in')
        .uncheck();
    await expect(console).toContainText('out\n');
    await expect(page.getByTestId('simulation-circuit-note')).toContainText('The program needs a display.');
    expect(errors).toEqual([]);
});
