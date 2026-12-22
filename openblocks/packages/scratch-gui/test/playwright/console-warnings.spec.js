const {test, expect} = require('@playwright/test');

// OpenBlock / MakerBlocks: messages that hid others in the console of a development build
const CAUSES = /validateDOMNesting|Failed prop type|Failed %s type|getVariablesOfType|FieldColourSlider|flyoutinflater/;

test('opening the editor, Make a Block, a costume and the Settings menu prints none of the messages that have a cause here', async ({page}) => {
    const messages = [];
    page.on('console', message => messages.push(message.text()));
    await page.goto('index.html');
    await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
    await page.locator('.blocklyToolboxCategory', {hasText: 'Variables'}).click();

    await page.locator('.blocklyToolboxCategory', {hasText: 'My Blocks'}).click();
    await page.locator('.blocklyFlyoutButton', {hasText: 'Make a Block'}).click();
    await expect(page.getByText('Add an input').first()).toBeVisible();
    await page.getByText('Cancel', {exact: true}).click();

    await page.getByText('Costumes', {exact: true}).click();
    await expect(page.getByText('Convert to Bitmap', {exact: true})).toBeVisible();

    await page.getByText('Settings', {exact: true}).click();
    await page.getByText('Language', {exact: true}).click();
    await expect(page.getByText('Deutsch', {exact: true})).toBeVisible();
    await expect(page.locator('button button')).toHaveCount(0);

    // the keyboard still opens and leaves the submenu, and Enter chooses
    await page.mouse.move(700, 600);
    await page.keyboard.press('Escape');
    await expect(page.getByText('Deutsch', {exact: true})).toBeHidden();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Deutsch', {exact: true})).toBeVisible();
    await page.getByText('Deutsch', {exact: true}).click();
    await expect(page.getByText('Einstellungen', {exact: true})).toBeVisible();

    expect(messages.filter(text => CAUSES.test(text))).toEqual([]);
});
