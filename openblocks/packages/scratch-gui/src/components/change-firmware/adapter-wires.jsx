/**
 * OpenBlock / MakerBlocks: how a Bluetooth adapter (bluetooth-adapter/ in the repository) is wired to the board whose
 * sound it plays: which of its pins goes to which pin of the other board's blocks.
 */
import React from 'react';
import {FormattedMessage} from 'react-intl';

import styles from './adapter-wires.css';

/** The adapter's pins, in the order they have on the boards, and the words of the other board's setup block. */
const WIRES = [['IO32', 'RX'], ['IO33', 'TX'], ['IO25', 'LRC'], ['IO26', 'BCLK'], ['IO27', 'DIN']];

const AdapterWires = () => (
    <React.Fragment>
        <table
            className={styles.wires}
            data-testid="adapter-wires"
        >
            <thead>
                <tr>
                    <th>
                        <FormattedMessage
                            defaultMessage="Bluetooth adapter"
                            description="A board that plays another board's sound on Bluetooth speakers: heading in the Firmware window and in the table of its wires" // eslint-disable-line @stylistic/max-len
                            id="gui.changeFirmware.adapter.name"
                        />
                    </th>
                    <th>
                        <FormattedMessage
                            defaultMessage="Your other board"
                            description="Wires of the Bluetooth adapter: column with the pins of the board whose sound it plays" // eslint-disable-line @stylistic/max-len
                            id="gui.changeFirmware.adapter.otherBoard"
                        />
                    </th>
                </tr>
            </thead>
            <tbody>
                {WIRES.map(([own, pin]) => (
                    <tr key={own}>
                        <td>{own}</td>
                        <td>
                            <FormattedMessage
                                defaultMessage="{pin} pin of “set up Bluetooth adapter”"
                                description="Wires of the Bluetooth adapter: the pin chosen in the block “set up Bluetooth adapter”. {pin} is RX, TX, LRC, BCLK or DIN." // eslint-disable-line @stylistic/max-len
                                id="gui.changeFirmware.adapter.pin"
                                values={{pin: <strong>{pin}</strong>}}
                            />
                        </td>
                    </tr>
                ))}
                <tr>
                    <td>{'GND'}</td>
                    <td>{'GND'}</td>
                </tr>
            </tbody>
        </table>
        <p className={styles.note}>
            <FormattedMessage
                defaultMessage="Each board gets its power from its own USB cable: do not connect their 5V or 3V3 pins."
                description="Below the table with the wires between the Bluetooth adapter and the other board"
                id="gui.changeFirmware.adapter.power"
            />
        </p>
    </React.Fragment>
);

export default AdapterWires;
