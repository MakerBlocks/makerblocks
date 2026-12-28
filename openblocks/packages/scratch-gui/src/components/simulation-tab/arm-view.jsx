/**
 * OpenBlock / MakerBlocks: what turns with a servo's spindle in a flat drawing (docs/design-simulation.md), such as a
 * leg, for a module whose file says what that is.
 */
import PropTypes from 'prop-types';
import React from 'react';

import {armOutlines} from '../../lib/simulation/sides';
import styles from './simulation-tab.css';

const ArmView = ({angle, side, spot}) => (
    <g data-angle={Math.round(angle)}>
        {armOutlines(spot, angle - 90, side).map(({color, points}, i) => (
            <polygon
                className={styles.outline}
                fill={color}
                key={i}
                points={points.map(point => point.map(n => n.toFixed(2)).join(',')).join(' ')}
            />
        ))}
    </g>
);
ArmView.propTypes = {
    /** The servo's angle, in degrees */
    angle: PropTypes.number.isRequired,
    side: PropTypes.string.isRequired,
    spot: PropTypes.objectOf(PropTypes.any).isRequired
};

export default ArmView;
