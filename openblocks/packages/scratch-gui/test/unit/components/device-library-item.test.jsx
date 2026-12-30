// device-link's bundle expects the browser's TextEncoder/TextDecoder; jsdom does not provide them.
const {TextEncoder, TextDecoder} = require('util');
global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder;

import React from 'react';
import {loadBundledBoards} from '@makerblocks/boards';

import {renderWithIntl} from '../../helpers/intl-helpers.jsx';
import DeviceLibraryItem from '../../../src/components/device-library/device-library-item.jsx';
import {catalogueEntry} from '../../../src/lib/boards/catalogue';

const noop = () => {};
const card = props => renderWithIntl(
    <DeviceLibraryItem
        deviceId="spotpears3aidog"
        description="A robot dog."
        id={0}
        name="SpotPear S3 AI Dog"
        onSelect={noop}
        {...props}
    />
);

describe('a work-in-progress board on its device library card (manifest status "wip")', () => {
    test('the card carries the label and the note, and stays selectable', () => {
        const onSelect = jest.fn();
        const {container, getByText} = card({wip: true, onSelect});
        expect(container.querySelector('[data-board-wip="spotpears3aidog"]').textContent).toBe('Work in progress');
        expect(getByText(/at your own risk/)).toBeTruthy();
        container.querySelector('button').click();
        expect(onSelect).toHaveBeenCalledWith(0);
    });

    test('a released board has neither', () => {
        const {container} = card({});
        expect(container.querySelector('[data-board-wip]')).toBeNull();
        expect(container.querySelector('[data-board-wip-note]')).toBeNull();
    });

    test('the catalogue entry says wip for the boards nobody has tried only', () => {
        const wip = loadBundledBoards().filter(board => catalogueEntry(board).wip)
            .map(board => board.id);
        expect(wip).toEqual(
            ['esp32-wroom-32e', 'freenove-esp32-wroom', 'lilygo-t-watch-2020-v3', 'lilygo-t-watch-s3',
                'siyeenove-earm', 'waveshare-s3-touch-lcd-169', 'xiao-esp32s3']);
    });
});
