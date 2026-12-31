/**
 * OpenBlock / MakerBlocks: why the program on the Simulation tab gets nothing from a web server, though a board might
 * (docs/design-simulation.md "The web").
 */
import PropTypes from 'prop-types';
import React from 'react';
import {FormattedMessage, defineMessages} from 'react-intl';

import {GUIDE} from '../../lib/makerblocks-about';
import styles from './simulation-tab.css';

const messages = defineMessages({
    refused: {
        id: 'gui.simulation.web.refused',
        defaultMessage: '{host} is blocked: the site is there, but it does not allow other web pages to read it, and ' +
            'the simulation runs in a web page. A real board can read it. Upload the program to try.',
        description: 'Note on the Simulation tab: why the program gets nothing from a web server (CORS). host: its name'
    },
    insecure: {
        id: 'gui.simulation.web.insecure',
        defaultMessage: '{host} is blocked: it gives no secure answer (https), and the browser does not allow this ' +
            'page to use plain http. If the address is right, a real board can read it.',
        description: 'Note on the Simulation tab: why the program gets nothing from a web server. host: its name'
    },
    local: {
        id: 'gui.simulation.web.local',
        defaultMessage: '{host} is blocked: it is in your own network, and the browser does not let this page read ' +
            'devices there. A real board in the same network can.',
        description: 'Note on the Simulation tab: why the program gets nothing from a device. host: its name or address'
    },
    offline: {
        id: 'gui.simulation.web.offline',
        defaultMessage: 'The program gets nothing from the web: this computer is offline.',
        description: 'Note on the Simulation tab: why the program gets nothing from a web server'
    },
    missing: {
        id: 'gui.simulation.web.missing',
        defaultMessage: 'Nothing answers at {host}. Check the address in the program.',
        description: 'Note on the Simulation tab: why the program gets nothing from a web server. host: its name'
    },
    raw: {
        id: 'gui.simulation.web.raw',
        defaultMessage: '{host} is blocked: the program opens a connection that is not for a web page, for example ' +
            'to a chat or time server. A browser cannot do that. A real board can.',
        description: 'Note on the Simulation tab: a TCP or UDP connection of the program. host: whom it wants to reach'
    },
    sending: {
        id: 'gui.simulation.web.sending',
        defaultMessage: 'Nothing was sent to {host}: the simulation only gets web pages. A real board can also send.',
        description: 'Note on the Simulation tab: the program sends data to a web server (POST). host: its name'
    }
});

/** Servers named at the same time; a program may ask very many. */
const MOST = 4;

const WebNotes = ({blocked}) => {
    if (blocked.length === 0) return null;
    // a computer that is offline is offline for every server
    const isOffline = ({why}) => why === 'offline';
    const shown = blocked.filter((one, at) => !isOffline(one) || blocked.findIndex(isOffline) === at).slice(0, MOST);
    return (
        <div
            className={styles.note}
            data-testid="simulation-web-note"
        >
            {shown.map(({host, why}) => (
                <p key={`${why} ${host}`}>
                    <FormattedMessage
                        {...messages[why]}
                        values={{host: <strong>{host}</strong>}}
                    />
                </p>
            ))}
            {blocked.some(({why}) => why === 'refused') ? (
                <p>
                    <FormattedMessage
                        defaultMessage={'Most ordinary websites refuse. Services made for programs usually allow it, ' +
                            'for example Open-Meteo (weather) and Wikipedia.'}
                        description="Note on the Simulation tab, below websites that the simulated program may not read"
                        id="gui.simulation.web.which"
                    />
                </p>
            ) : null}
            <a
                href={`${GUIDE}/The-web-in-the-simulation`}
                rel="noopener noreferrer"
                target="_blank"
            >
                <FormattedMessage
                    defaultMessage="What works in the simulation"
                    description="Link on the Simulation tab to the guide's page about web access of simulated programs"
                    id="gui.simulation.web.guide"
                />
            </a>
        </div>
    );
};
WebNotes.propTypes = {
    blocked: PropTypes.arrayOf(PropTypes.shape({
        host: PropTypes.string.isRequired,
        why: PropTypes.oneOf(Object.keys(messages)).isRequired
    }))
};
WebNotes.defaultProps = {blocked: []};

export default WebNotes;
