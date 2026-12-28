/**
 * OpenBlock / MakerBlocks: the last screen of a firmware install (connect dialog and firmware window): which board this
 * is and how it is found without its cable, and a test of its Wi-Fi. A board that knows no network gets one here.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {FormattedMessage, useIntl} from 'react-intl';

import {useBoardLink} from '../../lib/board-link';
import {versionColumns} from '../../lib/connect-flow';
import {connectedBy, hasWifi, networkInForce} from '../../lib/connection-test';
import {resumeProgram, scanNetworks} from '../../lib/wifi-networks';
import {Code, Hotspot, Row} from '../board-link/board-link.jsx';
import linkStyles from '../board-link/board-link.css';
import {ActionButton, BoardStep, Verdict} from '../connection-modal/board-steps.jsx';
import NetworkPicker from '../network-picker/network-picker.jsx';
import {TEST_WIFI, WifiTestResult, useWifiTest} from './connection-test.jsx';
import styles from './connection-test.css';

const Details = ({board, boardName, button, link}) => (
    <div
        className={styles.details}
        data-testid="installed-details"
    >
        <dl className={linkStyles.rows}>
            <Row
                id="board"
                label={(
                    <FormattedMessage
                        defaultMessage="Board"
                        description="Screen after a firmware install: row with the board's name"
                        id="gui.connectionTest.installed.board"
                    />
                )}
            >
                {boardName}
            </Row>
            <Row
                id="firmware"
                label={(
                    <FormattedMessage
                        defaultMessage="Firmware"
                        description="Screen after a firmware install: row with the version"
                        id="gui.connectionTest.installed.firmware"
                    />
                )}
            >
                {[board.api, board.image, board.built].filter(Boolean).join(' · ')}
            </Row>
            <Row
                id="name"
                label={(
                    <FormattedMessage
                        defaultMessage="Name on the network"
                        description="Screen after a firmware install: row with the board's address, makerblocks-1a2b.local" // eslint-disable-line @stylistic/max-len
                        id="gui.connectionTest.installed.name"
                    />
                )}
            >
                <strong>{`${link.name}.local`}</strong>
            </Row>
            <Row
                id="wifi"
                label={(
                    <FormattedMessage
                        defaultMessage="Wi-Fi"
                        description="Where to find a board: row with the network's name and the board's name on it"
                        id="gui.boardLink.wifi"
                    />
                )}
            >
                {link.wifi && link.ssid ? [link.ssid, link.address].filter(Boolean).join(' · ') : (
                    <FormattedMessage
                        defaultMessage="Not set up yet"
                        description="Screen after a firmware install: the board knows no Wi-Fi network"
                        id="gui.connectionTest.installed.noWifi"
                    />
                )}
            </Row>
            {link.bluetoothName ? (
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
                    {link.bluetooth ? <strong>{link.bluetoothName}</strong> : (
                        <FormattedMessage
                            defaultMessage="Off"
                            description="Screen after a firmware install: programming over Bluetooth is off"
                            id="gui.connectionTest.installed.bluetoothOff"
                        />
                    )}
                </Row>
            ) : null}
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
                <Code code={link.code || ''} />
            </Row>
            {link.hotspot ? (
                <Hotspot
                    button={button}
                    password={link.hotspot[1]}
                    ssid={link.hotspot[0]}
                />
            ) : null}
        </dl>
    </div>
);
Details.propTypes = {
    board: PropTypes.object.isRequired,
    boardName: PropTypes.node,
    button: PropTypes.string,
    link: PropTypes.object.isRequired
};

const SSID_LABEL = (
    <FormattedMessage
        defaultMessage="Wi-Fi SSID (your network's name)"
        description="Field of the screen after a firmware install"
        id="gui.connectionTest.installed.ssid"
    />
);

const NETWORK_PROBLEMS = ['password', 'notFound', 'noAnswer'];

const InstalledStep = ({boardName, deviceId, options, vm, onFinish}) => {
    const intl = useIntl();
    const checker = vm.runtime.capabilities;
    const {board} = versionColumns(checker ? checker.compatibility : null, null, null);
    const link = useBoardLink(vm);
    const profile = vm.runtime.boards && vm.runtime.boards.get(deviceId);
    const {state, run} = useWifiTest(vm, deviceId, options);
    // the network's name and password are asked for when none is known, and again when the test says they are wrong
    const [asking, setAsking] = useState(false);
    const [ssid, setSsid] = useState('');
    const [password, setPassword] = useState('');
    const field = useRef(null);
    const scan = useCallback(() => scanNetworks(vm, deviceId), [vm, deviceId]);
    useEffect(() => () => resumeProgram(vm, deviceId), [vm, deviceId]);
    useEffect(() => {
        if (asking && field.current && !field.current.value) field.current.focus();
    }, [asking]);
    const test = useCallback(network => {
        setSsid(network.ssid);
        setPassword(network.password || '');
        return run(network).then(({result}) => setAsking(NETWORK_PROBLEMS.includes(result)));
    }, [run]);
    const handleTest = useCallback(() => {
        const network = asking ? {ssid, password} : networkInForce(vm);
        if (network) return test(network);
        setAsking(true);
    }, [asking, ssid, password, test, vm]);
    const handleSsid = useCallback(event => setSsid(event.target.value), []);
    const handlePassword = useCallback(event => setPassword(event.target.value), []);
    const handleKey = useCallback(event => {
        if (event.key === 'Enter' && ssid) handleTest();
    }, [ssid, handleTest]);
    const running = Boolean(state && state.stage);
    const outcome = state && state.outcome ? state.outcome.result : null;
    const works = outcome === 'works' || outcome === 'addressOnly';
    const canTest = Boolean(link) && hasWifi(vm) && connectedBy(vm) !== 'wifi' && !works;
    const ssidField = (
        <input
            aria-label={intl.formatMessage(SSID_LABEL.props)}
            autoComplete="off"
            data-testid="installed-ssid"
            disabled={running}
            ref={field}
            spellCheck="false"
            value={ssid}
            onChange={handleSsid}
            onKeyDown={handleKey}
        />
    );
    return (
        <BoardStep
            footer={(
                <React.Fragment>
                    <ActionButton
                        testId="installed-finish"
                        variant={canTest ? 'secondary' : 'primary'}
                        onClick={onFinish}
                    >
                        {canTest && !state ? (
                            <FormattedMessage
                                defaultMessage="Finish, no test"
                                description="Button of the screen after a firmware install that closes it without the Wi-Fi test" // eslint-disable-line @stylistic/max-len
                                id="gui.connectionTest.installed.finishNoTest"
                            />
                        ) : (
                            <FormattedMessage
                                defaultMessage="Finish"
                                description="Button of the screen after a firmware install that closes it"
                                id="gui.connectionTest.installed.finish"
                            />
                        )}
                    </ActionButton>
                    {canTest ? (
                        <ActionButton
                            disabled={running || (asking && !ssid)}
                            testId="installed-test"
                            variant="primary"
                            onClick={handleTest}
                        >
                            {outcome ? (
                                <FormattedMessage
                                    defaultMessage="Test again"
                                    description="Button that repeats the Wi-Fi test"
                                    id="gui.connectionTest.again"
                                />
                            ) : TEST_WIFI}
                        </ActionButton>
                    ) : null}
                </React.Fragment>
            )}
        >
            <Verdict
                glyph="check"
                outcome="installed"
                text={(
                    <FormattedMessage
                        defaultMessage="The board is connected and ready. This is how you find it without the cable."
                        description="Sentence of the screen after a firmware install"
                        id="gui.connectionTest.installed.text"
                    />
                )}
                title={(
                    <FormattedMessage
                        defaultMessage="Firmware {version} installed"
                        description="Heading of the connection dialog after the firmware was written"
                        id="gui.connection.reconnecting.title"
                        values={{version: board.api || ''}}
                    />
                )}
                tone="ok"
            />
            {link ? (
                <Details
                    boardName={boardName}
                    board={board}
                    button={profile ? profile.manifest.connection.updateButton : null}
                    link={link}
                />
            ) : null}
            {asking && canTest ? (
                <div className={styles.section}>
                    <div className={styles.fields}>
                        {connectedBy(vm) === 'cable' ? (
                            <div className={styles.field}>
                                {SSID_LABEL}
                                <NetworkPicker
                                    disabled={running}
                                    label={intl.formatMessage(SSID_LABEL.props)}
                                    scan={scan}
                                    value={ssid}
                                    onChoose={setSsid}
                                >
                                    {ssidField}
                                </NetworkPicker>
                            </div>
                        ) : (
                            <label>
                                {SSID_LABEL}
                                {ssidField}
                            </label>
                        )}
                        <label>
                            <FormattedMessage
                                defaultMessage="Wi-Fi password"
                                description="Field of the screen after a firmware install"
                                id="gui.connectionTest.installed.password"
                            />
                            <input
                                autoComplete="off"
                                data-testid="installed-password"
                                disabled={running}
                                type="password"
                                value={password}
                                onChange={handlePassword}
                                onKeyDown={handleKey}
                            />
                        </label>
                    </div>
                    <div className={styles.hint}>
                        <FormattedMessage
                            defaultMessage="If the test works, the board keeps the network and joins it at every start, and this browser keeps it for your next boards. Only 2.4 GHz networks work." // eslint-disable-line @stylistic/max-len
                            description="Screen after a firmware install: what happens with the Wi-Fi network typed in"
                            id="gui.connectionTest.installed.keeps"
                        />
                    </div>
                </div>
            ) : null}
            <WifiTestResult state={state} />
        </BoardStep>
    );
};
InstalledStep.propTypes = {
    boardName: PropTypes.node,
    deviceId: PropTypes.string,
    onFinish: PropTypes.func.isRequired,
    /** `testWifi`'s, for tests. */
    options: PropTypes.object,
    vm: PropTypes.object.isRequired
};

export default InstalledStep;
