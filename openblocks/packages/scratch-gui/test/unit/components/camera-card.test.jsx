import React from 'react';
import '@testing-library/jest-dom';
import {act, fireEvent, screen} from '@testing-library/react';
import {renderWithIntl} from '../../helpers/intl-helpers.jsx';

import CameraCard from '../../../src/components/simulation-tab/camera-card.jsx';

const nothing = () => ({});

describe('the card of a simulated camera', () => {
    const setup = source => {
        const eyes = {
            hasFile: () => false,
            paint: () => Promise.resolve(true),
            setFile: jest.fn(() => Promise.resolve()),
            watch: () => () => {}
        };
        const onSet = jest.fn();
        renderWithIntl(<CameraCard
            device={{id: 'cam-1', is: 'camera', name: 'Camera', settings: {version: '2'}}}
            eyes={eyes}
            isRunning={false}
            seen={nothing}
            state={{source, marks: [], view: {width: 1640, height: 1232, angle: 48.8}}}
            onSet={onSet}
        />);
        const choose = async file => {
            fireEvent.change(screen.getByTestId('simulation-picture-file'), {target: {files: [file]}});
            await act(() => Promise.resolve());
        };
        return {choose, eyes, onSet};
    };

    test.each([
        ['picture', 'green.webm', 'video/webm', 'video'],
        ['video', 'code.svg', 'image/svg+xml', 'picture'],
        ['video', 'clip', '', 'video'],
        ['picture', 'photo', '', 'picture']
    ])('showing "%s", the file %s of type "%s" is opened as a %s', async (source, name, type, kind) => {
        const {choose, eyes, onSet} = setup(source);
        const file = new File(['x'], name, {type});
        await choose(file);
        expect(eyes.setFile).toHaveBeenCalledWith('cam-1', kind, file);
        expect(onSet).toHaveBeenCalledWith('cam-1', {source: kind, file: name});
        expect(screen.queryByRole('alert')).toBeNull();
    });
});
