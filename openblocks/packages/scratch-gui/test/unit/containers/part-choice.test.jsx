import React from 'react';
import {fireEvent, render, waitFor} from '@testing-library/react';
import {IntlProvider} from 'react-intl';
import {Provider} from 'react-redux';
import {combineReducers, createStore} from 'redux';
import {getBundledBoard} from '@makerblocks/boards';

import PartChoice from '../../../src/containers/part-choice.jsx';
import wiringReducer from '../../../src/reducers/wiring';

jest.mock('../../../src/lib/wiring/listing', () => ({
    loadListing: () => Promise.resolve(require('../../../../makerblocks-boards/parts/listing.json'))
}));
jest.mock('../../../src/lib/boards/variants', () => Object.assign(
    {}, jest.requireActual('../../../src/lib/boards/variants'), {useBoardVariant: () => ({})}));
// the simulator is not loaded for the list of the parts it has
jest.mock('@makerblocks/simulator', () => ({MODULES: {'hc-sr04': {}, 'plain-block': {}}}));

const {manifest} = getBundledBoard('esp32-s3-devkitc-1');
const PACK = 'makecode-pxt-far';

const open = (name = 'Ultrasonic distance') => {
    const vm = Object.assign(Object.create(require('@scratch/scratch-vm').prototype), {
        runtime: {
            boards: new Map([[manifest.deviceId, {manifest}]]),
            analysisRealDeviceId: id => id,
            packs: new Map([[PACK, {
                id: PACK, pack: {id: PACK, name}, blocks: {categories: []}, driver: '', source: 'makecode'
            }]])
        },
        setWiring: jest.fn()
    });
    const store = createStore(combineReducers({
        scratchGui: combineReducers({
            device: () => ({deviceId: manifest.deviceId}), wiring: wiringReducer
        })
    }));
    const onClose = jest.fn();
    const window = () => render(
        <Provider store={store}>
            <IntlProvider locale="en">
                <PartChoice
                    pack={PACK}
                    vm={vm}
                    onClose={onClose}
                />
            </IntlProvider>
        </Provider>
    );
    return {onClose, store, vm, window};
};
const partsOf = store => store.getState().scratchGui.wiring.diagram.parts;

test('the closest part is marked, the plain block comes last, and the choice goes on the diagram', async () => {
    const {onClose, store, vm, window} = open();
    const first = window();
    await waitFor(() => first.getByTestId('part-choice'));
    const options = first.getAllByRole('radio');
    expect(options.map(({value}) => value)).toEqual(['hc-sr04', 'plain-block']);
    expect(options[0].checked).toBe(true);
    expect(first.getByTestId('part-choice-hc-sr04').textContent).toMatch(/same kind of part/);
    fireEvent.click(first.getByTestId('part-choice-add'));
    expect(partsOf(store).map(({part, extension}) => [part, extension])).toEqual([
        [manifest.id, void 0], ['hc-sr04', PACK]
    ]);
    expect(vm.setWiring).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith(partsOf(store)[1].name);
    first.unmount();

    // later: the choice is shown and can be changed
    const again = window();
    await waitFor(() => again.getByTestId('part-choice'));
    expect(again.getByTestId('part-choice-hc-sr04').textContent).toMatch(/on the Wiring tab now/);
    expect(again.getByTestId('part-choice-add').disabled).toBe(true);
    fireEvent.click(again.getAllByRole('radio')[1]);
    fireEvent.click(again.getByTestId('part-choice-add'));
    expect(partsOf(store).map(({part}) => part)).toEqual([manifest.id, 'plain-block']);
});

test('an extension nothing comes close to gets the plain block; "Not now" changes nothing', async () => {
    const {onClose, store, window} = open('Zorblax');
    const before = partsOf(store);
    const {getAllByRole, getByTestId} = window();
    await waitFor(() => getByTestId('part-choice'));
    expect(getAllByRole('radio').map(({value, checked}) => [value, checked])).toEqual([['plain-block', true]]);
    fireEvent.click(getByTestId('part-choice-later'));
    expect(onClose).toHaveBeenCalledWith(null);
    expect(partsOf(store)).toBe(before);
});
