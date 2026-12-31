// @ts-check
/**
 * OpenBlock / MakerBlocks: a simulated program that reads the web is told on the Simulation tab which site gives it
 * nothing, and why.
 */
const {test, expect} = require('@playwright/test');
const {chooseBoard, openEditor, openTab, serveBuild, typeProgram} = require('../helpers/simulation-page');

let server;
test.beforeAll(async () => {
    server = await serveBuild();
});
test.afterAll(() => server.close());

test('a site that refuses, one that is not there and one that is read', async ({context, page}) => {
    test.setTimeout(60000);
    const errors = await openEditor(page, server);
    await context.route(/^https:\/\/[a-z]+\.example\.org\//, route => {
        const {hostname} = new URL(route.request().url());
        if (hostname === 'nobody.example.org') return route.abort('namenotresolved');
        // as a browser treats a site without the header that allows it: only a request that reads nothing gets through
        if (hostname === 'closed.example.org' && route.request().method() !== 'HEAD') return route.abort('failed');
        return route.fulfill({status: 200, body: `this is ${hostname}`});
    });
    await chooseBoard(page, 'esp32s3devkitc1');
    await typeProgram(page, [
        'import makerblocks_web as web',
        'print(web.text("https://open.example.org/a"))',
        'print(web.text("https://closed.example.org/a"))'
    ]);
    await openTab(page, 'simulation');
    const note = page.getByTestId('simulation-web-note');
    await page.getByTestId('simulation-run').click();
    await expect(page.getByTestId('simulation-console')).toContainText('this is open.example.org', {timeout: 20000});
    await expect(note).toContainText('closed.example.org is blocked: the site is there, but');
    await expect(note).toContainText('Most ordinary websites refuse.');
    await expect(note.getByRole('link')).toHaveAttribute('href', /\/wiki\/The-web-in-the-simulation$/);
    await page.screenshot({path: test.info().outputPath('blocked.png')});

    // the next run starts without it
    await openTab(page, 'code');
    await page.locator('.cm-content').first()
        .fill('import makerblocks_web as web\nprint(web.text("https://nobody.example.org/"))');
    await openTab(page, 'simulation');
    await page.getByTestId('simulation-run').click();
    await expect(note).toHaveText(/^Nothing answers at nobody\.example\.org\. Check the address/, {timeout: 20000});
    expect(errors).toEqual([]);
});
