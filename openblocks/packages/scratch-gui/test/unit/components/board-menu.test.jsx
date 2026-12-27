import React from 'react';
import {act, fireEvent} from '@testing-library/react';
import EventEmitter from 'events';
import configureStore from 'redux-mock-store';
import {Provider} from 'react-redux';
import {loadBundledBoards} from '@makerblocks/boards';

import {renderWithIntl} from '../../helpers/intl-helpers.jsx';
import SettingsMenu from '../../../src/components/menu-bar/settings-menu.jsx';
import {MenuRefProvider} from '../../../src/contexts/menu-ref-context.jsx';
import {onOpenBoardInfo} from '../../../src/lib/board-info';
import {onOpenBoardSettings} from '../../../src/lib/board-settings';
import {onOpenChangeFirmware} from '../../../src/lib/boards/firmware-types';
import {DEFAULT_MODE} from '../../../src/lib/settings/color-mode';

const boards = Object.fromEntries(loadBundledBoards().map(({id, manifest}) => [manifest.deviceId,
    {id, deviceId: manifest.deviceId, written: manifest, manifest, variant: 'standard', baseUrl: null}]));
const deviceOf = id => Object.values(boards).find(board => board.id === id).deviceId;
const C3 = deviceOf('spotpear-c3-minitv-144');

/**
 * The Settings menu, open at Board settings.
 * @param {object} options - `deviceId`, `compatibility` (null while offline), `programMode`
 * @returns {object} the view, with `line(testId)` and `onToggleProgramMode`
 */
const open = ({deviceId = null, compatibility = null, programMode = {}} = {}) => {
    const vm = Object.assign(new EventEmitter(), {
        runtime: {
            analysisRealDeviceId: id => id,
            boards: {get: id => boards[id] || null},
            capabilities: {
                report: null,
                compatibility,
                checking: false,
                uploadBlock: () => ({blocked: false, reasons: [], opcodes: []})
            }
        }
    });
    const store = configureStore()({
        locales: {isRtl: false, locale: 'en'},
        scratchGui: {
            connectionModal: {peripheralName: compatibility ? 'a board' : null},
            device: {deviceId},
            programMode: Object.assign({isRealtimeMode: !deviceId, isSupportSwitchMode: false}, programMode),
            settings: {colorMode: DEFAULT_MODE},
            vm
        }
    });
    const onToggleProgramMode = jest.fn();
    const view = renderWithIntl(<Provider store={store}>
        <MenuRefProvider>
            <SettingsMenu
                depth={1}
                onToggleProgramMode={onToggleProgramMode}
            />
        </MenuRefProvider>
    </Provider>);
    fireEvent.click(view.getByLabelText('Settings menu'));
    fireEvent.click(view.getByTestId('board-menu'));
    const line = testId => {
        const item = view.getByTestId(testId);
        return {item, off: item.getAttribute('aria-disabled') === 'true', text: item.textContent};
    };
    return Object.assign(view, {line, onToggleProgramMode});
};

describe('Settings > Board settings', () => {
    test('without a board every line is there and says what it needs', () => {
        const {getByText, line} = open();
        expect(line('board-settings-item')).toMatchObject({off: true, text: 'General settings…Choose a board first'});
        expect(line('board-info-item')).toMatchObject({off: true, text: 'Board information…Connect a board first'});
        expect(line('firmware-item')).toMatchObject({off: true, text: 'Firmware…Choose a board first'});
        expect(line('program-mode-item')).toMatchObject({off: true, text: 'Program mode: LiveChoose a board first'});
        expect(getByText('Pack drivers')).toBeTruthy();
        expect(getByText('Bluetooth bridge')).toBeTruthy();
    });

    test('a chosen board that is not connected: its settings, and upload mode only', () => {
        const {line} = open({deviceId: C3});
        expect(line('board-settings-item')).toMatchObject({off: false, text: 'General settings…'});
        expect(line('firmware-item')).toMatchObject({off: true, text: 'Firmware…Connect a board first'});
        expect(line('program-mode-item')).toMatchObject({
            off: true, text: 'Program mode: UploadThis board only has upload mode'
        });
    });

    test('a board without settings says so; one with firmware types can choose offline', () => {
        const blink = open({deviceId: deviceOf('example-blink')});
        expect(blink.line('board-settings-item')).toMatchObject({
            off: true, text: 'General settings…This board has no settings'
        });
        blink.unmount();
        const {line} = open({deviceId: deviceOf('makergo-esp32c3-supermini')});
        expect(line('firmware-item')).toMatchObject({off: false, text: 'Firmware: Standard…'});
    });

    test.each([
        ['board-settings-item', onOpenBoardSettings],
        ['board-info-item', onOpenBoardInfo],
        ['firmware-item', onOpenChangeFirmware]
    ])('%s opens its window and closes the menu', (testId, listen) => {
        const {getByLabelText, line} = open({deviceId: C3, compatibility: {state: 'compatible'}});
        const opened = jest.fn();
        const stop = listen(opened);
        act(() => {
            fireEvent.click(line(testId).item);
        });
        stop();
        expect(opened).toHaveBeenCalledTimes(1);
        expect(getByLabelText('Settings menu').getAttribute('aria-expanded')).toBe('false');
    });

    test('a line that is off does nothing', () => {
        const {line, onToggleProgramMode} = open({deviceId: C3});
        const opened = jest.fn();
        const stop = onOpenChangeFirmware(opened);
        fireEvent.click(line('firmware-item').item);
        fireEvent.click(line('program-mode-item').item);
        stop();
        expect(opened).not.toHaveBeenCalled();
        expect(onToggleProgramMode).not.toHaveBeenCalled();
    });

    test('dots lead to an update, and only to an update', () => {
        const old = open({deviceId: C3, compatibility: {state: 'older'}});
        // Settings, Board settings and Firmware
        expect(old.getAllByTestId('firmware-update-dot')).toHaveLength(3);
        expect(old.line('firmware-item').text).toBe('Firmware…An update is available');
        old.unmount();
        const current = open({deviceId: C3, compatibility: {state: 'compatible'}});
        expect(current.queryByTestId('firmware-update-dot')).toBeNull();
    });

    test('a board with both program modes can switch', () => {
        const {line, onToggleProgramMode} = open({
            deviceId: C3, programMode: {isRealtimeMode: true, isSupportSwitchMode: true}
        });
        expect(line('program-mode-item')).toMatchObject({off: false, text: 'Program mode: Live'});
        fireEvent.click(line('program-mode-item').item);
        expect(onToggleProgramMode).toHaveBeenCalledTimes(1);
    });

    test('the arrow keys reach every line, and Escape goes back one menu', () => {
        const {getByTestId, line} = open({deviceId: C3});
        const wrapper = getByTestId('board-menu').parentElement;
        act(() => line('board-settings-item').item.focus());
        const press = key => act(() => {
            fireEvent.keyDown(document.activeElement, {key});
        });
        press('ArrowDown');
        expect(document.activeElement).toBe(line('board-info-item').item);
        press('ArrowUp');
        press('ArrowUp');
        expect(document.activeElement).toBe(line('program-mode-item').item);
        press('Escape');
        expect(document.activeElement).toBe(wrapper);
    });
});
