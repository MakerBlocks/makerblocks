import React from 'react';
import {act, cleanup, fireEvent, screen, within} from '@testing-library/react';
import EventEmitter from 'events';
import {getBundledBoard, resolveBoardSettings, storedValues} from '@makerblocks/boards';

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
        spotpears3box: {
            id: 'spotpear-s3-lcd-128-box',
            deviceId: 'spotpears3box',
            manifest: getBundledBoard('spotpear-s3-lcd-128-box').manifest
        },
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
    vm.computer = {};
    vm.boardSettings = chosen => {
        const board = entries[vm.device];
        if (!board) return {board: null, settings: [], notices: []};
        const requests = packs.map(entry => ({
            source: `extension:${entry.id}`,
            values: entry.pack.targets['bbc-microbit'].settings
        }));
        const declared = board.manifest.settings || [];
        const values = storedValues(declared,
            {project: vm.stored, computer: vm.computer, link: vm.runtime.boardLink, chosen}, requests);
        return {board, ...resolveBoardSettings(declared, values, requests)};
    };
    // what the board and the browser keep has tests of its own in the VM
    vm.saveBoardSettings = jest.fn(chosen => {
        vm.stored = {...vm.stored};
        Object.entries(chosen).forEach(([id, value]) => {
            if (value === null) delete vm.stored[id];
            else vm.stored[id] = {value, source: 'user'};
        });
        vm.emit('BOARD_SETTINGS_CHANGED');
        return Promise.resolve({stored: true, onBoard: false});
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

    const save = async () => {
        await act(() => {
            fireEvent.click(screen.getByTestId('board-settings-save'));
            return Promise.resolve();
        });
    };

    test('a choice waits for Save: until then the button at the foot closes, and Cancel forgets it', () => {
        const vm = fakeVm();
        openDialog(vm);
        expect(screen.getByTestId('board-settings-close').textContent).toBe('Close');
        expect(screen.queryByTestId('board-settings-save')).toBeNull();
        fireEvent.click(screen.getByLabelText(/Passkey pairing/));
        expect(screen.getByTestId('board-setting-source').textContent).toBe('Not saved yet');
        expect(screen.getByLabelText(/Passkey pairing/).checked).toBe(true);
        expect(screen.queryByTestId('board-settings-close')).toBeNull();
        // back to what it was: nothing to save
        fireEvent.click(screen.getByLabelText(/Just Works pairing/));
        expect(screen.getByTestId('board-settings-close')).toBeTruthy();
        fireEvent.click(screen.getByLabelText(/Passkey pairing/));
        fireEvent.click(screen.getByTestId('board-settings-cancel'));
        expect(screen.queryByTestId('board-settings')).toBeNull();
        expect(vm.saveBoardSettings).not.toHaveBeenCalled();
        act(() => openBoardSettings());
        expect(screen.getByLabelText(/Just Works pairing/).checked).toBe(true);
        expect(screen.getByTestId('board-settings-close')).toBeTruthy();
    });

    test('saved it is the person\'s choice; reset puts the default back', async () => {
        const vm = fakeVm();
        openDialog(vm);
        fireEvent.click(screen.getByLabelText(/Passkey pairing/));
        expect(screen.getByTestId('board-settings-save').textContent).toBe('Save');
        await save();
        expect(vm.saveBoardSettings).toHaveBeenLastCalledWith({'ble-security': 'passkey'});
        expect(screen.getByTestId('board-setting-source').textContent).toBe('Set by you');
        expect(screen.getByTestId('board-settings-close')).toBeTruthy();
        fireEvent.click(screen.getByTestId('board-setting-reset'));
        expect(screen.getByLabelText(/Just Works pairing/).checked).toBe(true);
        await save();
        expect(vm.saveBoardSettings).toHaveBeenLastCalledWith({'ble-security': null});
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
    const LINK = {
        name: 'makerblocks-1a2b',
        ssid: '',
        address: '',
        wifi: false,
        bluetooth: true,
        code: '57646548',
        codeAsked: true,
        bluetoothName: 'MakerBlocks-BOX128-1A2B',
        hotspot: ['MakerBlocks-1A2B', '57646548']
    };
    const connectionTo = connection => ({boardId: 'spotpear-s3-lcd-128-box', connection});
    const open = (boardLink, {computer = {}, connection = {transport: 'serial'}, modules} = {}) => {
        const vm = fakeVm({compatibility: boardLink && {...connectionTo(connection), modules}});
        vm.device = 'spotpears3box';
        vm.computer = computer;
        vm.runtime.boardLink = boardLink;
        vm.board = {
            scanWifi: jest.fn(() => Promise.resolve({result: 'found',
                networks: [
                    {ssid: 'Home', rssi: -50, secured: true},
                    {ssid: 'Cafe', rssi: -70, secured: false}
                ]})),
            resumeProgram: jest.fn(() => Promise.resolve())
        };
        vm.runtime.peripheralExtensions = {spotpears3box: vm.board};
        renderWithIntl(<BoardSettings vm={vm} />);
        act(() => openBoardSettings());
        return vm;
    };
    const setting = id => screen.getByTestId(`board-setting-${id}`);
    const radio = (id, value) => setting(id).querySelector(`input[value="${value}"]`);
    const choose = (id, value) => fireEvent.click(radio(id, value));
    const type = (id, value) => {
        if (!screen.queryByTestId(`board-setting-text-${id}`)) {
            fireEvent.click(screen.getByTestId('network-picker'));
            fireEvent.click(screen.getByTestId('network-type'));
        }
        fireEvent.change(screen.getByTestId(`board-setting-text-${id}`), {target: {value}});
    };
    const badge = id => within(setting(id)).getByTestId('board-setting-source').textContent;
    const said = id => screen.getByTestId(`board-link-${id}`).textContent;
    const note = () => screen.getByTestId('board-settings-note').textContent;
    const saveButton = () => screen.getByTestId('board-settings-save');
    const save = () => act(() => {
        fireEvent.click(saveButton());
        return Promise.resolve();
    });

    beforeEach(() => window.localStorage.clear());

    test('two options each, and the one the connected board has is chosen', () => {
        open(LINK);
        ['ota-wifi', 'ota-bluetooth', 'ota-code'].forEach(id => {
            expect(Array.from(setting(id).querySelectorAll('input[type="radio"]'), input => input.value))
                .toEqual(['on', 'off']);
            expect(badge(id)).toBe('On the board now');
            expect(within(setting(id)).queryByTestId('board-setting-reset')).toBeNull();
        });
        expect([radio('ota-wifi', 'off').checked, radio('ota-bluetooth', 'on').checked, radio('ota-code', 'on').checked])
            .toEqual([true, true, true]);
        expect(setting('ota-code').textContent).toMatch(/Kept on the .* itself/);
        expect(setting('matrix-size').textContent).toMatch(/at the next upload/);
    });

    test('without a board nothing is chosen and nothing can be; the network can be filled in', async () => {
        const vm = open(null);
        ['ota-wifi', 'ota-bluetooth', 'ota-code'].forEach(id => {
            expect([radio(id, 'on'), radio(id, 'off')].some(input => input.checked || !input.disabled)).toBe(false);
            expect(setting(id).textContent).toMatch(/Connect the .* to see and change this/);
        });
        expect(screen.queryByTestId('board-setting-button')).toBeNull();
        type('ota-ssid', 'Home');
        type('ota-password', 'secret');
        expect(screen.getByTestId('board-setting-text-ota-password').type).toBe('password');
        expect(setting('ota-ssid').textContent).toMatch(/never in a project/);
        expect(saveButton().textContent).toBe('Save');
        expect(note()).toBe('');
        await save();
        expect(vm.saveBoardSettings).toHaveBeenCalledWith({'ota-ssid': 'Home', 'ota-password': 'secret'});
    });

    test('a change is written to the board: what that does, how it went, and what the board has then', async () => {
        const vm = open(LINK);
        choose('ota-code', 'off');
        expect(badge('ota-code')).toBe('Not saved yet');
        expect(saveButton().textContent).toBe('Save to board');
        expect(note()).toMatch(/^Saving restarts/);
        let answer;
        vm.saveBoardSettings.mockImplementation(() => new Promise(resolve => {
            answer = resolve;
        }));
        await save();
        expect(note()).toMatch(/^Saving on the/);
        expect(saveButton().disabled).toBe(true);
        choose('ota-bluetooth', 'off'); // not now
        expect(radio('ota-bluetooth', 'on').checked).toBe(true);
        await act(() => {
            vm.runtime.boardLink = {...LINK, code: '', codeAsked: false};
            vm.emit('BOARD_LINK', vm.runtime.boardLink);
            answer({stored: true, onBoard: true});
            return Promise.resolve();
        });
        expect(note()).toMatch(/^Saved on the/);
        expect(screen.getByTestId('board-settings-close')).toBeTruthy();
        expect(radio('ota-code', 'off').checked).toBe(true);
        expect(badge('ota-code')).toBe('On the board now');
    });

    test('a board that refuses keeps the choice in the dialog and says why', async () => {
        const vm = open(LINK);
        choose('ota-code', 'off');
        vm.saveBoardSettings.mockResolvedValueOnce(
            {stored: false, onBoard: true, setting: 'ota-code', kind: 'firmware'});
        await save();
        expect(note()).toMatch(/Code for programming without the cable.*needs newer firmware/);
        expect(radio('ota-code', 'off').checked).toBe(true);
        vm.saveBoardSettings.mockRejectedValueOnce(new Error('The board is not connected'));
        await save();
        expect(note()).toBe('Not saved: The board is not connected');
        expect(saveButton().disabled).toBe(false);
    });

    test('a new code is made with a button, which is there while the board asks for one', () => {
        const vm = open(LINK);
        const button = () => screen.queryByTestId('board-setting-button');
        expect(button().textContent).toBe('Make a new code');
        fireEvent.click(button());
        expect(setting('ota-code').textContent).toMatch(/Other computers must then type it in once/);
        expect(radio('ota-code', 'on').checked).toBe(true);
        expect(said('code')).toMatch(/once it is saved/);
        expect(screen.queryByTestId('board-link-hotspot')).toBeNull();
        fireEvent.click(saveButton());
        expect(vm.saveBoardSettings).toHaveBeenCalledWith({'ota-code': 'new'});
    });

    test('the new code can be taken back; without a code there is none to make', () => {
        open(LINK);
        fireEvent.click(screen.getByTestId('board-setting-button'));
        fireEvent.click(screen.getByTestId('board-setting-button'));
        expect(screen.getByTestId('board-settings-close')).toBeTruthy();
        choose('ota-code', 'off');
        expect(screen.queryByTestId('board-setting-button')).toBeNull();
    });

    test('switching off what the board is connected by is warned about', () => {
        open({...LINK, wifi: true, ssid: 'Home'}, {connection: {transport: 'wifi', wifi: {}}});
        choose('ota-bluetooth', 'off');
        expect(note()).toMatch(/^Saving restarts/);
        choose('ota-wifi', 'off');
        expect(note()).toMatch(/connected over Wi-Fi: once this is saved the connection ends/);
    });

    test('Wi-Fi needs the name of a network; the one this browser keeps is filled in', () => {
        open(LINK);
        expect(screen.queryByTestId('board-setting-ota-ssid')).toBeNull();
        choose('ota-wifi', 'on');
        expect(note()).toBe('Fill in the name of your Wi-Fi network first.');
        expect(saveButton().disabled).toBe(true);
        type('ota-ssid', 'Home');
        expect(saveButton().disabled).toBe(false);
        choose('ota-wifi', 'off'); // what was typed goes with the switch
        expect(screen.getByTestId('board-settings-close')).toBeTruthy();
    });

    test('on the cable the network is chosen from those the board sees; closing starts the program again', async () => {
        const vm = open(LINK);
        choose('ota-wifi', 'on');
        expect(vm.board.scanWifi).not.toHaveBeenCalled();
        await act(async () => {
            fireEvent.click(screen.getByTestId('network-picker'));
            await Promise.resolve();
        });
        expect(screen.getAllByTestId('network').map(row => row.textContent)).toEqual(['Home', 'Cafe']);
        fireEvent.click(screen.getAllByTestId('network')[0]);
        expect(screen.getByTestId('network-picker').textContent).toBe('Home');
        type('ota-password', 'secret');
        expect(vm.board.resumeProgram).not.toHaveBeenCalled();
        fireEvent.click(screen.getByTestId('board-settings-cancel'));
        expect(vm.board.resumeProgram).toHaveBeenCalledTimes(1);
    });

    test('connected over Wi-Fi the network cannot be changed; over Bluetooth its name is typed', () => {
        open({...LINK, wifi: true, ssid: 'Home'}, {connection: {transport: 'wifi', wifi: {}}});
        const field = id => screen.getByTestId(`board-setting-text-${id}`);
        expect([field('ota-ssid').value, field('ota-ssid').disabled, field('ota-password').disabled])
            .toEqual(['Home', true, true]);
        expect(setting('ota-ssid').textContent).toContain('with the USB cable to change it');
        expect(screen.queryByTestId('network-picker')).toBeNull();
        cleanup();
        open({...LINK, wifi: true, ssid: 'Home'}, {connection: {transport: 'ble', bluetooth: {}}});
        expect(field('ota-ssid').disabled).toBe(false);
        expect(screen.queryByTestId('network-picker')).toBeNull();
    });

    test('a password only the board knows is said to be there', () => {
        open({...LINK, wifi: true, ssid: 'Office'}, {computer: {'ota-ssid': 'Home', 'ota-password': 'secret'}});
        expect(screen.getByTestId('network-picker').textContent).toBe('Office');
        const password = screen.getByTestId('board-setting-text-ota-password');
        expect([password.value, password.placeholder]).toEqual(['', 'As it is on the board']);
        type('ota-ssid', 'Home');
        expect(password.value).toBe('secret');
        type('ota-ssid', 'Cafe');
        expect([password.value, password.placeholder]).toEqual(['', '']);
    });

    test('a firmware without programming over the air has to be replaced first', () => {
        open({...LINK}, {modules: {makerblocks_net: false}});
        const missing = id => within(setting(id)).queryByTestId('board-setting-firmware');
        expect(missing('ota-code').textContent).toMatch(/install newer .* firmware first/);
    });

    test('an earlier firmware that cannot choose about its code is not said to have none', () => {
        const {codeAsked, ...earlier} = LINK;
        expect(codeAsked).toBe(true);
        open({...earlier, code: ''});
        expect([radio('ota-code', 'on'), radio('ota-code', 'off')].some(input => input.checked || !input.disabled))
            .toBe(false);
        expect(within(setting('ota-code')).getByTestId('board-setting-firmware')).toBeTruthy();
        expect(within(setting('ota-wifi')).queryByTestId('board-setting-firmware')).toBeNull();
        expect(radio('ota-wifi', 'off').checked).toBe(true);
    });

    describe('where to find the board', () => {
        test('its future address and Bluetooth name change with the choices', () => {
            open(LINK);
            expect(screen.queryByTestId('board-link-wifi')).toBeNull();
            expect(said('bluetooth')).toBe('MakerBlocks-BOX128-1A2B');
            expect(said('code')).toBe('57646548');
            expect(said('hotspot')).toContain('MakerBlocks-1A2B, password 57646548, and has the address 192.168.4.1');
            expect(screen.queryByTestId('board-link-later')).toBeNull();

            choose('ota-wifi', 'on');
            expect(setting('ota-ssid').textContent).toContain('Wi-Fi SSID');
            expect(setting('ota-password').textContent).toContain('Wi-Fi Password');
            type('ota-ssid', 'Home');
            expect(said('wifi')).toBe('Homemakerblocks-1a2b.local');
            expect(said('later')).toMatch(/Once it is saved/);
            choose('ota-code', 'off');
            expect(said('code')).toMatch(/anyone/);
            choose('ota-bluetooth', 'off');
            expect(screen.queryByTestId('board-link-bluetooth')).toBeNull();
            choose('ota-wifi', 'off');
            expect(screen.getByTestId('board-link-off')).toBeTruthy();
        });

        test('the board says its new code and address itself', () => {
            const vm = open(LINK);
            vm.runtime.boardLink = Object.assign({}, LINK, {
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
            const vm = open(null, {computer: {'ota-ssid': 'Home'}});
            expect(said('wifi')).toBe('Homemakerblocks-xxxx.local');
            expect(screen.queryByTestId('board-link-code')).toBeNull();
            expect(screen.getByTestId('board-link-unknown')).toBeTruthy();
            vm.device = 'bbcmicrobit';
            act(() => {
                vm.emit('DEVICE_EXTENSION_ADDED');
            });
            expect(screen.queryByTestId('board-settings-reach')).toBeNull();
        });

        test('a firmware that does not say how it is reached is not guessed at', () => {
            const vm = fakeVm({compatibility: connectionTo(null)});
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
