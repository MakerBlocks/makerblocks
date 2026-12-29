// OpenBlock / MakerBlocks: My Blocks saved to an .sb3 and added from one (docs/design-my-blocks-archive.md): from the
// file and from a web address, in upload and in live mode, as one step that can be undone.
const fs = require('fs');
const {test, expect} = require('@playwright/test');

// The code panel is hidden until shown (src/lib/makerblocks-code-panel.js); these tests read it.
const prepare = async page => {
    await page.addInitScript(() => {
        try {
            localStorage.setItem('makerblocks.codePanel', 'shown');
        } catch (e) {
            // a frame without storage
        }
        // the name of a file is asked with a prompt
        Object.defineProperty(window, 'showSaveFilePicker', {value: void 0});
    });
    page.on('dialog', dialog => dialog.accept(dialog.type() === 'prompt' ? 'my moves' : ''));
};
test.beforeEach(({page}) => prepare(page));

const number = value => `<shadow type="math_number"><field name="NUM">${value}</field></shadow>`;
const text = value => `<shadow type="text"><field name="TEXT">${value}</field></shadow>`;
const definition = ({id, proccode, args = [], next = '', y}) => {
    const attribute = list => JSON.stringify(list).replace(/"/g, '&quot;');
    const defaults = args.map(arg => (arg.boolean ? 'false' : ''));
    return `<block type="procedures_definition" id="${id}" x="60" y="${y}"><statement name="custom_block">` +
        `<shadow type="procedures_prototype" id="${id}p"><mutation proccode="${proccode}" ` +
        `argumentids="${attribute(args.map(arg => arg.id))}" argumentnames="${attribute(args.map(arg => arg.name))}" ` +
        `argumentdefaults="${attribute(defaults)}" warp="false"></mutation>${args.map(arg =>
            `<value name="${arg.id}"><shadow type="argument_reporter_${arg.boolean ? 'boolean' : 'string_number'}" ` +
            `id="${id}${arg.id}"><field name="VALUE">${arg.name}</field></shadow></value>`).join('')}` +
        `</shadow></statement>${next && `<next>${next}</next>`}</block>`;
};
const call = (proccode, args = [], inputs = '', next = '') =>
    `<block type="procedures_call"><mutation proccode="${proccode}" ` +
    `argumentids="${JSON.stringify(args).replace(/"/g, '&quot;')}" warp="false"></mutation>${inputs}${next}</block>`;

// "jump" uses "beep", a variable and a list; "wave" stands alone.
const MY_BLOCKS = [
    definition({
        id: 'jump',
        proccode: 'jump %s times',
        args: [{id: 'a1', name: 'count'}],
        y: 300,
        next: `<block type="control_repeat"><value name="TIMES">${number(10)}` +
            '<block type="argument_reporter_string_number"><field name="VALUE">count</field></block></value>' +
            `<statement name="SUBSTACK"><block type="data_changevariableby"><field name="VARIABLE" id="v1">height</field>` +
            `<value name="VALUE">${number(2)}</value><next>${call('beep')}</next></block></statement></block>`
    }),
    definition({
        id: 'beep',
        proccode: 'beep',
        y: 700,
        next: `<block type="data_addtolist"><field name="LIST" id="l1" variabletype="list">log</field>` +
            `<value name="ITEM">${text('beep')}</value></block>`
    }),
    definition({
        id: 'wave',
        proccode: 'wave %b',
        args: [{id: 'b1', name: 'left', boolean: true}],
        y: 900,
        next: `<block type="control_wait"><value name="DURATION">${number(1)}</value></block>`
    })
].join('');
const VARIABLES = '<variables><variable type="" id="v1">height</variable>' +
    '<variable type="list" id="l1">log</variable></variables>';

/**
 * Put blocks on the workspace, as if the person had made them.
 * @param {import('@playwright/test').Page} page - the page
 * @param {string} xml - the blocks
 */
const addBlocks = (page, xml) => page.evaluate(content => {
    const {ScratchBlocks} = window.__makerblocksTestHooks;
    ScratchBlocks.Xml.domToWorkspace(
        ScratchBlocks.utils.xml.textToDom(`<xml xmlns="http://www.w3.org/1999/xhtml">${content}</xml>`),
        ScratchBlocks.getMainWorkspace());
}, xml);

/**
 * What the sprite holds, in the VM (which the program runs from) and on the workspace.
 * @param {import('@playwright/test').Page} page - the page
 * @returns {Promise<object>} the signatures of its My Blocks, its variables with values, and its comments
 */
const spriteState = page => page.evaluate(() => {
    const {ScratchBlocks, vm} = window.__makerblocksTestHooks;
    const target = vm.editingTarget;
    const signatures = Object.values(target.blocks._blocks).filter(({opcode}) => opcode === 'procedures_prototype')
        .map(({mutation}) => mutation.proccode);
    const drawn = ScratchBlocks.getMainWorkspace().getBlocksByType('procedures_prototype')
        .map(block => block.mutationToDom().getAttribute('proccode'));
    const variables = [target, vm.runtime.getTargetForStage()].flatMap(owner => Object.values(owner.variables))
        .filter(({name}) => ['height', 'log'].includes(name))
        .map(({name, value}) => [name, value]);
    return {
        signatures: signatures.sort(),
        drawn: drawn.sort(),
        variables: Object.fromEntries(variables),
        comments: Object.values(target.comments).map(comment => {
            const block = target.blocks.getBlock(comment.blockId);
            return [comment.text, block && block.opcode, block && block.comment === comment.id];
        })
    };
});

/** Placing My Blocks keeps the page of a busy computer from answering for some seconds. */
const PLACED = {timeout: 30000};

/**
 * Give the variables values, and "jump" a comment.
 * @param {import('@playwright/test').Page} page - the page
 */
const setValuesAndComment = async page => {
    // the VM hears of new variables a moment after the workspace has them
    await expect.poll(async () => Object.keys((await spriteState(page)).variables).sort(), PLACED)
        .toEqual(['height', 'log']);
    await page.evaluate(() => {
        const {ScratchBlocks, vm} = window.__makerblocksTestHooks;
        const jump = ScratchBlocks.getMainWorkspace().getBlockById('jump');
        jump.setCommentText('');
        jump.getIcon(ScratchBlocks.icons.IconType.COMMENT).setText('how high it goes');
        [vm.editingTarget, vm.runtime.getTargetForStage()].flatMap(owner => Object.values(owner.variables))
            .forEach(variable => {
                if (variable.name === 'height') variable.value = 7;
                if (variable.name === 'log') variable.value = ['start'];
            });
    });
};

const myBlocksButton = async (page, name) => {
    // the palette scrolls to the category, and starts again when its blocks arrive on the way
    await expect(async () => {
        await page.locator('.blocklyToolboxCategory#myBlocks').click({timeout: 5000});
        await page.locator('.blocklyFlyoutButton').filter({hasText: name})
            .click({timeout: 5000});
    }).toPass({timeout: 40000});
};
const archive = page => page.getByTestId('add-my-blocks');
const box = (page, name) => page.getByRole('checkbox', {name, exact: true});

/**
 * Export the project's My Blocks, but not some.
 * @param {import('@playwright/test').Page} page - the page
 * @param {Array.<string>} without - the ones to leave out
 * @returns {Promise<Buffer>} the file
 */
const exportWithout = async (page, without) => {
    await myBlocksButton(page, 'Export');
    for (const name of without) await box(page, name).uncheck();
    const downloading = page.waitForEvent('download');
    await page.getByTestId('my-blocks-save').click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe('my moves.sb3');
    await expect(page.getByTestId('export-my-blocks')).toHaveCount(0);
    return fs.readFileSync(await download.path());
};

const newProject = async page => {
    await page.getByRole('button', {name: 'File menu'}).click();
    await page.getByText('New', {exact: true}).click();
    await expect.poll(() => page.evaluate(() =>
        window.__makerblocksTestHooks.ScratchBlocks.getMainWorkspace().getBlocksByType('procedures_definition').length))
        .toBe(0);
};

const chooseBoard = async (page, deviceId = 'makerblocks') => {
    await page.getByText('No device selected').click();
    await page.getByTestId('choose-offline-board').click();
    await page.locator(`button#${deviceId}`).first()
        .click();
    await expect(page.locator('.cm-editor').first()).toBeVisible({timeout: 15000});
};

/** A new project keeps the board, or needs it chosen again. */
const chooseC3IfNone = async page => {
    if (await page.getByText('No device selected').count()) await chooseBoard(page);
};

/**
 * The Python functions of the generated program.
 * @param {import('@playwright/test').Page} page - the page
 * @returns {Promise<string>} from the first `def` of a My Block on
 */
const python = page => page.evaluate(() => window.__makerblocksTestHooks.codeEditorView.state.doc.toString());
const functionOf = (code, name) => {
    const lines = code.split('\n');
    const start = lines.findIndex(line => line.includes(`def ${name}`));
    if (start < 0) return null;
    const length = lines.slice(start + 1).findIndex(line => line && !line.startsWith(' '));
    return lines.slice(start, length < 0 ? lines.length : start + 1 + length).join('\n')
        .trimEnd();
};

const undo = (page, redo = false) => page.evaluate(back => {
    window.__makerblocksTestHooks.ScratchBlocks.getMainWorkspace().undo(back);
}, redo);

const BOTH = ['beep', 'jump %s times'];

test('upload mode: two of three exported, added to a new project from the file and from an address', async ({page}) => {
    test.setTimeout(90000);
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    await page.goto('index.html');
    await chooseBoard(page);
    await addBlocks(page, `${VARIABLES}${MY_BLOCKS}`);
    await setValuesAndComment(page);
    await expect.poll(() => python(page)).toMatch(/def jump[^]*how high it goes[^]*def wave/);
    const byHand = await python(page);

    const file = await exportWithout(page, ['wave < >']);

    await newProject(page);
    await chooseC3IfNone(page);
    await myBlocksButton(page, '+ Add from archive');
    await page.getByTestId('my-blocks-file').setInputFiles({name: 'my moves.sb3', mimeType: '', buffer: file});
    await expect(page.getByTestId('my-block-row')).toHaveCount(2);
    await expect(box(page, 'jump ( ) times')).toBeChecked();
    await expect(box(page, 'beep')).toBeDisabled(); // it comes along: “jump” uses it
    await page.getByRole('button', {name: 'Add 2 blocks'}).click();
    await expect(archive(page)).toHaveCount(0);

    const added = {
        signatures: BOTH,
        drawn: BOTH,
        variables: {height: 7, log: ['start']},
        comments: [['how high it goes', 'procedures_definition', true]]
    };
    await expect.poll(() => spriteState(page), PLACED).toEqual(added);
    await expect.poll(async () => functionOf(await python(page), 'jump')).toBe(functionOf(byHand, 'jump'));
    expect(functionOf(await python(page), 'beep')).toBe(functionOf(byHand, 'beep'));
    expect(functionOf(byHand, 'jump')).toContain('height');
    await expect(page.locator('.blocklyFlyout').getByText('jump')).toBeVisible();

    // one step back, and forward again
    await undo(page);
    await expect.poll(() => spriteState(page), PLACED)
        .toEqual({signatures: [], drawn: [], variables: {}, comments: []});
    await undo(page, true);
    await expect.poll(() => spriteState(page), PLACED).toEqual(added);
    await undo(page);
    await expect.poll(async () => (await spriteState(page)).signatures, PLACED).toEqual([]);

    // from an address: a file's page on GitHub is read from its raw address, and nothing about the page is sent
    let headers = null;
    await page.route('https://raw.githubusercontent.com/**', route => {
        headers = route.request().headers();
        expect(route.request().url()).toBe('https://raw.githubusercontent.com/someone/blocks/main/moves.sb3');
        route.fulfill({body: file, headers: {'access-control-allow-origin': '*'}});
    });
    await page.route('https://closed.example/**', route => route.abort());
    await myBlocksButton(page, '+ Add from archive');
    const address = page.getByLabel('Web address of the file');
    await address.fill('https://closed.example/moves.sb3');
    await address.press('Enter');
    await expect(page.getByTestId('my-blocks-error')).toContainText('Download the file in your browser');
    await address.fill('https://github.com/someone/blocks/blob/main/moves.sb3');
    await address.press('Enter');
    await expect(page.getByTestId('my-block-row')).toHaveCount(2);
    expect(headers.referer).toBeUndefined();
    expect(headers.cookie).toBeUndefined();
    await page.getByTestId('my-blocks-add').click();
    await expect.poll(() => spriteState(page), PLACED).toEqual(added);
    await expect.poll(async () => functionOf(await python(page), 'jump')).toBe(functionOf(byHand, 'jump'));

    // again: both are here already; one replaced, one added under a new name; the address is remembered
    await myBlocksButton(page, '+ Add from archive');
    await expect(page.getByTestId('my-blocks-recent').getByRole('button')).toHaveCount(1);
    await page.getByTestId('my-blocks-recent').getByRole('button')
        .click();
    await expect(page.getByTestId('my-blocks-add')).toBeDisabled();
    await page.getByRole('combobox', {name: 'jump ( ) times'}).selectOption('replace');
    await page.getByRole('combobox', {name: 'beep'}).selectOption('rename');
    await page.getByTestId('my-blocks-add').click();
    const both = {
        ...added,
        signatures: ['beep', 'beep 2', 'jump %s times'],
        drawn: ['beep', 'beep 2', 'jump %s times']
    };
    await expect.poll(() => spriteState(page), PLACED).toEqual(both);
    await expect.poll(async () => functionOf(await python(page), 'jump')).toContain('beep_2()');
    await undo(page);
    await expect.poll(() => spriteState(page), PLACED).toEqual(added);
    await expect.poll(async () => functionOf(await python(page), 'jump')).toBe(functionOf(byHand, 'jump'));
    expect(pageErrors).toEqual([]);
});

test('upload mode: every block of the board makes the same Python after an export and an import', async ({page}) => {
    test.setTimeout(90000);
    await page.goto('index.html');
    await chooseBoard(page);
    await addBlocks(page, definition({
        id: 'all',
        proccode: 'everything %s and %b',
        args: [{id: 'n1', name: 'how much'}, {id: 'n2', name: 'really', boolean: true}],
        y: 60
    }));
    // The My Block gets every block of the palette, as the palette offers them.
    const count = await page.evaluate(() => {
        const {ScratchBlocks} = window.__makerblocksTestHooks;
        const {Xml} = ScratchBlocks;
        const ws = ScratchBlocks.getMainWorkspace();
        const map = ws.getVariableMap();
        map.createVariable('seen', '', 'seen');
        const offered = ws.getFlyout().getWorkspace()
            .getTopBlocks(true)
            .filter(block => !block.type.startsWith('procedures_'));
        let last = ws.getBlockById('all');
        let used = 0;
        offered.forEach(block => {
            const copy = Xml.domToBlock(Xml.blockToDom(block, true), ws);
            let statement = copy;
            if (copy.outputConnection) {
                const isBoolean = copy.outputConnection.getCheck() && copy.outputConnection.getCheck()[0] === 'Boolean';
                statement = ws.newBlock(isBoolean ? 'control_if' : 'data_setvariableto');
                if (!isBoolean) statement.getField('VARIABLE').setValue('seen');
                statement.getInput(isBoolean ? 'CONDITION' : 'VALUE').connection.connect(copy.outputConnection);
            }
            if (!statement.previousConnection || !last.nextConnection || copy.disposed) {
                statement.dispose();
                return;
            }
            last.nextConnection.connect(statement.previousConnection);
            used++;
            if (statement.nextConnection) last = statement;
        });
        return used;
    });
    expect(count).toBeGreaterThan(80);
    const settled = async () => {
        let code = null;
        await expect.poll(async () => {
            const before = code;
            code = functionOf(await python(page), 'everything');
            return code !== null && code === before;
        }, {intervals: [1000], timeout: 20000}).toBe(true);
        return code;
    };
    const byHand = await settled();
    expect(byHand.split('\n').length).toBeGreaterThan(80);

    const file = await exportWithout(page, []);
    await newProject(page);
    await chooseC3IfNone(page);
    await myBlocksButton(page, '+ Add from archive');
    await page.getByTestId('my-blocks-file').setInputFiles({name: 'my moves.sb3', mimeType: '', buffer: file});
    await page.getByTestId('my-blocks-add').click();
    await expect.poll(async () => (await spriteState(page)).drawn, PLACED).toEqual(['everything %s and %b']);
    const globals = code => code.replace(/^ *global .*$/m, '');
    expect(globals(await settled())).toBe(globals(byHand));
});

test('another board: its blocks are left out until ticked, and a block pack comes with its blocks', async ({page: first, browser}) => {
    test.setTimeout(150000);
    const pageErrors = [];
    await first.goto('index.html');
    await chooseBoard(first);
    await first.getByTitle('Add Extension').click();
    await first.locator('button[data-pack-id="arrays"]').click();
    const isDefined = (page, type) => page.evaluate(
        name => Boolean(window.__makerblocksTestHooks.ScratchBlocks.Blocks[name]), type);
    await expect.poll(() => isDefined(first, 'makerblocks_arrays_set2')).toBe(true);
    await addBlocks(first, [
        definition({
            id: 'send',
            proccode: 'send',
            y: 60,
            next: `<block type="makerblocks_wireless_sendWirelessMessage"><value name="TEXT">${text('hi')}</value></block>`
        }),
        definition({
            id: 'fill',
            proccode: 'fill',
            y: 300,
            next: '<block type="makerblocks_arrays_set2"></block>'
        })
    ].join(''));
    const file = await exportWithout(first, []);

    // another browser: this one remembers the pack
    const page = await browser.newPage({baseURL: test.info().project.use.baseURL});
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    await prepare(page);
    await page.goto('index.html');
    await chooseBoard(page, 'bbcmicrobit');
    expect(await isDefined(page, 'bbcmicrobit_arrays_set2')).toBe(false);
    await myBlocksButton(page, '+ Add from archive');
    await page.getByTestId('my-blocks-file').setInputFiles({name: 'my moves.sb3', mimeType: '', buffer: file});
    await expect(box(page, 'fill')).toBeChecked();
    await expect(page.locator('[data-note="pack"]')).toContainText('Arrays');
    await expect(box(page, 'send')).not.toBeChecked();
    await expect(page.locator('[data-note="otherBoard"]')).toContainText('C3');
    await box(page, 'send').check();
    await page.getByTestId('my-blocks-add').click();
    await expect.poll(() => page.evaluate(() => window.__makerblocksTestHooks.ScratchBlocks.getMainWorkspace()
        .getAllBlocks()
        .map(({type}) => type)
        .filter(type => /^(bbcmicrobit|makerblocks)_/.test(type) && !type.includes('_menu_')))).toEqual(
        expect.arrayContaining(['makerblocks_wireless_sendWirelessMessage', 'bbcmicrobit_arrays_set2']));
    await expect.poll(async () => functionOf(await python(page), 'fill')).toContain('arrays.set2(');
    await expect.poll(async () => functionOf(await python(page), 'send')).toContain('# ✗');
    expect(pageErrors).toEqual([]);
    await page.close();
});

test('live mode: the added block runs', async ({page}) => {
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
    await page.goto('index.html');
    await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
    await addBlocks(page, `${VARIABLES}${MY_BLOCKS}`);
    await setValuesAndComment(page);
    const file = await exportWithout(page, ['wave < >']);
    await newProject(page);
    await myBlocksButton(page, '+ Add from archive');
    await page.getByTestId('my-blocks-file').setInputFiles({name: 'my moves.sb3', mimeType: '', buffer: file});
    await page.getByTestId('my-blocks-add').click();
    await expect.poll(async () => (await spriteState(page)).signatures, PLACED).toEqual(BOTH);

    // the block offered in the palette, under a green flag
    await page.evaluate(() => {
        const {ScratchBlocks} = window.__makerblocksTestHooks;
        const ws = ScratchBlocks.getMainWorkspace();
        const offered = ws.getFlyout().getWorkspace()
            .getBlocksByType('procedures_call')
            .find(block => block.mutationToDom().getAttribute('proccode') === 'jump %s times');
        const hat = ws.newBlock('event_whenflagclicked');
        const used = ScratchBlocks.Xml.domToBlock(ScratchBlocks.Xml.blockToDom(offered, true), ws);
        used.inputList.find(input => input.connection).connection.targetBlock()
            .setFieldValue('3', 'TEXT');
        hat.nextConnection.connect(used.previousConnection);
    });
    await expect.poll(() => page.evaluate(() => window.__makerblocksTestHooks.vm.editingTarget.blocks.getScripts().length))
        .toBe(3);
    await page.evaluate(() => window.__makerblocksTestHooks.vm.greenFlag());
    await expect.poll(async () => (await spriteState(page)).variables, PLACED)
        .toEqual({height: 13, log: ['start', 'beep', 'beep', 'beep']});
    expect(pageErrors).toEqual([]);
});

test('a project without My Blocks says how to make one', async ({page}) => {
    await page.goto('index.html');
    await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
    await myBlocksButton(page, 'Export');
    await expect(page.getByTestId('my-blocks-none')).toContainText('Make a Block');
    await page.getByRole('button', {name: 'Cancel'}).click();
    await expect(page.getByTestId('export-my-blocks')).toHaveCount(0);
});
