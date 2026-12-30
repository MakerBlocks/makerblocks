// @ts-check
const fs = require('fs');
const http = require('http');
const path = require('path');
const {expect} = require('@playwright/test');

/**
 * OpenBlock / MakerBlocks: the editor's build served over HTTP with the Simulation tab at hand, for the tests of what a
 * simulated DevKitC-1 shows, plays and hears (a browser starts no worker from a file).
 */
const BUILD = path.resolve(__dirname, '../../build');
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.wasm': 'application/wasm'};
/** The OLED pack fetches its driver at a pinned hash: this is that file. */
const OLED_DRIVER = path.resolve(__dirname, '../../../makerblocks-boards/test/fixtures/ssd1306/ssd1306.py');

const TABS = {code: 0, sounds: 2, wiring: 3, simulation: 4};

/**
 * @returns {Promise<http.Server>} a server of the build on a free port
 */
const serveBuild = async () => {
    const server = http.createServer((request, response) => {
        const file = path.join(BUILD, path.normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)));
        fs.readFile(file, (error, bytes) => {
            response.writeHead(error ? 404 : 200, {
                'content-type': TYPES[path.extname(file)] || 'application/octet-stream'
            });
            response.end(bytes);
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(null)));
    return server;
};

/**
 * The editor's start page with the code panel open and the parts as flat controls, and GitHub answering with the
 * OLED's driver only.
 * @param {import('@playwright/test').Page} page - the page
 * @param {http.Server} server - of `serveBuild`
 * @returns {Promise<Array<string>>} page errors collected so far
 */
const openEditor = async (page, server) => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    await page.addInitScript(() => {
        try {
            localStorage.setItem('makerblocks.codePanel', 'shown');
            localStorage.setItem('makerblocks.wiring.simulation3d', 'false');
        } catch (e) {
            // a frame without storage
        }
    });
    await page.route(/^https:\/\/raw\.githubusercontent\.com\//, route => route.fulfill(Object.assign(
        {headers: {'access-control-allow-origin': '*'}},
        route.request().url()
            .endsWith('/ssd1306.py') ? {status: 200, body: fs.readFileSync(OLED_DRIVER)} : {status: 404, body: ''})));
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
    await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
    return pageErrors;
};

/**
 * Choose a board.
 * @param {import('@playwright/test').Page} page - the page
 * @param {string} [device] - its device id, the ESP32-S3-DevKitC-1's when not given
 */
const chooseBoard = async (page, device = 'esp32s3devkitc1') => {
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    const tile = page.locator(`button#${device}`).first();
    const isUntested = await tile.locator('[data-board-wip]').count();
    await tile.click();
    if (isUntested) await page.getByTestId('untested-board-understood').click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
};

const openTab = (page, tab) => page.getByRole('tablist').getByRole('tab')
    .nth(TABS[tab])
    .click();

/**
 * Wire parts to the board, the ESP32-S3-DevKitC-1 when no other one is given.
 * @param {import('@playwright/test').Page} page - the page
 * @param {Array<string>} parts - catalogue ids; each instance is `<id>-1`, named as in `names`
 * @param {object} wires - `{'<id>-1:PIN': 'PIN of the board'}`
 * @param {string} [board] - the board's id in the catalogue
 * @returns {Promise<void>} once it is done
 */
const wire = (page, parts, wires, board = 'esp32-s3-devkitc-1') => page.evaluate(diagram => window.__makerblocksTestHooks.vm.replaceWiring(diagram), {
    version: 1,
    parts: [{id: 'board', part: board, name: 'Board', x: 0, y: 0}].concat(
        parts.map((part, i) => ({id: `${part}-1`, part, name: `${part} 1`, x: 40, y: i * 12}))),
    wires: Object.entries(wires).map(([from, to], i) => ({id: `w${i}`, from, to: `board:${to}`}))
});

/**
 * Put blocks into the workspace.
 * @param {import('@playwright/test').Page} page - the page
 * @param {string} xml - the blocks, inside `<xml>`
 * @returns {Promise<void>} once it is done
 */
const addBlocks = (page, xml) => page.evaluate(text => {
    const {ScratchBlocks} = window.__makerblocksTestHooks;
    ScratchBlocks.Xml.domToWorkspace(ScratchBlocks.utils.xml.textToDom(text), ScratchBlocks.getMainWorkspace());
}, `<xml xmlns="http://www.w3.org/1999/xhtml">${xml}</xml>`);

/**
 * Wait until an extension's blocks are there.
 * @param {import('@playwright/test').Page} page - the page
 * @param {string} type - one of its blocks
 */
const blocksOf = async (page, type) => {
    await page.waitForFunction(name => window.__makerblocksTestHooks.ScratchBlocks.Blocks[name], type);
};

/**
 * Type a program into the code panel.
 * @param {import('@playwright/test').Page} page - the page
 * @param {Array<string>} lines - the program
 */
const typeProgram = async (page, lines) => {
    await page.getByAltText('Lock', {exact: true}).click();
    await page.locator('.cm-content').first()
        .fill(lines.join('\n'));
};

/**
 * Keep what the page sends to the sound card in `window.__played`: `{at, samples}` per piece.
 * @param {import('@playwright/test').Page} page - the page, before it is opened
 * @returns {Promise<void>} once it is set up
 */
const recordSound = page => page.addInitScript(() => {
    window.__played = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (at, ...rest) {
        if (at) window.__played.push({at, samples: Array.from(this.buffer.getChannelData(0))});
        return start.call(this, at, ...rest);
    };
});

/**
 * How strong a pitch is in what the page played.
 * @param {import('@playwright/test').Page} page - the page
 * @param {number} frequency - in Hz
 * @returns {Promise<number>} its largest amplitude in 40 ms of sound that follow each other
 */
const pitchPlayed = (page, frequency) => page.evaluate(hertz => {
    const turn = (2 * Math.PI * hertz) / 48000;
    const samples = window.__played.flatMap(piece => piece.samples);
    let most = 0;
    for (let from = 0; from + 1920 <= samples.length; from += 960) {
        let [re, im] = [0, 0];
        for (let i = 0; i < 1920; i++) {
            re += samples[from + i] * Math.cos(turn * i);
            im += samples[from + i] * Math.sin(turn * i);
        }
        most = Math.max(most, Math.hypot(re, im) / 960);
    }
    return most;
}, frequency);

const card = (page, id) => page.locator(`[data-device="${id}"]`);

module.exports = {
    addBlocks, blocksOf, card, chooseBoard, openEditor, openTab, pitchPlayed, recordSound, serveBuild, typeProgram, wire
};
