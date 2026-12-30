/**
 * OpenBlock / MakerBlocks: the handles around the selected thing of the 3D view (docs/design-simulation.md), drawn over
 * the canvas: a cone that lifts it, arrows that turn it, squares that change its size, and what a drag of one does.
 * lib/simulation/handles.js says where they are; world-view.jsx has the pointer. The panel does the same by keyboard.
 */
import PropTypes from 'prop-types';
import React, {forwardRef, useCallback, useImperativeHandle, useState} from 'react';
import {defineMessages, useIntl} from 'react-intl';
import {add, scale} from '@makerblocks/simulator';

import styles from './simulation-tab.css';

const messages = defineMessages({
    lift: {
        id: 'gui.simulation.handle.lift',
        defaultMessage: 'Lift it off the table (Shift: in steps of 1 cm)',
        description: 'Tooltip of the handle above the selected thing in the 3D view: dragged, it moves it up and down'
    },
    turn: {
        id: 'gui.simulation.handle.turn',
        defaultMessage: 'Turn it (over the rings in steps, outside them freely)',
        description: 'Tooltip of a round arrow in the 3D view that turns the selected thing. While it is dragged two ' +
            'rings are shown: over them the thing turns in steps of 45 and 15 degrees, outside them freely'
    },
    size: {
        id: 'gui.simulation.handle.size',
        defaultMessage: 'Change its size (Shift: in proportion)',
        description: 'Tooltip of the squares on the selected object of the 3D world, which make it larger or smaller'
    }
});

/** A round arrow with two heads, 22 pixels wide, its open side down. */
const ARROW = 'M-9 5A10 10 0 0 1 9 5M-13 2L-9 6L-5 2M13 2L9 6L5 2';
const CONE = 'M0 -9L7 5A7 3 0 0 1 -7 5Z';
/** How each arrow lies: the one below opens to the thing above it. */
const ROLLS = {bottom: 180, left: -90, right: 90, top: 0};

/** Points of a circle around the middle of a guide, from one angle over so many degrees. */
const arcOf = ({middle, first, second}, radius, from, by) => {
    const steps = Math.max(2, Math.ceil(Math.abs(by) / 6));
    return Array.from({length: steps + 1}, (_, i) => {
        const angle = (from + (by * i / steps)) * Math.PI / 180;
        return add(middle, add(scale(first, Math.cos(angle) * radius), scale(second, Math.sin(angle) * radius)));
    });
};

const pathOf = (points, view, isClosed) => points.map(view.project)
    .map(({x, y}, i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join('') + (isClosed ? 'Z' : '');

const Label = ({at: {x, y}, children}) => (
    <text
        className={styles.guideText}
        data-testid="simulation-guide"
        x={x}
        y={y}
    >
        {children}
    </text>
);
Label.propTypes = {
    at: PropTypes.shape({x: PropTypes.number, y: PropTypes.number}).isRequired,
    children: PropTypes.node
};

/** What is happening: the ring and the angle, or a line and its length. */
const Guide = ({guide, view}) => {
    const intl = useIntl();
    const millimetres = n => intl.formatNumber(n, {style: 'unit', unit: 'millimeter', maximumFractionDigits: 0});
    if (guide.kind === 'size') {
        const {x, y} = view.project(guide.at);
        return <Label at={{x, y: y - 24}}>{guide.shown.map(millimetres).join(' × ')}</Label>;
    }
    if (guide.kind === 'turn') {
        const {by, from, inner, middle, radius, shown, step} = guide;
        const {x, y} = view.project(middle);
        const ring = arcOf(guide, radius, 0, 360);
        return (
            <>
                {radius ? (
                    <>
                        <path
                            className={step === 15 ? styles.ringOn : styles.ring}
                            d={pathOf(ring, view, true)}
                        />
                        <path
                            className={step === 45 ? styles.ringOn : styles.ring}
                            d={pathOf(arcOf(guide, radius * inner, 0, 360), view, true)}
                        />
                        <path
                            className={styles.sector}
                            d={pathOf([middle, ...arcOf(guide, radius, from, by)], view, true)}
                        />
                    </>
                ) : null}
                <Label at={{x, y: y + 5}}>
                    {intl.formatNumber(Math.round(shown), {style: 'unit', unit: 'degree', unitDisplay: 'narrow'})}
                </Label>
            </>
        );
    }
    // a way: up, or over the table to one or two sides
    const lines = guide.kind === 'lift' ? [{from: guide.from, to: guide.to, shown: guide.shown}] : guide.lines;
    return (
        <>
            {lines.map(({from, to, shown}, i) => {
                const [a, b] = [from, to].map(view.project);
                return (
                    <g key={i}>
                        <path
                            className={styles.way}
                            d={`M${a.x} ${a.y}L${b.x} ${b.y}`}
                        />
                        <Label at={{x: (a.x + b.x) / 2, y: (a.y + b.y) / 2}}>{millimetres(shown)}</Label>
                    </g>
                );
            })}
        </>
    );
};
Guide.propTypes = {
    guide: PropTypes.objectOf(PropTypes.any).isRequired,
    view: PropTypes.shape({project: PropTypes.func}).isRequired
};

/**
 * Draws again with each picture of the world: `ref.update()` asks `onLayout` for the handles and the camera.
 */
const WorldHandles = forwardRef(({held, onLayout}, ref) => {
    const intl = useIntl();
    const [shown, setShown] = useState(null);
    const update = useCallback(() => {
        const next = onLayout();
        // the same picture needs no new drawing
        setShown(before => (before && next && before.key === next.key ? before : next));
    }, [onLayout]);
    useImperativeHandle(ref, () => ({update}), [update]);
    if (!shown) return null;
    const {guide, handles, view} = shown;
    const seen = held ? handles.filter(({name}) => name === held) : handles;
    return (
        <svg
            aria-hidden="true"
            className={styles.handles}
            data-testid="simulation-handles"
        >
            {guide ? (
                <Guide
                    guide={guide}
                    view={view}
                />
            ) : null}
            {seen.map(({kind, name, side, x, y}) => (
                <g
                    className={name === held ? styles.handleHeld : styles.handle}
                    data-handle={name}
                    key={name}
                    transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}
                >
                    <title>{intl.formatMessage(messages[kind])}</title>
                    <circle
                        className={styles.reach}
                        r={kind === 'size' ? 9 : 16}
                    />
                    {kind === 'size' ? (
                        <rect
                            height="9"
                            width="9"
                            x="-4.5"
                            y="-4.5"
                        />
                    ) : null}
                    {kind === 'lift' ? <path d={CONE} /> : null}
                    {kind === 'turn' ? (
                        <g transform={`rotate(${ROLLS[side]})`}>
                            <path
                                className={styles.arrowEdge}
                                d={ARROW}
                            />
                            <path
                                className={styles.arrow}
                                d={ARROW}
                            />
                        </g>
                    ) : null}
                </g>
            ))}
        </svg>
    );
});
WorldHandles.displayName = 'WorldHandles';
WorldHandles.propTypes = {
    /** The handle that is being dragged */
    held: PropTypes.string,
    /** Gives `{key, handles, guide, view}`, or null for nothing; the same key is the same picture */
    onLayout: PropTypes.func.isRequired
};

export default WorldHandles;
