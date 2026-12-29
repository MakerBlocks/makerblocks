/**
 * OpenBlock / MakerBlocks: "Which part does this go with?" An extension imported from MakeCode brings no part to
 * wire and simulate. The window offers the parts of the catalogue that come closest, each with why, and a plain block.
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback} from 'react';
import {defineMessages, useIntl} from 'react-intl';

import dialogStyles from '../device-library/add-board-modal.css';
import styles from './part-choice-window.css';

const messages = defineMessages({
    title: {
        id: 'gui.packLibrary.part.title',
        defaultMessage: 'Which part does this go with?',
        description: 'Title of the window that asks which part an imported extension is for'
    },
    help: {
        id: 'gui.packLibrary.part.help',
        defaultMessage: '{name} brings blocks, but no part to wire and simulate. Choose what comes closest.',
        description: 'Window that asks which part an imported extension is for; name of the extension'
    },
    chip: {
        id: 'gui.packLibrary.part.chip',
        defaultMessage: 'The extension names {detail}: its blocks should work with this part.',
        description: 'Why a part is offered for an imported extension: the same chip; detail is the chip (VL53L0X)'
    },
    address: {
        id: 'gui.packLibrary.part.address',
        defaultMessage: 'Has the same I2C address, {detail}, but may be another chip. Then its readings are wrong.',
        description: 'Why a part is offered for an imported extension: the same address; detail is the address (0x29)'
    },
    kind: {
        id: 'gui.packLibrary.part.kind',
        defaultMessage: 'The same kind of part, but another chip: readings may be wrong, or the program stops.',
        description: 'Why a part is offered for an imported extension: only its kind (a distance sensor) is the same'
    },
    plain: {
        id: 'gui.packLibrary.part.plain',
        defaultMessage: 'A solid block with pins. It takes everything, and all its readings are 0.',
        description: 'What the plain block in place of an unknown module does in the simulation'
    },
    current: {
        id: 'gui.packLibrary.part.current',
        defaultMessage: 'on the Wiring tab now',
        description: 'Beside the part chosen for an imported extension earlier'
    },
    later: {
        id: 'gui.packLibrary.part.later',
        defaultMessage: 'Not now',
        description: 'Button that closes the window without choosing a part for an imported extension'
    },
    add: {
        id: 'gui.packLibrary.part.add',
        defaultMessage: 'Add to the wiring',
        description: 'Button that puts the chosen part for an imported extension on the wiring diagram'
    }
});

/** What the ways to this window say: the import window and the card of an imported extension. */
const partMessages = defineMessages({
    choose: {
        id: 'gui.packLibrary.part.choose',
        defaultMessage: 'Choose its part',
        description: 'Button after importing an extension, and on its card: choose the part to wire and simulate for it'
    }
});

const PartOption = ({detail, isChosen, isCurrent, name, onChoose, part, reason}) => {
    const intl = useIntl();
    const handleChange = useCallback(() => onChoose(part), [onChoose, part]);
    return (
        <label
            className={classNames(styles.option, {[styles.chosen]: isChosen})}
            data-reason={reason}
            data-testid={`part-choice-${part}`}
        >
            <input
                checked={isChosen}
                name="part-choice"
                type="radio"
                value={part}
                onChange={handleChange}
            />
            <span>
                <strong>{name}</strong>
                {isCurrent ? <em className={styles.current}>{intl.formatMessage(messages.current)}</em> : null}
                <span className={styles.reason}>{intl.formatMessage(messages[reason], {detail})}</span>
            </span>
        </label>
    );
};
PartOption.propTypes = {
    detail: PropTypes.string,
    isChosen: PropTypes.bool.isRequired,
    isCurrent: PropTypes.bool.isRequired,
    name: PropTypes.string.isRequired,
    onChoose: PropTypes.func.isRequired,
    part: PropTypes.string.isRequired,
    reason: PropTypes.oneOf(['chip', 'address', 'kind', 'plain']).isRequired
};

const PartChoiceWindow = ({chosen, current, name, onAdd, onChoose, onClose, options}) => {
    const intl = useIntl();
    return (
        <div className={dialogStyles.backdrop}>
            <section
                aria-labelledby="partChoiceTitle"
                aria-modal="true"
                className={dialogStyles.dialog}
                data-testid="part-choice"
                role="dialog"
            >
                <div
                    className={dialogStyles.title}
                    id="partChoiceTitle"
                >
                    {intl.formatMessage(messages.title)}
                </div>
                <p className={dialogStyles.help}>{intl.formatMessage(messages.help, {name})}</p>
                {options.map(each => (
                    <PartOption
                        key={each.part}
                        {...each}
                        isChosen={each.part === chosen}
                        isCurrent={each.part === current}
                        onChoose={onChoose}
                    />
                ))}
                <div className={dialogStyles.buttons}>
                    <button
                        className={classNames(dialogStyles.button, dialogStyles.cancelButton)}
                        data-testid="part-choice-later"
                        type="button"
                        onClick={onClose}
                    >
                        {intl.formatMessage(messages.later)}
                    </button>
                    <button
                        className={classNames(dialogStyles.button, dialogStyles.okButton)}
                        data-testid="part-choice-add"
                        disabled={!chosen || chosen === current}
                        type="button"
                        onClick={onAdd}
                    >
                        {intl.formatMessage(messages.add)}
                    </button>
                </div>
            </section>
        </div>
    );
};
PartChoiceWindow.propTypes = {
    /** The part marked in the list */
    chosen: PropTypes.string,
    /** The part the extension has on the diagram */
    current: PropTypes.string,
    /** The extension's name */
    name: PropTypes.string.isRequired,
    onAdd: PropTypes.func.isRequired,
    onChoose: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
    /** Best first (`closestParts`), the plain block last */
    options: PropTypes.arrayOf(PropTypes.shape({
        detail: PropTypes.string,
        name: PropTypes.string,
        part: PropTypes.string,
        reason: PropTypes.string
    })).isRequired
};

export {partMessages};
export default PartChoiceWindow;
