import React, {useState} from 'react';
import {act, fireEvent, screen, within} from '@testing-library/react';

import {renderWithIntl} from '../../helpers/intl-helpers.jsx';
import NetworkPicker from '../../../src/components/network-picker/network-picker.jsx';
import {isGone, levelOf, mergeNetworks} from '../../../src/lib/wifi-networks';

const net = (ssid, rssi, secured = true) => ({ssid, rssi, secured});
const found = (...networks) => ({result: 'found', networks});
const names = rows => rows.map(({ssid}) => ssid);

describe('the networks a board sees', () => {
    test('the signal lights one to four parts of the symbol', () => {
        expect([-35, -55, -56, -67, -70, -78, -79, -95].map(levelOf)).toEqual([4, 4, 3, 3, 2, 2, 1, 1]);
    });

    test('sorted by signal at first; after that nothing moves and new ones come last', () => {
        const first = mergeNetworks([], [net('Weak', -80), net('Strong', -40), net('Middle', -60)]);
        expect(names(first)).toEqual(['Strong', 'Middle', 'Weak']);
        const second = mergeNetworks(first, [net('New', -30), net('Weak', -35), net('Strong', -90)]);
        expect(names(second)).toEqual(['Strong', 'Middle', 'Weak', 'New']);
        expect(second[2].rssi).toBe(-35);
    });

    test('gone after three looks in a row without it, and back as soon as it is seen', () => {
        let rows = mergeNetworks([], [net('Home', -50)]);
        rows = mergeNetworks(mergeNetworks(rows, []), []);
        expect(isGone(rows[0])).toBe(false);
        rows = mergeNetworks(rows, []);
        expect(isGone(rows[0])).toBe(true);
        expect(isGone(mergeNetworks(rows, [net('Home', -50)])[0])).toBe(false);
    });
});

describe('the field for a Wi-Fi network', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const show = (answers, start = '') => {
        const scan = jest.fn(() => {
            const answer = answers.length > 1 ? answers.shift() : answers[0];
            return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
        });
        const chosen = jest.fn();
        const Field = () => {
            const [value, setValue] = useState(start);
            const choose = ssid => {
                chosen(ssid);
                setValue(ssid);
            };
            return (
                <NetworkPicker
                    label="Wi-Fi SSID"
                    scan={scan}
                    value={value}
                    onChoose={choose} // eslint-disable-line react/jsx-no-bind
                >
                    <input
                        data-testid="typed"
                        value={value}
                        onChange={event => setValue(event.target.value)} // eslint-disable-line react/jsx-no-bind
                    />
                </NetworkPicker>
            );
        };
        renderWithIntl(<Field />);
        return {scan, chosen};
    };
    const field = () => screen.getByTestId('network-picker');
    const settle = change => act(async () => {
        change();
        await Promise.resolve();
    });
    const open = () => settle(() => fireEvent.click(field()));
    const wait = ms => act(async () => {
        await jest.advanceTimersByTimeAsync(ms);
    });
    const rows = () => screen.queryAllByTestId('network');
    const symbol = row => within(row).getByTestId('wifi-symbol').dataset;

    test('closed it shows the name and the board is left alone', async () => {
        const {scan} = show([found()], 'Home');
        await wait(20000);
        expect(field().textContent).toBe('Home');
        expect(screen.queryByTestId('network-list')).toBeNull();
        expect(scan).not.toHaveBeenCalled();
    });

    test('opened it looks, with a spinner; then the chosen one is first, with signals and padlocks', async () => {
        let answer;
        const scan = jest.fn(() => new Promise(resolve => {
            answer = resolve;
        }));
        renderWithIntl(
            <NetworkPicker
                label="Wi-Fi SSID"
                scan={scan}
                value="Home"
                onChoose={jest.fn()}
            >
                <input />
            </NetworkPicker>
        );
        await open();
        expect(screen.getByTestId('network-status').dataset.state).toBe('looking');
        expect(rows().map(row => row.textContent)).toEqual(['Home']);
        expect(screen.queryByTestId('wifi-symbol')).toBeNull(); // nothing is known of it yet
        await settle(() => answer(found(net('Cafe', -40, false), net('Home', -70))));
        expect(screen.queryByTestId('network-status')).toBeNull();
        expect(rows().map(row => row.textContent)).toEqual(['Home', 'Cafe']);
        expect(rows()[0].getAttribute('aria-selected')).toBe('true');
        expect(symbol(rows()[0])).toMatchObject({level: '2', secured: 'true', gone: 'false'});
        expect(symbol(rows()[1])).toMatchObject({level: '4', secured: 'false'});
        expect(rows()[0].getAttribute('aria-label')).toBe('Home, signal 2 of 4, needs a password');
    });

    test('it looks again every 5 seconds while it is open, and not after', async () => {
        const {scan} = show([found(net('Home', -50)), found(net('Home', -50), net('Late', -30))]);
        await open();
        expect(names(rows().map(row => ({ssid: row.textContent})))).toEqual(['Home']);
        await wait(4900);
        expect(scan).toHaveBeenCalledTimes(1);
        await wait(200);
        expect(scan).toHaveBeenCalledTimes(2);
        expect(rows().map(row => row.textContent)).toEqual(['Home', 'Late']);
        await settle(() => fireEvent.mouseDown(document.body));
        expect(screen.queryByTestId('network-list')).toBeNull();
        await wait(30000);
        expect(scan).toHaveBeenCalledTimes(2);
    });

    test('a chosen network the board does not see is crossed out; its real name can be picked', async () => {
        const {chosen} = show([found(net('DuckPond', -35))], 'duckpond');
        await open();
        expect(rows().map(row => row.textContent)).toEqual(['duckpondNot found', 'DuckPond']);
        expect(symbol(rows()[0])).toMatchObject({gone: 'true', level: '0'});
        fireEvent.click(rows()[1]);
        expect(chosen).toHaveBeenCalledWith('DuckPond');
        expect(field().textContent).toBe('DuckPond');
        expect(screen.queryByTestId('network-list')).toBeNull();
    });

    test('the last row is for a hidden network; the arrow leads back to the list', async () => {
        show([found(net('Home', -50))]);
        await open();
        expect(screen.getByTestId('network-type').textContent).toBe('Type the name…');
        fireEvent.click(screen.getByTestId('network-type'));
        const typed = screen.getByTestId('typed');
        expect(document.activeElement).toBe(typed);
        fireEvent.change(typed, {target: {value: 'Secret Lair'}});
        await open();
        expect(rows().map(row => row.textContent)).toEqual(['Secret LairNot found', 'Home']);
        fireEvent.click(rows()[1]);
        expect(screen.queryByTestId('typed')).toBeNull();
        expect(field().textContent).toBe('Home');
    });

    test('the keyboard: arrows, Enter, and Escape closes the list only', async () => {
        const {chosen} = show([found(net('One', -40), net('Two', -50))]);
        const outer = jest.fn();
        document.body.addEventListener('keydown', outer);
        await settle(() => fireEvent.keyDown(field(), {key: 'ArrowDown'}));
        outer.mockClear();
        fireEvent.keyDown(field(), {key: 'Escape'});
        expect(screen.queryByTestId('network-list')).toBeNull();
        expect(outer).not.toHaveBeenCalled(); // the dialog around it would close
        await open();
        fireEvent.keyDown(field(), {key: 'ArrowDown'});
        fireEvent.keyDown(field(), {key: 'ArrowDown'});
        fireEvent.keyDown(field(), {key: 'Enter'});
        expect(chosen).toHaveBeenCalledWith('Two');
        document.body.removeEventListener('keydown', outer);
    });

    test('why there is no list: the radio is taken, looking failed, or nothing is there', async () => {
        show([{result: 'busy', detail: 'x'}, new Error('no answer'), found()]);
        const status = () => screen.getByTestId('network-status');
        await open();
        expect(status().textContent).toContain('uses Bluetooth');
        await wait(5100);
        expect(status().textContent).toContain('no answer');
        await wait(5100);
        expect(status().textContent).toBe('The board sees no networks yet.');
        expect(screen.getByTestId('network-type')).toBeTruthy();
    });
});
