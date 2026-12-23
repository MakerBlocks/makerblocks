import React from 'react';
import {act, fireEvent, screen} from '@testing-library/react';

import {renderWithIntl} from '../../helpers/intl-helpers.jsx';
import WifiBoards from '../../../src/components/connection-modal/wifi-boards.jsx';
import {saveBoard} from '../../../src/lib/wifi-boards';

beforeEach(() => window.localStorage.clear());

const show = async (answers = {}) => {
    const onSelect = jest.fn();
    const look = jest.fn(({name}) => Promise.resolve(answers[name] || null));
    renderWithIntl(<WifiBoards
        boardId="box"
        look={look}
        onSelect={onSelect}
    />);
    await act(() => Promise.resolve()); // the boards' answers
    return onSelect;
};
const radio = name => screen.getByTestId(`wifi-board-${name}`);

describe('the boards in the Wi-Fi step', () => {
    beforeEach(() => {
        saveBoard({name: 'makerblocks-on', address: '192.168.1.5', code: 'K7MR4X', boardId: 'box', wifi: true});
        saveBoard({name: 'makerblocks-new', code: 'CCCCCC', boardId: 'box', wifi: false});
        saveBoard({name: 'makerblocks-c3', boardId: 'c3', wifi: true});
    });

    test('a board that was only flashed is in the list, but is not the one offered', async () => {
        const onSelect = await show();
        expect(screen.queryByTestId('wifi-board-makerblocks-c3')).toBeNull();
        expect(radio('makerblocks-on').checked).toBe(true);
        expect(screen.getByText('Wi-Fi off')).toBeTruthy();
        expect(screen.getByText('No answer')).toBeTruthy();
        expect(screen.queryByTestId('wifi-off')).toBeNull();
        expect(onSelect).toHaveBeenLastCalledWith(
            {name: 'makerblocks-on', address: '192.168.1.5', code: 'K7MR4X'});
        fireEvent.click(radio('makerblocks-new'));
        expect(screen.getByTestId('wifi-off').textContent).toContain('makerblocks-new');
        expect(onSelect).toHaveBeenLastCalledWith({name: 'makerblocks-new', address: null, code: 'CCCCCC'});
    });

    test('one that answers after all is online', async () => {
        await show({'makerblocks-new': {}});
        fireEvent.click(radio('makerblocks-new'));
        expect(screen.getByText('Online')).toBeTruthy();
        expect(screen.queryByText('Wi-Fi off')).toBeNull();
        expect(screen.queryByTestId('wifi-off')).toBeNull();
    });

    test('with nothing but flashed boards none is chosen', async () => {
        window.localStorage.clear();
        saveBoard({name: 'makerblocks-new', boardId: 'box', wifi: false});
        const onSelect = await show();
        expect(radio('makerblocks-new').checked).toBe(false);
        expect(onSelect).toHaveBeenLastCalledWith(null);
    });
});
