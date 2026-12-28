import {getBundledBoard} from '@makerblocks/boards';

import {enableBlocks, enabledBuses} from '../../../../src/lib/wiring/part-sync-controller';

const s3 = getBundledBoard('esp32-s3-devkitc-1');
const board = {deviceId: s3.manifest.deviceId, manifest: s3.manifest, blocks: s3.blocks};
const I2C = `${board.deviceId}_engines_enableI2c`;
const SPI = `${board.deviceId}_engines_enableSpi`;

const workspaceOf = blocks => ({
    getBlocksByType: type => blocks.filter(b => b.type === type)
        .map(b => ({getFieldValue: name => (name in b.fields ? b.fields[name] : null)}))
});

describe('the enable blocks of a board', () => {
    test('the blocks of its catalogue that enable an I2C or SPI bus, with the arguments of the wires', () => {
        expect(enableBlocks(board).map(({type, protocol, number, wires}) => ({type, protocol, number, wires}))).toEqual([
            {type: I2C, protocol: 'i2c', number: 'N', wires: {sda: 'SDA', scl: 'SCL'}},
            {type: SPI, protocol: 'spi', number: 'N', wires: {sck: 'CLK', mosi: 'MOSI'}}
        ]);
    });

    test('the buses a program enables, by number, with their pins', () => {
        const workspace = workspaceOf([
            {type: I2C, fields: {N: '2', SDA: '8', SCL: '9'}},
            {type: SPI, fields: {N: '1', CLK: '12', MOSI: '11', MISO: 'None'}}
        ]);
        expect(enabledBuses(workspace, board)).toEqual({
            i2c: {2: {sda: '8', scl: '9'}}, spi: {1: {sck: '12', mosi: '11'}}
        });
        expect(enabledBuses(workspaceOf([]), board)).toEqual({i2c: {}, spi: {}});
    });
});
