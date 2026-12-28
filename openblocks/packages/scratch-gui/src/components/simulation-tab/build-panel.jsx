/**
 * OpenBlock / MakerBlocks: the constructor's panel in the Simulation tab's 3D view (docs/design-simulation.md): the
 * building pieces, and what can be done with the selected thing.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useRef} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';
import {
    MODULES, PIECES, after, allowedRoll, around, colorItem, freePlace, jointsOf, moveItem, posesOf, removeItem,
    takenJoints
} from '@makerblocks/simulator';

import ModuleView, {extentOf} from './module-view.jsx';
import pieceName from './piece-names';
import styles from './simulation-tab.css';

const messages = defineMessages({
    pieces: {
        id: 'gui.simulation.pieces',
        defaultMessage: 'Building pieces',
        description: 'Label of the list of building pieces in the 3D view of the Simulation tab'
    },
    selected: {
        id: 'gui.simulation.selected',
        defaultMessage: 'Selected',
        description: 'Label of the menu that says which part or building piece is selected'
    },
    angle: {
        id: 'gui.simulation.jointAngle',
        defaultMessage: 'Angle of the joint',
        description: 'Label of the slider that turns what sits on a hinge or turntable'
    },
    color: {
        id: 'gui.simulation.pieceColor',
        defaultMessage: 'Color {color}',
        description: 'Accessibility label of a button that gives a building piece this color; {color} is its code'
    }
});

const COLORS = ['#f5b700', '#e0443a', '#2f7de1', '#0fa573', '#8b5cf6', '#f4f6f9', '#5b6b80', '#2b2f3a'];
const TURN = 45;
const TIP = 90;
const nothing = {};
const noTime = () => 0;
const doNothing = () => {};

const Piece = ({use, onAdd, onDrag, onDrop}) => {
    const intl = useIntl();
    const isDragged = useRef(false);
    const {x, y, width, height} = extentOf(MODULES[use]);
    const handlePointerDown = useCallback(event => {
        isDragged.current = false;
        event.currentTarget.setPointerCapture(event.pointerId);
    }, []);
    const handlePointerMove = useCallback(event => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        // until it leaves the button it may be a click
        const {left, right, top, bottom} = event.currentTarget.getBoundingClientRect();
        const {clientX, clientY} = event;
        const isOutside = clientX < left || clientX > right || clientY < top || clientY > bottom;
        if (!isDragged.current && !isOutside) return;
        isDragged.current = true;
        onDrag(use, event);
    }, [onDrag, use]);
    const handlePointerUp = useCallback(event => {
        if (!isDragged.current) return;
        const under = document.elementFromPoint(event.clientX, event.clientY);
        // let go over the panel, it goes back
        onDrop(Boolean(under) && under.tagName === 'CANVAS');
    }, [onDrop]);
    const handleCancel = useCallback(() => {
        if (isDragged.current) onDrop(false);
    }, [onDrop]);
    const handleClick = useCallback(() => {
        if (!isDragged.current) onAdd(use);
        isDragged.current = false;
    }, [onAdd, use]);
    return (
        <button
            className={styles.piece}
            data-piece={use}
            type="button"
            onClick={handleClick}
            onPointerCancel={handleCancel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
        >
            <svg
                aria-hidden="true"
                height="26"
                viewBox={`${x} ${y} ${width} ${height}`}
                width="56"
            >
                <ModuleView
                    device={use}
                    module={use}
                    name=""
                    now={noTime}
                    states={nothing}
                    onSet={doNothing}
                />
            </svg>
            <span>{pieceName(intl, use)}</span>
        </button>
    );
};
Piece.propTypes = {
    onAdd: PropTypes.func.isRequired,
    onDrag: PropTypes.func.isRequired,
    onDrop: PropTypes.func.isRequired,
    use: PropTypes.string.isRequired
};

const Swatch = ({color, isOn, onChoose}) => {
    const intl = useIntl();
    const handleClick = useCallback(() => onChoose(color), [color, onChoose]);
    return (
        <button
            aria-label={intl.formatMessage(messages.color, {color})}
            aria-pressed={isOn}
            className={styles.swatch}
            style={{background: color}}
            type="button"
            onClick={handleClick}
        />
    );
};
Swatch.propTypes = {color: PropTypes.string.isRequired, isOn: PropTypes.bool, onChoose: PropTypes.func.isRequired};

/** What can be done with the selected thing. */
const Selected = ({assembly, item, moduleOf, onChange, onEdit}) => {
    const intl = useIntl();
    const {id, place, use} = item;
    const isJoined = 'to' in place;
    const host = isJoined ? assembly.items.find(other => other.id === place.to) : null;
    const joint = host ? jointsOf(moduleOf(host.use)).find(({name}) => name === place.spot) : null;
    const move = useCallback(to => onEdit(moveItem(assembly, id, to), id), [assembly, id, onEdit]);
    const handleTurn = useCallback(() => {
        if (isJoined) move(Object.assign({}, place, {roll: allowedRoll(joint, place.roll + TURN)}));
        else move({at: place.at, turn: after(around([0, 1, 0], TURN), place.turn)});
    }, [isJoined, joint, move, place]);
    const handleTip = useCallback(() => {
        if (!isJoined) {
            move({at: place.at, turn: after(around([1, 0, 0], TIP), place.turn)});
            return;
        }
        const taken = takenJoints(assembly);
        const anchors = jointsOf(moduleOf(use)).filter(({name, spot}) => spot.kind === 'anchor' &&
            (name === place.by || !taken.has(`${id}:${name}`)));
        const next = anchors[(anchors.findIndex(({name}) => name === place.by) + 1) % anchors.length];
        move(Object.assign({}, place, {by: next.name}));
    }, [assembly, id, isJoined, move, moduleOf, place, use]);
    const handleAngle = useCallback(event => {
        move(Object.assign({}, place, {roll: Number(event.target.value)}));
    }, [move, place]);
    const handleTakeOff = useCallback(() => move(freePlace(assembly, moduleOf, moduleOf(use))),
        [assembly, move, moduleOf, use]);
    const handleRemove = useCallback(() => onChange(removeItem(assembly, id, moduleOf, posesOf(assembly, moduleOf))),
        [assembly, id, moduleOf, onChange]);
    const handleColor = useCallback(color => onChange(colorItem(assembly, id, color)), [assembly, id, onChange]);
    return (
        <>
            <div className={styles.actions}>
                <button
                    className={styles.action}
                    type="button"
                    onClick={handleTurn}
                >
                    <FormattedMessage
                        defaultMessage="Turn"
                        description="Button that turns the selected part or building piece by 45 degrees"
                        id="gui.simulation.turn"
                    />
                </button>
                <button
                    className={styles.action}
                    type="button"
                    onClick={handleTip}
                >
                    {isJoined ? (
                        <FormattedMessage
                            defaultMessage="Next hole"
                            description="Button that joins the selected building piece by its next hole"
                            id="gui.simulation.nextAnchor"
                        />
                    ) : (
                        <FormattedMessage
                            defaultMessage="Tip over"
                            description="Button that turns the selected part or building piece onto another side"
                            id="gui.simulation.tip"
                        />
                    )}
                </button>
                {isJoined ? (
                    <button
                        className={styles.action}
                        type="button"
                        onClick={handleTakeOff}
                    >
                        <FormattedMessage
                            defaultMessage="Take off"
                            description="Button that separates the selected thing from what it is joined to"
                            id="gui.simulation.takeOff"
                        />
                    </button>
                ) : null}
                {id.includes('+') ? (
                    <button
                        className={styles.action}
                        type="button"
                        onClick={handleRemove}
                    >
                        <FormattedMessage
                            defaultMessage="Remove"
                            description="Button that removes the selected building piece"
                            id="gui.simulation.removePiece"
                        />
                    </button>
                ) : null}
            </div>
            {joint && joint.spot.kind === 'swivel' ? (
                <label className={styles.jointAngle}>
                    {intl.formatMessage(messages.angle)}
                    <input
                        max={joint.spot.turn[1]}
                        min={joint.spot.turn[0]}
                        step="5"
                        type="range"
                        value={place.roll}
                        onChange={handleAngle}
                    />
                    {`${Math.round(place.roll)}°`}
                </label>
            ) : null}
            {id.includes('+') ? (
                <div className={styles.swatches}>
                    {COLORS.map(color => (
                        <Swatch
                            color={color}
                            isOn={(item.color || moduleOf(use).shape[0].color) === color}
                            key={color}
                            onChoose={handleColor}
                        />
                    ))}
                </div>
            ) : null}
        </>
    );
};
Selected.propTypes = {
    assembly: PropTypes.shape({items: PropTypes.arrayOf(PropTypes.object)}).isRequired,
    item: PropTypes.shape({
        color: PropTypes.string,
        id: PropTypes.string,
        place: PropTypes.objectOf(PropTypes.any),
        use: PropTypes.string
    }).isRequired,
    moduleOf: PropTypes.func.isRequired,
    onChange: PropTypes.func.isRequired,
    onEdit: PropTypes.func.isRequired
};

const BuildPanel = props => {
    const {assembly, canRedo, canUndo, items, moduleOf, onAdd, onChange, onDragPiece, onDropPiece, onEdit, onRedo,
        onSelect, onUndo, selected} = props;
    const intl = useIntl();
    const handleSelect = useCallback(event => onSelect(event.target.value || null), [onSelect]);
    const item = assembly.items.find(({id}) => id === selected);
    return (
        <div
            className={styles.buildPanel}
            data-testid="simulation-build"
        >
            <div className={styles.actions}>
                <button
                    className={styles.action}
                    disabled={!canUndo}
                    type="button"
                    onClick={onUndo}
                >
                    <FormattedMessage
                        defaultMessage="Undo"
                        description="Button that takes back the last change in the 3D view of the Simulation tab"
                        id="gui.simulation.undo"
                    />
                </button>
                <button
                    className={styles.action}
                    disabled={!canRedo}
                    type="button"
                    onClick={onRedo}
                >
                    <FormattedMessage
                        defaultMessage="Redo"
                        description="Button that makes the change again that was taken back in the 3D view"
                        id="gui.simulation.redo"
                    />
                </button>
            </div>
            <label className={styles.selected}>
                {intl.formatMessage(messages.selected)}
                <select
                    value={item ? selected : ''}
                    onChange={handleSelect}
                >
                    <option value="">{'–'}</option>
                    {items.map(({id, name}) => (
                        <option
                            key={id}
                            value={id}
                        >
                            {name}
                        </option>
                    ))}
                </select>
            </label>
            {item ? (
                <Selected
                    assembly={assembly}
                    item={item}
                    moduleOf={moduleOf}
                    onChange={onChange}
                    onEdit={onEdit}
                />
            ) : null}
            <p className={styles.buildHint}>
                <FormattedMessage
                    defaultMessage="Drag pieces and parts. They snap together where a green ring shows."
                    description="How to build in the 3D view of the Simulation tab"
                    id="gui.simulation.buildHint"
                />
            </p>
            <div
                aria-label={intl.formatMessage(messages.pieces)}
                className={styles.pieces}
                role="group"
            >
                {PIECES.map(use => (
                    <Piece
                        key={use}
                        use={use}
                        onAdd={onAdd}
                        onDrag={onDragPiece}
                        onDrop={onDropPiece}
                    />
                ))}
            </div>
        </div>
    );
};

BuildPanel.propTypes = {
    assembly: PropTypes.shape({items: PropTypes.arrayOf(PropTypes.object)}).isRequired,
    canRedo: PropTypes.bool.isRequired,
    canUndo: PropTypes.bool.isRequired,
    items: PropTypes.arrayOf(PropTypes.shape({id: PropTypes.string, name: PropTypes.string})).isRequired,
    moduleOf: PropTypes.func.isRequired,
    onAdd: PropTypes.func.isRequired,
    onChange: PropTypes.func.isRequired,
    onDragPiece: PropTypes.func.isRequired,
    onDropPiece: PropTypes.func.isRequired,
    /** Like onChange, for a change after which the item stands on the floor: the assembly and the item's id */
    onEdit: PropTypes.func.isRequired,
    onRedo: PropTypes.func.isRequired,
    onSelect: PropTypes.func.isRequired,
    onUndo: PropTypes.func.isRequired,
    selected: PropTypes.string
};

export default BuildPanel;
