import React from 'react';
import {renderWithIntl} from '../../helpers/intl-helpers.jsx';
import ErrorStep from '../../../src/components/connection-modal/error-step.jsx';

const text = errorMessage => renderWithIntl(
    <ErrorStep
        isSerialport
        connectionIconURL="icon.svg"
        errorMessage={errorMessage}
    />
).container.textContent;

describe('the connection dialog says why a board was not connected', () => {
    test('a Bluetooth link that broke off: the board is probably too far away', () => {
        const shown = text('The Bluetooth connection to the board broke off.');
        expect(shown).toContain('probably too far away');
        expect(shown).not.toContain('Oops');
    });

    test('the browser\'s list closed without a choice', () => {
        expect(text('User cancelled the requestDevice() chooser.')).toContain('No board was chosen');
    });

    test('any other failure keeps the browser\'s own words', () => {
        expect(text('GATT Server is disconnected.')).toContain('GATT Server is disconnected.');
    });
});
