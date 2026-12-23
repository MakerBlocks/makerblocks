/**
 * OpenBlock / MakerBlocks: the tests of programming without the cable (lib/connection-test.js): the hook that runs one,
 * what came out, and the buttons of the Board settings.
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {FormattedMessage} from 'react-intl';

import {useBoardLink} from '../../lib/board-link';
import {connectedBy, networkInForce, testBluetooth, testWifi} from '../../lib/connection-test';
import styles from './connection-test.css';

const WIFI_TEXTS = {
    works: values => (
        <FormattedMessage
            defaultMessage="It works: the board is on {ssid}, and this computer reaches it at {host}. From now on you can connect with Wi-Fi, without the cable." // eslint-disable-line @stylistic/max-len
            description="Wi-Fi test: the board joined the network and this computer reaches it"
            id="gui.connectionTest.wifi.works"
            values={values}
        />
    ),
    addressOnly: values => (
        <FormattedMessage
            defaultMessage="It works: the board is on {ssid}. This computer does not find it by its name, only at its address {address}. The editor remembers the address, but the router may give the board another one some day." // eslint-disable-line @stylistic/max-len
            description="Wi-Fi test: the board is reached at its IP address, not by its name"
            id="gui.connectionTest.wifi.addressOnly"
            values={values}
        />
    ),
    unreachable: values => (
        <FormattedMessage
            defaultMessage="The board is on {ssid} with the address {address}, but this computer does not reach it. Is this computer on the same network? If the browser asks for permission to reach devices on your network, allow it and test again. Guest and school networks often keep devices apart." // eslint-disable-line @stylistic/max-len
            description="Wi-Fi test: the board joined the network, but this computer cannot reach it"
            id="gui.connectionTest.wifi.unreachable"
            values={values}
        />
    ),
    password: values => (
        <FormattedMessage
            defaultMessage="Wrong password for {ssid}. Nothing was changed on the board."
            description="Wi-Fi test: the network refused the password"
            id="gui.connectionTest.wifi.password"
            values={values}
        />
    ),
    notFound: values => (
        <FormattedMessage
            defaultMessage="The board does not find the network {ssid}. Check the name, and that it is a 2.4 GHz network: the board cannot use 5 GHz. Nothing was changed on the board." // eslint-disable-line @stylistic/max-len
            description="Wi-Fi test: the board does not see the network"
            id="gui.connectionTest.wifi.notFound"
            values={values}
        />
    ),
    noAnswer: values => (
        <FormattedMessage
            defaultMessage="The network {ssid} did not let the board in. Move the board closer to the router and test again. Nothing was changed on the board." // eslint-disable-line @stylistic/max-len
            description="Wi-Fi test: joining the network failed for another reason than its name or password"
            id="gui.connectionTest.wifi.noAnswer"
            values={values}
        />
    ),
    busy: () => (
        <FormattedMessage
            defaultMessage="The program on the board used Bluetooth, and this board has memory for Wi-Fi or for Bluetooth, not for both. Restart the board, upload a program without Bluetooth and test again." // eslint-disable-line @stylistic/max-len
            description="Wi-Fi test: the board's one radio is taken"
            id="gui.connectionTest.wifi.busy"
        />
    )
};

const FAILED = values => (
    <FormattedMessage
        defaultMessage="The test did not finish: {detail}"
        description="Wi-Fi or Bluetooth test: it could not be run; {detail} is the technical reason"
        id="gui.connectionTest.failed"
        values={values}
    />
);

const BLUETOOTH_TEXTS = {
    works: values => (
        <FormattedMessage
            defaultMessage="It works: this computer reaches {name} over Bluetooth, and the board accepts its code."
            description="Bluetooth test: the connection worked"
            id="gui.connectionTest.bluetooth.works"
            values={values}
        />
    ),
    cancelled: values => (
        <FormattedMessage
            defaultMessage="No board was chosen. If {name} was not in the list: is Bluetooth on in this computer's settings, and is no phone or other tab connected to the board?" // eslint-disable-line @stylistic/max-len
            description="Bluetooth test: the browser's list was closed without a choice"
            id="gui.connectionTest.bluetooth.cancelled"
            values={values}
        />
    ),
    code: values => (
        <FormattedMessage
            defaultMessage="{name} refused its code. Connect the board again with the USB cable, so that the editor learns the code, and test again." // eslint-disable-line @stylistic/max-len
            description="Bluetooth test: the board did not accept the code the editor knows"
            id="gui.connectionTest.bluetooth.code"
            values={values}
        />
    ),
    unsupported: () => (
        <FormattedMessage
            defaultMessage="This browser cannot use Bluetooth. Chrome and Edge can, on a page whose address starts with https." // eslint-disable-line @stylistic/max-len
            description="Bluetooth test: no Web Bluetooth"
            id="gui.connectionTest.bluetooth.unsupported"
        />
    )
};

const useMounted = () => {
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);
    return mounted;
};

/**
 * React hook: the Wi-Fi test.
 * @param {object} vm - the VM
 * @param {string} deviceId - the selected device
 * @param {object} [options] - `testWifi`'s, for tests
 * @returns {{state: ?{stage: ?string, outcome: ?object, ssid: string}, run: function}} `state` null before the first
 * test; `run(network)`
 */
const useWifiTest = (vm, deviceId, options) => {
    const [state, setState] = useState(null);
    const mounted = useMounted();
    const run = useCallback(network => {
        const {ssid} = network;
        const show = next => mounted.current && setState(Object.assign({ssid, stage: null, outcome: null}, next));
        show({stage: 'board'});
        return testWifi(vm, deviceId, network, Object.assign({onStage: stage => show({stage})}, options))
            .then(outcome => {
                show({outcome});
                return outcome;
            });
    }, [vm, deviceId, options]);
    return {state, run};
};

/** What a test is doing, or how it ended: the box under the button. */
const Result = ({children, outcome, testId}) => {
    const box = useRef(null);
    useEffect(() => {
        // a test starts and ends below the edge of a small window
        if (box.current && box.current.scrollIntoView) box.current.scrollIntoView({block: 'nearest'});
    }, [outcome]);
    return (<div
        className={classNames(styles.result, {
            [styles.resultOk]: outcome === 'works' || outcome === 'addressOnly',
            [styles.resultRunning]: outcome === 'running'
        })}
        data-outcome={outcome}
        data-testid={testId}
        ref={box}
        role="status"
    >
        {children}
    </div>);
};
Result.propTypes = {
    children: PropTypes.node,
    outcome: PropTypes.string.isRequired,
    testId: PropTypes.string.isRequired
};

const WifiTestResult = ({state}) => {
    if (!state) return null;
    const ssid = <strong>{state.ssid}</strong>;
    if (state.stage) {
        return (
            <Result
                outcome="running"
                testId="wifi-test-result"
            >
                {state.stage === 'board' ? (
                    <FormattedMessage
                        defaultMessage="The board joins {ssid}. This takes up to 25 seconds…"
                        description="Wi-Fi test: first part, the board joins the network"
                        id="gui.connectionTest.wifi.joining"
                        values={{ssid}}
                    />
                ) : (
                    <FormattedMessage
                        defaultMessage="The board is on {ssid}. This computer looks for it there…"
                        description="Wi-Fi test: second part, this computer looks for the board"
                        id="gui.connectionTest.wifi.looking"
                        values={{ssid}}
                    />
                )}
            </Result>
        );
    }
    const {address, detail, host, result} = state.outcome;
    return (
        <Result
            outcome={result}
            testId="wifi-test-result"
        >
            {(WIFI_TEXTS[result] || FAILED)({
                ssid,
                detail,
                address: <strong>{address}</strong>,
                host: <strong>{host}</strong>
            })}
        </Result>
    );
};
WifiTestResult.propTypes = {
    state: PropTypes.shape({
        outcome: PropTypes.shape({
            address: PropTypes.string,
            detail: PropTypes.string,
            host: PropTypes.string,
            result: PropTypes.string
        }),
        ssid: PropTypes.string,
        stage: PropTypes.string
    })
};

const TEST_WIFI = (
    <FormattedMessage
        defaultMessage="Test Wi-Fi"
        description="Button that lets the board join the Wi-Fi network and looks for it there"
        id="gui.connectionTest.wifi.button"
    />
);

const CONNECT_FIRST = (
    <FormattedMessage
        defaultMessage="Connect the board with the USB cable to test."
        description="Beside the disabled button of the Wi-Fi or Bluetooth test: no board is connected"
        id="gui.connectionTest.connectFirst"
    />
);

const VM_SHAPE = PropTypes.shape({
    boardSettings: PropTypes.func,
    runtime: PropTypes.object,
    setBoardSetting: PropTypes.func
});

/** A test in the Board settings: the button, why it cannot be used or what it does, and how it ended. */
const TestSection = ({button, children, disabled, hint, onClick, testId}) => (
    <section className={styles.section}>
        <div className={styles.row}>
            <button
                className={styles.button}
                data-testid={testId}
                disabled={disabled}
                onClick={onClick}
            >
                {button}
            </button>
            <span className={styles.hint}>{hint}</span>
        </div>
        {children}
    </section>
);
TestSection.propTypes = {
    button: PropTypes.node.isRequired,
    children: PropTypes.node,
    disabled: PropTypes.bool,
    hint: PropTypes.node,
    onClick: PropTypes.func.isRequired,
    testId: PropTypes.string.isRequired
};

/**
 * The Wi-Fi test of the Board settings, with the network in force there.
 * @param {object} props - `vm`, `deviceId`; `draft`: what the person chose there and has not saved
 * @returns {React.ReactElement} the button and the outcome
 */
const WifiTest = ({deviceId, draft, vm}) => {
    const link = useBoardLink(vm);
    const {state, run} = useWifiTest(vm, deviceId);
    const network = networkInForce(vm, draft);
    const handleClick = useCallback(() => run(networkInForce(vm, draft)), [draft, run, vm]);
    let hint = (
        <FormattedMessage
            defaultMessage="The board joins the network at once and keeps it when that works. A running program stops."
            description="Beside the button of the Wi-Fi test"
            id="gui.connectionTest.wifi.hint"
        />
    );
    let ready = true;
    if (!link) {
        ready = false;
        hint = CONNECT_FIRST;
    } else if (connectedBy(vm) === 'wifi') {
        ready = false;
        hint = (
            <FormattedMessage
                defaultMessage="The board is connected over Wi-Fi now, so it works."
                description="Beside the disabled button of the Wi-Fi test"
                id="gui.connectionTest.wifi.connected"
            />
        );
    } else if (!network) {
        ready = false;
        hint = (
            <FormattedMessage
                defaultMessage="Fill in the name of your Wi-Fi network first."
                description="Beside the disabled button of the Wi-Fi test"
                id="gui.connectionTest.wifi.noNetwork"
            />
        );
    }
    return (
        <TestSection
            button={TEST_WIFI}
            disabled={!ready || Boolean(state && state.stage)}
            hint={hint}
            testId="wifi-test"
            onClick={handleClick}
        >
            <WifiTestResult state={state} />
        </TestSection>
    );
};
WifiTest.propTypes = {deviceId: PropTypes.string, draft: PropTypes.objectOf(PropTypes.string), vm: VM_SHAPE.isRequired};

/**
 * The Bluetooth test of the Board settings.
 * @param {object} props - `vm`; `attempt`: device-link's `testBluetooth`, for tests
 * @returns {React.ReactElement} the button and the outcome
 */
const BluetoothTest = ({attempt, vm}) => {
    const link = useBoardLink(vm);
    const [state, setState] = useState(null);
    const mounted = useMounted();
    const handleClick = useCallback(() => {
        const name = vm.runtime.boardLink.bluetoothName;
        setState({name, outcome: null});
        return testBluetooth(vm, attempt).then(outcome => mounted.current && setState({name, outcome}));
    }, [vm, attempt]);
    let hint = (
        <FormattedMessage
            defaultMessage="Choose the board in the browser's list. The cable stays connected."
            description="Beside the button of the Bluetooth test"
            id="gui.connectionTest.bluetooth.hint"
        />
    );
    let ready = true;
    if (!link) {
        ready = false;
        hint = CONNECT_FIRST;
    } else if (connectedBy(vm) === 'bluetooth') {
        ready = false;
        hint = (
            <FormattedMessage
                defaultMessage="The board is connected over Bluetooth now, so it works."
                description="Beside the disabled button of the Bluetooth test"
                id="gui.connectionTest.bluetooth.connected"
            />
        );
    } else if (!link.bluetooth || !link.bluetoothName) {
        ready = false;
        hint = (
            <FormattedMessage
                defaultMessage="Bluetooth is off on the board. Save this setting first, then test."
                description="Beside the disabled button of the Bluetooth test"
                id="gui.connectionTest.bluetooth.later"
            />
        );
    }
    const outcome = state && state.outcome;
    const values = state ? {name: <strong>{state.name}</strong>, detail: outcome && outcome.detail} : null;
    return (
        <TestSection
            button={(
                <FormattedMessage
                    defaultMessage="Test Bluetooth"
                    description="Button that connects to the board over Bluetooth to see whether it works"
                    id="gui.connectionTest.bluetooth.button"
                />
            )}
            disabled={!ready || Boolean(state && !outcome)}
            hint={hint}
            testId="bluetooth-test"
            onClick={handleClick}
        >
            {state ? (
                <Result
                    outcome={outcome ? outcome.result : 'running'}
                    testId="bluetooth-test-result"
                >
                    {outcome ? (BLUETOOTH_TEXTS[outcome.result] || FAILED)(values) : (
                        <FormattedMessage
                            defaultMessage="Connecting to {name}…"
                            description="Bluetooth test: running"
                            id="gui.connectionTest.bluetooth.running"
                            values={values}
                        />
                    )}
                </Result>
            ) : null}
        </TestSection>
    );
};
BluetoothTest.propTypes = {attempt: PropTypes.func, vm: VM_SHAPE.isRequired};

export {BluetoothTest, TEST_WIFI, WifiTest, WifiTestResult, useWifiTest};
