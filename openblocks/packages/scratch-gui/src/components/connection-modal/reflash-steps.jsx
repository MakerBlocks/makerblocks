/**
 * OpenBlock / MakerBlocks: *Reflash board* (docs/design-connect-flow.md decisions 43-44): a board that cannot say what
 * it is gets firmware once the person says which board it is, by its picture, and confirms that. The flasher checks
 * the chip before it writes, but several boards have the same one.
 */
import PropTypes from 'prop-types';
import React, {useCallback} from 'react';
import {FormattedMessage} from 'react-intl';

import {ActionButton, BoardStep, Verdict} from './board-steps.jsx';
import {untestedMessages} from '../../lib/boards/untested-board';
import styles from './connection-modal.css';

const BACK_LABEL = (
    <FormattedMessage
        defaultMessage="Back"
        description="Button of the connection dialog that goes one step back"
        id="gui.connection.reflash.back"
    />
);

const HardwareTile = ({board, onChoose}) => {
    const handleClick = useCallback(() => onChoose(board), [board, onChoose]);
    return (
        <button
            className={styles.hardwareTile}
            data-testid={`hardware-${board.deviceId}`}
            onClick={handleClick}
        >
            <img
                alt=""
                className={styles.hardwarePicture}
                draggable={false}
                src={board.iconURL}
            />
            <span>{board.name}</span>
        </button>
    );
};
const BOARD = PropTypes.shape({
    deviceId: PropTypes.string,
    iconURL: PropTypes.string,
    name: PropTypes.node,
    wip: PropTypes.bool
});
HardwareTile.propTypes = {board: BOARD.isRequired, onChoose: PropTypes.func.isRequired};

/**
 * Which board is it?
 * @param {object} props - `boards` (catalogue entries of the boards with firmware), `onChoose(board)`, `onBack`
 * @returns {React.ReactElement} the step
 */
const ChooseHardwareStep = ({boards, onBack, onChoose}) => (
    <BoardStep
        footer={(
            <ActionButton
                testId="hardware-back"
                variant="secondary"
                onClick={onBack}
            >
                {BACK_LABEL}
            </ActionButton>
        )}
    >
        <Verdict
            glyph="info"
            outcome="chooseHardware"
            text={(
                <FormattedMessage
                    defaultMessage="The firmware has to be for exactly this board. A board that is not here has no firmware in this editor yet." // eslint-disable-line @stylistic/max-len
                    description="Sentence of the connection dialog step that asks which board is on the cable"
                    id="gui.connection.reflash.chooseText"
                />
            )}
            title={(
                <FormattedMessage
                    defaultMessage="Which board is on the cable?"
                    description="Heading of the connection dialog step that asks for the board type before installing firmware" // eslint-disable-line @stylistic/max-len
                    id="gui.connection.reflash.chooseTitle"
                />
            )}
            tone="plain"
        />
        <div className={styles.hardwareTiles}>
            {boards.map(board => (
                <HardwareTile
                    board={board}
                    key={board.deviceId}
                    onChoose={onChoose}
                />
            ))}
        </div>
    </BoardStep>
);
ChooseHardwareStep.propTypes = {
    boards: PropTypes.arrayOf(BOARD).isRequired,
    onBack: PropTypes.func.isRequired,
    onChoose: PropTypes.func.isRequired
};

/**
 * Is it exactly this one?
 * @param {object} props - `board`, `onConfirm`, `onBack`
 * @returns {React.ReactElement} the step
 */
const ConfirmHardwareStep = ({board, onBack, onConfirm}) => (
    <BoardStep
        footer={(
            <React.Fragment>
                <ActionButton
                    testId="hardware-back"
                    variant="secondary"
                    onClick={onBack}
                >
                    {BACK_LABEL}
                </ActionButton>
                <ActionButton
                    testId="hardware-confirm"
                    variant="primary"
                    onClick={onConfirm}
                >
                    <FormattedMessage
                        defaultMessage="Yes, install the firmware"
                        description="Button of the connection dialog that installs firmware for the board type the person chose" // eslint-disable-line @stylistic/max-len
                        id="gui.connection.reflash.confirm"
                    />
                </ActionButton>
            </React.Fragment>
        )}
    >
        <Verdict
            glyph="bang"
            outcome="confirmHardware"
            text={(
                <FormattedMessage
                    defaultMessage="Compare the picture and the name with your board. Firmware for another board can damage it, and the editor cannot always tell them apart." // eslint-disable-line @stylistic/max-len
                    description="Sentence of the connection dialog step that asks to confirm the board type"
                    id="gui.connection.reflash.confirmText"
                />
            )}
            title={(
                <FormattedMessage
                    defaultMessage="Is this exactly your board?"
                    description="Heading of the connection dialog step that asks to confirm the board type"
                    id="gui.connection.reflash.confirmTitle"
                />
            )}
            tone="update"
        />
        <div
            className={styles.hardwareChosen}
            data-testid="hardware-chosen"
        >
            <img
                alt=""
                className={styles.hardwarePicture}
                draggable={false}
                src={board.iconURL}
            />
            <strong>{board.name}</strong>
        </div>
        {board.wip ? (
            <p
                className={styles.cableNote}
                data-testid="hardware-untested"
            >
                <strong><FormattedMessage {...untestedMessages.warning} /></strong>
            </p>
        ) : null}
        <p className={styles.cableNote}>
            <FormattedMessage
                defaultMessage="Installing takes about a minute. It replaces the program on the board, and possibly its files too." // eslint-disable-line @stylistic/max-len
                description="Warning of the connection dialog before firmware is installed on a board that could not be told" // eslint-disable-line @stylistic/max-len
                id="gui.connection.reflash.replaces"
            />
        </p>
    </BoardStep>
);
ConfirmHardwareStep.propTypes = {
    board: BOARD.isRequired,
    onBack: PropTypes.func.isRequired,
    onConfirm: PropTypes.func.isRequired
};

export {ChooseHardwareStep, ConfirmHardwareStep};
