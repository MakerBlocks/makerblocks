/**
 * OpenBlock / MakerBlocks: what the constructor's panel in the Simulation tab's 3D view has for tiles
 * (docs/design-simulation.md): the look of the selected one or of its route, courses, the robot's place, and paper.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useMemo, useState} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';
import {
    COURSES, FLAT, LOOK_COLORS, SHAPES, TILES, TILE_LIMITS, TILE_MARKERS, WALL, WALL_HEIGHT, WALL_LIMITS, cellsOf,
    changeItem, changeTile, dressTiles, layCourse, linkedTiles, putRobot, readShapeUse, resizeRoute, robotOf, shapeUse,
    tilesOf
} from '@makerblocks/simulator';

import {countSheets, printTiles, sheetsOf} from '../../lib/simulation/print-tiles';
import {ColorField, Measure, WALLS} from './panel-fields.jsx';
import pieceName from './piece-names';
import styles from './simulation-tab.css';

const messages = defineMessages({
    tile: {
        id: 'gui.simulation.tile',
        defaultMessage: 'Tile',
        description: 'Label of the menu that makes another kind of tile of the selected one: a curve, a crossing, …'
    },
    look: {
        id: 'gui.simulation.tileLook',
        defaultMessage: 'Look',
        description: 'Label of the menu that says whether a tile shows a line, a road, or has walls'
    },
    marker: {
        id: 'gui.simulation.tileMarker',
        defaultMessage: 'Green turn marker',
        description: 'Label of the menu for a green square before a crossing that tells a robot which way to go'
    },
    line: {
        id: 'gui.simulation.colorOfLine',
        defaultMessage: 'Line color',
        description: 'Label of the colors for the line that is drawn on a tile'
    },
    road: {
        id: 'gui.simulation.colorOfRoad',
        defaultMessage: 'Road color',
        description: 'Label of the colors for the road that is drawn on a tile'
    },
    ground: {
        id: 'gui.simulation.colorOfGround',
        defaultMessage: 'Ground color',
        description: 'Label of the colors for the ground of a tile, beside its line or road'
    },
    wall: {
        id: 'gui.simulation.colorOfWalls',
        defaultMessage: 'Wall color',
        description: 'Label of the colors for the walls of a tile'
    },
    square: {
        id: 'gui.simulation.colorOfSquare',
        defaultMessage: 'Square color',
        description: 'Label of the colors for the square on a start, a finish or a color field tile'
    },
    course: {
        id: 'gui.simulation.course',
        defaultMessage: 'Ready-made course',
        description: 'Label of the menu of courses for a robot, made of tiles: a ring, a maze, random ones'
    },
    noRobot: {
        id: 'gui.simulation.noRobot',
        defaultMessage: 'There is no robot with motors in the world yet.',
        description: 'Why the button that puts the robot on a tile cannot be used'
    },
    sheet: {
        id: 'gui.simulation.sheet',
        defaultMessage: 'Tile {tile} of {tiles}, sheet {sheet} of {sheets}',
        description: 'Printed on each sheet of paper with a part of a tile, so that the sheets can be put together'
    },
    ruler: {
        id: 'gui.simulation.ruler',
        defaultMessage: 'Print at 100%: this line is 10 cm long.',
        description: 'Printed beside a line on each sheet of paper with a part of a tile'
    }
});
const looks = defineMessages({
    line: {
        id: 'gui.simulation.tileLook.line',
        defaultMessage: 'Line',
        description: 'A look of tiles: with a line that a robot follows'
    },
    road: {
        id: 'gui.simulation.tileLook.road',
        defaultMessage: 'Road',
        description: 'A look of tiles: with a road that has lanes'
    },
    walls: {
        id: 'gui.simulation.tileLook.walls',
        defaultMessage: 'Walls',
        description: 'A look of tiles: walls stand on both sides of the way, as in a maze, and there is no line'
    },
    both: {
        id: 'gui.simulation.tileLook.both',
        defaultMessage: 'Line and walls',
        description: 'A look of tiles: a line that a robot follows between walls'
    }
});
const markers = defineMessages({
    none: {
        id: 'gui.simulation.tileMarker.none',
        defaultMessage: 'None',
        description: 'No green square before the crossing of a tile'
    },
    left: {
        id: 'gui.simulation.tileMarker.left',
        defaultMessage: 'Turn left',
        description: 'A green square before the crossing of a tile tells the robot to turn left'
    },
    right: {
        id: 'gui.simulation.tileMarker.right',
        defaultMessage: 'Turn right',
        description: 'A green square before the crossing of a tile tells the robot to turn right'
    },
    both: {
        id: 'gui.simulation.tileMarker.both',
        defaultMessage: 'Turn back',
        description: 'Two green squares before the crossing of a tile tell the robot to go back'
    }
});
const courses = defineMessages({
    ring: {
        id: 'gui.simulation.course.ring',
        defaultMessage: 'Ring',
        description: 'A course of tiles for a robot that goes round'
    },
    eight: {
        id: 'gui.simulation.course.eight',
        defaultMessage: 'Figure eight with a bridge',
        description: 'A course of tiles for a robot in the shape of an 8: it crosses itself on a bridge'
    },
    challenge: {
        id: 'gui.simulation.course.challenge',
        defaultMessage: 'Challenge',
        description: 'A difficult course of tiles for a robot, with gaps and crossings'
    },
    easy: {
        id: 'gui.simulation.course.easy',
        defaultMessage: 'Random, easy',
        description: 'A course of tiles for a robot that is another one each time'
    },
    medium: {
        id: 'gui.simulation.course.medium',
        defaultMessage: 'Random, medium',
        description: 'A course of tiles for a robot that is another one each time'
    },
    hard: {
        id: 'gui.simulation.course.hard',
        defaultMessage: 'Random, hard',
        description: 'A course of tiles for a robot that is another one each time'
    },
    maze: {
        id: 'gui.simulation.course.maze',
        defaultMessage: 'Random maze',
        description: 'A maze of tiles for a robot that is another one each time'
    }
});

/** What each look is: what is drawn, and whether walls stand on it. */
const LOOKS = {
    line: {look: 'line', hasWalls: false},
    road: {look: 'road', hasWalls: false},
    walls: {look: 'bare', hasWalls: true},
    both: {look: 'line', hasWalls: true}
};
const COLORS = ['#16181d', '#ffffff', '#3f444c', '#e0443a', '#f5b700', '#2fa84f', '#2f7de1', '#8b5cf6'];
const nothing = {};

const Choice = ({label, names, options, testId, value, onChoose}) => {
    const intl = useIntl();
    const handleChange = useCallback(event => onChoose(event.target.value), [onChoose]);
    return (
        <label className={styles.selected}>
            {label}
            <select
                data-testid={testId}
                value={value}
                onChange={handleChange}
            >
                {options.map(option => (
                    <option
                        key={option}
                        value={option}
                    >
                        {names ? intl.formatMessage(names[option]) : pieceName(intl, shapeUse(option))}
                    </option>
                ))}
            </select>
        </label>
    );
};
Choice.propTypes = {
    label: PropTypes.string.isRequired,
    /** The options' names; tiles when not given */
    names: PropTypes.objectOf(PropTypes.object),
    onChoose: PropTypes.func.isRequired,
    options: PropTypes.arrayOf(PropTypes.string).isRequired,
    testId: PropTypes.string.isRequired,
    value: PropTypes.string.isRequired
};

const styleFor = (name, high = WALL_HEIGHT) => {
    const {look, hasWalls} = LOOKS[name];
    return {look, high: hasWalls ? Math.max(high, WALL_LIMITS[0]) : FLAT};
};

/** What can be chosen about a tile: which one it is, how it looks, and how large its route is. */
const TileSettings = ({assembly, isRoute, item, moduleOf, onChange, onEdit, onRoute}) => {
    const intl = useIntl();
    const {id, use, colors = nothing, look = 'line', marker = 'none'} = item;
    const {kind, size} = readShapeUse(use);
    const [side, high] = size;
    const {canMark, field, walls} = TILES[kind];
    const linked = useMemo(() => linkedTiles(assembly, id), [assembly, id]);
    const dress = useCallback(style => onEdit(dressTiles(assembly, isRoute ? linked : [id], style), id),
        [assembly, id, isRoute, linked, onEdit]);
    const handleKind = useCallback(next => onEdit(changeTile(assembly, id, next), id), [assembly, id, onEdit]);
    const handleSide = useCallback((_, wide) => onEdit(resizeRoute(assembly, id, wide), id), [assembly, id, onEdit]);
    const handleRoute = useCallback(event => onRoute(event.target.checked), [onRoute]);
    const handleLook = useCallback(name => dress(styleFor(name, high > FLAT ? high : WALL_HEIGHT)), [dress, high]);
    const handleHeight = useCallback((_, next) => dress({high: next}), [dress]);
    const handleLine = useCallback(line => dress({colors: {line}}), [dress]);
    const handleGround = useCallback(ground => dress({colors: {ground}}), [dress]);
    const handleWall = useCallback(wall => dress({colors: {wall}}), [dress]);
    const handleSquare = useCallback(color => onEdit(changeItem(assembly, id, {color}), id), [assembly, id, onEdit]);
    const handleMarker = useCallback(next => {
        const {marker: _, ...rest} = item;
        const items = assembly.items.map(other => (other === item ?
            Object.assign(rest, TILE_MARKERS.includes(next) ? {marker: next} : null) : other));
        onEdit(Object.assign({}, assembly, {items}), id);
    }, [assembly, id, item, onEdit]);
    const line = colors.line || LOOK_COLORS[look].line;
    const ground = colors.ground || LOOK_COLORS[look].ground;
    const handleSwap = useCallback(() => dress({colors: {line: ground, ground: line}}), [dress, ground, line]);
    const handleRobot = useCallback(() => onChange(putRobot(assembly, id, moduleOf)),
        [assembly, id, moduleOf, onChange]);
    const hasRobot = useMemo(() => robotOf(assembly, moduleOf) !== null, [assembly, moduleOf]);
    const isBare = look === 'bare';
    const hasWalls = high > FLAT;
    const shown = Object.keys(LOOKS).find(name => LOOKS[name].look === look && LOOKS[name].hasWalls === hasWalls) ||
        (isBare ? 'walls' : look);
    return (
        <>
            <Choice
                label={intl.formatMessage(messages.tile)}
                options={Object.keys(TILES)}
                testId="simulation-tile"
                value={kind}
                onChoose={handleKind}
            />
            <button
                className={styles.action}
                data-testid="simulation-robot"
                disabled={!hasRobot}
                title={hasRobot ? null : intl.formatMessage(messages.noRobot)}
                type="button"
                onClick={handleRobot}
            >
                <FormattedMessage
                    defaultMessage="Put the robot here"
                    description="Button that puts the robot of the 3D world on the selected tile, facing along its line"
                    id="gui.simulation.robotHere"
                />
            </button>
            <label className={styles.fixed}>
                <input
                    checked={isRoute}
                    data-testid="simulation-route"
                    type="checkbox"
                    onChange={handleRoute}
                />
                <FormattedMessage
                    defaultMessage="Whole route ({count, plural, one {# tile} other {# tiles}})"
                    description={'Checkbox: dragging, turning, removing or coloring the selected tile does the same ' +
                        'with all tiles that lie side by side with it'}
                    id="gui.simulation.wholeRoute"
                    values={{count: linked.length}}
                />
            </label>
            <Choice
                label={intl.formatMessage(messages.look)}
                names={looks}
                options={Object.keys(LOOKS)}
                testId="simulation-look"
                value={shown}
                onChoose={handleLook}
            />
            {canMark && look === 'line' ? <Choice
                label={intl.formatMessage(messages.marker)}
                names={markers}
                options={['none', ...TILE_MARKERS]}
                testId="simulation-marker"
                value={marker}
                onChoose={handleMarker}
            /> : null}
            <div className={styles.measures}>
                <Measure
                    index={0}
                    limits={TILE_LIMITS}
                    value={side / cellsOf(kind)}
                    onMeasure={handleSide}
                />
                {high > FLAT ? <Measure
                    index={WALLS}
                    limits={WALL_LIMITS}
                    value={high}
                    onMeasure={handleHeight}
                /> : null}
            </div>
            {isBare ? null : <ColorField
                colors={COLORS}
                label={intl.formatMessage(look === 'road' ? messages.road : messages.line)}
                value={line}
                onChoose={handleLine}
            />}
            <ColorField
                colors={COLORS}
                label={intl.formatMessage(messages.ground)}
                value={ground}
                onChoose={handleGround}
            />
            {isBare ? null : <button
                className={styles.action}
                type="button"
                onClick={handleSwap}
            >
                <FormattedMessage
                    defaultMessage="Swap the two colors"
                    description="Button that makes a white line on black ground of a black line on white ground"
                    id="gui.simulation.swapColors"
                />
            </button>}
            {walls && high > FLAT ? <ColorField
                colors={COLORS}
                label={intl.formatMessage(messages.wall)}
                value={colors.wall || WALL}
                onChoose={handleWall}
            /> : null}
            {field ? <ColorField
                colors={COLORS}
                label={intl.formatMessage(messages.square)}
                value={item.color || SHAPES[kind].color}
                onChoose={handleSquare}
            /> : null}
        </>
    );
};
TileSettings.propTypes = {
    assembly: PropTypes.shape({items: PropTypes.arrayOf(PropTypes.object)}).isRequired,
    isRoute: PropTypes.bool.isRequired,
    item: PropTypes.shape({
        color: PropTypes.string,
        colors: PropTypes.objectOf(PropTypes.string),
        id: PropTypes.string,
        look: PropTypes.string,
        marker: PropTypes.string,
        use: PropTypes.string
    }).isRequired,
    moduleOf: PropTypes.func.isRequired,
    onChange: PropTypes.func.isRequired,
    onEdit: PropTypes.func.isRequired,
    onRoute: PropTypes.func.isRequired
};

/** What can be done with all tiles: another course, the robot at its start, and paper. */
const TileTools = ({assembly, moduleOf, onChange, onCourse}) => {
    const intl = useIntl();
    const [course, setCourse] = useState(COURSES[0]);
    const [look, setLook] = useState('line');
    const tiles = useMemo(() => tilesOf(assembly), [assembly]);
    const start = tiles.find(({kind}) => kind === 'tile-start');
    const hasRobot = useMemo(() => robotOf(assembly, moduleOf) !== null, [assembly, moduleOf]);
    const handleLay = useCallback(() => {
        const [first] = tiles;
        const cell = first ? first.side / cellsOf(first.kind) : null;
        const {assembly: laid, id} = layCourse(assembly, course,
            Object.assign({style: styleFor(look)}, cell ? {cell} : null), moduleOf);
        onCourse(laid, id);
    }, [assembly, course, look, moduleOf, onCourse, tiles]);
    const handleRobot = useCallback(() => onChange(putRobot(assembly, start.id, moduleOf)),
        [assembly, moduleOf, onChange, start]);
    const sheets = useMemo(() => countSheets(assembly), [assembly]);
    const handlePrint = useCallback(() => printTiles(assembly, {
        ruler: intl.formatMessage(messages.ruler),
        sheet: values => intl.formatMessage(messages.sheet, values)
    }), [assembly, intl]);
    return (
        <details className={styles.tools}>
            <summary data-testid="simulation-courses">
                <FormattedMessage
                    defaultMessage="Courses, start and paper"
                    description="Opens the part of the panel with ready-made courses, the robot's start and printing"
                    id="gui.simulation.tileTools"
                />
            </summary>
            <Choice
                label={intl.formatMessage(messages.course)}
                names={courses}
                options={[...COURSES]}
                testId="simulation-course"
                value={course}
                onChoose={setCourse}
            />
            <Choice
                label={intl.formatMessage(messages.look)}
                names={looks}
                options={Object.keys(LOOKS)}
                testId="simulation-course-look"
                value={look}
                onChoose={setLook}
            />
            <div className={styles.actions}>
                <button
                    className={styles.action}
                    data-testid="simulation-lay"
                    type="button"
                    onClick={handleLay}
                >
                    {tiles.length ? <FormattedMessage
                        defaultMessage="Replace the tiles by it"
                        description="Button that removes all tiles of the 3D world and lays the chosen course"
                        id="gui.simulation.replaceCourse"
                    /> : <FormattedMessage
                        defaultMessage="Lay it"
                        description="Button that lays the chosen course of tiles in the 3D world"
                        id="gui.simulation.layCourse"
                    />}
                </button>
                {start ? <button
                    className={styles.action}
                    data-testid="simulation-to-start"
                    disabled={!hasRobot}
                    title={hasRobot ? null : intl.formatMessage(messages.noRobot)}
                    type="button"
                    onClick={handleRobot}
                >
                    <FormattedMessage
                        defaultMessage="Put the robot on the start"
                        description="Button that puts the robot of the 3D world on the start tile, along its line"
                        id="gui.simulation.robotToStart"
                    />
                </button> : null}
                {tiles.length ? <button
                    className={styles.action}
                    data-testid="simulation-print"
                    type="button"
                    onClick={handlePrint}
                >
                    <FormattedMessage
                        defaultMessage="Print in real size ({count, plural, one {# sheet} other {# sheets}})"
                        description="Button that prints all tiles on paper, as large as they are in the 3D world"
                        id="gui.simulation.printTiles"
                        values={{count: sheets}}
                    />
                </button> : null}
            </div>
            {tiles.some(({side}) => side > sheetsOf.WIDE) ? <p className={styles.buildHint}>
                <FormattedMessage
                    defaultMessage="A tile of up to {size} mm fits on one sheet of paper."
                    description="Beside the button that prints tiles: a smaller width takes less paper"
                    id="gui.simulation.printHint"
                    values={{size: sheetsOf.WIDE}}
                />
            </p> : null}
        </details>
    );
};
TileTools.propTypes = {
    assembly: PropTypes.shape({items: PropTypes.arrayOf(PropTypes.object)}).isRequired,
    moduleOf: PropTypes.func.isRequired,
    onChange: PropTypes.func.isRequired,
    onCourse: PropTypes.func.isRequired
};

export {TileSettings, TileTools};
