/**
 * OpenBlock / MakerBlocks: the holes of a breadboard as the Wiring tab draws them (docs/design-wiring.md
 * "Breadboards"), and what lights up under the pointer: the holes that are joined, with the names of the row and the
 * column. A breadboard has hundreds of holes, so the ones at rest are one path, and only what is pointed at is drawn on
 * its own.
 */
import PropTypes from 'prop-types';
import React, {useMemo} from 'react';
import {holesOf} from '@makerblocks/boards';

const HOLE = 0.5;
const STRIP = 0.86;
const LIT = '#5ec8ff';

/** The place around some holes, `size` wide where they are one row. */
const boxOf = (places, size) => {
    const [xs, ys] = ['x', 'y'].map(axis => places.map(place => place[axis]));
    const [left, top] = [Math.min(...xs) - (size / 2), Math.min(...ys) - (size / 2)];
    return {x: left, y: top, width: Math.max(...xs) + (size / 2) - left, height: Math.max(...ys) + (size / 2) - top};
};

const squares = (places, down = 0) => places.map(({x, y}) => (
    `M${x - (HOLE / 2)} ${y - (HOLE / 2) + down}h${HOLE}v${HOLE}h${-HOLE}z`)).join('');

/** The holes at rest. */
const HoleFaces = React.memo(({layout, part}) => {
    const places = holesOf(part).map(id => layout.pins[id]);
    return (
        <g
            pointerEvents="none"
            strokeLinejoin="round"
            strokeWidth={0.12}
        >
            <path
                d={squares(places, 0.06)}
                fill="#4a5d7c"
                stroke="#4a5d7c"
            />
            <path
                d={squares(places)}
                fill="#0c131d"
                stroke="#0c131d"
            />
        </g>
    );
});
HoleFaces.displayName = 'HoleFaces';
HoleFaces.propTypes = {
    layout: PropTypes.shape({pins: PropTypes.objectOf(PropTypes.object)}).isRequired,
    part: PropTypes.objectOf(PropTypes.any).isRequired
};

/** What the pointer meets: one target for each hole that no part lies on. */
const HoleTargets = React.memo(({hidden, instanceId, layout, part}) => {
    const covered = new Set(hidden);
    return (
        <g fill="transparent">
            {holesOf(part).filter(id => !covered.has(id))
                .map(id => (
                    <rect
                        key={id}
                        x={layout.pins[id].x - 0.42}
                        y={layout.pins[id].y - 0.42}
                        width={0.84}
                        height={0.84}
                        cursor="crosshair"
                        data-pin={`${instanceId}:${id}`}
                    />
                ))}
        </g>
    );
});
HoleTargets.displayName = 'HoleTargets';
HoleTargets.propTypes = {
    hidden: PropTypes.arrayOf(PropTypes.string),
    instanceId: PropTypes.string.isRequired,
    layout: HoleFaces.propTypes.layout,
    part: HoleFaces.propTypes.part
};

const NAMED = /^([a-j])(\d+)$/;

/** The names of the hole's row and column, at the edges of the board. */
const HoleNames = ({hole, layout, part}) => {
    const [, row, column] = NAMED.exec(hole) || [];
    if (!row) return null;
    const rowPins = part.headers.find(({pins}) => pins.includes(hole)).pins.map(id => layout.pins[id]);
    const strip = part.internal.find(ids => ids.includes(hole)).map(id => layout.pins[id]);
    const [first, last] = [rowPins[0], rowPins[rowPins.length - 1]];
    const step = {x: Math.sign(last.x - first.x), y: Math.sign(last.y - first.y)};
    const middle = {x: layout.width / 2, y: layout.height / 2};
    const far = place => Math.hypot(place.x - middle.x, place.y - middle.y);
    const [outer, next] = far(strip[0]) > far(strip[strip.length - 1]) ? strip : [...strip].reverse();
    const names = [
        {text: row, x: first.x - (0.96 * step.x), y: first.y - (0.96 * step.y)},
        {text: row, x: last.x + (0.96 * step.x), y: last.y + (0.96 * step.y)},
        {text: column, x: outer.x + (0.94 * (outer.x - next.x)), y: outer.y + (0.94 * (outer.y - next.y))}
    ];
    return (
        <React.Fragment>
            <rect
                {...boxOf([first, last], 1)}
                fill={LIT}
                fillOpacity={0.12}
            />
            {names.map(({text, x, y}, i) => (
                <g key={i}>
                    <rect
                        x={x - 0.46}
                        y={y - 0.38}
                        width={0.92}
                        height={0.76}
                        rx={0.24}
                        fill={LIT}
                    />
                    <text
                        x={x}
                        y={y}
                        dy="0.35em"
                        fill="#10202f"
                        fontSize={0.58}
                        fontWeight="bold"
                        textAnchor="middle"
                    >
                        {text}
                    </text>
                </g>
            ))}
        </React.Fragment>
    );
};
HoleNames.propTypes = {
    hole: PropTypes.string.isRequired,
    layout: HoleFaces.propTypes.layout,
    part: HoleFaces.propTypes.part
};

/** What is lit: the strips of the holes that are joined to something pointed at, and the hole under the pointer. */
const HoleGuide = ({holes, hot, layout, part}) => {
    const strips = useMemo(() => {
        const lit = new Set(holes);
        return part.internal.filter(ids => ids.some(id => lit.has(id)));
    }, [holes, part]);
    return (
        <g
            data-transient
            pointerEvents="none"
        >
            {hot ? (
                <HoleNames
                    hole={hot}
                    layout={layout}
                    part={part}
                />
            ) : null}
            {strips.map(ids => (
                <rect
                    key={ids[0]}
                    data-strip={ids[0]}
                    {...boxOf(ids.map(id => layout.pins[id]), STRIP)}
                    rx={0.3}
                    fill={LIT}
                    fillOpacity={0.28}
                    stroke={LIT}
                    strokeWidth={0.07}
                />
            ))}
            <path
                d={squares(strips.flat().map(id => layout.pins[id]))}
                fill="#0c131d"
            />
            {hot ? (
                <rect
                    {...boxOf([layout.pins[hot]], 0.62)}
                    rx={0.14}
                    fill={LIT}
                    stroke="#ffffff"
                    strokeWidth={0.08}
                />
            ) : null}
        </g>
    );
};
HoleGuide.propTypes = {
    /** The holes whose strips are lit */
    holes: PropTypes.arrayOf(PropTypes.string).isRequired,
    /** The hole under the pointer */
    hot: PropTypes.string,
    layout: HoleFaces.propTypes.layout,
    part: HoleFaces.propTypes.part
};

/**
 * @param {object} part - a part definition
 * @param {string} id - one of its pins
 * @returns {boolean} whether the pin is a hole whose name lights up at the board's edges
 */
const isNamedHole = (part, id) => NAMED.test(id) && holesOf(part).includes(id);

export {HoleFaces, HoleGuide, HoleTargets, isNamedHole};
