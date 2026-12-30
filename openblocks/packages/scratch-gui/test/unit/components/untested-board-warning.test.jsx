/**
 * OpenBlock / MakerBlocks: the warning about a board that nobody has tried yet, when the board is loaded.
 */
import React from 'react';
import {act, fireEvent} from '@testing-library/react';
import EventEmitter from 'events';

import {renderWithIntl} from '../../helpers/intl-helpers.jsx';
import UntestedBoardWarning from '../../../src/containers/untested-board-warning.jsx';
import {rememberWarned} from '../../../src/lib/boards/untested-board';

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

const BOARDS = {
    watch: {manifest: {name: 'T-Watch S3', status: 'wip'}},
    arm: {manifest: {name: 'eArm', status: 'wip'}},
    puck: {manifest: {name: '1.28 BOX'}}
};

const setUp = () => {
    const vm = new EventEmitter();
    vm.runtime = {boards: {get: id => BOARDS[id] || null}};
    const view = renderWithIntl(<UntestedBoardWarning vm={vm} />);
    const load = deviceId => act(() => {
        vm.emit('DEVICE_EXTENSION_ADDED', {deviceId});
    });
    return {...view, load};
};

test('a board nobody has tried is announced once, a tested one never', () => {
    const {container, getByTestId, load, queryByTestId} = setUp();
    load('puck');
    expect(queryByTestId('untested-board')).toBeNull();
    load('watch');
    expect(container.querySelector('h1').textContent).toBe('T-Watch S3: not tested yet');
    expect(getByTestId('untested-board').textContent).toContain('at your own risk');
    fireEvent.click(getByTestId('untested-board-understood'));
    expect(queryByTestId('untested-board')).toBeNull();
    load('watch');
    expect(queryByTestId('untested-board')).toBeNull();
});

test('nothing more after Reflash board has said it', () => {
    const {load, queryByTestId} = setUp();
    rememberWarned('arm');
    load('arm');
    expect(queryByTestId('untested-board')).toBeNull();
});
