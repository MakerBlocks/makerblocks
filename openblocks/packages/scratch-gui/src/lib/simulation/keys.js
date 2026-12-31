/**
 * OpenBlock / MakerBlocks: the keys of the computer that press the buttons of simulated parts
 * (docs/design-simulation.md). A key is kept as the place it has on the keyboard (`KeyboardEvent.code`), so it is
 * the same one while the computer writes Japanese or Chinese. Two parts may share a key.
 */
import {MODULES, TOUCH_GESTURES} from '@makerblocks/simulator';

/** The ways of a stick: how far to the right and to the front. */
const STICK_WAYS = {left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1]};

/** The keys that write something. The others work the browser, the page or the keyboard. */
const WRITING = new RegExp('^(Key[A-Z]|Digit\\d|Numpad\\d|Comma|Period|Slash|Semicolon|Quote|Backquote|' +
    'BracketLeft|BracketRight|Backslash|IntlBackslash|IntlRo|IntlYen)$');
/** What the 3D view does something for, wherever it is on the keyboard. */
const IN_USE = ['+', '-', '='];
const MARKS = {
    Comma: ',',
    Period: '.',
    Slash: '/',
    Semicolon: ';',
    Quote: '\'',
    Backquote: '`',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    IntlBackslash: '\\',
    IntlRo: '\\',
    IntlYen: '¥'
};

/** What the keys of this keyboard write, by their place: from the browser where it tells, else as they are used. */
const written = new Map();
const loadLayout = async () => {
    if (typeof navigator === 'undefined' || !navigator.keyboard || !navigator.keyboard.getLayoutMap) return;
    (await navigator.keyboard.getLayoutMap()).forEach((key, code) => written.set(code, key));
};

/**
 * @param {string} code - the place of a key
 * @returns {string} what is printed on it
 */
const keyName = code => {
    const digit = /^(Digit|Numpad)(\d)$/.exec(code);
    if (digit) return digit[1] === 'Digit' ? digit[2] : `Num ${digit[2]}`;
    return (written.get(code) || MARKS[code] || code.replace('Key', '')).toUpperCase();
};

/**
 * @param {KeyboardEvent} event - a key that goes down
 * @returns {?string} its place when it can press a button, else null
 */
const usableKey = ({altKey, code, ctrlKey, key, metaKey}) => {
    if (altKey || ctrlKey || metaKey || !WRITING.test(code) || IN_USE.includes(key)) return null;
    // a letter with an accent, or none at all while an input method writes
    if (key && key.length === 1 && /^[\x21-\x7e]$/.test(key) && !written.has(code)) written.set(code, key);
    return code;
};

/**
 * What a key can do to the parts.
 * @param {Array<{id: string, module: string, card: string}>} devices - what there is, with its module and the device
 *   on whose card it is
 * @returns {Array<object>} `{id, device, card, does, what}` each: `does` is 'press', 'lean' or 'gesture'; `what` is
 *   which button, way or gesture of the device it is, null for its only one
 */
const targetsOf = devices => devices.flatMap(({id: device, card, module}) => (
    Object.values((MODULES[module] || {}).spots || {}).flatMap(({kind, of}) => {
        const target = (what, does) =>
            ({id: what === null ? device : `${device}:${what}`, device, card, does, what});
        if (kind === 'button') return [target(of || null, 'press')];
        if (kind === 'stick') {
            return Object.keys(STICK_WAYS).map(way => target(way, 'lean'))
                .concat(target('press', 'press'));
        }
        return kind === 'touch' ? TOUCH_GESTURES.map(what => target(what, 'gesture')) : [];
    })
));

/**
 * The key of each target: the one a person gave it, else the digits in turn for the parts with a single button.
 * @param {Array<object>} targets - of `targetsOf`
 * @param {object} chosen - target id -> the place of a key, or null for none
 * @returns {object} target id -> the place of its key, or null
 */
const keysOf = (targets, chosen) => {
    const given = id => (Object.prototype.hasOwnProperty.call(chosen, id) ? chosen[id] : null);
    const taken = new Set(targets.map(({id}) => given(id)));
    let digit = 0;
    return Object.fromEntries(targets.map(({id, what}) => {
        const own = what === null && digit < 9 ? `Digit${++digit}` : null;
        if (Object.prototype.hasOwnProperty.call(chosen, id)) return [id, chosen[id]];
        return [id, taken.has(own) ? null : own];
    }));
};

/**
 * Give a target a key.
 * @param {object} chosen - as in `keysOf`
 * @param {object} keys - the keys as they are, of `keysOf`
 * @param {string} id - the target
 * @param {?string} code - the place of the key, null for none
 * @param {boolean} [isShared] - whether others keep the same key; else they lose it
 * @returns {object} what is chosen then
 */
const giveKey = (chosen, keys, id, code, isShared = false) => {
    const others = Object.keys(keys).filter(other => other !== id && code !== null && keys[other] === code);
    return Object.assign({}, chosen,
        Object.fromEntries(others.map(other => [other, isShared ? code : null])), {[id]: code});
};

/**
 * What a project says about its keys, without what is none.
 * @param {*} saved - from the project file
 * @returns {object} as `chosen` in `keysOf`
 */
const readKeys = saved => {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved)
        .filter(([, code]) => code === null || (typeof code === 'string' && WRITING.test(code))));
};

export {STICK_WAYS, giveKey, keyName, keysOf, loadLayout, readKeys, targetsOf, usableKey};
