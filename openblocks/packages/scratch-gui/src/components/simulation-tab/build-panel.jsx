/**
 * OpenBlock / MakerBlocks: the constructor's panel in the Simulation tab's 3D view (docs/design-simulation.md): the
 * building pieces, and what can be done with the selected thing.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';
import {
    MATERIALS, MODULES, PIECES, SHAPES, after, allowedRoll, around, changeItem, freePlace, jointsOf, measuresOf,
    moveItem, posesOf, readShapeUse, removeItem, shapeUse, takenJoints, weightOf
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
    objects: {
        id: 'gui.simulation.objects',
        defaultMessage: 'World',
        description: 'Label of the list of objects (boxes, balls, walls) that can be put into the 3D world'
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

const materials = defineMessages({
    wood: {
        id: 'gui.simulation.material.wood',
        defaultMessage: 'Wood',
        description: 'What an object of the 3D world is made of'
    },
    plastic: {
        id: 'gui.simulation.material.plastic',
        defaultMessage: 'Plastic',
        description: 'What an object of the 3D world is made of'
    },
    rubber: {
        id: 'gui.simulation.material.rubber',
        defaultMessage: 'Rubber',
        description: 'What an object of the 3D world is made of: it does not slip, and a ball of it bounces'
    },
    foam: {
        id: 'gui.simulation.material.foam',
        defaultMessage: 'Foam',
        description: 'What an object of the 3D world is made of: very light'
    },
    steel: {
        id: 'gui.simulation.material.steel',
        defaultMessage: 'Steel',
        description: 'What an object of the 3D world is made of: very heavy'
    },
    ice: {
        id: 'gui.simulation.material.ice',
        defaultMessage: 'Ice',
        description: 'What an object of the 3D world is made of: everything slides on it'
    }
});

const measures = defineMessages({
    width: {
        id: 'gui.simulation.width',
        defaultMessage: 'Width (mm)',
        description: 'Label of the field for the width of an object of the 3D world'
    },
    height: {
        id: 'gui.simulation.height',
        defaultMessage: 'Height (mm)',
        description: 'Label of the field for the height of an object of the 3D world'
    },
    depth: {
        id: 'gui.simulation.depth',
        defaultMessage: 'Depth (mm)',
        description: 'Label of the field for the depth of an object of the 3D world'
    }
});
const MEASURES = [measures.width, measures.height, measures.depth];

/** What a button shows of an object of the world: it from the front, in a drawing of 56 by 26. */
const ICONS = {
    block: 'M18 3h20v20H18z',
    sphere: 'M28 3a10 10 0 1 0 .01 0z',
    cylinder: 'M20 6a8 3 0 0 1 16 0v14a8 3 0 0 1-16 0z',
    pyramid: 'M28 3l12 20H16z',
    bar: 'M6 11h44v5H6z',
    pole: 'M26 2h4v22h-4z',
    wall: 'M8 6h40v14H8z',
    ramp: 'M12 22h32V5z',
    base: 'M8 20l6-9h28l6 9z',
    goal: 'M14 5h28v16H14zM17 8v10h22V8z'
};

const COLORS = ['#f5b700', '#e0443a', '#2f7de1', '#0fa573', '#8b5cf6', '#f4f6f9', '#5b6b80', '#2b2f3a'];
const TURN = 45;
const TIP = 90;
const nothing = {};
const noTime = () => 0;
const doNothing = () => {};

/** A building piece as seen from above. */
const PieceIcon = ({use}) => {
    const {x, y, width, height} = extentOf(MODULES[use]);
    return (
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
    );
};
PieceIcon.propTypes = {use: PropTypes.string.isRequired};

const ShapeIcon = ({kind}) => (
    <svg
        aria-hidden="true"
        height="26"
        viewBox="0 0 56 26"
        width="56"
    >
        <path
            className={styles.outline}
            d={ICONS[kind]}
            fill={SHAPES[kind].color}
            fillRule="evenodd"
        />
    </svg>
);
ShapeIcon.propTypes = {kind: PropTypes.string.isRequired};

const Piece = ({use, onAdd, onDrag, onDrop}) => {
    const intl = useIntl();
    const isDragged = useRef(false);
    const shape = readShapeUse(use);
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
            {shape ? <ShapeIcon kind={shape.kind} /> : <PieceIcon use={use} />}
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

/** A number that takes effect as soon as it can be meant. */
const Measure = ({index, limits, value, onMeasure}) => {
    const intl = useIntl();
    const [text, setText] = useState(String(value));
    useEffect(() => setText(String(value)), [value]);
    const [least, most] = limits;
    const handleChange = useCallback(event => {
        setText(event.target.value);
        const number = Number(event.target.value);
        if (event.target.value !== '' && number >= least && number <= most) onMeasure(index, number);
    }, [index, least, most, onMeasure]);
    const handleBlur = useCallback(() => setText(String(value)), [value]);
    return (
        <label className={styles.measure}>
            {intl.formatMessage(MEASURES[index])}
            <input
                max={most}
                min={least}
                type="number"
                value={text}
                onBlur={handleBlur}
                onChange={handleChange}
            />
        </label>
    );
};
Measure.propTypes = {
    index: PropTypes.number.isRequired,
    limits: PropTypes.arrayOf(PropTypes.number).isRequired,
    onMeasure: PropTypes.func.isRequired,
    value: PropTypes.number.isRequired
};

/** The size of an object of the world, what it is made of, and whether it stays where it is. */
const ShapeSettings = ({item, onChangeItem}) => {
    const intl = useIntl();
    const {kind, size} = readShapeUse(item.use);
    const {isFixed, limits, material} = SHAPES[kind];
    const handleMeasure = useCallback((index, number) => {
        const next = size.slice();
        next[index] = number;
        onChangeItem({use: shapeUse(kind, next)});
    }, [kind, onChangeItem, size]);
    const handleMaterial = useCallback(event => onChangeItem({material: event.target.value}), [onChangeItem]);
    const handleFixed = useCallback(event => onChangeItem({fixed: event.target.checked}), [onChangeItem]);
    return (
        <>
            <div className={styles.measures}>
                {measuresOf(kind).map(index => (
                    <Measure
                        index={index}
                        key={index}
                        limits={limits}
                        value={size[index]}
                        onMeasure={handleMeasure}
                    />
                ))}
            </div>
            {kind === 'goal' ? null : (
                <>
                    <label className={styles.selected}>
                        <FormattedMessage
                            defaultMessage="Made of"
                            description="Label of the menu for the material of an object of the 3D world"
                            id="gui.simulation.material"
                        />
                        <select
                            data-testid="simulation-material"
                            value={item.material || material}
                            onChange={handleMaterial}
                        >
                            {Object.keys(MATERIALS).map(name => (
                                <option
                                    key={name}
                                    value={name}
                                >
                                    {intl.formatMessage(materials[name])}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className={styles.fixed}>
                        <input
                            checked={typeof item.fixed === 'boolean' ? item.fixed : isFixed}
                            type="checkbox"
                            onChange={handleFixed}
                        />
                        <FormattedMessage
                            defaultMessage="Fixed to the table"
                            description="Checkbox: an object of the 3D world cannot be pushed away"
                            id="gui.simulation.fixed"
                        />
                    </label>
                    <span data-testid="simulation-weight">
                        <FormattedMessage
                            defaultMessage="Weighs {weight} g"
                            description="The weight of an object of the 3D world in grams"
                            id="gui.simulation.weight"
                            values={{weight: intl.formatNumber(weightOf(item.use, item.material),
                                {maximumSignificantDigits: 2})}}
                        />
                    </span>
                </>
            )}
        </>
    );
};
ShapeSettings.propTypes = {
    item: PropTypes.shape({fixed: PropTypes.bool, material: PropTypes.string, use: PropTypes.string}).isRequired,
    onChangeItem: PropTypes.func.isRequired
};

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
    const handleColor = useCallback(color => onChange(changeItem(assembly, id, {color})), [assembly, id, onChange]);
    const handleChangeItem = useCallback(change => onEdit(changeItem(assembly, id, change), id),
        [assembly, id, onEdit]);
    const shape = readShapeUse(use);
    const canTip = !isJoined || jointsOf(moduleOf(use)).filter(({spot}) => spot.kind === 'anchor').length > 1;
    const own = item.color || (shape ? (MATERIALS[item.material] || nothing).color || SHAPES[shape.kind].color :
        (moduleOf(use).shape[0] || nothing).color);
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
                    disabled={!canTip}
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
            {shape ? <ShapeSettings
                item={item}
                onChangeItem={handleChangeItem}
            /> : null}
            {id.includes('+') ? (
                <div className={styles.swatches}>
                    {COLORS.map(color => (
                        <Swatch
                            color={color}
                            isOn={own === color}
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
        material: PropTypes.string,
        place: PropTypes.objectOf(PropTypes.any),
        use: PropTypes.string
    }).isRequired,
    moduleOf: PropTypes.func.isRequired,
    onChange: PropTypes.func.isRequired,
    onEdit: PropTypes.func.isRequired
};

const OBJECTS = Object.keys(SHAPES).map(kind => shapeUse(kind));

const BuildPanel = props => {
    const {assembly, canRedo, canUndo, items, moduleOf, onAdd, onChange, onDragPiece, onDropPiece, onEdit, onRedo,
        onSelect, onUndo, selected} = props;
    const intl = useIntl();
    const handleSelect = useCallback(event => onSelect(event.target.value || null), [onSelect]);
    const item = assembly.items.find(({id}) => id === selected);
    const [isWorld, setIsWorld] = useState(false);
    const handlePieces = useCallback(() => setIsWorld(false), []);
    const handleWorld = useCallback(() => setIsWorld(true), []);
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
            <div className={styles.kinds}>
                <button
                    aria-pressed={!isWorld}
                    className={styles.kind}
                    type="button"
                    onClick={handlePieces}
                >
                    {intl.formatMessage(messages.pieces)}
                </button>
                <button
                    aria-pressed={isWorld}
                    className={styles.kind}
                    data-testid="simulation-objects"
                    type="button"
                    onClick={handleWorld}
                >
                    {intl.formatMessage(messages.objects)}
                </button>
            </div>
            <div
                aria-label={intl.formatMessage(isWorld ? messages.objects : messages.pieces)}
                className={styles.pieces}
                role="group"
            >
                {(isWorld ? OBJECTS : PIECES).map(use => (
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
