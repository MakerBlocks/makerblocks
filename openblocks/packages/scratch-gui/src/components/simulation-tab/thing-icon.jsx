/**
 * OpenBlock / MakerBlocks: a small picture of an object of the simulated world: the outline of each of its bodies.
 */
import PropTypes from 'prop-types';
import React from 'react';
import {pictureOf} from '@makerblocks/simulator';

import styles from './simulation-tab.css';

const WIDTH = 56;
const HEIGHT = 26;
const EDGE = 2;

/** The outline of some points in a plane, one corner after the other. */
const outline = points => {
    const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = list => {
        const line = [];
        list.forEach(point => {
            const isInside = () => {
                const [a, b] = line.slice(-2);
                return ((b[0] - a[0]) * (point[1] - a[1])) - ((b[1] - a[1]) * (point[0] - a[0])) <= 0;
            };
            while (line.length > 1 && isInside()) line.pop();
            line.push(point);
        });
        return line.slice(0, -1);
    };
    return [...half(sorted), ...half(sorted.reverse())];
};

const ThingIcon = ({module}) => {
    const {bodies, width} = pictureOf(module);
    const [, height] = module.size;
    const scale = Math.min((WIDTH - (EDGE * 2)) / width, (HEIGHT - (EDGE * 2)) / Math.max(1, height));
    const place = ([x, y]) => [(WIDTH / 2) + (x * scale), HEIGHT - EDGE - (y * scale)];
    return (
        <svg
            aria-hidden="true"
            height={HEIGHT}
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            width={WIDTH}
        >
            {bodies.map(({color, points, round}, i) => {
                if (!round) {
                    return (<polygon
                        className={styles.outline}
                        fill={color}
                        key={i}
                        points={outline(points.map(place)).join(' ')}
                    />);
                }
                const [x, y] = place(points[0]);
                return (<circle
                    className={styles.outline}
                    cx={x}
                    cy={y}
                    fill={color}
                    key={i}
                    r={round * scale / 2}
                />);
            })}
        </svg>
    );
};

ThingIcon.propTypes = {
    /** The module of the object (`Module` of @makerblocks/simulator) */
    module: PropTypes.shape({
        shape: PropTypes.arrayOf(PropTypes.object).isRequired,
        size: PropTypes.arrayOf(PropTypes.number).isRequired
    }).isRequired
};

export default ThingIcon;
