/**
 * OpenBlock / MakerBlocks: the Simulation tab's 3D view (docs/design-simulation.md): the board, the wired parts and
 * what is built around them. While the program runs, buttons are pressed and knobs turned on the parts; while
 * building, parts and pieces are dragged and snap to each other. lib/simulation/world-scene.js draws it.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';
import {
    addModel, addPiece, addTile, bestJoin, freePlace, groupOf, isTile, jointsOf, layTile, linkedTiles, moveItem,
    moveRoute, nextTile, NO_TURN, openEnds, quarterTurn, raiseItem, readShapeUse, removeItem, removeRoute, roomOf,
    snapTile, standItem, takenJoints, thingModule, turned
} from '@makerblocks/simulator';

import {UPRIGHT, flip, lean, press, turnKnob} from '../../lib/simulation/controls';
import {isTurning} from '../../lib/simulation/drives';
import {handlesOf, holdHandle} from '../../lib/simulation/handles';
import {posesAt, sceneItems} from '../../lib/simulation/scene-items';
import BuildPanel from './build-panel.jsx';
import WorldHandles from './world-handles.jsx';
import styles from './simulation-tab.css';

const messages = defineMessages({
    world: {
        id: 'gui.simulation.world',
        defaultMessage: 'The parts in 3D. Arrow keys turn the view, + and - move it nearer and away.',
        description: 'Accessibility label of the 3D view on the Simulation tab'
    }
});

/** Pixels: less is a click, not a drag. */
const CLICK = 4;
/** Pixels from a joint at which a piece snaps to it. */
const SNAP = 28;
/** Pixels around the pointer in which free joints are shown. */
const MARKED = 110;
/** How long a click presses a stick, in milliseconds. */
const PRESS = 150;
/** How long the view takes to turn to a part, in milliseconds. */
const TURN = 350;
/** Pixels sideways that turn a knob from one end to the other. */
const KNOB = 220;

/** What a key does to the camera: radians sideways and up, and how much nearer. */
const LOOKS = {
    'ArrowLeft': [-0.15, 0],
    'ArrowRight': [0.15, 0],
    'ArrowUp': [0, 0.12],
    'ArrowDown': [0, -0.12],
    '+': [0, 0, 0.85],
    '=': [0, 0, 0.85],
    '-': [0, 0, 1.18]
};

const nothing = {};

const UP = [0, 1, 0];
/** How much larger the mark of a line that ends is than that of a joint. */
const END_MARK = 5;
const markOf = ({at}, isChosen = false) => ({at, axis: UP, isChosen, size: END_MARK});
const isLineTile = use => isTile((readShapeUse(use) || nothing).kind);

/** How far a thing was moved over the table, as lines beside it: along x, then along z. */
const waysOf = (from, to) => {
    const corner = [to[0], from[1], from[2]];
    return [[from, corner, to[0] - from[0]], [corner, [to[0], from[1], to[2]], to[2] - from[2]]]
        .filter(([, , far]) => Math.abs(far) >= 0.5)
        .map(([a, b, far]) => ({from: a, to: b, shown: Math.abs(far)}));
};

/** A finger comes down on a part. */
const takeHold = (finger, states, onSet) => {
    const {hit, start, view} = finger;
    const state = states[hit.device] || nothing;
    if (hit.spot === 'button') onSet(hit.device, press(state, hit.place, true));
    if (hit.spot === 'lever') onSet(hit.device, flip(state, hit.place));
    if (hit.spot === 'touch') onSet(hit.device, {touch: view.touchOn(hit.target, start.x, start.y)});
    if (hit.spot === 'knob') finger.state = state;
    if (hit.spot === 'stick') finger.grip = view.touchOn(hit.target, start.x, start.y);
};

/** The finger on a part moves. */
const moveOn = ({grip, hit, start, state, view}, point, onSet) => {
    if (hit.spot === 'knob') onSet(hit.device, turnKnob(state, hit.place, (point.x - start.x) / KNOB));
    if (hit.spot === 'touch') {
        const touch = view.touchOn(hit.target, point.x, point.y);
        if (touch) onSet(hit.device, {touch});
    }
    if (hit.spot === 'stick') {
        const hand = view.touchOn(hit.target, point.x, point.y);
        // a whole way of the hand is twice that from the middle to an end
        if (hand && grip) onSet(hit.device, lean((hand[0] - grip[0]) * 2, (hand[1] - grip[1]) * 2));
    }
};

/** The finger leaves a button, a touch screen or a stick. */
const letGo = ({hit, isMoved}, states, onSet) => {
    if (hit.spot === 'button') onSet(hit.device, press(states[hit.device] || nothing, hit.place, false));
    if (hit.spot === 'touch') onSet(hit.device, {touch: null});
    if (hit.spot === 'stick' && isMoved) onSet(hit.device, UPRIGHT);
};

const WorldView = props => {
    const {assembly, canRedo, canUndo, facing, isBuilding, moduleOf, nameOf, now, onChange, onOpen, onRedo, onSet,
        onUnavailable, onUndo, rate, states, world, drawn} = props;
    const intl = useIntl();
    const box = useRef(null);
    const canvas = useRef(null);
    const scene = useRef(null);
    const jointInWorld = useRef(null);
    const [isReady, setIsReady] = useState(false);
    const [selected, setSelected] = useState(null);
    /** What is being dragged, before it is let go: `{assembly, id, joined, marks, guide}`. */
    const [draft, setDraft] = useState(null);
    const drag = useRef(null);
    /** The fingers on buttons, knobs and touch screens, by the id of their pointer. */
    const fingers = useRef(new Map());
    /** Whether a tile takes its whole route along. */
    const [isRoute, setIsRoute] = useState(false);
    const shown = draft ? draft.assembly : assembly;
    const chosen = isBuilding && shown.items.some(({id}) => id === selected) ? selected : null;

    const latest = useRef(nothing);
    // building is done where everything was at the start
    latest.current = {assembly: shown, states, now, moduleOf, world: isBuilding ? null : world, chosen, draft};
    const handles = useRef(null);
    const panel = useRef(null);
    const posesNow = useCallback((of = latest.current.assembly) => {
        const {moduleOf: modules, now: clock, states: shows, world: moved} = latest.current;
        return posesAt(of, modules, {states: shows, now: clock(), world: moved});
    }, []);

    const frame = useRef(null);
    const drawnAt = useRef(null);
    const draw = useCallback(() => {
        if (frame.current !== null || !scene.current) return;
        frame.current = requestAnimationFrame(() => {
            frame.current = null;
            const time = latest.current.now();
            scene.current.show(posesNow(), latest.current.states, time, latest.current.world);
            scene.current.render();
            if (handles.current) handles.current.update();
            // while the time stands still nothing turns
            const goesOn = time !== drawnAt.current;
            drawnAt.current = time;
            const isMoving = Object.values(latest.current.states).some(state => isTurning(state, time)) ||
                (latest.current.world && scene.current.isAnimated);
            if (goesOn && isMoving) draw();
        });
    }, [posesNow]);

    /** How much of the canvas the panel covers, in pixels. */
    const covered = useCallback(() => (panel.current ? panel.current.offsetLeft + panel.current.offsetWidth : 0), []);

    /** The handles of the selected thing, while nothing but one of them is dragged. */
    const layHandles = useCallback(() => {
        const {assembly: seen, chosen: id, draft: dragged, moduleOf: modules} = latest.current;
        const isOther = drag.current && drag.current.isMoved && !drag.current.hold;
        const guide = dragged && dragged.guide;
        if (!scene.current || id === null || (isOther && !guide)) return null;
        const {view} = scene.current;
        const left = covered();
        const list = isOther ? [] : handlesOf(seen, id, modules, view, {left});
        const places = list.map(({name, x, y}) => [name, Math.round(x * 10), Math.round(y * 10)]);
        const key = JSON.stringify([places, guide, guide ? [view.eye, view.size] : null]);
        return {key, guide, handles: list, view};
    }, []);

    const lookAtAll = useCallback(all => {
        const poses = posesNow(all);
        scene.current.lookAt(all.items.flatMap(({id, use}) => {
            const module = latest.current.moduleOf(use);
            return module ? [roomOf(module, poses.get(id))] : [];
        }), covered());
        draw();
    }, [draw, posesNow]);
    const showAll = useCallback(() => {
        if (scene.current) lookAtAll(latest.current.assembly);
    }, [lookAtAll]);

    // the card of something was opened: it is turned to the person
    const turning = useRef(null);
    useEffect(() => {
        if (!isReady || !facing) return;
        const way = scene.current.turnTo(facing.device);
        if (!way) return;
        const isStill = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const begun = performance.now();
        let done = 0;
        const step = () => {
            const share = isStill ? 1 : Math.min(1, (performance.now() - begun) / TURN);
            scene.current.orbit(way[0] * (share - done), way[1] * (share - done));
            done = share;
            turning.current = share < 1 ? requestAnimationFrame(step) : null;
        };
        step();
        return () => cancelAnimationFrame(turning.current);
    }, [facing, isReady]);

    useEffect(() => {
        let isGone = false;
        let observer = null;
        import(/* webpackChunkName: "simulation-3d" */ '../../lib/simulation/world-scene').then(library => {
            if (isGone) return;
            scene.current = new library.default(canvas.current, draw); // eslint-disable-line new-cap
            jointInWorld.current = library.jointInWorld;
            const resize = () => {
                const {width, height} = box.current.getBoundingClientRect();
                if (width && height) scene.current.resize(width, height);
                draw();
            };
            resize();
            observer = new ResizeObserver(resize);
            observer.observe(box.current);
            setIsReady(true);
        })
            .catch(error => {
                if (!isGone) onUnavailable(error);
            });
        return () => {
            isGone = true;
            if (observer) observer.disconnect();
            if (frame.current !== null) cancelAnimationFrame(frame.current);
            frame.current = null;
            if (scene.current) scene.current.dispose();
            scene.current = null;
        };
    }, [draw, onUnavailable]);

    useEffect(() => {
        if (!isReady) return;
        scene.current.setItems(sceneItems(shown, moduleOf));
        scene.current.setRoom(shown.light);
        scene.current.setSelected(chosen);
        // where the next tile goes on
        const [next] = chosen === null ? [] : openEnds(shown, chosen);
        scene.current.setMarks(draft ? draft.marks : [next].filter(Boolean).map(end => markOf(end)));
    }, [chosen, draft, isReady, moduleOf, shown]);
    useEffect(() => {
        if (isReady) showAll();
    }, [isReady, showAll]);
    useEffect(() => {
        if (isReady) scene.current.setLines(isBuilding ? nothing : drawn);
    }, [drawn, isBuilding, isReady]);
    useEffect(() => {
        if (isReady) scene.current.play(rate);
    }, [isReady, rate]);
    // whatever changed
    useEffect(draw);

    /** What lies loose lies on what is under it; everything else stands on the floor, unless it was lifted. */
    const settle = useCallback((next, id) => {
        const item = next.items.find(other => other.id === id);
        const module = item && moduleOf(item.use);
        // a tile lies where it was laid: on the floor, or behind a ramp as high as that
        if (item && isLineTile(item.use)) return next;
        if (!module || !module.isLoose || item.raised || 'to' in item.place || !scene.current) {
            return standItem(next, id, moduleOf);
        }
        const {at, turn} = item.place;
        const {least, most} = roomOf(module, item.place);
        const height = module.isZone ? 0 : scene.current.topUnder(least, most, new Set([id]));
        return moveItem(next, id, {at: [at[0], at[1] + height - least[1], at[2]], turn});
    }, [moduleOf]);
    /** An edit: one step to undo. */
    const edit = useCallback((next, id) => onChange(settle(next, id)), [onChange, settle]);

    const pointOf = event => {
        const {left, top} = canvas.current.getBoundingClientRect();
        return {x: event.clientX - left, y: event.clientY - top};
    };

    /** The dragged item under the pointer: joined to the nearest free joint, or standing on the floor. */
    const dragTo = useCallback(({x, y}, isStraight = false) => {
        const {id, base, from, turn, grab} = drag.current;
        const {raised, use} = base.items.find(item => item.id === id);
        const module = moduleOf(use);
        const group = new Set(groupOf(base, id));
        const poses = posesNow(base);
        const taken = takenJoints(Object.assign({}, base, {items: base.items.filter(item => item.id !== id)}));
        // along one side it only moves
        const others = isStraight ? [] : base.items.filter(item => !group.has(item.id) && moduleOf(item.use));
        const near = others.flatMap(item => (
            jointsOf(moduleOf(item.use)).filter(({name}) => !taken.has(`${item.id}:${name}`))
                .map(joint => {
                    const place = jointInWorld.current(poses.get(item.id), joint);
                    const seen = scene.current.onCanvas(place.at, place.axis);
                    const pixels = Math.hypot(seen.x - x, seen.y - y);
                    return Object.assign({item: item.id, joint, seen, pixels}, place);
                })
                .filter(({pixels, seen}) => seen.isSeen && pixels < MARKED)
        ));
        // of two joints one behind the other, the front one
        const target = near.filter(({pixels}) => pixels < SNAP)
            .sort((a, b) => (a.pixels + (a.seen.away / 20)) - (b.pixels + (b.seen.away / 20)))[0];
        const join = target && bestJoin(module, turn, grab, poses.get(target.item), target.joint,
            anchor => !taken.has(`${id}:${anchor}`));
        let next;
        let guide = null;
        let marks = near.map(place => ({at: place.at, axis: place.axis, isChosen: Boolean(join) && place === target}));
        let joined = join ? `${target.item}:${target.joint.name}` : null;
        if (join) {
            next = moveItem(base, id, Object.assign({to: target.item, spot: target.joint.name}, join));
        } else {
            const held = turned(turn, grab);
            next = raised ? base : standItem(moveItem(base, id, {at: [0, 0, 0], turn}), id, moduleOf);
            // away from its ramp, a tile comes down
            const height = isLineTile(use) ? 0 : next.items.find(item => item.id === id).place.at[1];
            // over something else, a loose thing is held as high as that
            const hit = module.isLoose && !module.isZone && !raised ? scene.current.pick(x, y, group) : null;
            const under = scene.current.placeUnder(x, y, (hit ? hit.world[1] : 0) + height + held[1]);
            if (!under) return;
            const at = [under[0] - held[0], height, under[2] - held[2]];
            if (from) {
                // whole millimetres from where it was
                [0, 2].forEach(i => {
                    at[i] = from[i] + Math.round(at[i] - from[i]);
                });
                if (isStraight) {
                    const still = Math.abs(at[0] - from[0]) < Math.abs(at[2] - from[2]) ? 0 : 2;
                    at[still] = from[still];
                }
                guide = {kind: 'move', lines: waysOf(from, at)};
            }
            next = isLineTile(use) ? layTile(next, id, {at, turn}) : moveItem(next, id, {at, turn});
            if (module.isLoose) next = settle(next, id);
            if (isLineTile(use) && !isStraight) {
                // the rest of the route, as it would be there
                const rest = isRoute ? new Set(linkedTiles(base, id)) : new Set([id]);
                const items = next.items.filter(({id: one}) => one === id || !rest.has(one));
                const still = Object.assign({}, next, {items});
                const snap = snapTile(still, id, !from);
                marks = openEnds(still).filter(({item}) => item !== id)
                    .map(end => markOf(end));
                if (snap) {
                    next = layTile(next, id, snap.place);
                    marks.push(...snap.meets.map(end => markOf(end, true)));
                    joined = snap.host;
                    guide = null;
                }
            }
            if (isRoute && isLineTile(use)) next = moveRoute(base, id, next.items.find(item => item.id === id).place);
        }
        setDraft({
            assembly: next,
            id,
            guide,
            joined,
            marks
        });
    }, [isRoute, moduleOf, posesNow, settle]);

    /** A handle of the selected thing goes with the pointer. */
    const pull = useCallback((point, isShift) => {
        const {hold, id} = drag.current;
        const pulled = hold(point, isShift);
        if (!pulled) return;
        let {assembly: next} = pulled;
        const {place, use} = next.items.find(item => item.id === id);
        if (isLineTile(use)) {
            if (isRoute) {
                next = moveRoute(assembly, id, place);
            } else if (linkedTiles(assembly, id).length > 1) {
                // between its neighbours it lies square to them
                const {place: before} = assembly.items.find(item => item.id === id);
                next = layTile(assembly, id, {at: before.at, turn: quarterTurn(before.turn, place.turn)});
            }
        }
        setDraft({assembly: next, guide: pulled.guide, id, joined: null, marks: []});
    }, [assembly, isRoute]);

    const endDrag = useCallback(isKept => {
        if (scene.current) scene.current.controls.enabled = fingers.current.size === 0;
        const {id} = drag.current || nothing;
        drag.current = null;
        if (isKept && draft && draft.id === id) {
            setSelected(id);
            edit(draft.assembly, id);
        }
        setDraft(null);
    }, [draft, edit]);

    const handlePointerDown = useCallback(event => {
        if (event.button !== 0 || !isReady) return;
        const start = pointOf(event);
        const handle = event.target.closest('[data-handle]');
        if (handle) {
            const {handle: name} = handle.dataset;
            const context = {assembly, id: chosen, moduleOf, settle, view: scene.current.view};
            drag.current = {start, kind: 'handle', id: chosen, name, hold: holdHandle(name, context, start)};
            scene.current.controls.enabled = false;
            event.currentTarget.setPointerCapture(event.pointerId);
            // the keys, Escape too, are those of the canvas
            canvas.current.focus({preventScroll: true});
            event.preventDefault();
            return;
        }
        if (event.target !== canvas.current) return;
        const hit = scene.current.pick(start.x, start.y);
        if (!hit) {
            drag.current = {start, kind: 'view'};
            return;
        }
        if (!isBuilding && !hit.spot) {
            drag.current = {start, kind: 'open', hit};
            return;
        }
        // the camera stays while something is held
        scene.current.controls.enabled = false;
        event.currentTarget.setPointerCapture(event.pointerId);
        if (isBuilding) {
            setSelected(hit.item);
            const pose = posesNow().get(hit.item);
            drag.current =
                {start, kind: 'item', hit, id: hit.item, base: assembly, from: pose.at, turn: pose.turn, grab: hit.at};
            return;
        }
        const finger = {hit, start, view: scene.current};
        fingers.current.set(event.pointerId, finger);
        takeHold(finger, latest.current.states, onSet);
    }, [assembly, chosen, isBuilding, isReady, moduleOf, onSet, posesNow, settle]);

    /** What the pointer is over, as a hand and a name. */
    const hover = useRef(null);
    const pointAt = useCallback(point => {
        if (hover.current !== null) return;
        hover.current = requestAnimationFrame(() => {
            hover.current = null;
            if (!scene.current || drag.current || fingers.current.size) return;
            const hit = scene.current.pick(point.x, point.y);
            canvas.current.style.cursor = hit ? 'pointer' : 'grab';
            canvas.current.title = hit ? nameOf(hit.item, hit.use) : '';
            box.current.dataset.over = hit ? `${hit.device}:${hit.spot || ''}` : '';
        });
    }, [nameOf]);
    useEffect(() => () => cancelAnimationFrame(hover.current), []);

    const handlePointerMove = useCallback(event => {
        const finger = fingers.current.get(event.pointerId);
        if (finger) {
            const point = pointOf(event);
            if (!finger.isMoved && Math.hypot(point.x - finger.start.x, point.y - finger.start.y) < CLICK) return;
            finger.isMoved = true;
            moveOn(finger, point, onSet);
            return;
        }
        if (!drag.current && isReady && event.target === canvas.current) pointAt(pointOf(event));
        // a piece from the panel is moved by its button (handleDragPiece)
        if (!drag.current || !drag.current.start) return;
        const {kind, start} = drag.current;
        const point = pointOf(event);
        if (!drag.current.isMoved && Math.hypot(point.x - start.x, point.y - start.y) < CLICK) return;
        drag.current.isMoved = true;
        if (kind === 'item') dragTo(point, event.shiftKey);
        if (kind === 'handle') pull(point, event.shiftKey);
    }, [dragTo, isReady, onSet, pointAt, pull]);

    /** A finger leaves what it held; whether it held something. */
    const lift = useCallback(id => {
        const finger = fingers.current.get(id);
        if (!finger) return null;
        fingers.current.delete(id);
        letGo(finger, latest.current.states, onSet);
        if (!fingers.current.size && !drag.current && scene.current) scene.current.controls.enabled = true;
        return finger;
    }, [onSet]);

    const handlePointerUp = useCallback(event => {
        const finger = lift(event.pointerId);
        if (finger) {
            const {hit, isMoved} = finger;
            if (hit.spot !== 'stick' || isMoved) return;
            onSet(hit.device, {pressed: true});
            setTimeout(() => onSet(hit.device, {pressed: false}), PRESS);
            return;
        }
        if (!drag.current) return;
        const {kind, hit, isMoved} = drag.current;
        if (kind === 'open' && !isMoved) onOpen(hit.item);
        if (kind === 'view' && !isMoved) setSelected(null);
        endDrag((kind === 'item' || kind === 'handle') && isMoved);
    }, [endDrag, lift, onOpen, onSet]);

    const handlePointerCancel = useCallback(event => {
        if (lift(event.pointerId) || !drag.current) return;
        endDrag(false);
    }, [endDrag, lift]);

    const handleKeyDown = useCallback(event => {
        if (!isReady) return;
        const look = LOOKS[event.key];
        if (look && event.target === canvas.current) {
            scene.current.orbit(...look);
            event.preventDefault();
        }
        if (!isBuilding) return;
        if (event.key === 'Escape') {
            if (drag.current) endDrag(false);
            else setSelected(null);
        }
        if ((event.key === 'Delete' || event.key === 'Backspace') && chosen !== null && chosen.includes('+') &&
            event.target === canvas.current) {
            const {use} = assembly.items.find(({id}) => id === chosen);
            onChange(isRoute && isLineTile(use) ? removeRoute(assembly, chosen, moduleOf) :
                removeItem(assembly, chosen, moduleOf, posesNow()));
            event.preventDefault();
        }
        if (event.key.toLowerCase() === 'd' && !event.ctrlKey && !event.metaKey && !event.altKey && chosen !== null &&
            !drag.current && event.target === canvas.current) {
            // down onto what is under it
            const down = raiseItem(assembly, chosen, 0, moduleOf);
            if (down !== assembly) edit(down, chosen);
        }
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
            if (event.shiftKey) onRedo();
            else onUndo();
            event.preventDefault();
        }
    }, [assembly, chosen, edit, endDrag, isBuilding, isReady, isRoute, moduleOf, onChange, onRedo, onUndo, posesNow]);

    // a piece from the panel: dragged into the world, or put beside what is there by a click
    const handleAdd = useCallback(use => {
        // a tile continues the line
        const next = nextTile(assembly, use, chosen) || {use, place: freePlace(assembly, moduleOf, moduleOf(use))};
        const added = isLineTile(use) ? addTile(assembly, next.use, next.place, next.style) :
            addPiece(assembly, next.use, next.place);
        setSelected(added.id);
        edit(added.assembly, added.id);
        if (!isLineTile(use) || !scene.current) return;
        const {size, project} = scene.current.view;
        const {x, y} = project(next.place.at);
        const left = covered();
        if (x < left || x > size.width || y < 0 || y > size.height) lookAtAll(added.assembly);
    }, [assembly, chosen, edit, lookAtAll, moduleOf]);
    /** Another course, seen as a whole. */
    const handleCourse = useCallback((laid, id) => {
        setSelected(id);
        onChange(laid);
        if (scene.current) lookAtAll(laid);
    }, [lookAtAll, onChange]);
    const handleModel = useCallback(model => {
        const {assembly: brought, use} = addModel(assembly, model);
        const added = addPiece(brought, use, freePlace(assembly, moduleOf, thingModule(use, brought.models)));
        setSelected(added.id);
        onChange(added.assembly);
    }, [assembly, moduleOf, onChange]);
    const handleDragPiece = useCallback((use, event) => {
        if (!isReady) return;
        const point = pointOf(event);
        if (!drag.current) {
            const added = addPiece(assembly, use, {at: [0, 0, 0], turn: NO_TURN});
            drag.current = {kind: 'item', id: added.id, base: added.assembly, turn: NO_TURN, grab: [0, 0, 0]};
            scene.current.controls.enabled = false;
        }
        dragTo(point);
    }, [assembly, dragTo, isReady]);
    const handleDropPiece = useCallback(isKept => {
        if (drag.current) endDrag(isKept);
    }, [endDrag]);

    const items = useMemo(() => assembly.items.map(({id, use}) => ({id, name: nameOf(id, use)})), [assembly, nameOf]);
    return (
        <div
            className={styles.world}
            data-joined={draft && draft.joined ? draft.joined : null}
            data-ready={isReady}
            data-testid="simulation-world"
            ref={box}
            onKeyDown={handleKeyDown}
            onLostPointerCapture={handlePointerUp}
            onPointerCancel={handlePointerCancel}
            onPointerDownCapture={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
        >
            <canvas
                aria-label={intl.formatMessage(messages.world)}
                className={styles.worldCanvas}
                ref={canvas}
                role="img"
                tabIndex="0"
            />
            {isBuilding ? (
                <WorldHandles
                    held={drag.current && drag.current.hold && draft ? drag.current.name : null}
                    ref={handles}
                    onLayout={layHandles}
                />
            ) : null}
            {isBuilding ? (
                <BuildPanel
                    ref={panel}
                    // its numbers go along with a drag
                    assembly={shown}
                    canRedo={canRedo}
                    canUndo={canUndo}
                    isRoute={isRoute}
                    items={items}
                    moduleOf={moduleOf}
                    selected={chosen}
                    onAdd={handleAdd}
                    onChange={onChange}
                    onCourse={handleCourse}
                    onDragPiece={handleDragPiece}
                    onDropPiece={handleDropPiece}
                    onEdit={edit}
                    onModel={handleModel}
                    onRedo={onRedo}
                    onRoute={setIsRoute}
                    onSelect={setSelected}
                    onUndo={onUndo}
                />
            ) : null}
            <button
                className={styles.showAll}
                type="button"
                onClick={showAll}
            >
                <FormattedMessage
                    defaultMessage="Show everything"
                    description="Button that moves the camera of the 3D view so that all parts are seen"
                    id="gui.simulation.showAll"
                />
            </button>
        </div>
    );
};

WorldView.propTypes = {
    /** Where everything sits (`Assembly` of @makerblocks/simulator), made to fit the wiring diagram */
    assembly: PropTypes.shape({items: PropTypes.arrayOf(PropTypes.object), version: PropTypes.number}).isRequired,
    canRedo: PropTypes.bool.isRequired,
    canUndo: PropTypes.bool.isRequired,
    /** What the view turns to so that it is seen: a new object for each time */
    facing: PropTypes.shape({device: PropTypes.string}),
    /** The lines of the pens: pen id -> points */
    drawn: PropTypes.objectOf(PropTypes.array).isRequired,
    isBuilding: PropTypes.bool.isRequired,
    /** The module of an id */
    moduleOf: PropTypes.func.isRequired,
    /** The name of an item */
    nameOf: PropTypes.func.isRequired,
    now: PropTypes.func.isRequired,
    onChange: PropTypes.func.isRequired,
    /** An item was clicked while the program can run */
    onOpen: PropTypes.func.isRequired,
    onRedo: PropTypes.func.isRequired,
    onSet: PropTypes.func.isRequired,
    /** The browser cannot draw in 3D */
    onUnavailable: PropTypes.func.isRequired,
    onUndo: PropTypes.func.isRequired,
    /** Simulated seconds per real one, 0 while no program runs or it is paused */
    rate: PropTypes.number.isRequired,
    states: PropTypes.objectOf(PropTypes.object).isRequired,
    /** Where everything got to, when a program moved it: the `world` of lib/simulation/use-simulation.js */
    world: PropTypes.shape({
        goals: PropTypes.objectOf(PropTypes.objectOf(PropTypes.number)),
        poses: PropTypes.objectOf(PropTypes.object),
        turnings: PropTypes.objectOf(PropTypes.object)
    })
};

export default WorldView;
