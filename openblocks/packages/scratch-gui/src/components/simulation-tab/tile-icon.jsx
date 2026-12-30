/**
 * OpenBlock / MakerBlocks: a small picture of a tile with a line to follow, as it lies before the robot.
 */
import PropTypes from 'prop-types';
import React, {useEffect, useRef} from 'react';
import {SHAPES, drawPicture} from '@makerblocks/simulator';

import styles from './simulation-tab.css';

const SIDE = 40;
/** Millimetres: a small tile, so that its line is wide enough for a small picture. */
const TILE = 200;

const TileIcon = ({kind}) => {
    const canvas = useRef(null);
    useEffect(() => {
        const context = canvas.current.getContext('2d');
        const {data, height, width} = drawPicture(kind, TILE, TILE, SHAPES[kind].color);
        Object.assign(canvas.current, {height, width});
        if (context) context.putImageData(new ImageData(data, width, height), 0, 0);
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
