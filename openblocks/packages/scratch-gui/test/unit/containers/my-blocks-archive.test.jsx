import React from 'react';
import {act, fireEvent, screen, waitFor, within} from '@testing-library/react';

import {renderWithIntl} from '../../helpers/intl-helpers.jsx';
import AddMyBlocks from '../../../src/containers/add-my-blocks.jsx';
import ExportMyBlocks from '../../../src/containers/export-my-blocks.jsx';
import {fetchArchive} from '../../../src/lib/my-blocks-archive/archive-url';
import {saveFileAs} from '../../../src/lib/makerblocks-save-as';

// The modal chrome (it needs the GUI's store) is not under test.
jest.mock('../../../src/containers/modal.jsx', () => {
    const MockModal = ({children, contentLabel}) => (
        <div data-testid="modal">
            <h1>{contentLabel}</h1>
            {children}
        </div>
    );
    return MockModal;
});
jest.mock('../../../src/lib/makerblocks-save-as', () => ({saveFileAs: jest.fn()}));
jest.mock('../../../src/lib/my-blocks-archive/archive-url', () => Object.assign(
    {}, jest.requireActual('../../../src/lib/my-blocks-archive/archive-url'), {fetchArchive: jest.fn()}));

const entry = (proccode, more = {}) => Object.assign({
    id: proccode,
    sourceId: 's1',
    sprite: 'Cat',
    isStage: false,
    proccode,
    parts: [{type: 'label', text: proccode.split(' ')[0]}, {type: 'value', text: 'steps'}],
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

const ENTRIES = [
    entry('walk %s', {calls: ['turn %s']}),
    entry('turn %s'),
    entry('mine %s'),
    entry('drive %s', {
        sourceId: 's2',
        sprite: 'Dog',
        fits: false,
        needs: [{kind: 'board', id: 'robot', name: 'Robot', held: true, pack: null}]
    })
];

/**
 * A VM whose sprite has the My Block `mine %s`.
 * @param {Array.<object>} entries - the My Blocks of the archive, and of the project
 * @returns {object} the VM
 */
const fakeVm = (entries = ENTRIES) => ({
    editingTarget: {
        isStage: false,
        getName: () => 'Sprite1',
        lookupVariableByNameAndType: () => null
    },
    listMyBlocks: jest.fn(() => entries),
    exportMyBlocks: jest.fn(() => Promise.resolve('the file')),
    readMyBlocks: jest.fn(() => Promise.resolve({entries})),
    prepareMyBlocks: jest.fn(() => Promise.resolve({definitions: []})),
    planMyBlocks: jest.fn((archive, choices) => {
        const imported = new Map();
        const neededBy = new Map();
        const visit = (item, how) => {
            imported.set(item.id, {entry: item, proccode: how === 'rename' ? 'mine 2 %s' : item.proccode});
            item.calls.forEach(id => {
                neededBy.set(id, [item.proccode]);
                visit(entries.find(other => other.id === id), 'add');
            });
        };
        archive.entries.filter(({id}) => choices[id]).forEach(item => visit(item, choices[item.id]));
        return {here: new Set(['mine %s']), imported, neededBy};
    })
});

/**
 * Do something and let the promises it started finish.
 * @param {function} action - what to do
 * @returns {Promise} when React has shown the outcome
 */
const settle = action => act(() => {
    action();
    return Promise.resolve();
});
const box = name => screen.getByRole('checkbox', {name});
const openFile = async () => {
    const file = Object.assign(new File(['x'], 'robot.sb3'), {arrayBuffer: () => Promise.resolve('data')});
    await settle(() => fireEvent.change(screen.getByTestId('my-blocks-file'), {target: {files: [file]}}));
};

describe('Add from archive', () => {
    beforeEach(() => {
        window.localStorage.clear();
        fetchArchive.mockReset();
    });

    test('a file: what fits is ticked, and the choices go to the VM', async () => {
        const vm = fakeVm();
        const onAdd = jest.fn();
        renderWithIntl(<AddMyBlocks
            vm={vm}
            onAdd={onAdd}
            onClose={jest.fn()}
        />);
        await openFile();
        expect(vm.readMyBlocks).toHaveBeenCalledWith('data');
        expect(screen.getByText('robot.sb3')).toBeTruthy();
        expect(screen.getByRole('region', {name: 'Dog'})).toBeTruthy();
        expect([box('walk ( )'), box('turn ( )'), box('mine ( )'), box('drive ( )')].map(({checked}) => checked))
            .toEqual([true, true, false, false]);
        expect(box('turn ( )').disabled).toBe(true); // “walk” uses it
        expect(screen.getByText(/Has blocks for the board Robot/)).toBeTruthy();

        fireEvent.change(screen.getByRole('combobox', {name: 'mine ( )'}), {target: {value: 'rename'}});
        expect(screen.getByRole('option', {name: 'Add as “mine 2 ( )”'}).selected).toBe(true);
        expect(box('mine ( )').checked).toBe(true);
        await settle(() => fireEvent.click(screen.getByRole('button', {name: 'Add 3 blocks'})));
        expect(vm.prepareMyBlocks).toHaveBeenCalledWith({entries: ENTRIES},
            {'walk %s': 'add', 'turn %s': 'add', 'mine %s': 'rename'});
        expect(onAdd).toHaveBeenCalledWith({definitions: []});
    });

    test('select all, and none', async () => {
        renderWithIntl(<AddMyBlocks
            vm={fakeVm()}
            onAdd={jest.fn()}
            onClose={jest.fn()}
        />);
        await openFile();
        // “mine” is already there and could still be chosen: not all of them are ticked
        expect(box('Select all').indeterminate).toBe(true);
        fireEvent.click(box('Select all'));
        expect(box('Select all').indeterminate).toBe(false);
        expect(box('Select all').checked).toBe(false);
        expect(screen.getByRole('button', {name: 'Add 0 blocks'}).disabled).toBe(true);
        fireEvent.click(box('Select all'));
        expect(screen.getByRole('button', {name: 'Add 2 blocks'}).disabled).toBe(false);
    });

    test('an address that works is offered the next time; one that fails says what to do', async () => {
        const vm = fakeVm();
        const {unmount} = renderWithIntl(<AddMyBlocks
            vm={vm}
            onAdd={jest.fn()}
            onClose={jest.fn()}
        />);
        const address = screen.getByLabelText('Web address of the file');
        const open = () => settle(() => fireEvent.click(screen.getByRole('button', {name: 'Open'})));
        fetchArchive.mockRejectedValueOnce(Object.assign(new Error('no'), {code: 'unreachable'}));
        fireEvent.change(address, {target: {value: ' https://a.org/x.sb3'}});
        await open();
        expect(screen.getByRole('alert').textContent).toMatch(/Download the file in your browser/);
        expect(screen.queryByTestId('my-blocks-recent')).toBe(null);

        fetchArchive.mockResolvedValueOnce('data');
        await open();
        expect(fetchArchive.mock.calls[1][0]).toBe('https://a.org/x.sb3');
        expect(screen.getByTestId('my-block-list')).toBeTruthy();
        unmount();

        renderWithIntl(<AddMyBlocks
            vm={vm}
            onAdd={jest.fn()}
            onClose={jest.fn()}
        />);
        fetchArchive.mockResolvedValueOnce('data');
        await settle(() => fireEvent.click(
            within(screen.getByTestId('my-blocks-recent')).getByText('https://a.org/x.sb3')));
        expect(screen.getByTestId('my-block-list')).toBeTruthy();
    });

    test('a file that is no project, an archive without My Blocks, and blocks that cannot be added', async () => {
        const vm = fakeVm();
        vm.readMyBlocks.mockRejectedValueOnce(Object.assign(new Error('no'), {code: 'not-a-project'}));
        renderWithIntl(<AddMyBlocks
            vm={vm}
            onAdd={jest.fn()}
            onClose={jest.fn()}
        />);
        await openFile();
        expect(screen.getByRole('alert').textContent).toMatch(/not a project file/);
        vm.readMyBlocks.mockResolvedValueOnce({entries: []});
        await openFile();
        expect(screen.getByTestId('my-blocks-none')).toBeTruthy();
        expect(screen.queryByTestId('my-blocks-add')).toBe(null);
        fireEvent.click(screen.getByText('Choose another archive'));
        await openFile();
        vm.prepareMyBlocks.mockRejectedValueOnce(new Error('no'));
        await settle(() => fireEvent.click(screen.getByTestId('my-blocks-add')));
        expect(screen.getByRole('alert').textContent).toBe('The blocks could not be added.');
        expect(screen.getByTestId('my-blocks-add').disabled).toBe(false);
    });

    test('closing stops what is being read', async () => {
        const vm = fakeVm();
        let signal;
        fetchArchive.mockImplementationOnce((address, options) => {
            signal = options.signal;
            return new Promise(() => {});
        });
        const {unmount} = renderWithIntl(<AddMyBlocks
            vm={vm}
            onAdd={jest.fn()}
            onClose={jest.fn()}
        />);
        fireEvent.change(screen.getByLabelText('Web address of the file'), {target: {value: 'a.org/x.sb3'}});
        fireEvent.click(screen.getByRole('button', {name: 'Open'}));
        await waitFor(() => expect(screen.getByRole('status')).toBeTruthy());
        unmount();
        expect(signal.aborted).toBe(true);
    });
});

describe('Export', () => {
    beforeEach(() => saveFileAs.mockReset());

    test('all are ticked; those chosen are saved, and the dialog closes', async () => {
        const vm = fakeVm();
        const onClose = jest.fn();
        renderWithIntl(<ExportMyBlocks
            vm={vm}
            onClose={onClose}
        />);
        fireEvent.click(box('walk ( )'));
        fireEvent.click(box('drive ( )'));
        saveFileAs.mockImplementationOnce(({content}) => content().then(() => 'blocks.sb3'));
        await settle(() => fireEvent.click(screen.getByRole('button', {name: 'Save 2 blocks'})));
        expect(vm.exportMyBlocks).toHaveBeenCalledWith(['turn %s', 'mine %s']);
        expect(saveFileAs.mock.calls[0][0]).toMatchObject({suggestedName: 'My Blocks', extension: '.sb3'});
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    test('it stays open when no name is given, or the file cannot be saved', async () => {
        const onClose = jest.fn();
        renderWithIntl(<ExportMyBlocks
            vm={fakeVm()}
            onClose={onClose}
        />);
        const save = () => settle(() => fireEvent.click(screen.getByTestId('my-blocks-save')));
        saveFileAs.mockResolvedValueOnce(null);
        await save();
        saveFileAs.mockRejectedValueOnce(new Error('no'));
        await save();
        expect(screen.getByRole('alert').textContent).toBe('The archive could not be saved.');
        expect(onClose).not.toHaveBeenCalled();
    });

    test('a project without My Blocks says how to make one', () => {
        renderWithIntl(<ExportMyBlocks
            vm={fakeVm([])}
            onClose={jest.fn()}
        />);
        expect(screen.getByTestId('my-blocks-none').textContent).toMatch(/Make a Block/);
        expect(screen.queryByTestId('my-blocks-save')).toBe(null);
    });
});
