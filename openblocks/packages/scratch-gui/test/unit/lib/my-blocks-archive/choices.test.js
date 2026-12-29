import {
    allChosen, chooseAll, exportRows, exportable, firstChoices, givenChoice, importRows, toggled
} from '../../../../src/lib/my-blocks-archive/choices';

const entry = (id, more = {}) => Object.assign({
    id,
    sourceId: 's1',
    sprite: 'Sprite1',
    isStage: false,
    proccode: id,
    parts: [{type: 'label', text: id}],
    calls: [],
    missing: [],
    variables: [],
    lists: [],
    messages: [],
    costumes: [],
    sounds: [],
    wiring: false,
    needs: [],
    pins: [],
    blocked: false,
    fits: true
}, more);

/**
 * A stand-in for `vm.planMyBlocks`, for My Blocks that keep their signature unless they are renamed.
 * @param {Array.<object>} entries - the archive's entries
 * @param {Array.<string>} here - the signatures the sprite has
 * @returns {function(object): object} the plan of some choices
 */
const planner = (entries, here = []) => choices => {
    const imported = new Map();
    const neededBy = new Map();
    const visit = (item, how) => {
        if (imported.has(item.id)) return;
        imported.set(item.id, {
            entry: item,
            proccode: how === 'rename' ? `${item.proccode} 2` : item.proccode,
            replaces: how === 'replace'
        });
        item.calls.map(id => entries.find(other => other.id === id)).forEach(used => {
            neededBy.set(used.id, (neededBy.get(used.id) || []).concat(item.proccode));
            const choice = choices[used.id] || (here.includes(used.proccode) ? null : 'add');
            if (choice) visit(used, choice);
        });
    };
    entries.filter(item => choices[item.id]).forEach(item => visit(item, choices[item.id]));
    return {here: new Set(here), imported, neededBy};
};

const rowsOf = (entries, here, choices, hasVariable = () => false) =>
    importRows(entries, planner(entries, here), choices, hasVariable);
const kindsOf = row => row.notes.map(note => note.kind);

describe('what is ticked at first', () => {
    const entries = [
        entry('walk'),
        entry('mine'),
        entry('other board', {fits: false}),
        entry('strange', {fits: false, blocked: true}),
        entry('walk again', {proccode: 'walk', sprite: 'Cat', sourceId: 's2'})
    ];
    const here = new Set(['mine']);

    test('what fits, is not here already and is not a second one of the same signature', () => {
        expect(firstChoices(entries, here)).toEqual({walk: 'add'});
    });

    test('all: also the second one of the same signature', () => {
        const all = chooseAll(entries, here, {mine: 'replace'});
        expect(all).toEqual({'walk': 'add', 'walk again': 'add', 'mine': 'replace'});
        expect(allChosen(entries, here, all)).toBe(true);
        expect(allChosen(entries, here, {walk: 'add'})).toBe(false);
        expect(allChosen([entry('mine')], here, {})).toBe(false);
    });
});

describe('ticking', () => {
    test('one that is new, and one whose signature is here', () => {
        const entries = [entry('walk'), entry('mine')];
        const [walk, mine] = rowsOf(entries, ['mine'], {});
        expect([walk.ticked, walk.clash, mine.ticked, mine.clash]).toEqual([false, false, false, true]);
        expect(toggled(walk, {})).toEqual({walk: 'add'});
        expect(toggled(mine, {})).toEqual({mine: 'rename'});
        const [, renamed] = rowsOf(entries, ['mine'], {mine: 'rename'});
        expect(renamed).toMatchObject({ticked: true, how: 'rename', newName: 'mine 2'});
        expect(toggled(renamed, {mine: 'rename'})).toEqual({});
        expect(givenChoice({mine: 'rename'}, 'mine', 'replace')).toEqual({mine: 'replace'});
        expect(givenChoice({mine: 'rename'}, 'mine', 'keep')).toEqual({});
    });

    test('one that another needs comes along and cannot be left out', () => {
        const entries = [entry('walk', {calls: ['turn']}), entry('turn', {calls: ['beep']}), entry('beep')];
        const [walk, turn, beep] = rowsOf(entries, [], {walk: 'add', beep: 'add'});
        expect([walk.locked, turn.locked, beep.locked]).toEqual([false, true, true]);
        expect(turn.ticked).toBe(true);
        expect(turn.notes).toContainEqual({kind: 'comesAlong', values: {blocks: ['walk']}});
        expect(beep.notes).toContainEqual({kind: 'comesAlong', values: {blocks: ['turn']}});
        expect(rowsOf(entries, [], {}).some(row => row.locked || row.ticked)).toBe(false);
    });

    test('one that another needs and that is here: the sprite\'s own is used until something else is chosen', () => {
        const entries = [entry('walk', {calls: ['turn']}), entry('turn')];
        const [, turn] = rowsOf(entries, ['turn'], {walk: 'add'});
        expect(turn).toMatchObject({ticked: false, locked: false, how: 'keep'});
        expect(turn.notes).toContainEqual({kind: 'usesYours', values: {blocks: ['walk']}});
        const [, replaced] = rowsOf(entries, ['turn'], {walk: 'add', turn: 'replace'});
        expect(replaced).toMatchObject({ticked: true, locked: false, how: 'replace'});
    });

    test('two that use each other are left out together', () => {
        const entries = [entry('ping', {calls: ['pong']}), entry('pong', {calls: ['ping']})];
        const [ping, pong] = rowsOf(entries, [], {ping: 'add', pong: 'add'});
        expect([ping.locked, pong.locked]).toEqual([false, false]);
        expect(toggled(pong, {ping: 'add', pong: 'add'})).toEqual({});
    });
});

describe('what is said about a block', () => {
    test('what it brings along, and what of it the project has already', () => {
        const [row] = rowsOf([entry('walk', {
            variables: ['speed', 'step'], lists: ['path'], messages: ['go'], costumes: ['cat'], sounds: ['meow']
        })], [], {}, (name, type) => name === 'speed' && type === '');
        expect(row.notes).toEqual([
            {kind: 'brings', values: {names: ['speed', 'step', 'path', 'go']}},
            {kind: 'yourVariables', values: {names: ['speed']}},
            {kind: 'costumesAndSounds', tone: 'warning', values: {names: ['cat', 'meow']}}
        ]);
    });

    test('what it needs', () => {
        const [row] = rowsOf([entry('walk', {needs: [
            {kind: 'extension', id: 'music', name: 'music'},
            {kind: 'pack', id: 'servo', name: 'Servo', state: 'available'},
            {kind: 'pack', id: 'lost', name: 'Lost', state: 'missing'},
            {kind: 'board', id: 'b1', name: 'Board 1', held: true, pack: null},
            {kind: 'board', id: 'b2', name: 'Board 2', held: false, pack: 'Dog'},
            {kind: 'unknown', id: 'b3', name: 'b3', isBoard: true},
            {kind: 'unknown', id: 'x', name: 'x', isBoard: false}
        ]})], [], {});
        expect(row.notes).toEqual([
            {kind: 'extension', values: {id: 'music', name: 'music'}},
            {kind: 'pack', values: {name: 'Servo'}},
            {kind: 'packMissing', tone: 'warning', values: {name: 'Lost'}},
            {kind: 'otherBoard', tone: 'warning', values: {board: 'Board 1'}},
            {kind: 'otherBoardPack', tone: 'problem', values: {board: 'Board 2', pack: 'Dog'}},
            {kind: 'unknownBoard', tone: 'problem', values: {name: 'b3'}},
            {kind: 'unknownBlocks', tone: 'problem', values: {name: 'x'}}
        ]);
    });

    test('pins, the wiring, and a block the file lacks', () => {
        const [row] = rowsOf([entry('walk', {pins: ['IO48'], wiring: true, missing: ['jump %s']})], [], {});
        expect(row.notes).toEqual([
            {kind: 'pins', tone: 'warning', values: {names: ['IO48']}},
            {kind: 'wiring', tone: 'warning', values: {}},
            {kind: 'missing', tone: 'warning', values: {names: ['jump ( )']}}
        ]);
    });

    test('one that is held back only by a block it uses says so', () => {
        const entries = [
            entry('walk', {calls: ['turn'], fits: false, blocked: true}),
            entry('turn', {fits: false, blocked: true, needs: [{kind: 'unknown', id: 'x', name: 'x', isBoard: false}]}),
            entry('run', {calls: ['beep'], fits: false}),
            entry('beep', {fits: false, needs: [{kind: 'board', id: 'b', name: 'B', held: true, pack: null}]})
        ];
        const [walk, turn, run] = rowsOf(entries, [], {});
        expect(kindsOf(walk)).toEqual(['uses', 'usedBlocked']);
        expect(kindsOf(turn)).toEqual(['unknownBlocks']);
        expect(kindsOf(run)).toEqual(['uses', 'usedLacks']);
        expect(walk.disabled).toBe(true);
        expect(run.disabled).toBe(false);
    });
});

describe('exporting', () => {
    test('those that a chosen one uses come along, and nothing is said to be missing', () => {
        const project = [entry('walk', {calls: ['turn'], wiring: true}), entry('turn'), entry('beep')]
            .map(({needs, pins, blocked, fits, ...listed}) => listed);
        const rows = exportRows(project, {walk: 'add'});
        expect(rows.map(row => [row.ticked, row.locked, row.disabled])).toEqual([
            [true, false, false], [true, true, false], [false, false, false]
        ]);
        expect(rows.map(kindsOf)).toEqual([['uses'], ['comesAlong'], []]);
        expect(chooseAll(exportable(project), new Set(), {})).toEqual({walk: 'add', turn: 'add', beep: 'add'});
    });
});
