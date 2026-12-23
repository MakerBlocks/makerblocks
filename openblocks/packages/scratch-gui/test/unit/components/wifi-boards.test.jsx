import React from 'react';
import {act, fireEvent, screen} from '@testing-library/react';

import {renderWithIntl} from '../../helpers/intl-helpers.jsx';
import WifiBoards from '../../../src/components/connection-modal/wifi-boards.jsx';
import {saveBoard, savedBoards} from '../../../src/lib/wifi-boards';

beforeEach(() => window.localStorage.clear());

const show = async (answers = {}, props = {}) => {
    const onSelect = jest.fn();
    const onSubmit = jest.fn();
    const look = jest.fn(({name}) => Promise.resolve(answers[name] || null));
    renderWithIntl(<WifiBoards
        boardId="box"
        look={look}
        onSelect={onSelect}
        onSubmit={onSubmit}
        {...props}
    />);
    await act(() => Promise.resolve()); // the boards' answers
    return {onSelect, onSubmit};
};
const list = () => screen.getByTestId('wifi-board');
const entries = () => Array.from(list().options).map(option => option.textContent);
const pick = value => fireEvent.change(list(), {target: {value}});

describe('the boards in the Wi-Fi step', () => {
    beforeEach(() => {
        saveBoard({name: 'makerblocks-on', address: '192.168.1.5', code: 'K7MR4X', boardId: 'box', wifi: true});
        saveBoard({name: 'makerblocks-new', code: 'CCCCCC', boardId: 'box', wifi: false});
        saveBoard({name: 'makerblocks-c3', boardId: 'c3', wifi: true});
    });

    test('are a list with their state, and at its end a name of one\'s own', async () => {
        const {onSelect} = await show();
        expect(entries()).toEqual(
            ['makerblocks-new · Wi-Fi off', 'makerblocks-on · No answer', 'Provide my own name…']);
        expect(list().value).toBe('makerblocks-on'); // not the one that was only flashed
        expect(screen.queryByTestId('wifi-off')).toBeNull();
        expect(screen.queryByTestId('wifi-address')).toBeNull();
        expect(screen.queryByTestId('wifi-code')).toBeNull();
        expect(onSelect).toHaveBeenLastCalledWith(
            {name: 'makerblocks-on', address: '192.168.1.5', code: 'K7MR4X'});
        pick('makerblocks-new');
        expect(screen.getByTestId('wifi-off').textContent).toContain('makerblocks-new');
        expect(onSelect).toHaveBeenLastCalledWith({name: 'makerblocks-new', address: null, code: 'CCCCCC'});
    });

    test('one that answers is offered first, also when Wi-Fi was off on it', async () => {
        await show({'makerblocks-new': {}});
        expect(list().value).toBe('makerblocks-new');
        expect(entries()[0]).toBe('makerblocks-new · Online');
        expect(screen.queryByTestId('wifi-off')).toBeNull();
    });

    test('the last entry asks for the name, and for no code', async () => {
        const {onSelect, onSubmit} = await show();
        pick('');
        expect(onSelect).toHaveBeenLastCalledWith(null);
        const field = screen.getByTestId('wifi-address');
        fireEvent.keyDown(field, {key: 'Enter'});
        expect(onSubmit).not.toHaveBeenCalled();
        fireEvent.change(field, {target: {value: 'makerblocks-9f9f.local'}});
        expect(onSelect).toHaveBeenLastCalledWith({name: 'makerblocks-9f9f', address: null, code: '', typed: true});
        expect(screen.queryByTestId('wifi-code')).toBeNull();
        fireEvent.keyDown(field, {key: 'Enter'});
        expect(onSubmit).toHaveBeenCalled();
    });

    test('a board can be forgotten', async () => {
        await show();
        fireEvent.click(screen.getByTestId('wifi-forget'));
        expect(savedBoards().map(({name}) => name)).toEqual(['makerblocks-c3', 'makerblocks-new']);
        expect(entries()).toHaveLength(2);
    });

    test('with nothing known the name is asked for at once', async () => {
        window.localStorage.clear();
        const {onSelect} = await show();
        expect(entries()).toEqual(['Provide my own name…']);
        expect(screen.getByTestId('wifi-address')).toBeTruthy();
        expect(onSelect).toHaveBeenLastCalledWith(null);
    });
});

describe('the access code in the Wi-Fi step', () => {
    test('is asked for when the board wanted one, and Enter connects', async () => {
        const {onSelect, onSubmit} = await show({}, {
            last: {name: 'makerblocks-9f9f', address: null, code: '', typed: true}, problem: 'code'
        });
        expect(screen.getByTestId('wifi-code-problem').textContent)
            .toBe('makerblocks-9f9f needs its access code. This browser remembers it from then on.');
        expect(onSelect).toHaveBeenLastCalledWith(null);
        const field = screen.getByTestId('wifi-code');
        expect(document.activeElement).toBe(field);
        fireEvent.keyDown(field, {key: 'Enter'});
        expect(onSubmit).not.toHaveBeenCalled();
        fireEvent.change(field, {target: {value: ' k7mr4x '}});
        expect(onSelect).toHaveBeenLastCalledWith(
            {name: 'makerblocks-9f9f', address: null, code: 'k7mr4x', typed: true});
        fireEvent.keyDown(field, {key: 'Enter'});
        expect(onSubmit).toHaveBeenCalled();
    });

    test('a refused one is said to be wrong, only for that board', async () => {
        saveBoard({name: 'makerblocks-on', code: 'K7MR4X', boardId: 'box', wifi: true});
        saveBoard({name: 'makerblocks-two', code: 'AAAAAA', boardId: 'box', wifi: true});
        const {onSelect} = await show({}, {
            last: {name: 'makerblocks-on', address: null, code: 'K7MR4X'}, problem: 'code'
        });
        expect(list().value).toBe('makerblocks-on');
        expect(screen.getByTestId('wifi-code-problem').textContent).toMatch(/^Wrong code for makerblocks-on\./);
        expect(onSelect).toHaveBeenLastCalledWith(null);
        fireEvent.change(screen.getByTestId('wifi-code'), {target: {value: 'CCCCCC'}});
        expect(onSelect).toHaveBeenLastCalledWith({name: 'makerblocks-on', address: null, code: 'CCCCCC'});
        pick('makerblocks-two');
        expect(screen.queryByTestId('wifi-code')).toBeNull();
        expect(onSelect).toHaveBeenLastCalledWith({name: 'makerblocks-two', address: null, code: 'AAAAAA'});
    });
});
