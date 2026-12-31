import {giveKey, keyName, keysOf, targetsOf, usableKey} from '../../../../src/lib/simulation/keys';

const part = (id, module) => ({id, module, card: id});

describe('the keys that press simulated parts', () => {
    const targets = targetsOf([
        part('board/k1', 'side-button'), part('servo-1', 'servo'), part('joystick-1', 'joystick-module'),
        part('keypad-1', 'matrix-keypad'), part('button-1', 'push-button')
    ]);

    test('every button, way of a stick and gesture is a target; the only button of a part gets a digit', () => {
        expect(targets).toHaveLength(1 + 5 + 16 + 1);
        const keys = keysOf(targets, {});
        expect(keys['board/k1']).toBe('Digit1');
        expect(keys['button-1']).toBe('Digit2');
        expect(Object.values(keys).filter(Boolean)).toHaveLength(2);
        expect(targetsOf([part('t', 'touch-1.54')]).map(({what}) => what)).toContain('swipe-up');
    });

    test('a digit that was given to another part is free of its first one', () => {
        const keys = keysOf(targets, {'keypad-1:5': 'Digit1', 'button-1': 'KeyB'});
        expect(keys).toMatchObject({'board/k1': null, 'keypad-1:5': 'Digit1', 'button-1': 'KeyB'});
    });

    test('a key that is given: others lose it, or share it', () => {
        const keys = keysOf(targets, {});
        const moved = giveKey({}, keys, 'board/k1', 'Digit2');
        expect(keysOf(targets, moved)).toMatchObject({'board/k1': 'Digit2', 'button-1': null});
        const shared = giveKey({}, keys, 'board/k1', 'Digit2', true);
        expect(keysOf(targets, shared)).toMatchObject({'board/k1': 'Digit2', 'button-1': 'Digit2'});
        expect(keysOf(targets, giveKey({}, keys, 'board/k1', null))['board/k1']).toBe(null);
    });

    test('keys that write can be used, by their place on the keyboard', () => {
        expect(usableKey({code: 'KeyA', key: 'q'})).toBe('KeyA');
        expect(keyName('KeyA')).toBe('Q');
        expect(usableKey({code: 'KeyS', key: 'Process'})).toBe('KeyS');
        expect([keyName('KeyS'), keyName('Digit4'), keyName('Numpad4'), keyName('Slash')]).toEqual(
            ['S', '4', 'Num 4', '/']);
        const refused = [
            {code: 'Enter', key: 'Enter'}, {code: 'Space', key: ' '}, {code: 'ArrowUp', key: 'ArrowUp'},
            {code: 'Equal', key: '='}, {code: 'BracketRight', key: '+'}, {code: 'KeyS', key: 's', ctrlKey: true}
        ];
        expect(refused.map(usableKey)).toEqual(refused.map(() => null));
    });
});
