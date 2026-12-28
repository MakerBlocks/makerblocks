/**
 * OpenBlock / MakerBlocks: which My Blocks of an archive are ticked, and what the dialog says about each
 * (docs/design-my-blocks-archive.md). `choices` maps the ids of those the person chose to `add`, `replace` or
 * `rename`, as `vm.planMyBlocks` takes them.
 */

/**
 * A signature as people read it: `jump ( ) times < >`.
 * @param {string} proccode - the signature
 * @returns {string} its words, with a place for each input
 */
const readable = proccode => proccode
    .replace(/(^|[^\\])%b/g, '$1< >')
    .replace(/(^|[^\\])%[ns]/g, '$1( )')
    .replace(/\\%/g, '%');

/**
 * Those that go in without a question: nothing is missing for them, and the sprite has none of their signature.
 * @param {Array.<object>} entries - the archive's entries (`vm.readMyBlocks`)
 * @param {Set.<string>} here - the signatures the sprite has
 * @returns {Array.<object>} the entries
 */
const simple = (entries, here) => entries.filter(entry => entry.fits && !entry.blocked && !here.has(entry.proccode));

/**
 * What is ticked when the archive opens: all the simple ones, but of several sprites' My Blocks of one signature only
 * the first.
 * @param {Array.<object>} entries - the archive's entries
 * @param {Set.<string>} here - the signatures the sprite has
 * @returns {object} the choices
 */
const firstChoices = (entries, here) => {
    const seen = new Set();
    return Object.fromEntries(simple(entries, here).filter(({proccode}) => {
        const isFirst = !seen.has(proccode);
        seen.add(proccode);
        return isFirst;
    })
        .map(({id}) => [id, 'add']));
};

/**
 * Tick all the simple ones; what was chosen for others stays.
 * @param {Array.<object>} entries - the archive's entries
 * @param {Set.<string>} here - the signatures the sprite has
 * @param {object} choices - the choices so far
 * @returns {object} the choices
 */
const chooseAll = (entries, here, choices) =>
    Object.assign({}, choices, Object.fromEntries(simple(entries, here).map(({id}) => [id, 'add'])));

/**
 * @param {Array.<object>} entries - the archive's entries
 * @param {Set.<string>} here - the signatures the sprite has
 * @param {object} choices - the choices
 * @returns {boolean} whether all the simple ones are chosen, and there are any
 */
const allChosen = (entries, here, choices) => {
    const all = simple(entries, here);
    return all.length > 0 && all.every(({id}) => choices[id]);
};

/**
 * What is said about one need of a block.
 * @param {object} need - a need (`vm.readMyBlocks`)
 * @returns {object} the note
 */
const noteOfNeed = need => {
    switch (need.kind) {
    case 'extension':
        return {kind: 'extension', values: {id: need.id, name: need.name}};
    case 'pack':
        return need.state === 'missing' ?
            {kind: 'packMissing', tone: 'warning', values: {name: need.name}} :
            {kind: 'pack', values: {name: need.name}};
    case 'board':
        return need.held ?
            {kind: 'otherBoard', tone: 'warning', values: {board: need.name}} :
            {kind: 'otherBoardPack', tone: 'problem', values: {board: need.name, pack: need.pack}};
    default:
        return {kind: need.isBoard ? 'unknownBoard' : 'unknownBlocks', tone: 'problem', values: {name: need.name}};
    }
};

/**
 * What is said about a My Block whatever is ticked.
 * @param {object} entry - its entry
 * @param {Map.<string, object>} byId - all entries
 * @param {function(string, string): boolean} hasVariable - whether the sprite has a variable of a name and type
 * @returns {Array.<{kind: string, tone: ?string, values: object}>} the notes; `tone` is `warning`, or `problem` for
 * what keeps the block out
 */
const notesOf = (entry, byId, hasVariable) => {
    const notes = [];
    const add = (kind, names, tone) => {
        if (names.length) notes.push(Object.assign({kind}, tone && {tone}, {values: {names}}));
    };
    const used = entry.calls.map(id => byId.get(id));
    add('uses', used.map(({proccode}) => readable(proccode)));
    add('brings', [...entry.variables, ...entry.lists, ...entry.messages]);
    add('yourVariables', [
        ...entry.variables.filter(name => hasVariable(name, '')),
        ...entry.lists.filter(name => hasVariable(name, 'list'))
    ]);
    add('costumesAndSounds', [...entry.costumes, ...entry.sounds], 'warning');
    notes.push(...(entry.needs || []).map(noteOfNeed));
    const ownProblem = notes.some(({tone}) => tone === 'problem');
    const ownLack = notes.some(({kind}) => kind === 'packMissing' || kind === 'otherBoard');
    if (entry.blocked && !ownProblem) {
        notes.push({kind: 'usedBlocked', tone: 'problem', values: {}});
    } else if (entry.fits === false && !ownProblem && !ownLack) {
        notes.push({kind: 'usedLacks', tone: 'warning', values: {}});
    }
    add('pins', entry.pins || [], 'warning');
    if (entry.wiring) notes.push({kind: 'wiring', tone: 'warning', values: {}});
    add('missing', entry.missing.map(readable), 'warning');
    return notes;
};

/**
 * The My Blocks that come in because of one of them: those it uses, also indirectly.
 * @param {string} id - its id
 * @param {Map.<string, object>} imported - `imported` of `vm.planMyBlocks`
 * @returns {Set.<string>} their ids; its own only when they use it in turn
 */
const broughtBy = (id, imported) => {
    const found = new Set();
    const waiting = [id];
    while (waiting.length) {
        const {entry} = imported.get(waiting.pop());
        entry.calls.filter(used => imported.has(used) && !found.has(used)).forEach(used => {
            found.add(used);
            waiting.push(used);
        });
    }
    return found;
};

/**
 * The rows of the "Add from archive" dialog.
 * @param {Array.<object>} entries - the archive's entries
 * @param {function(object): object} plan - `vm.planMyBlocks` for some choices
 * @param {object} choices - the choices
 * @param {function(string, string): boolean} hasVariable - whether the sprite has a variable of a name and type
 * @returns {Array.<object>} per entry: `entry`; `ticked` (it comes in); `locked` (another one needs it, so it cannot be
 * left out); `disabled` (it cannot be held); `clash` (the sprite has one of its signature); `how` (`add`, or for a
 * clash `keep`, `replace` or `rename`); `newName` (its signature in the sprite when that differs, or would for
 * `rename`); `together` (the ids of those it uses that also use it); and `notes`
 */
const importRows = (entries, plan, choices, hasVariable) => {
    const byId = new Map(entries.map(entry => [entry.id, entry]));
    const {here, imported, neededBy} = plan(choices);
    const brought = new Map(Array.from(imported.keys(), id => [id, broughtBy(id, imported)]));
    return entries.map(entry => {
        const {id} = entry;
        const item = imported.get(id);
        const clash = here.has(entry.proccode);
        const users = (neededBy.get(id) || []).map(readable);
        const together = item ? Array.from(brought.get(id)).filter(used => brought.get(used).has(id)) : [];
        const notes = notesOf(entry, byId, hasVariable);
        if (users.length && item) notes.unshift({kind: 'comesAlong', values: {blocks: users}});
        if (users.length && !item) notes.unshift({kind: 'usesYours', values: {blocks: users}});
        const renamed = clash && !entry.blocked ?
            plan(Object.assign({}, choices, {[id]: 'rename'})).imported.get(id) : item;
        let how = item ? 'add' : null;
        if (clash) how = choices[id] === 'replace' ? 'replace' : (item && 'rename') || 'keep';
        return {
            entry,
            ticked: Boolean(item),
            locked: Boolean(item) && !clash && Array.from(imported.keys())
                .some(other => other !== id && brought.get(other).has(id) && !together.includes(other)),
            disabled: entry.blocked,
            clash,
            how,
            newName: renamed && renamed.proccode !== entry.proccode ? readable(renamed.proccode) : null,
            together,
            notes
        };
    });
};

/**
 * @param {object} choices - the choices
 * @param {string} id - the My Block
 * @param {string} how - `keep` (leave it out), `add`, `replace` or `rename`
 * @returns {object} the choices with it
 */
const givenChoice = (choices, id, how) => {
    const next = Object.assign({}, choices);
    delete next[id];
    return how === 'keep' ? next : Object.assign(next, {[id]: how});
};

/**
 * Tick a row, or untick it. Two My Blocks that use each other go out together.
 * @param {object} row - the row (`importRows`)
 * @param {object} choices - the choices
 * @returns {object} the choices after it
 */
const toggled = (row, choices) => {
    const {id} = row.entry;
    if (!row.ticked) return givenChoice(choices, id, row.clash ? 'rename' : 'add');
    return [id, ...row.together].reduce((next, other) => givenChoice(next, other, 'keep'), choices);
};

/**
 * @param {Array.<object>} entries - `vm.listMyBlocks`
 * @returns {Array.<object>} them as the entries of an archive with nothing missing
 */
const exportable = entries => entries.map(entry =>
    Object.assign({}, entry, {needs: [], pins: [], fits: true, blocked: false, wiring: false}));

/**
 * The project's My Blocks as rows of the "Export My Blocks" dialog: nothing is here before them, and nothing is
 * missing. The wiring they name is saved with them.
 * @param {Array.<object>} entries - `vm.listMyBlocks`
 * @param {object} choices - the choices
 * @returns {Array.<object>} see `importRows`
 */
const exportRows = (entries, choices) => {
    const all = exportable(entries);
    const byId = new Map(all.map(entry => [entry.id, entry]));
    const plan = chosen => {
        const imported = new Map();
        const neededBy = new Map();
        const visit = entry => {
            if (imported.has(entry.id)) return;
            imported.set(entry.id, {entry, proccode: entry.proccode, replaces: false});
            entry.calls.forEach(id => {
                neededBy.set(id, (neededBy.get(id) || []).concat(entry.proccode));
                visit(byId.get(id));
            });
        };
        all.filter(({id}) => chosen[id]).forEach(visit);
        return {here: new Set(), imported, neededBy};
    };
    return importRows(all, plan, choices, () => false);
};

export {
    allChosen,
    chooseAll,
    exportRows,
    exportable,
    firstChoices,
    givenChoice,
    importRows,
    notesOf,
    readable,
    toggled
};
