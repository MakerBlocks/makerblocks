/**
 * OpenBlock / MakerBlocks: a small picture of a tile with a line to follow, as it lies before the robot.
 */
import PropTypes from 'prop-types';
import React, {useEffect, useRef} from 'react';
import {drawTile} from '@makerblocks/simulator';

import styles from './simulation-tab.css';

const SIDE = 40;
/** Millimetres: a small tile, so that its line is wide enough for a small picture. */
const TILE = 200;
const SHADE = 'rgba(20, 30, 50, 0.28)';

/** What says that a tile is not flat: a ramp gets lighter to its top, a bridge has a shadow at both sides. */
const EXTRAS = {
    'tile-ramp': (context, side) => {
        const shade = context.createLinearGradient(0, side, 0, 0);
        shade.addColorStop(0, SHADE);
        shade.addColorStop(1, 'rgba(20, 30, 50, 0)');
        context.fillStyle = shade;
        context.fillRect(0, 0, side, side);
    },
    'tile-bridge': (context, side, top) => {
        const [from, wide] = [side * 0.22, side * 0.56];
        context.fillStyle = SHADE;
        context.fillRect(from - (side * 0.05), 0, wide + (side * 0.1), side);
        context.drawImage(top, from, 0, wide, side, from, 0, wide, side);
    }
};

const canvasOf = ({data, height, width}, canvas = document.createElement('canvas')) => {
    Object.assign(canvas, {height, width});
    const context = canvas.getContext('2d');
    if (context) context.putImageData(new ImageData(data, width, height), 0, 0);
    return canvas;
};

const TileIcon = ({kind}) => {
    const canvas = useRef(null);
    useEffect(() => {
        const isBridge = kind === 'tile-bridge';
        const {width} = canvasOf(drawTile(kind, TILE, {}, isBridge), canvas.current);
        const context = canvas.current.getContext('2d');
        if (context && EXTRAS[kind]) EXTRAS[kind](context, width, isBridge ? canvasOf(drawTile(kind, TILE)) : null);
    }, [kind]);
    return (
        <canvas
            aria-hidden="true"
            className={styles.tileIcon}
            ref={canvas}
            style={{height: SIDE, width: SIDE}}
        />
    );
};

TileIcon.propTypes = {
    /** One of `TILES` of @makerblocks/simulator */
    kind: PropTypes.string.isRequired
};

export default TileIcon;
