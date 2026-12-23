import React from 'react';
import {act, fireEvent, screen} from '@testing-library/react';
import EventEmitter from 'events';
import {getBundledBoard, resolveBoardSettings} from '@makerblocks/boards';

import {renderWithIntl} from '../../helpers/intl-helpers.jsx';
import BoardSettings, {BoardSettingsMenuItem} from '../../../src/components/board-settings/board-settings.jsx';
import {boardSettingsView, hasBoardSettings, keepComputerSettings, openBoardSettings} from '../../../src/lib/board-settings';
import {translateText} from '../../../src/lib/makerblocks-l10n';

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

const pack = (id, name, settings) => ({
    id,
    placeholder: false,
    pack: {id, name, targets: {'bbc-microbit': {settings}}}
});

/**
 * A VM with what the dialog uses of it: the bundled micro:bit and C3 boards, the packs, the connected board's
 * compatibility, and the board settings worked out by @makerblocks/boards as the VM does.
 * @param {object} options - `packs` (pack registry entries), `compatibility`, `stored` (the project's values)
 * @returns {object} the VM
 */
const fakeVm = ({packs = [], compatibility = null, stored = {}} = {}) => {
    const vm = new EventEmitter();
    const microbit = getBundledBoard('bbc-microbit');
    const entries = {
        bbcmicrobit: {id: 'bbc-microbit', manifest: microbit.manifest},
        makerblocks: {id: 'spotpear-c3-minitv-144', manifest: getBundledBoard('spotpear-c3-minitv-144').manifest},
        spotpears3box: {id: 'spotpear-s3-lcd-128-box', manifest: getBundledBoard('spotpear-s3-lcd-128-box').manifest},
        exampleblink: {id: 'example-blink', manifest: getBundledBoard('example-blink').manifest}
    };
    vm.stored = stored;
    vm.runtime = {
        analysisRealDeviceId: id => id,
        boards: {get: id => entries[id] || null},
        packs: {get: id => packs.find(entry => entry.id === id) || null},
        capabilities: {compatibility}
    };
    vm.device = 'bbcmicrobit';
    vm.boardSettings = () => {
        const board = entries[vm.device];
        if (!board) return {board: null, settings: [], notices: []};
        const requests = packs.map(entry => ({
            source: `extension:${entry.id}`,
            values: entry.pack.targets['bbc-microbit'].settings
        }));
        return {board, ...resolveBoardSettings(board.manifest.settings || [], vm.stored, requests)};
    };
    vm.setBoardSetting = jest.fn((id, value) => {
        vm.stored = {...vm.stored, [id]: {value, source: 'user'}};
        vm.emit('BOARD_SETTINGS_CHANGED');
    });
    vm.resetBoardSetting = jest.fn(id => {
        const next = {...vm.stored};
        delete next[id];
        vm.stored = next;
        vm.emit('BOARD_SETTINGS_CHANGED');
    });
    return vm;
};

describe('board settings: what the dialog shows', () => {
    test('the Settings menu offers the dialog only for a board that declares settings', () => {
        const vm = fakeVm();
        expect(hasBoardSettings(vm, 'bbcmicrobit')).toBe(true);
        expect(hasBoardSettings(vm, 'makerblocks')).toBe(true);
        expect(hasBoardSettings(vm, 'exampleblink')).toBe(false);
        expect(hasBoardSettings(vm, null)).toBe(false);
        expect(hasBoardSettings(null, 'bbcmicrobit')).toBe(false);
    });

    test('a new project: Just Works by default, with the CODAL and MakeCode names behind it', () => {
        const view = boardSettingsView(fakeVm());
        expect(view.boardName).toMatch(/micro:bit/);
        expect(view.connected).toBe(false);
        const [setting] = view.settings;
        expect(setting).toMatchObject({
            id: 'ble-security',
            label: 'Bluetooth security',
            value: 'just-works',
            isDefault: true,
            source: {kind: 'default', name: null},
            module: 'makerblocks_ble',
            firmwareMissing: false,
            notices: []
        });
        expect(setting.options.map(option => [option.value, option.isDefault]))
            .toEqual([['open', false], ['just-works', true], ['passkey', false]]);
        expect(setting.raw).toContainEqual({system: 'CODAL', name: 'MICROBIT_BLE_SECURITY_MODE', value: 2});
        expect(setting.raw.filter(raw => raw.system === 'MakeCode')).toHaveLength(3);
    });

    test('an extension\'s value names the extension; two that disagree are both named', () => {
        const one = boardSettingsView(fakeVm({packs: [pack('radio-pack', 'Radio Pack', {'ble-security': 'open'})]}));
        expect(one.settings[0]).toMatchObject({value: 'open', source: {kind: 'extension', name: 'Radio Pack'}});

        const two = boardSettingsView(fakeVm({packs: [
            pack('radio-pack', 'Radio Pack', {'ble-security': 'open'}),
            pack('secure-pack', 'Secure Pack', {'ble-security': 'passkey'})
        ]}));
        expect(two.settings[0]).toMatchObject({value: 'passkey', source: {kind: 'extension', name: 'Secure Pack'}});
        expect(two.settings[0].notices).toEqual([
            {kind: 'conflict', names: ['Radio Pack', 'Secure Pack'], value: 'passkey', values: ['open', 'passkey']}
        ]);
    });

    test('a connected micro:bit without the makerblocks_ble module needs newer firmware; one with it does not', () => {
        const without = boardSettingsView(fakeVm({
            compatibility: {boardId: 'bbc-microbit', modules: {makerblocks_ble: false}}
        }));
        expect(without.connected).toBe(true);
        expect(without.settings[0].firmwareMissing).toBe(true);
        const withIt = boardSettingsView(fakeVm({
            compatibility: {boardId: 'bbc-microbit', modules: {makerblocks_ble: true}}
        }));
        expect(withIt.settings[0].firmwareMissing).toBe(false);
        const other = boardSettingsView(fakeVm({
            compatibility: {boardId: 'spotpear-c3-minitv-144', modules: {makerblocks_ble: false}}
        }));
        expect(other.connected).toBe(false);
        expect(other.settings[0].firmwareMissing).toBe(false);
    });
});

describe('the Board settings dialog', () => {
    const openDialog = (vm, locale) => {
        renderWithIntl(<BoardSettings vm={vm} />, {locale});
        expect(screen.queryByTestId('board-settings')).toBeNull();
        act(() => openBoardSettings());
        return screen.getByTestId('board-settings');
    };

    test('the menu item opens it; it shows the setting, its source, and reset is off at the default', () => {
        const vm = fakeVm();
        renderWithIntl(<BoardSettings vm={vm} />);
        const closeMenu = jest.fn();
        renderWithIntl(<ul><BoardSettingsMenuItem onClose={closeMenu} /></ul>);
        act(() => {
            fireEvent.click(screen.getByTestId('board-settings-item'));
        });
        expect(closeMenu).toHaveBeenCalledWith();
        expect(screen.getByText('Board settings')).toBeTruthy();
        expect(screen.getByText('Bluetooth security')).toBeTruthy();
        expect(screen.getByTestId('board-setting-source').textContent).toBe('Default');
        expect(screen.getByLabelText(/Just Works pairing/).checked).toBe(true);
        expect(screen.getByTestId('board-setting-reset').disabled).toBe(true);
        expect(screen.queryByTestId('board-setting-firmware')).toBeNull();
        expect(screen.getByText(/each time you upload/)).toBeTruthy();
    });

    test('a micro:bit selected after the editor started: the dialog has its settings', () => {
        const vm = fakeVm();
        vm.device = null;
        renderWithIntl(<BoardSettings vm={vm} />);
        vm.device = 'bbcmicrobit';
        act(() => openBoardSettings());
        expect(screen.getByText('Bluetooth security')).toBeTruthy();
    });

    test('the device\'s blocks being loaded brings the settings up to date while the dialog is open', () => {
        const vm = fakeVm();
        openDialog(vm);
        vm.device = 'exampleblink';
        act(() => {
            vm.emit('DEVICE_EXTENSION_REMOVED');
        });
        expect(screen.queryByTestId('board-settings')).toBeNull();
        vm.device = 'makerblocks';
        act(() => {
            vm.emit('DEVICE_EXTENSION_ADDED');
        });
        expect(screen.getByTestId('board-setting-matrix-size')).toBeTruthy();
        expect(screen.getByTestId('board-setting-matrix-color')).toBeTruthy();
        expect(screen.getByTestId('board-setting-primary-display')).toBeTruthy();
        expect(screen.queryByTestId('board-setting-ble-security')).toBeNull();
        vm.device = 'bbcmicrobit';
        act(() => {
            vm.emit('DEVICE_EXTENSION_ADDED');
        });
        expect(screen.getByTestId('board-settings')).toBeTruthy();
    });

    test('choosing an option is the person\'s choice; reset puts the default back', () => {
        const vm = fakeVm();
        openDialog(vm);
        act(() => {
            fireEvent.click(screen.getByLabelText(/Passkey pairing/));
        });
        expect(vm.setBoardSetting).toHaveBeenCalledWith('ble-security', 'passkey');
        expect(screen.getByTestId('board-setting-source').textContent).toBe('Set by you');
        expect(screen.getByLabelText(/Passkey pairing/).checked).toBe(true);
        act(() => {
            fireEvent.click(screen.getByTestId('board-setting-reset'));
        });
        expect(vm.resetBoardSetting).toHaveBeenCalledWith('ble-security');
        expect(screen.getByTestId('board-setting-source').textContent).toBe('Default');
    });

    test('an extension\'s value says which extension; Advanced shows the raw names of the option in force', () => {
        openDialog(fakeVm({packs: [pack('secure-pack', 'Secure Pack', {'ble-security': 'passkey'})]}));
        expect(screen.getByTestId('board-setting-source').textContent).toBe('Set by extension Secure Pack');
        expect(screen.getByTestId('board-setting-reset').disabled).toBe(false);
        expect(screen.queryByTestId('board-setting-raw')).toBeNull();
        act(() => {
            fireEvent.click(screen.getByTestId('board-settings-advanced'));
        });
        const raw = screen.getByTestId('board-setting-raw').textContent;
        expect(raw).toContain('MICROBIT_BLE_SECURITY_MODE');
        expect(raw).toContain('microbit-dal.bluetooth.security_level');
        expect(raw).toContain('SECURITY_MODE_ENCRYPTION_WITH_MITM');
    });

    test('a connected micro:bit whose firmware lacks the module gets the "needs newer firmware" note', () => {
        openDialog(fakeVm({compatibility: {boardId: 'bbc-microbit', modules: {makerblocks_ble: false}}}));
        expect(screen.getByTestId('board-setting-firmware').textContent).toMatch(/needs newer .* firmware/);
        expect(screen.getByText(/at the next upload/)).toBeTruthy();
    });

    test('the board\'s texts follow the app language', () => {
        openDialog(fakeVm(), 'de');
        expect(screen.getByText('Bluetooth-Sicherheit')).toBeTruthy();
        expect(screen.getByLabelText(/Kopplung mit Passkey/)).toBeTruthy();
    });
});

describe('the upload\'s warning about a setting', () => {
    test('is translated, with the setting\'s label in the same language', () => {
        const warning = 'Bluetooth security was not set on the board: it needs a newer firmware, ' +
            'with the makerblocks_ble module.';
        expect(translateText(warning, 'de')).toBe('Bluetooth-Sicherheit wurde nicht auf dem Board gesetzt: ' +
            'Dafür ist eine neuere Firmware mit dem Modul makerblocks_ble nötig.');
        expect(translateText(warning, 'ja')).toContain('Bluetooth のセキュリティ');
    });
});

describe('programming without the cable', () => {
    beforeEach(() => window.localStorage.clear());

    test('the network\'s fields come with the switch; the password is not readable, and nothing goes to the project', () => {
        const vm = fakeVm();
        vm.device = 'spotpears3box';
        renderWithIntl(<BoardSettings vm={vm} />);
        act(() => openBoardSettings());
        expect(screen.queryByTestId('board-setting-ota-ssid')).toBeNull();
        fireEvent.click(screen.getByTestId('board-setting-ota-wifi').querySelector('input[value="on"]'));
        fireEvent.change(screen.getByTestId('board-setting-text-ota-ssid'), {target: {value: 'Home'}});
        const password = screen.getByTestId('board-setting-text-ota-password');
        expect(password.type).toBe('password');
        fireEvent.change(password, {target: {value: 'secret'}});
        expect(vm.setBoardSetting).toHaveBeenLastCalledWith('ota-password', 'secret');
        expect(screen.getByTestId('board-setting-ota-wifi').textContent).toMatch(/never in a project/);
        expect(screen.getByTestId('board-setting-matrix-size').textContent).toMatch(/Saved with the project/);
    });

    describe('where to find the board', () => {
        const link = {
            name: 'makerblocks-1a2b',
            ssid: '',
            address: '',
            wifi: false,
            bluetooth: true,
            code: '57646548',
            bluetoothName: 'MakerBlocks-BOX128-1A2B',
            hotspot: ['MakerBlocks-1A2B', '57646548']
        };
        const open = (device, boardLink) => {
            const vm = fakeVm({compatibility: boardLink && {boardId: 'spotpear-s3-lcd-128-box'}});
            vm.device = device;
            vm.runtime.boardLink = boardLink;
            renderWithIntl(<BoardSettings vm={vm} />);
            act(() => openBoardSettings());
            return vm;
        };
        const choose = (id, value) => fireEvent.click(
            screen.getByTestId(`board-setting-${id}`).querySelector(`input[value="${value}"]`));
        const said = id => screen.getByTestId(`board-link-${id}`).textContent;

        test('its future address and Bluetooth name are shown before the upload, as they change with the choices', () => {
            open('spotpears3box', link);
            expect(screen.queryByTestId('board-link-wifi')).toBeNull();
            expect(said('bluetooth')).toBe('MakerBlocks-BOX128-1A2B');
            expect(said('code')).toBe('57646548');
            expect(said('hotspot')).toContain('MakerBlocks-1A2B, password 57646548, and has the address 192.168.4.1');
            expect(screen.queryByTestId('board-link-later')).toBeNull();

            choose('ota-wifi', 'on');
            expect(screen.getByTestId('board-setting-ota-ssid').textContent).toContain('Wi-Fi SSID');
            expect(screen.getByTestId('board-setting-ota-password').textContent).toContain('Wi-Fi Password');
            fireEvent.change(screen.getByTestId('board-setting-text-ota-ssid'), {target: {value: 'Home'}});
            expect(said('wifi')).toBe('Homemakerblocks-1a2b.local');
            expect(said('later')).toMatch(/next upload/);

            choose('ota-code', 'on'); // the eight digits of an earlier firmware give way to a short code
            expect(said('code')).toMatch(/makes it up/);
            expect(screen.queryByTestId('board-link-hotspot')).toBeNull();
            choose('ota-code', 'off');
            expect(said('code')).toMatch(/anyone/);

            choose('ota-bluetooth', 'off');
            expect(screen.queryByTestId('board-link-bluetooth')).toBeNull();
            choose('ota-wifi', 'off');
            expect(screen.getByTestId('board-link-off')).toBeTruthy();
        });

        test('after the upload the board says its own code and address', () => {
            const vm = open('spotpears3box', link);
            choose('ota-code', 'on');
            vm.runtime.boardLink = Object.assign({}, link, {
                wifi: true,
                ssid: 'Home',
                address: '192.168.1.57',
                code: 'K7MR4X',
                hotspot: ['MakerBlocks-1A2B', 'MAKEK7MR4X']
            });
            act(() => {
                vm.emit('BOARD_LINK', vm.runtime.boardLink);
            });
            expect(said('wifi')).toBe('Homemakerblocks-1a2b.local192.168.1.57');
            expect(said('code')).toBe('K7MR4X');
            expect(said('hotspot')).toContain('MAKEK7MR4X');
            expect(screen.queryByTestId('board-link-later')).toBeNull();
        });

        test('without a board the pattern of the name; nothing for a board or a firmware with the cable only', () => {
            const vm = open('spotpears3box', null);
            choose('ota-wifi', 'on');
            expect(said('wifi')).toBe('makerblocks-xxxx.local');
            expect(screen.queryByTestId('board-link-code')).toBeNull();
            expect(screen.getByTestId('board-link-unknown')).toBeTruthy();
            vm.device = 'bbcmicrobit';
            act(() => {
                vm.emit('DEVICE_EXTENSION_ADDED');
            });
            expect(screen.queryByTestId('board-settings-reach')).toBeNull();
        });

        test('a firmware that does not say how it is reached is not guessed at', () => {
            const vm = fakeVm({compatibility: {boardId: 'spotpear-s3-lcd-128-box'}});
            vm.device = 'spotpears3box';
            expect(boardSettingsView(vm).reach).toBeNull();
        });
    });

    test('this browser keeps them for the next time', () => {
        const vm = Object.assign(new EventEmitter(), {setComputerSettings: jest.fn()});
        window.localStorage.setItem('makerblocks.computerSettings', '{"ota-ssid": "Home", "junk": 3}');
        const stop = keepComputerSettings(vm);
        expect(vm.setComputerSettings).toHaveBeenCalledWith({'ota-ssid': 'Home'});
        vm.emit('COMPUTER_SETTINGS_CHANGED', {'ota-ssid': 'Office'});
        stop();
        vm.emit('COMPUTER_SETTINGS_CHANGED', {'ota-ssid': 'too late'});
        expect(JSON.parse(window.localStorage.getItem('makerblocks.computerSettings'))).toEqual({'ota-ssid': 'Office'});
    });
});
