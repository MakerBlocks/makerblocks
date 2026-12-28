/**
 * OpenBlock / MakerBlocks: a My Block drawn from its signature, for the lists of the archive dialogs. A block that
 * the project cannot hold has no definition here to be drawn from, so this is no Blockly block.
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';

import styles from './my-blocks-archive.css';

const MyBlockShape = ({parts}) => (
    <span
        className={styles.shape}
        data-testid="my-block-shape"
    >
        {parts.map((part, i) => (part.type === 'label' ? (
            <span key={i}>{part.text}</span>
        ) : (
            <span
                className={classNames(styles.input, {[styles.boolean]: part.type === 'boolean'})}
                key={i}
            >
                {part.text}
            </span>
        )))}
    </span>
);

MyBlockShape.propTypes = {
    parts: PropTypes.arrayOf(PropTypes.shape({
        text: PropTypes.string,
        type: PropTypes.oneOf(['label', 'value', 'boolean'])
    })).isRequired
};

export default MyBlockShape;
