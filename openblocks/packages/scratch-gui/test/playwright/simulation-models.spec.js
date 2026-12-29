/**
 * MakerBlocks: ready-made objects and the person's own 3D models in the Simulation tab's 3D world
 * (docs/design-simulation.md), against the production build.
 */
const path = require('path');
const {test, expect} = require('@playwright/test');
const {chooseDevKit, openEditor, openTab, serveBuild, typeProgram} = require('../helpers/simulation-page');

const model = name => path.resolve(__dirname, '../fixtures/models', name);

let server;
test.beforeAll(async () => {
    server = await serveBuild();
});
test.afterAll(() => server.close());

const assemblyOf = page => page.evaluate(() => {
    const {items, models} = window.__makerblocksTestHooks.vm.runtime.assembly;
    return {
        items: items.map(({id, use}) => `${id} ${use}`),
        models: Object.values(models || {}).map(({name, size, lumps, movers = []}) =>
            [name, size, lumps.length, movers.length])
    };
});

test('own 3D models come from files, go with the project, and an animated one pushes things', async ({page}) => {
    test.setTimeout(120000);
    const errors = await openEditor(page, server);
    await chooseDevKit(page);
    await openTab(page, 'simulation');
    await page.getByTestId('simulation-3d').click();
    await page.locator('[data-testid=simulation-world][data-ready=true]').waitFor();
    await page.getByTestId('simulation-build-button').click();
    await page.getByTestId('simulation-objects').click();

    // a ready-made object, larger than it comes
    await page.locator('[data-piece="cup.64"]').click();
    await page.getByLabel('Longest side (mm)').fill('128');
    await expect(page.getByTestId('simulation-weight')).toHaveText('Weighs 280 g');

    const file = page.getByTestId('simulation-model-file');
    await file.setInputFiles(model('needs-files.glb'));
    await expect(page.getByRole('alert')).toHaveText('This model needs other files. Save it as one .glb file.');
    await file.setInputFiles({name: 'letter.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from('Dear model')});
    await expect(page.getByRole('alert'))
        .toHaveText('This file cannot be read as a 3D model. Choose a .glb or .stl file.');
    await file.setInputFiles(model('arch.stl'));
    await expect(page.locator('[data-piece="model-own1.100"]')).toHaveText('arch');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByLabel('Longest side (mm)').fill('150');
    await file.setInputFiles(model('mill.glb'));
    await expect(page.locator('[data-piece="model-own2.180"]')).toHaveText('mill');
    expect(await assemblyOf(page)).toEqual({
        items: ['board esp32-s3-devkitc-1', 'cup+1 cup.128', 'model-own1+1 model-own1.150', 'model-own2+1 model-own2.180'],
        models: [['arch', [100, 50, 60], 3, 0], ['mill', [180, 30, 20], 1, 1]]
    });

    // saved and opened again, and a box is put beside the mill, where its bar comes round
    const at = await page.evaluate(async () => {
        const {vm} = window.__makerblocksTestHooks;
        const saved = await vm.saveProjectSb3();
        await vm.loadProject(await saved.arrayBuffer());
        const assembly = structuredClone(vm.runtime.assembly);
        const [x, , z] = assembly.items.find(({id}) => id === 'model-own2+1').place.at;
        assembly.items.push({
            id: 'block+1', use: 'block.20x20x20', place: {at: [x + 60, 0, z + 30], turn: [0, 0, 0, 1]}
        }, {
            id: 'goal+1', use: 'goal.60x40x60', place: {at: [x + 60, 0, z + 30], turn: [0, 0, 0, 1]}
        });
        vm.setAssembly(assembly);
        vm.emit('ASSEMBLY_LOADED', assembly);
        return [x, z];
    });
    expect(at.every(Number.isFinite)).toBe(true);
    expect((await assemblyOf(page)).models).toHaveLength(2);
    // opening a project shows its code
    await typeProgram(page, ['from time import sleep', 'sleep(6)']);
    await openTab(page, 'simulation');
    await page.locator('[data-testid=simulation-world][data-ready=true]').waitFor();
    await page.getByTestId('simulation-build-button').click();
    await expect(page.getByTestId('simulation-build')).toBeVisible();
    await page.getByTestId('simulation-run').click();
    // what moves is seen without the building panel
    await expect(page.getByTestId('simulation-build')).toHaveCount(0);
    const goals = page.getByTestId('simulation-goals');
    await expect(goals).toContainText('Box (1)', {timeout: 20000});
    await expect(goals).toHaveText('Nothing in Goal (1)', {timeout: 20000});
    expect(errors).toEqual([]);
});
