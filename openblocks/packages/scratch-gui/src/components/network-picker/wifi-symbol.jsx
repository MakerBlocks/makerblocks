/**
 * OpenBlock / MakerBlocks: the Wi-Fi symbol of a network: its lower parts lit as far as the signal goes, a padlock on
 * a network that asks for a password, and crossed out when the board does not find it.
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';

import styles from './network-picker.css';

const ARCS = ['M8.2 14.6a5.4 5.4 0 0 1 7.6 0', 'M5.2 11.4a9.6 9.6 0 0 1 13.6 0', 'M2.2 8.2a13.9 13.9 0 0 1 19.6 0'];

const WifiSymbol = ({gone, level, secured}) => (
    <svg
        aria-hidden="true"
        className={styles.symbol}
        data-gone={gone}
        data-level={gone ? 0 : level}
        data-secured={secured}
        data-testid="wifi-symbol"
        viewBox="0 0 26 24"
    >
        <circle
            className={classNames(styles.dot, {[styles.lit]: !gone})}
            cx="12"
            cy="18.4"
            r="2"
        />
        {ARCS.map((arc, i) => (
            <path
                className={classNames(styles.arc, {[styles.lit]: !gone && level > i + 1})}
                d={arc}
                key={arc}
            />
        ))}
        {gone ? (
            <React.Fragment>
                <path
                    className={styles.crossEdge}
                    d="M4 21L20 3"
                />
                <path
                    className={styles.cross}
                    d="M4 21L20 3"
                />
            </React.Fragment>
        ) : null}
        {secured && !gone ? (
            <g>
                <rect
                    className={styles.lockEdge}
                    height="11.5"
                    rx="2"
                    width="10"
                    x="16"
                    y="12.5"
                />
                <path
                    className={styles.shackle}
                    d="M19 18v-1.8a2 2 0 0 1 4 0V18"
                />
                <rect
                    className={styles.lock}
                    height="5.4"
                    rx="1"
                    width="7"
                    x="17.5"
                    y="17.6"
                />
            </g>
        ) : null}
    </svg>
);
WifiSymbol.propTypes = {
    gone: PropTypes.bool,
    level: PropTypes.number,
    secured: PropTypes.bool
};

export default WifiSymbol;
