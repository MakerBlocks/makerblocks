import {NATIVE_ABI} from '@makerblocks/simulator';
import {translateText} from '../../../../src/lib/makerblocks-l10n';
import {byDoubt, doubtfulBlocks, doubtfulBlocksOf, NOT_BUILT} from '../../../../src/lib/simulation/doubts';

const fn = (python, {imports = [], lacks = [], symbol = python} = {}) => ({python, symbol, imports, lacks});
const blocks = {
    categories: [{
        id: 'mcthing',
        blocks: ['fine', 'spawn', 'pins', 'broken', 'gone', 'python'].map(opcode => ({opcode, text: `${opcode} [PIN] now`}))
    }],
    hats: [{opcode: 'event_mcthing_on', text: 'on thing'}]
};
const extension = {
    blocks,
    nativeBlocks: ['fine', 'spawn', 'pins', 'broken', 'gone', 'event_mcthing_on'],
    simulated: {
        abi: NATIVE_ABI,
        calls: {
            fine: ['thing.fine'],
            spawn: ['thing.fine', 'thing.spawn'],
            pins: ['thing.pins'],
            broken: ['thing.broken'],
            gone: ['other.gone'],
            event_mcthing_on: ['thing.back', 'thing.spawn'] // eslint-disable-line camelcase
        },
        modules: [{module: 'thing',
            functions: [
                fn('fine', {imports: ['spcodal_pin_get_digital', 'fd_write']}),
                fn('spawn', {imports: ['spcodal_create_fiber'], lacks: ['serial events']}),
                fn('pins', {imports: ['makerblocks_register_read']}),
                fn('back', {imports: ['makerblocks_pxt_run_action']}),
                fn('broken', {symbol: null})
            ]}]
    }
};

describe('what the C++ of an extension may not do in the simulation', () => {
    test('each block with a doubt, the worst first; a block with nothing against it is left out', () => {
        const doubts = doubtfulBlocks(extension, 'bbcmicrobit');
        expect(doubts.map(({type, name}) => [type, name])).toEqual([
            ['bbcmicrobit_mcthing_spawn', 'spawn … now'],
            ['bbcmicrobit_mcthing_pins', 'pins … now'],
            ['bbcmicrobit_mcthing_broken', 'broken … now'],
            ['bbcmicrobit_mcthing_gone', 'gone … now'],
            ['event_mcthing_on', 'on thing']
        ]);
        const [spawn, pins, broken, gone, on] = doubts.map(({sentences}) => sentences);
        expect(spawn).toEqual([expect.stringContaining('uses create_fiber, serial events, which the simulator does not have')]);
        expect(pins).toEqual([expect.stringContaining('its timing may be off')]);
        expect(broken).toEqual([expect.stringContaining('does not compile')]);
        expect(gone).toEqual(broken);
        expect(on).toEqual([spawn[0], expect.stringContaining('calls other blocks')]);
    });

    test('without C++ for this simulator every block that runs C++ is one', () => {
        [null, {...extension.simulated, abi: NATIVE_ABI + 1}].forEach(simulated => {
            const doubts = doubtfulBlocks({...extension, simulated});
            expect(doubts).toHaveLength(extension.nativeBlocks.length);
            expect(byDoubt(doubts)).toEqual([{sentence: NOT_BUILT, names: doubts.map(({name}) => name)}]);
        });
        expect(doubtfulBlocks({blocks, nativeBlocks: [], simulated: null})).toEqual([]);
    });

    test('blocks with the same doubt are together, and every language says it', () => {
        const doubts = byDoubt(doubtfulBlocks(extension));
        expect(doubts.map(({names}) => names)).toEqual([
            ['spawn … now', 'on thing'], ['pins … now'], ['broken … now', 'gone … now'], ['on thing']
        ]);
        doubts.map(({sentence}) => sentence).concat(NOT_BUILT)
            .forEach(sentence => ['de', 'es', 'ja', 'ko', 'zh-cn', 'zh-tw'].forEach(locale => {
                expect(translateText(sentence, locale)).not.toBe(sentence);
            }));
        expect(translateText(doubts[0].sentence, 'de')).toContain('nutzt create_fiber, serial events,');
    });

    test('of a VM: the packs of the board in use', () => {
        const runtime = {
            capabilities: {board: () => ({id: 'bbc-microbit', deviceId: 'bbcmicrobit'})},
            packs: {forBoard: id => (id === 'bbc-microbit' ? [extension] : [])}
        };
        expect(doubtfulBlocksOf({runtime})[0].type).toBe('bbcmicrobit_mcthing_spawn');
        runtime.capabilities.board = () => null;
        expect(doubtfulBlocksOf({runtime})).toEqual([]);
    });
});
