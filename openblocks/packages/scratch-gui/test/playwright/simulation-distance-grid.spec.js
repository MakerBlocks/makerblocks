// @ts-check
const {test, expect} = require('@playwright/test');
const {addBlocks, blocksOf, card, chooseBoard, openEditor, openTab, serveBuild} = require('../helpers/simulation-page');

/**
 * OpenBlock / MakerBlocks: the blocks of a distance grid (packs/drv-vl53l5cx), the chip's program that goes along with
 * them, and what the simulation shows of it.
 */

/** @type {import('http').Server} */
let server;
test.beforeAll(async () => {
    server = await serveBuild();
});
test.afterAll(() => new Promise(resolve => server.close(resolve)));

const D = 'esp32s3devkitc1';
const GRID = `${D}_distanceGrid`;

test('its setup block places it wired; it measures in the 3D world and by hand', async ({page}, info) => {
    const errors = await openEditor(page, server);
    await chooseBoard(page);
    await page.getByTitle('Add Extension').click();
    await page.locator('button[data-pack-id="drv-vl53l5cx"]').click();
    await blocksOf(page, `${GRID}_setup`);
    const bus = '<field name="ENGINE">1</field>';
    const print = `<block type="${D}_console_consolePrint"><value name="TEXT"><shadow type="text"><field name="TEXT"></field>` +
        `</shadow><block type="${GRID}_nearest">${bus}<field name="AREA">all</field></block></value><next>` +
        '<block type="control_wait"><value name="DURATION"><shadow type="math_positive_number"><field name="NUM">0.2</field>' +
        '</shadow></value></block></next></block>';
    await addBlocks(page, `<block type="event_when${D}begin" x="40" y="40"><next><block type="${GRID}_setup">${bus
    }<field name="CHIP">VL53L8CX</field><field name="SIDE">4</field><next><block type="control_forever">` +
        `<statement name="SUBSTACK">${print}</statement></block></next></block></next></block>`);
    const part = () => page.evaluate(() => {
        const {parts, wires} = window.__makerblocksTestHooks.vm.runtime.wiring || {parts: [], wires: []};
        const {id, config} = parts.find(({part: name}) => name === 'vl53l5cx') || {id: null};
        return [id, config, wires.filter(({from, to}) => [from, to].some(end => end.startsWith(`${id}:`))).length];
    });
    await expect.poll(part).toEqual([expect.any(String), {chip: 'VL53L8CX'}, 4]);
    const [id] = await part();

    await openTab(page, 'simulation');
    await page.getByTestId('simulation-run').click();
    const grid = card(page, id);
    const said = page.getByTestId('simulation-console');
    await expect(grid.getByTestId('simulation-distance-cells').locator('rect')).toHaveCount(16, {timeout: 20000});
    await expect(said).toContainText(/\d+\.\d\n/);
    await page.screenshot({path: info.outputPath('world.png')});
    await grid.getByTestId('simulation-sensor-source').selectOption('hand');
    await grid.getByRole('slider').fill('1260');
    await expect(said).toContainText('126.0');
    await expect(grid.getByTestId('simulation-distance-cells')).toHaveCount(0);
    await expect(page.getByTestId('simulation-circuit-note')).toHaveCount(0);
    expect(errors).toEqual([]);
});
