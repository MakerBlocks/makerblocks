/**
 * OpenBlock / MakerBlocks: the fields that the constructor's panel in the Simulation tab's 3D view is made of.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {defineMessages, useIntl} from 'react-intl';

import styles from './simulation-tab.css';

const messages = defineMessages({
    color: {
        id: 'gui.simulation.pieceColor',
        defaultMessage: 'Color {color}',
        description: 'Accessibility label of a button that gives a building piece this color; {color} is its code'
    },
    ownColor: {
        id: 'gui.simulation.ownColor',
        defaultMessage: 'Another color…',
        description: 'Label of the field that opens the color picker of the browser, for any color'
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
    wall: {
        id: 'gui.simulation.wallHeight',
        defaultMessage: 'Walls, height (mm)',
        description: 'Label of the field for how high the walls of a tile are, in the 3D world'
    },
    above: {
        id: 'gui.simulation.above',
        defaultMessage: 'Above the table (mm)',
        description: 'Label of the field for how high the selected thing of the 3D world is above the table'
    }
});
const MEASURES = [measures.width, measures.height, measures.depth, measures.longest, measures.above, measures.wall];
/** The measures after width, height and depth. */
const LONGEST = 3;
const ABOVE = 4;
const WALLS = 5;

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

/** Any color, taken when the picker is closed: until then it changes with every move of the mouse. */
const OwnColor = ({value, onChoose}) => {
    const intl = useIntl();
    const input = useRef(null);
    const latest = useRef(onChoose);
    latest.current = onChoose;
    useEffect(() => {
        const field = input.current;
        const take = () => latest.current(field.value);
        // React's own onChange is the event of every move
        field.addEventListener('change', take);
        return () => field.removeEventListener('change', take);
    }, []);
    useEffect(() => {
        input.current.value = value;
    }, [value]);
    return (
        <input
            aria-label={intl.formatMessage(messages.ownColor)}
            className={styles.ownColor}
            ref={input}
            title={intl.formatMessage(messages.ownColor)}
            type="color"
        />
    );
};
OwnColor.propTypes = {onChoose: PropTypes.func.isRequired, value: PropTypes.string.isRequired};

/** A color with its name: some to choose from, and any other. */
const ColorField = ({colors, label, value, onChoose}) => (
    <div
        aria-label={label}
        className={styles.colorField}
        role="group"
    >
        <span>{label}</span>
        <div className={styles.swatches}>
            {colors.map(color => (
                <Swatch
                    color={color}
                    isOn={color === value}
                    key={color}
                    onChoose={onChoose}
                />
            ))}
            <OwnColor
                value={value}
                onChoose={onChoose}
            />
        </div>
    </div>
);
ColorField.propTypes = {
    colors: PropTypes.arrayOf(PropTypes.string).isRequired,
    label: PropTypes.string.isRequired,
    onChoose: PropTypes.func.isRequired,
    value: PropTypes.string.isRequired
};

export {ABOVE, ColorField, LONGEST, Measure, Swatch, WALLS};
