/**
 * OpenBlock / MakerBlocks: the constructor's panel in the Simulation tab's 3D view (docs/design-simulation.md): the
 * building pieces, and what can be done with the selected thing.
 */
import PropTypes from 'prop-types';
import React, {forwardRef, useCallback, useEffect, useRef, useState} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';
import {
    LAMP_LIGHT, MATERIALS, MODEL_FILES, MODULES, MOST_SCATTER, OBJECTS, PICTURES, PIECES, ROOM_LIGHT, shownOn,
    SHAPES, THING_LIMITS, TILES, after, allowedRoll, around, changeItem, freePlace, isFixed, isTile, jointsOf,
    linkedTiles, measuresOf, moveItem, moveRoute, posesOf, raiseItem, readShapeUse, readThingUse, removeItem,
    removeRoute, resizeRoute, roomOfGroup, shapeUse, showPicture, takenJoints, thingModule, thingUse, weightOf
} from '@makerblocks/simulator';

import {readPicture, readVideo} from '../../lib/simulation/pictures';
import ModuleView, {extentOf} from './module-view.jsx';
import pieceName from './piece-names';
import ThingIcon from './thing-icon.jsx';
import TileIcon from './tile-icon.jsx';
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
    tiles: {
        id: 'gui.simulation.tiles',
        defaultMessage: 'Line tiles',
        description: 'Label of the list of square tiles with a line that a robot follows; together they make a route'
    },
    tile: {
        id: 'gui.simulation.tile',
        defaultMessage: 'Tile',
        description: 'Label of the menu that makes another kind of tile of the selected one: a curve, a crossing, …'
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
    brightness: {
        id: 'gui.simulation.brightness',
        defaultMessage: 'Brightness',
        description: 'Label of the slider for how bright a lamp of the 3D world is'
    },
    room: {
        id: 'gui.simulation.room',
        defaultMessage: 'Light in the room',
        description: 'Label of the slider for how light it is in the 3D world without any lamp'
    },
    scatter: {
        id: 'gui.simulation.scatter',
        defaultMessage: 'Random start',
        description: 'Label of the slider: at each run the thing starts somewhere near its place, turned to any side'
    },
    picture: {
        id: 'gui.simulation.picture',
        defaultMessage: 'Picture',
        description: 'Label of the menu for what a mat or a picture of the 3D world shows'
    },
    ownPicture: {
        id: 'gui.simulation.ownPicture',
        defaultMessage: 'My own picture…',
        description: 'Button that opens a picture from the computer and shows it on a mat or picture of the 3D world'
    },
    ownVideo: {
        id: 'gui.simulation.ownVideo',
        defaultMessage: 'My own video…',
        description: 'Button that opens a video from the computer and shows it on a screen in the 3D world'
    },
    badVideo: {
        id: 'gui.simulation.badVideo',
        defaultMessage: 'This video cannot be used. It can have up to 6 MB (MP4 or WebM).',
        description: 'Shown when the file chosen for a screen of the 3D world is too large or no video'
    },
    badPicture: {
        id: 'gui.simulation.badPicture',
        defaultMessage: 'This picture cannot be read.',
        description: 'Shown when the file chosen for a mat or picture of the 3D world is no picture'
    },
    ownModel: {
        id: 'gui.simulation.ownModel',
        defaultMessage: 'My own 3D model…',
        description: 'Button that opens a 3D model (.glb or .stl) from the computer and puts it into the 3D world'
    },
    readingModel: {
        id: 'gui.simulation.readingModel',
        defaultMessage: 'Reading the model…',
        description: 'Shown on the button for an own 3D model while its file is read'
    },
    color: {
        id: 'gui.simulation.pieceColor',
        defaultMessage: 'Color {color}',
        description: 'Accessibility label of a button that gives a building piece this color; {color} is its code'
    }
});

const modelErrors = defineMessages({
    unreadable: {
        id: 'gui.simulation.model.unreadable',
        defaultMessage: 'This file cannot be read as a 3D model. Choose a .glb or .stl file.',
        description: 'Shown when a file chosen as a 3D model is none'
    },
    outside: {
        id: 'gui.simulation.model.outside',
        defaultMessage: 'This model needs other files. Save it as one .glb file.',
        description: 'Shown when a 3D model has its pictures or shapes in files of their own'
    },
    packed: {
        id: 'gui.simulation.model.packed',
        defaultMessage: 'This model is compressed (Draco, Meshopt or KTX2). Save it without compression.',
        description: 'Shown when a 3D model is compressed in a way that cannot be read; the names are those of formats'
    },
    large: {
        id: 'gui.simulation.model.large',
        defaultMessage: 'This model is too large. It can have up to 6 MB and 200,000 triangles.',
        description: 'Shown when a 3D model has too large a file or too many triangles'
    },
    empty: {
        id: 'gui.simulation.model.empty',
        defaultMessage: 'There is no shape in this model.',
        description: 'Shown when a file chosen as a 3D model has nothing to draw in it'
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
    },
    magnet: {
        id: 'gui.simulation.material.magnet',
        defaultMessage: 'Magnet',
        description: 'What an object of the 3D world is made of: it pulls steel and other magnets'
    },
    glass: {
        id: 'gui.simulation.material.glass',
        defaultMessage: 'Glass',
        description: 'What an object of the 3D world is made of: light and a laser go through it'
    }
});

const pictures = defineMessages({
    oval: {
        id: 'gui.simulation.picture.oval',
        defaultMessage: 'Line: oval',
        description: 'Picture on a mat of the 3D world: a black line to follow'
    },
    eight: {
        id: 'gui.simulation.picture.eight',
        defaultMessage: 'Line: figure of eight',
        description: 'Picture on a mat of the 3D world: a black line to follow, shaped like the number 8'
    },
    cross: {
        id: 'gui.simulation.picture.cross',
        defaultMessage: 'Line: crossing',
        description: 'Picture on a mat of the 3D world: two black lines that cross'
    },
    stripes: {
        id: 'gui.simulation.picture.stripes',
        defaultMessage: 'Stripes',
        description: 'Picture on a mat of the 3D world: black and white stripes, to count them'
    },
    colours: {
        id: 'gui.simulation.picture.colours',
        defaultMessage: 'Color fields',
        description: 'Picture on a mat of the 3D world: eight fields of different colors'
    },
    grey: {
        id: 'gui.simulation.picture.grey',
        defaultMessage: 'Shades of gray',
        description: 'Picture on a mat of the 3D world: from black to white in ten steps'
    },
    target: {
        id: 'gui.simulation.picture.target',
        defaultMessage: 'Target',
        description: 'Picture on a mat of the 3D world: rings of different colors'
    },
    squares: {
        id: 'gui.simulation.picture.squares',
        defaultMessage: 'Squares of 5 cm',
        description: 'Picture on a mat of the 3D world: a grid to measure how far a robot drove'
    },
    landscape: {
        id: 'gui.simulation.picture.landscape',
        defaultMessage: 'Landscape',
        description: 'Picture in the 3D world: mountains, hills and the sun'
    },
    face: {
        id: 'gui.simulation.picture.face',
        defaultMessage: 'Smiling face',
        description: 'Picture in the 3D world: a yellow round face that smiles'
    },
    plain: {
        id: 'gui.simulation.picture.plain',
        defaultMessage: 'One color',
        description: 'A mat of the 3D world without a picture'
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
    },
    longest: {
        id: 'gui.simulation.longest',
        defaultMessage: 'Longest side (mm)',
        description: 'Label of the field for the size of an object of the 3D world: all of it grows with this side'
    },
    above: {
        id: 'gui.simulation.above',
        defaultMessage: 'Above the table (mm)',
        description: 'Label of the field for how high the selected thing of the 3D world is above the table'
    }
});
const MEASURES = [measures.width, measures.height, measures.depth, measures.longest, measures.above];
const LONGEST = 3;
const ABOVE = 4;
/** As high as a thing can be lifted by its number, in millimetres. */
const HEIGHTS = [0, 2000];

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
    goal: 'M14 5h28v16H14zM17 8v10h22V8z',
    bulb: 'M28 2a8 8 0 0 0-4 15v3h8v-3a8 8 0 0 0-4-15zM24 21h8v3h-8z',
    spotlight: 'M16 3l14 6-4 8-12-7zM20 14h3v8h6v2H14v-2h6zM32 12l10 5-1 2-10-5zM30 16l8 7-2 1-7-6z',
    mat: 'M6 4h44v18H6zM14 9v8h28V9zM17 11h22v4H17z',
    picture: 'M12 2h32v22H12zM15 5v16l7-9 5 6 4-4 10 7V5z'
};

/** What only lies on the floor: made of nothing, and nothing pushes it. */
const FLAT = new Set(['goal', 'mat']);
/** Made of what they are made of. */
const LAMPS = new Set(['bulb', 'spotlight']);

const COLORS = ['#f5b700', '#e0443a', '#2f7de1', '#0fa573', '#8b5cf6', '#f4f6f9', '#5b6b80', '#2b2f3a'];
const TURN = 45;
const TIP = 90;
/** Tiles lie square to each other. */
const QUARTER = 90;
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

/** For what is too light to be seen on a button. */
const ICON_COLORS = {bulb: '#f5b700', spotlight: '#46566e', mat: '#2b2f3a'};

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
            fill={ICON_COLORS[kind] || SHAPES[kind].color}
            fillRule="evenodd"
        />
    </svg>
);
ShapeIcon.propTypes = {kind: PropTypes.string.isRequired};

const Piece = ({models, use, onAdd, onDrag, onDrop}) => {
    const intl = useIntl();
    const isDragged = useRef(false);
    const shape = readShapeUse(use);
    const thing = thingModule(use, models);
    let icon = <PieceIcon use={use} />;
    if (shape && isTile(shape.kind)) icon = <TileIcon kind={shape.kind} />;
    else if (shape) icon = <ShapeIcon kind={shape.kind} />;
    else if (thing) icon = <ThingIcon module={thing} />;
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
            {icon}
            <span>{pieceName(intl, use, null, models)}</span>
        </button>
    );
};
Piece.propTypes = {
    models: PropTypes.objectOf(PropTypes.object),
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

/** A slider with its value in words. */
const Slider = ({label, max, step = 1, testId, text, value, onValue}) => {
    const handleChange = useCallback(event => onValue(Number(event.target.value)), [onValue]);
    return (
        <label className={styles.jointAngle}>
            {label}
            <input
                data-testid={testId}
                max={max}
                min="0"
                step={step}
                type="range"
                value={value}
                onChange={handleChange}
            />
            {text}
        </label>
    );
};
Slider.propTypes = {
    label: PropTypes.string.isRequired,
    max: PropTypes.number.isRequired,
    onValue: PropTypes.func.isRequired,
    step: PropTypes.number,
    testId: PropTypes.string,
    text: PropTypes.string.isRequired,
    value: PropTypes.number.isRequired
};

/** A button that opens a file from the computer. */
const OwnFile = ({accept, label, testId, onFile}) => {
    const file = useRef(null);
    const handleOpen = useCallback(() => file.current.click(), []);
    const handleFile = useCallback(event => {
        const [chosen] = event.target.files;
        event.target.value = '';
        if (chosen) onFile(chosen);
    }, [onFile]);
    return (
        <>
            <button
                className={styles.action}
                type="button"
                onClick={handleOpen}
            >
                {label}
            </button>
            <input
                accept={accept}
                data-testid={testId}
                hidden
                ref={file}
                type="file"
                onChange={handleFile}
            />
        </>
    );
};
OwnFile.propTypes = {
    accept: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    onFile: PropTypes.func.isRequired,
    testId: PropTypes.string.isRequired
};

/** What a mat or a picture shows; only on what stands a video can play. */
const Shown = ({canPlay, picture, onChangeItem, onPicture}) => {
    const intl = useIntl();
    const [problem, setProblem] = useState(null);
    const own = {own: messages.ownPicture, video: messages.ownVideo}[picture.split('.')[0]];
    const handlePicture = useCallback(event => onChangeItem({picture: event.target.value}), [onChangeItem]);
    // a file that is read slowly goes where the world is by then
    const latest = useRef(onPicture);
    latest.current = onPicture;
    const isGone = useRef(false);
    useEffect(() => {
        isGone.current = false;
        return () => {
            isGone.current = true;
        };
    }, []);
    const take = useCallback((reading, reason) => reading.then(read => {
        if (isGone.current) return;
        setProblem(null);
        latest.current(read);
    }, () => {
        if (!isGone.current) setProblem(reason);
    }), []);
    const handleFile = useCallback(file => take(readPicture(file), messages.badPicture), [take]);
    const handleVideo = useCallback(file => take(readVideo(file), messages.badVideo), [take]);
    return (
        <>
            <label className={styles.selected}>
                {intl.formatMessage(messages.picture)}
                <select
                    data-testid="simulation-picture"
                    value={picture}
                    onChange={handlePicture}
                >
                    {own ? <option value={picture}>{intl.formatMessage(own)}</option> : null}
                    {PICTURES.map(name => (
                        <option
                            key={name}
                            value={name}
                        >
                            {intl.formatMessage(pictures[name])}
                        </option>
                    ))}
                </select>
            </label>
            <OwnFile
                accept="image/*"
                label={intl.formatMessage(messages.ownPicture)}
                testId="simulation-picture-file"
                onFile={handleFile}
            />
            {canPlay ? <OwnFile
                accept="video/mp4,video/webm,video/ogg,video/quicktime"
                label={intl.formatMessage(messages.ownVideo)}
                testId="simulation-video-file"
                onFile={handleVideo}
            /> : null}
            {problem ? <span
                className={styles.tooMuch}
                role="alert"
            >{intl.formatMessage(problem)}</span> : null}
        </>
    );
};
Shown.propTypes = {
    canPlay: PropTypes.bool.isRequired,
    onChangeItem: PropTypes.func.isRequired,
    /** Gets what `readPicture` or `readVideo` read */
    onPicture: PropTypes.func.isRequired,
    picture: PropTypes.string.isRequired
};

const itemType = PropTypes.shape({
    brightness: PropTypes.number,
    fixed: PropTypes.bool,
    id: PropTypes.string,
    material: PropTypes.string,
    picture: PropTypes.string,
    raised: PropTypes.bool,
    use: PropTypes.string
});

/** Whether a thing stays where it is, whatever pushes it, and does not fall. */
const Stays = ({item, module, onChangeItem}) => {
    const handleFixed = useCallback(event => onChangeItem({fixed: event.target.checked}), [onChangeItem]);
    return (
        <label className={styles.fixed}>
            <input
                checked={isFixed(item, module)}
                type="checkbox"
                onChange={handleFixed}
            />
            <FormattedMessage
                defaultMessage="Stays where it is"
                description="Checkbox: a thing of the 3D world cannot be pushed away, and does not fall"
                id="gui.simulation.stays"
            />
        </label>
    );
};

Stays.propTypes = {
    item: itemType.isRequired,
    module: PropTypes.shape({isFixed: PropTypes.bool, isLoose: PropTypes.bool}).isRequired,
    onChangeItem: PropTypes.func.isRequired
};

/** What an object of the world is made of, and what it weighs. */
const Substance = ({item, module, onChangeItem}) => {
    const intl = useIntl();
    const {kind} = readShapeUse(item.use) || nothing;
    const handleMaterial = useCallback(event => onChangeItem({material: event.target.value}), [onChangeItem]);
    return (
        <>
            {LAMPS.has(kind) ? null : <label className={styles.selected}>
                <FormattedMessage
                    defaultMessage="Made of"
                    description="Label of the menu for the material of an object of the 3D world"
                    id="gui.simulation.material"
                />
                <select
                    data-testid="simulation-material"
                    value={item.material || module.material}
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
            </label>}
            <span data-testid="simulation-weight">
                <FormattedMessage
                    defaultMessage="Weighs {weight} g"
                    description="The weight of an object of the 3D world in grams"
                    id="gui.simulation.weight"
                    values={{weight: intl.formatNumber(weightOf(module, item.material),
                        {maximumSignificantDigits: 2})}}
                />
            </span>
        </>
    );
};
Substance.propTypes = {
    item: itemType.isRequired,
    module: PropTypes.shape({material: PropTypes.string}).isRequired,
    onChangeItem: PropTypes.func.isRequired
};

/** What can be chosen about a shape of the world: its measures and what goes with its kind. */
const ShapeSettings = ({item, module, onChangeItem, onPicture}) => {
    const intl = useIntl();
    const {kind, size} = readShapeUse(item.use);
    const {limits} = SHAPES[kind];
    const handleMeasure = useCallback((index, number) => {
        const next = size.slice();
        next[index] = number;
        onChangeItem({use: shapeUse(kind, next)});
    }, [kind, onChangeItem, size]);
    const handleBrightness = useCallback(brightness => onChangeItem({brightness}), [onChangeItem]);
    const {brightness = LAMP_LIGHT} = item;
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
            {kind === 'mat' || kind === 'picture' ? <Shown
                canPlay={kind === 'picture'}
                key={item.id}
                picture={shownOn(item)}
                onChangeItem={onChangeItem}
                onPicture={onPicture}
            /> : null}
            {LAMPS.has(kind) ? <Slider
                label={intl.formatMessage(messages.brightness)}
                max={100}
                testId="simulation-brightness"
                text={intl.formatNumber(brightness / 100, {style: 'percent'})}
                value={brightness}
                onValue={handleBrightness}
            /> : null}
            {FLAT.has(kind) ? null : <Substance
                item={item}
                module={module}
                onChangeItem={onChangeItem}
            />}
        </>
    );
};
ShapeSettings.propTypes = {
    item: itemType.isRequired,
    module: PropTypes.shape({}).isRequired,
    onChangeItem: PropTypes.func.isRequired,
    onPicture: PropTypes.func.isRequired
};

/** What can be chosen about a tile: which one it is, how large its route is, and whether that goes along. */
const TileSettings = ({assembly, isRoute, item, onEdit, onRoute}) => {
    const intl = useIntl();
    const {id, use} = item;
    const {kind, size} = readShapeUse(use);
    const handleKind = useCallback(event => {
        onEdit(changeItem(assembly, id, {use: shapeUse(event.target.value, size)}), id);
    }, [assembly, id, onEdit, size]);
    const handleSide = useCallback((_, side) => onEdit(resizeRoute(assembly, id, side), id), [assembly, id, onEdit]);
    const handleRoute = useCallback(event => onRoute(event.target.checked), [onRoute]);
    return (
        <>
            <label className={styles.selected}>
                {intl.formatMessage(messages.tile)}
                <select
                    data-testid="simulation-tile"
                    value={kind}
                    onChange={handleKind}
                >
                    {Object.keys(TILES).map(name => (
                        <option
                            key={name}
                            value={name}
                        >
                            {pieceName(intl, shapeUse(name))}
                        </option>
                    ))}
                </select>
            </label>
            <label className={styles.fixed}>
                <input
                    checked={isRoute}
                    data-testid="simulation-route"
                    type="checkbox"
                    onChange={handleRoute}
                />
                <FormattedMessage
                    defaultMessage="Whole route ({count, plural, one {# tile} other {# tiles}})"
                    description={'Checkbox: dragging, turning or removing the selected tile does the same with all ' +
                        'tiles that lie side by side with it'}
                    id="gui.simulation.wholeRoute"
                    values={{count: linkedTiles(assembly, id).length}}
                />
            </label>
            <div className={styles.measures}>
                <Measure
                    index={0}
                    limits={SHAPES[kind].limits}
                    value={size[0]}
                    onMeasure={handleSide}
                />
            </div>
        </>
    );
};
TileSettings.propTypes = {
    assembly: PropTypes.shape({items: PropTypes.arrayOf(PropTypes.object)}).isRequired,
    isRoute: PropTypes.bool.isRequired,
    item: itemType.isRequired,
    onEdit: PropTypes.func.isRequired,
    onRoute: PropTypes.func.isRequired
};

/** What can be chosen about a ready-made object or an own model: it grows as a whole. */
const ThingSettings = ({item, module, onChangeItem}) => {
    const {kind, longest} = readThingUse(item.use);
    const handleMeasure = useCallback((_, number) => onChangeItem({use: thingUse(kind, number)}),
        [kind, onChangeItem]);
    return (
        <>
            <Measure
                index={LONGEST}
                limits={THING_LIMITS}
                value={longest}
                onMeasure={handleMeasure}
            />
            <Substance
                item={item}
                module={module}
                onChangeItem={onChangeItem}
            />
        </>
    );
};
ThingSettings.propTypes = {
    item: itemType.isRequired,
    module: PropTypes.shape({}).isRequired,
    onChangeItem: PropTypes.func.isRequired
};

/** What can be done with the selected thing. */
const Selected = ({assembly, isRoute, item, moduleOf, onChange, onEdit, onRoute}) => {
    const intl = useIntl();
    const {id, place, use} = item;
    const isJoined = 'to' in place;
    const host = isJoined ? assembly.items.find(other => other.id === place.to) : null;
    const shape = readShapeUse(use);
    const isLine = Boolean(shape) && isTile(shape.kind);
    const joint = host ? jointsOf(moduleOf(host.use)).find(({name}) => name === place.spot) : null;
    const move = useCallback(to => onEdit(moveItem(assembly, id, to), id), [assembly, id, onEdit]);
    const handleTurn = useCallback(() => {
        if (isJoined) move(Object.assign({}, place, {roll: allowedRoll(joint, place.roll + TURN)}));
        else {
            const next = {at: place.at, turn: after(around([0, 1, 0], isLine ? QUARTER : TURN), place.turn)};
            if (isLine && isRoute) onEdit(moveRoute(assembly, id, next), id);
            else move(next);
        }
    }, [assembly, id, isJoined, isLine, isRoute, joint, move, onEdit, place]);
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
    const handleRemove = useCallback(() => onChange(isLine && isRoute ? removeRoute(assembly, id, moduleOf) :
        removeItem(assembly, id, moduleOf, posesOf(assembly, moduleOf))),
    [assembly, id, isLine, isRoute, moduleOf, onChange]);
    const handleColor = useCallback(color => onChange(changeItem(assembly, id, {color})), [assembly, id, onChange]);
    const handleChangeItem = useCallback(change => onEdit(changeItem(assembly, id, change), id),
        [assembly, id, onEdit]);
    const handlePicture = useCallback(({url, width, height}) => {
        const {kind, size} = readShapeUse(use);
        let next = showPicture(assembly, id, url);
        if (kind === 'picture') {
            // as large as it was, in the shape of what it shows
            const by = Math.max(size[0], size[1]) / Math.max(width, height);
            next = changeItem(next, id, {use: shapeUse(kind, [width * by, height * by, size[2]])});
        }
        onEdit(next, id);
    }, [assembly, id, onEdit, use]);
    const handleScatter = useCallback(scatter => onChange(changeItem(assembly, id, {scatter})),
        [assembly, id, onChange]);
    const handleHeight = useCallback((_, height) => onEdit(raiseItem(assembly, id, height, moduleOf), id),
        [assembly, id, moduleOf, onEdit]);
    const {scatter = 0} = item;
    const module = moduleOf(use);
    const canTip = isJoined ? jointsOf(moduleOf(use)).filter(({spot}) => spot.kind === 'anchor').length > 1 :
        !module.isZone;
    const own = item.color || (shape ? (MATERIALS[item.material] || nothing).color || SHAPES[shape.kind].color :
        (module.shape[0] || nothing).color);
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
            {isLine ? <TileSettings
                assembly={assembly}
                isRoute={isRoute}
                item={item}
                onEdit={onEdit}
                onRoute={onRoute}
            /> : null}
            {shape && !isLine ? <ShapeSettings
                item={item}
                module={module}
                onChangeItem={handleChangeItem}
                onPicture={handlePicture}
            /> : null}
            {readThingUse(use) ? <ThingSettings
                item={item}
                module={module}
                onChangeItem={handleChangeItem}
            /> : null}
            {isJoined || module.isZone ? null : <div className={styles.measures}>
                <Measure
                    index={ABOVE}
                    limits={HEIGHTS}
                    value={Math.round(roomOfGroup(assembly, id, moduleOf).least[1])}
                    onMeasure={handleHeight}
                />
            </div>}
            {!module.movers && !module.isZone && (shape || readThingUse(use) || item.raised) ? <Stays
                item={item}
                module={module}
                onChangeItem={handleChangeItem}
            /> : null}
            {isJoined || isLine ? null : <Slider
                label={intl.formatMessage(messages.scatter)}
                max={MOST_SCATTER}
                step={10}
                testId="simulation-scatter"
                text={scatter ? `± ${intl.formatNumber(scatter / 10, {style: 'unit', unit: 'centimeter'})}` : '–'}
                value={scatter}
                onValue={handleScatter}
            />}
            {id.includes('+') && (!module.isPainted || (isLine && shape.kind === 'tile-colour')) ? (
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
        raised: PropTypes.bool,
        scatter: PropTypes.number,
        use: PropTypes.string
    }).isRequired,
    isRoute: PropTypes.bool.isRequired,
    moduleOf: PropTypes.func.isRequired,
    onChange: PropTypes.func.isRequired,
    onEdit: PropTypes.func.isRequired,
    onRoute: PropTypes.func.isRequired
};

/** The ready-made objects, in the order they are offered. */
const THINGS = ['traffic-cone', 'cup', 'can', 'bottle', 'book', 'crate', 'gate', 'bridge', 'stairs', 'table', 'tree',
    'house'].filter(kind => OBJECTS[kind]);
const WORLD = [...Object.keys(SHAPES).filter(kind => !isTile(kind))
    .map(kind => shapeUse(kind)),
...THINGS.map(kind => thingUse(kind))];
/** The lists to choose from; the World one also has the person's own models. */
const LISTS = {pieces: PIECES, objects: WORLD, tiles: Object.keys(TILES).map(kind => shapeUse(kind))};

const Tab = ({isOn, name, onChoose}) => {
    const intl = useIntl();
    const handleClick = useCallback(() => onChoose(name), [name, onChoose]);
    return (
        <button
            aria-pressed={isOn}
            className={styles.kind}
            data-testid={`simulation-${name}`}
            type="button"
            onClick={handleClick}
        >
            {intl.formatMessage(messages[name])}
        </button>
    );
};
Tab.propTypes = {
    isOn: PropTypes.bool.isRequired,
    name: PropTypes.oneOf(Object.keys(LISTS)).isRequired,
    onChoose: PropTypes.func.isRequired
};

/** Puts a 3D model from the computer into the world. What reads it is a chunk of its own. */
const OwnModel = ({onModel}) => {
    const intl = useIntl();
    const file = useRef(null);
    const [isReading, setIsReading] = useState(false);
    const [reason, setReason] = useState(null);
    // a file that is read slowly goes where the world is by then
    const latest = useRef(onModel);
    latest.current = onModel;
    const isGone = useRef(false);
    useEffect(() => {
        isGone.current = false;
        return () => {
            isGone.current = true;
        };
    }, []);
    const handleOpen = useCallback(() => file.current.click(), []);
    const handleFile = useCallback(event => {
        const [chosen] = event.target.files;
        event.target.value = '';
        if (!chosen) return;
        setIsReading(true);
        setReason(null);
        import(/* webpackChunkName: "simulation-3d" */ '../../lib/simulation/read-model')
            .then(({default: readModel}) => readModel(chosen))
            .then(model => {
                if (!isGone.current) latest.current(model);
            }, error => {
                if (!isGone.current) setReason(error.reason || 'unreadable');
            })
            .finally(() => {
                if (!isGone.current) setIsReading(false);
            });
    }, []);
    return (
        <>
            <button
                className={styles.action}
                disabled={isReading}
                type="button"
                onClick={handleOpen}
            >
                {intl.formatMessage(isReading ? messages.readingModel : messages.ownModel)}
            </button>
            <input
                accept={Object.values(MODEL_FILES).join()}
                data-testid="simulation-model-file"
                hidden
                ref={file}
                type="file"
                onChange={handleFile}
            />
            {reason ? <span
                className={styles.tooMuch}
                role="alert"
            >{intl.formatMessage(modelErrors[reason])}</span> : null}
        </>
    );
};
OwnModel.propTypes = {onModel: PropTypes.func.isRequired};

const BuildPanel = forwardRef((props, ref) => {
    const {assembly, canRedo, canUndo, isRoute, items, moduleOf, onAdd, onChange, onDragPiece, onDropPiece, onEdit,
        onModel, onRedo, onRoute, onSelect, onUndo, selected} = props;
    const intl = useIntl();
    const handleSelect = useCallback(event => onSelect(event.target.value || null), [onSelect]);
    const item = assembly.items.find(({id}) => id === selected);
    const [list, setList] = useState('pieces');
    const isWorld = list === 'objects';
    const {light = ROOM_LIGHT, models} = assembly;
    const own = Object.keys(models || nothing).map(key => thingUse(`model-${key}`, null, models));
    const offered = isWorld ? [...WORLD, ...own] : LISTS[list];
    const handleLight = useCallback(next => onChange(Object.assign({}, assembly, {light: next})), [assembly, onChange]);
    return (
        <div
            className={styles.buildPanel}
            data-testid="simulation-build"
            ref={ref}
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
                    isRoute={isRoute}
                    item={item}
                    moduleOf={moduleOf}
                    onChange={onChange}
                    onEdit={onEdit}
                    onRoute={onRoute}
                />
            ) : null}
            <p className={styles.buildHint}>
                {list === 'tiles' ? <FormattedMessage
                    defaultMessage={'Click tiles one after the other: the line goes on from the selected tile. ' +
                        'Dragged tiles snap together.'}
                    description="How to make a route of tiles with a line in the 3D view of the Simulation tab"
                    id="gui.simulation.tilesHint"
                /> : <FormattedMessage
                    defaultMessage={'Drag pieces and parts. They snap together where a green ring shows. ' +
                        'With Shift they move in a straight line.'}
                    description="How to build in the 3D view of the Simulation tab"
                    id="gui.simulation.buildHint"
                />}
            </p>
            <div className={styles.kinds}>
                {Object.keys(LISTS).map(name => (
                    <Tab
                        isOn={list === name}
                        key={name}
                        name={name}
                        onChoose={setList}
                    />
                ))}
            </div>
            {isWorld ? <Slider
                label={intl.formatMessage(messages.room)}
                max={100}
                testId="simulation-room"
                text={intl.formatNumber(light / 100, {style: 'percent'})}
                value={light}
                onValue={handleLight}
            /> : null}
            <div
                aria-label={intl.formatMessage(messages[list])}
                className={styles.pieces}
                role="group"
            >
                {offered.map(use => (
                    <Piece
                        key={use}
                        models={models}
                        use={use}
                        onAdd={onAdd}
                        onDrag={onDragPiece}
                        onDrop={onDropPiece}
                    />
                ))}
            </div>
            {isWorld ? <OwnModel onModel={onModel} /> : null}
        </div>
    );
});

BuildPanel.displayName = 'BuildPanel';
BuildPanel.propTypes = {
    assembly: PropTypes.shape({
        items: PropTypes.arrayOf(PropTypes.object),
        light: PropTypes.number,
        models: PropTypes.objectOf(PropTypes.object)
    }).isRequired,
    canRedo: PropTypes.bool.isRequired,
    canUndo: PropTypes.bool.isRequired,
    /** Whether a tile takes its whole route along */
    isRoute: PropTypes.bool.isRequired,
    items: PropTypes.arrayOf(PropTypes.shape({id: PropTypes.string, name: PropTypes.string})).isRequired,
    moduleOf: PropTypes.func.isRequired,
    onAdd: PropTypes.func.isRequired,
    onChange: PropTypes.func.isRequired,
    onDragPiece: PropTypes.func.isRequired,
    onDropPiece: PropTypes.func.isRequired,
    /** Like onChange, for a change after which the item stands on the floor: the assembly and the item's id */
    onEdit: PropTypes.func.isRequired,
    /** A `Model` of @makerblocks/simulator was read from a file */
    onModel: PropTypes.func.isRequired,
    onRedo: PropTypes.func.isRequired,
    onRoute: PropTypes.func.isRequired,
    onSelect: PropTypes.func.isRequired,
    onUndo: PropTypes.func.isRequired,
    selected: PropTypes.string
};

export default BuildPanel;
