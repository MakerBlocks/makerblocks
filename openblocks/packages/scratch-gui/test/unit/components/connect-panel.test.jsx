/**
 * OpenBlock / MakerBlocks: the connection panel, its title and *Reflash board* (docs/design-connect-flow.md decisions
 * 40-46).
 */
import React from 'react';
import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {IntlProvider, createIntl} from 'react-intl';
import ConnectPanel from '../../../src/components/connection-modal/connect-panel.jsx';
import {ChooseHardwareStep, ConfirmHardwareStep} from '../../../src/components/connection-modal/reflash-steps.jsx';
import connectionTitle from '../../../src/lib/connection-title';

const WAYS = ['bluetooth', 'wifi', 'cable'].map(kind => ({kind, missing: null}));

const panel = props => {
    const calls = {};
    ['onCancel', 'onChooseOffline', 'onConnect', 'onDisconnect', 'onReflash'].forEach(name => {
        calls[name] = jest.fn();
    });
    render(
        <IntlProvider locale="en">
            <ConnectPanel
                ways={WAYS}
                {...calls}
                {...props}
            />
        </IntlProvider>
    );
    return calls;
};
const card = kind => screen.getByTestId(`connect-transport-${kind}`);

beforeEach(() => window.localStorage.clear());

describe('ConnectPanel', () => {
    test('four cards; USB and Bluetooth connect at once', () => {
        const calls = panel();
        fireEvent.click(card('cable'));
        expect(calls.onConnect).toHaveBeenLastCalledWith('cable');
        fireEvent.click(card('bluetooth'));
        expect(calls.onConnect).toHaveBeenLastCalledWith('bluetooth');
        fireEvent.click(screen.getByTestId('choose-offline-board'));
        expect(calls.onChooseOffline).toHaveBeenCalled();
    });

    test('Wi-Fi first asks which board', () => {
        const calls = panel();
        expect(screen.queryByTestId('connect-transport-go')).toBeNull();
        fireEvent.click(card('wifi'));
        expect(calls.onConnect).not.toHaveBeenCalled();
        expect(screen.getByTestId('connect-transport-go')).toBeTruthy();
    });

    test('the recovery mode names the button to hold: BOOT, or what the board has instead', () => {
        panel();
        fireEvent.click(card('wifi'));
        fireEvent.click(screen.getByText('Emergency recovery mode'));
        expect(screen.getByTestId('recovery-mode-text').textContent).toContain('hold BOOT for 3 seconds');
        cleanup();
        panel({updateButton: 'the crown'});
        fireEvent.click(card('wifi'));
        fireEvent.click(screen.getByText('Emergency recovery mode'));
        expect(screen.getByTestId('recovery-mode-text').textContent).toContain('hold the crown for 3 seconds');
    });

    test('a way that cannot be used is grey and says why', () => {
        const calls = panel({ways: [
            {kind: 'bluetooth', missing: 'board'}, {kind: 'wifi', missing: 'browser'}, {kind: 'cable', missing: null}
        ]});
        expect(card('bluetooth').disabled).toBe(true);
        expect(card('bluetooth').textContent).toContain('This board takes no programs over Bluetooth.');
        expect(card('wifi').textContent).toContain('This browser cannot reach boards on Wi-Fi.');
        fireEvent.click(card('bluetooth'));
        expect(calls.onConnect).not.toHaveBeenCalled();
    });

    test('offline: Disconnect is grey and the last way is marked', () => {
        const calls = panel({last: 'bluetooth'});
        expect(screen.getByTestId('connect-disconnect').disabled).toBe(true);
        expect(card('bluetooth').getAttribute('data-chip')).toBe('last');
        fireEvent.click(screen.getByTestId('connect-cancel'));
        expect(calls.onCancel).toHaveBeenCalled();
    });

    test('connected: the card in use is marked, another one connects that way, Disconnect works', () => {
        const calls = panel({last: 'cable', connectedBy: 'cable'});
        expect(card('cable').getAttribute('data-chip')).toBe('connected');
        fireEvent.click(card('cable'));
        expect(calls.onConnect).not.toHaveBeenCalled();
        fireEvent.click(card('bluetooth'));
        expect(calls.onConnect).toHaveBeenCalledWith('bluetooth');
        fireEvent.click(screen.getByTestId('connect-disconnect'));
        expect(calls.onDisconnect).toHaveBeenCalled();
    });

    const failureText = failure => {
        panel({failure: Object.assign({kind: 'cable', message: null, canReflash: false}, failure)});
        return screen.getByTestId('connect-failure').textContent;
    };
    test('a Bluetooth link that broke off: the board is probably too far away', () => {
        expect(failureText({kind: 'bluetooth', cause: 'brokeOff'})).toContain('probably too far away');
        expect(card('bluetooth').getAttribute('data-chip')).toBe('failed');
    });
    test('any other failure keeps the browser\'s own words', () => {
        expect(failureText({cause: 'other', message: 'The device has been lost.'}))
            .toContain('The device has been lost.');
        expect(screen.queryByTestId('connect-reflash')).toBeNull();
    });
    test('a board that could not be told can be reflashed', () => {
        const calls = panel({failure: {kind: 'cable', cause: 'noFirmware', message: null, canReflash: true}});
        fireEvent.click(screen.getByTestId('connect-reflash'));
        expect(calls.onReflash).toHaveBeenCalled();
    });

    test('a board that asks for its code has not failed', () => {
        const calls = panel({bluetoothProblem: {reason: 'missing', name: 'MakerBlocks-BOX-3F2A'}});
        expect(card('bluetooth').getAttribute('data-chip')).toBeNull();
        fireEvent.change(screen.getByRole('textbox'), {target: {value: ' 7K3M9P '}});
        fireEvent.click(screen.getByTestId('connect-transport-go'));
        expect(calls.onConnect).toHaveBeenCalledWith('bluetooth', null, '7K3M9P');
    });
});

describe('Reflash board', () => {
    const BOX = {deviceId: 'spotpears3box', iconURL: 'box.png', name: 'SpotPear 1.28 BOX'};
    const inEnglish = step => render(<IntlProvider locale="en">{step}</IntlProvider>);
    test('the board is chosen by its picture', () => {
        const onChoose = jest.fn();
        inEnglish(<ChooseHardwareStep
            boards={[BOX]}
            onBack={jest.fn()}
            onChoose={onChoose}
        />);
        fireEvent.click(screen.getByTestId('hardware-spotpears3box'));
        expect(onChoose).toHaveBeenCalledWith(BOX);
    });
    test('and confirmed, with what is lost', () => {
        const onConfirm = jest.fn();
        const onBack = jest.fn();
        const {container} = inEnglish(<ConfirmHardwareStep
            board={BOX}
            onBack={onBack}
            onConfirm={onConfirm}
        />);
        expect(container.textContent).toContain('SpotPear 1.28 BOX');
        expect(container.textContent).toContain('can damage it');
        expect(container.textContent).toContain('replaces the program');
        expect(screen.queryByTestId('hardware-untested')).toBeNull();
        fireEvent.click(screen.getByTestId('hardware-back'));
        expect(onBack).toHaveBeenCalled();
        expect(onConfirm).not.toHaveBeenCalled();
        fireEvent.click(screen.getByTestId('hardware-confirm'));
        expect(onConfirm).toHaveBeenCalled();
    });
    test('with a warning when nobody has tried the board', () => {
        inEnglish(<ConfirmHardwareStep
            board={{...BOX, wip: true}}
            onBack={jest.fn()}
            onConfirm={jest.fn()}
        />);
        expect(screen.getByTestId('hardware-untested').textContent).toContain('at your own risk');
    });
});

describe('connectionTitle', () => {
    const intl = createIntl({locale: 'en'});
    test('which board and how it stands', () => {
        expect(connectionTitle(intl, null)).toBe('No Selected Board');
        expect(connectionTitle(intl, null, 'connecting', 'cable')).toBe('No Selected Board');
        expect(connectionTitle(intl, 'BOX')).toBe('BOX: Offline');
        expect(connectionTitle(intl, 'BOX', 'connecting', 'wifi')).toBe('BOX: Connecting by Wi-Fi…');
        expect(connectionTitle(intl, 'BOX', 'connected', 'cable')).toBe('BOX: Connected by USB');
        expect(connectionTitle(intl, 'BOX', 'failed', 'bluetooth')).toBe('BOX: Bluetooth failed');
        expect(connectionTitle(intl, 'BOX', 'installing', 'cable')).toBe('BOX: Installing…');
    });
});
