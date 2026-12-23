/**
 * OpenBlock / MakerBlocks: where a board is found without its cable, as rows: Wi-Fi (the network and the board's name
 * on it), Bluetooth (its name), the code it asks for and, in the Board settings, its own network in update mode.
 */
import PropTypes from 'prop-types';
import React from 'react';
import {FormattedMessage} from 'react-intl';

import {HOTSPOT_ADDRESS} from '../../lib/board-link';
import styles from './board-link.css';

const Row = ({id, label, children}) => (
    <React.Fragment>
        <dt>{label}</dt>
        <dd data-testid={`board-link-${id}`}>{children}</dd>
    </React.Fragment>
);
Row.propTypes = {
    children: PropTypes.node,
    id: PropTypes.string.isRequired,
    label: PropTypes.node.isRequired
};

const Code = ({code}) => {
    if (code) return <strong className={styles.code}>{code}</strong>;
    if (code === null) {
        return (
            <FormattedMessage
                defaultMessage="The board makes it up at the next upload."
                description="Where to find a board: its code does not exist yet"
                id="gui.boardLink.codeLater"
            />
        );
    }
    return (
        <FormattedMessage
            defaultMessage="None: anyone on the network or near the board can program it."
            description="Where to find a board: it asks for no code"
            id="gui.boardLink.noCode"
        />
    );
};
Code.propTypes = {
    code: PropTypes.string
};

/**
 * @param {object} props - `reach`: `reachNow` or `reachWith` of lib/board-link.js
 * @returns {React.ReactElement} the rows
 */
const BoardLink = ({reach}) => {
    const {wifi, bluetooth, code, hotspot} = reach;
    const known = reach.known !== false;
    return (
        <div data-testid="board-link">
            {wifi || bluetooth ? null : (
                <div data-testid="board-link-off">
                    <FormattedMessage
                        defaultMessage="Programming over Wi-Fi and Bluetooth is off: this board needs the USB cable."
                        description="Where to find a board: it can be programmed by cable only"
                        id="gui.boardLink.off"
                    />
                </div>
            )}
            <dl className={styles.rows}>
                {wifi ? (
                    <Row
                        id="wifi"
                        label={(
                            <FormattedMessage
                                defaultMessage="Wi-Fi"
                                description="Where to find a board: row with the network's name and the board's name on it" // eslint-disable-line @stylistic/max-len
                                id="gui.boardLink.wifi"
                            />
                        )}
                    >
                        {wifi.ssid ? <span className={styles.part}>{wifi.ssid}</span> : null}
                        <strong className={styles.part}>{wifi.host}</strong>
                        {wifi.address ? <span className={styles.part}>{wifi.address}</span> : null}
                    </Row>
                ) : null}
                {bluetooth && bluetooth.name ? (
                    <Row
                        id="bluetooth"
                        label={(
                            <FormattedMessage
                                defaultMessage="Bluetooth"
                                description="Where to find a board: row with its Bluetooth name"
                                id="gui.boardLink.bluetooth"
                            />
                        )}
                    >
                        <strong>{bluetooth.name}</strong>
                    </Row>
                ) : null}
                {(wifi || bluetooth) && (known || code !== null) ? (
                    <Row
                        id="code"
                        label={(
                            <FormattedMessage
                                defaultMessage="Code"
                                description="Where to find a board: row with the code it asks for"
                                id="gui.boardLink.code"
                            />
                        )}
                    >
                        <Code code={code} />
                    </Row>
                ) : null}
                {hotspot ? (
                    <Row
                        id="hotspot"
                        label={(
                            <FormattedMessage
                                defaultMessage="Update mode"
                                description="Where to find a board: row with the network it makes itself in update mode"
                                id="gui.boardLink.updateMode"
                            />
                        )}
                    >
                        {hotspot.password ? (
                            <FormattedMessage
                                defaultMessage="Without a network the board makes its own Wi-Fi {ssid}, password {password}, and has the address {address}. Hold BOOT for 3 seconds after it started." // eslint-disable-line @stylistic/max-len
                                description="Where to find a board: its own network in update mode"
                                id="gui.boardLink.hotspot"
                                values={{
                                    address: HOTSPOT_ADDRESS,
                                    password: <strong className={styles.code}>{hotspot.password}</strong>,
                                    ssid: <strong>{hotspot.ssid}</strong>
                                }}
                            />
                        ) : (
                            <FormattedMessage
                                defaultMessage="Without a network the board makes its own Wi-Fi {ssid}, without a password, and has the address {address}. Hold BOOT for 3 seconds after it started." // eslint-disable-line @stylistic/max-len
                                description="Where to find a board: its own network in update mode, for a board without a code" // eslint-disable-line @stylistic/max-len
                                id="gui.boardLink.hotspotOpen"
                                values={{address: HOTSPOT_ADDRESS, ssid: <strong>{hotspot.ssid}</strong>}}
                            />
                        )}
                    </Row>
                ) : null}
            </dl>
            {known ? null : (
                <div
                    className={styles.hint}
                    data-testid="board-link-unknown"
                >
                    <FormattedMessage
                        defaultMessage="Connect the board to see its own name and its code here."
                        description="Where to find a board: no board is connected"
                        id="gui.boardLink.notConnected"
                    />
                </div>
            )}
            {reach.later ? (
                <div
                    className={styles.hint}
                    data-testid="board-link-later"
                >
                    <FormattedMessage
                        defaultMessage="From the next upload on."
                        description="Where to find a board: the chosen settings are not on the board yet"
                        id="gui.boardLink.later"
                    />
                </div>
            ) : null}
            {known && wifi && !wifi.address && !reach.later ? (
                <div
                    className={styles.hint}
                    data-testid="board-link-no-address"
                >
                    <FormattedMessage
                        defaultMessage="Its IP address is shown here when you connect the board again once it is on the network. If it never is, check the SSID and the password." // eslint-disable-line @stylistic/max-len
                        description="Where to find a board: it was not on the network when the editor last asked it"
                        id="gui.boardLink.noAddress"
                    />
                </div>
            ) : null}
        </div>
    );
};
BoardLink.propTypes = {
    reach: PropTypes.shape({
        bluetooth: PropTypes.shape({name: PropTypes.string}),
        code: PropTypes.string,
        hotspot: PropTypes.shape({password: PropTypes.string, ssid: PropTypes.string}),
        known: PropTypes.bool,
        later: PropTypes.bool,
        wifi: PropTypes.shape({address: PropTypes.string, host: PropTypes.string, ssid: PropTypes.string})
    }).isRequired
};

export default BoardLink;
