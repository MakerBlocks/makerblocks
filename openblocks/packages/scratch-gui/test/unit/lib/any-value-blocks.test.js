/**
 * OpenBlock / MakerBlocks: the sockets for an array or an image take the blocks that give one and those that hold any
 * value (a variable, an argument of My Blocks), and refuse text and numbers.
 */
import {widenAnyValueBlocks} from '../../../src/lib/makerblocks-blocks';

describe('sockets for one kind of value', () => {
    const checks = {};
    const block = {
        init () {
            this.setOutput(true, 'String');
        }
    };
    const Blocks = {
        data_variable: {...block},
        data_listcontents: {...block},
        argument_reporter_string_number: {...block},
        operator_join: {...block}
    };
    widenAnyValueBlocks({Blocks});
    Object.keys(Blocks).forEach(type => Blocks[type].init.call({
        setOutput (_on, check) {
            checks[type] = [].concat(check);
        }
    }));
    const fits = (type, socket) => checks[type].some(kind => socket.includes(kind));

    test('a variable and an argument of My Blocks fit both; a list fits an array; text fits neither', () => {
        const array = ['Array', 'Variable'];
        const picture = ['Picture', 'Variable'];
        expect(fits('data_variable', array) && fits('data_variable', picture)).toBe(true);
        expect(fits('argument_reporter_string_number', array)).toBe(true);
        expect([fits('data_listcontents', array), fits('data_listcontents', picture)]).toEqual([true, false]);
        expect([fits('operator_join', array), fits('operator_join', picture)]).toEqual([false, false]);
        // they still go where a text goes
        expect(fits('data_variable', ['String'])).toBe(true);
    });
});
