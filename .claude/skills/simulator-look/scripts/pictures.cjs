// node pictures.cjs <folder for the pictures> <module id[@top|front|below]>...: how modules look in 3D, without the editor.
// Build the simulator first (npx vite build in openblocks/packages/makerblocks-simulator).
const fs = require('fs');
const path = require('path');
const blocks = path.join(__dirname, '../../../../openblocks');
const {chromium} = require(`${blocks}/node_modules/@playwright/test`);
const esbuild = require(`${blocks}/node_modules/esbuild`);

const [folder, ...wanted] = process.argv.slice(2);
if (!folder || !wanted.length) {
    console.error('node pictures.cjs <folder> <module id[@top|front|below]>...');
    process.exit(64);
}

(async () => {
    fs.mkdirSync(folder, {recursive: true});
    const bundle = path.join(folder, '.bundle.js');
    await esbuild.build({
        entryPoints: [path.join(__dirname, 'entry.js')], bundle: true, outfile: bundle, format: 'iife', logLevel: 'error',
        alias: {'@makerblocks/simulator': `${blocks}/packages/makerblocks-simulator/dist/index.js`},
        nodePaths: [`${blocks}/node_modules`]
    });
    const browser = await chromium.launch();
    let failed = false;
    try {
        const page = await browser.newPage({viewport: {width: 420, height: 360}});
        page.on('pageerror', error => {
            failed = true;
            console.error('ERROR', error.message);
        });
        await page.setContent('<body style="margin:0;background:#fff"></body>');
        await page.addScriptTag({path: bundle});
        for (const one of wanted) {
            const [use, way = 'angle'] = one.split('@');
            const size = await page.evaluate(id => window.sizeOf(id), use);
            if (!size) {
                failed = true;
                console.error(`no module "${use}"`);
                continue;
            }
            const [middle, far] = [size[1] / 2, Math.max(...size, 4) * 1.05];
            const from = {
                angle: [far, middle + (far * 1.7), far * 2.6],
                top: [0, middle + (far * 3.4), 0.01],
                front: [0, middle, far * 3.4],
                below: [far * 0.6, -far * 2.2, far * 2.2]
            }[way];
            const drawn = await page.evaluate(view => window.show(view),
                {use, from, target: [0, middle, 0], fov: 22, size: [420, 360], grid: false, near: 1});
            const file = path.join(folder, `${use}${way === 'angle' ? '' : `-${way}`}.png`);
            await page.screenshot({path: file});
            console.log(file, JSON.stringify(drawn));
        }
    } finally {
        await browser.close();
        fs.rmSync(bundle, {force: true});
    }
    process.exit(failed ? 1 : 0);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
