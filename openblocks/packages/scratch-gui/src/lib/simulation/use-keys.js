/**
 * OpenBlock / MakerBlocks: the keyboard as hands on the simulated parts, while a program runs
 * (docs/design-simulation.md). A part is held as long as its key is; all are let go when the page loses the keyboard.
 */
import {useEffect, useRef, useState} from 'react';

import {lean, press} from './controls';
import {STICK_WAYS, loadLayout, usableKey} from './keys';

/** Whether the person writes in it, or chooses from it with letters. */
const isWritten = element => Boolean(element) && (
    element.isContentEditable || ['TEXTAREA', 'SELECT'].includes(element.tagName) ||
    (element.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes(element.type)));

/**
 * @param {object} options - what the keys do
 * @param {boolean} options.isActive - whether a program runs and nothing is being built
 * @param {object} options.keys - target id -> the place of its key, of `keysOf`
 * @param {Array<object>} options.targets - of `targetsOf`
 * @param {object} options.states - the states of the devices
 * @param {Function} options.onSet - gets a device and its change
 * @param {Function} options.onFeed - gets a device and something that lasts a moment
 */
const useKeys = options => {
    const latest = useRef(options);
    latest.current = options;
    const {isActive} = options;
    // the names of the keys are known a moment later
    const [, setIsLaidOut] = useState(false);
    useEffect(() => {
        loadLayout().then(() => setIsLaidOut(true), () => {});
    }, []);
    useEffect(() => {
        if (!isActive) return;
        /** What each key holds: its place -> targets. */
        const held = new Map();
        const change = (targets, isHeld) => {
            const {onFeed, onSet, states} = latest.current;
            const now = {};
            targets.forEach(({device, does, what}) => {
                const state = now[device] || states[device] || {};
                let next = null;
                if (does === 'gesture') {
                    if (isHeld) onFeed(device, {gesture: what});
                } else if (does === 'lean') {
                    const ways = Array.from(held.values()).flat()
                        .filter(target => target.device === device && target.does === 'lean')
                        .map(target => STICK_WAYS[target.what]);
                    next = lean(...[0, 1].map(i => ways.reduce((sum, way) => sum + way[i], 0)));
                } else {
                    next = press(state, {of: what === 'press' ? null : what}, isHeld);
                }
                if (!next) return;
                now[device] = Object.assign({}, state, next);
                onSet(device, next);
            });
        };
        const release = code => {
            const targets = held.get(code) || [];
            held.delete(code);
            change(targets, false);
        };
        const releaseAll = () => Array.from(held.keys()).forEach(release);
        const handleDown = event => {
            const code = usableKey(event);
            if (!code || isWritten(event.target)) return;
            const targets = latest.current.targets.filter(({id}) => latest.current.keys[id] === code);
            if (!targets.length) return;
            // a slash would open the search of Firefox
            event.preventDefault();
            if (event.repeat || held.has(code)) return;
            held.set(code, targets);
            change(targets, true);
        };
        const handleUp = ({code}) => {
            if (held.has(code)) release(code);
        };
        window.addEventListener('keydown', handleDown);
        window.addEventListener('keyup', handleUp);
        window.addEventListener('blur', releaseAll);
        return () => {
            window.removeEventListener('keydown', handleDown);
            window.removeEventListener('keyup', handleUp);
            window.removeEventListener('blur', releaseAll);
            releaseAll();
        };
    }, [isActive]);
};

export default useKeys;
