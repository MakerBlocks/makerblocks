/**
 * OpenBlock / MakerBlocks: the code of a board that asked for it when the editor connected without the cable, over
 * Wi-Fi or Bluetooth: which board, whether it refused a code, and the field. Once the board takes it, the browser
 * keeps it (lib/wifi-boards.js `followBoards`).
 */
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useRef} from 'react';
import {FormattedMessage} from 'react-intl';

import styles from './connection-modal.css';

const BoardCode = ({kind, onChange, onSubmit, problem, value}) => {
    const field = useRef(null);
    useEffect(() => {
        if (field.current) field.current.focus();
    }, []);
    const handleKey = useCallback(event => {
        if (event.key === 'Enter' && value.trim()) onSubmit();
    }, [onSubmit, value]);
    const board = <b>{problem.name}</b>;
    return (
        <div className={styles.wifiBoards}>
            <div
                className={styles.wifiProblem}
                data-testid={`${kind}-code-problem`}
                role="alert"
            >
                {problem.reason === 'wrong' ? (
                    <FormattedMessage
                        defaultMessage="Wrong code for {board}. Enter the right one. After five wrong codes the board takes none for a minute." // eslint-disable-line @stylistic/max-len
                        description="Connection dialog: the access code for a board on Wi-Fi or Bluetooth was not the right one" // eslint-disable-line @stylistic/max-len
                        id="gui.connection.boardCode.wrong"
                        values={{board}}
                    />
                ) : (
                    <FormattedMessage
                        defaultMessage="{board} needs its access code. This browser remembers it from then on."
                        description="Connection dialog: the board on Wi-Fi or Bluetooth wants a code this browser does not know" // eslint-disable-line @stylistic/max-len
                        id="gui.connection.boardCode.missing"
                        values={{board}}
                    />
                )}
            </div>
            <div className={styles.wifiTyped}>
                <label>
                    <FormattedMessage
                        defaultMessage="Access code"
                        description="Field of the connection dialog for the code of a board on Wi-Fi or Bluetooth"
                        id="gui.connection.boardCode.code"
                    />
                    <input
                        autoCapitalize="characters"
                        autoComplete="off"
                        data-testid={`${kind}-code`}
                        placeholder="K7MR4X"
                        ref={field}
                        spellCheck="false"
                        value={value}
                        onChange={onChange}
                        onKeyDown={handleKey}
                    />
                </label>
            </div>
            <div className={styles.wifiHint}>
                <FormattedMessage
                    defaultMessage="Connect the board once with the USB cable and this browser learns the code by itself. The code is also in the board information (i) and the Board settings of an editor that knows the board, and on the board's screen in update mode." // eslint-disable-line @stylistic/max-len
                    description="Connection dialog: where the code of a board is found"
                    id="gui.connection.boardCode.hint"
                />
            </div>
        </div>
    );
};
BoardCode.propTypes = {
    kind: PropTypes.oneOf(['bluetooth', 'wifi']).isRequired,
    onChange: PropTypes.func.isRequired,
    onSubmit: PropTypes.func.isRequired,
    problem: PropTypes.shape({name: PropTypes.string, reason: PropTypes.string}).isRequired,
    value: PropTypes.string.isRequired
};

export default BoardCode;
