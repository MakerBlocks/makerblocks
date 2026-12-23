/**
 * OpenBlock / MakerBlocks: the field for the name of a Wi-Fi network while a board is on the USB cable: closed it shows
 * the name; open, the networks the board sees, the chosen one first, kept up to date (lib/wifi-networks.js). The last
 * row is for a network that hides its name, which is typed.
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useId, useRef, useState} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';

import {isGone, levelOf, useWifiNetworks} from '../../lib/wifi-networks';
import Spinner from '../spinner/spinner.jsx';
import WifiSymbol from './wifi-symbol.jsx';
import styles from './network-picker.css';

/** The key of the last row; a network's has a colon. */
const TYPE = 'type';
const keyOf = ssid => `n:${ssid}`;
const rowId = (list, key) => `${list}-${encodeURIComponent(key)}`;

const messages = defineMessages({
    fromList: {
        id: 'gui.networkPicker.fromList',
        defaultMessage: 'Choose from the networks the board sees',
        description: 'Name of the arrow button beside a typed Wi-Fi network name: opens the list instead'
    },
    signal: {
        id: 'gui.networkPicker.signal',
        defaultMessage: '{ssid}, signal {level} of 4',
        description: 'List of Wi-Fi networks, for screen readers: a network without a password'
    },
    signalSecured: {
        id: 'gui.networkPicker.signalSecured',
        defaultMessage: '{ssid}, signal {level} of 4, needs a password',
        description: 'List of Wi-Fi networks, for screen readers: a network with a password'
    }
});

const Row = ({active, children, className, id, itemKey, label, selected, onActive, onPick}) => {
    const row = useRef(null);
    const handleClick = useCallback(() => onPick(itemKey), [itemKey, onPick]);
    const handleEnter = useCallback(() => onActive(itemKey), [itemKey, onActive]);
    useEffect(() => {
        if (active && row.current.scrollIntoView) row.current.scrollIntoView({block: 'nearest'});
    }, [active]);
    return (
        <div
            aria-label={label}
            aria-selected={selected}
            className={classNames(styles.row, styles.option, className, {
                [styles.active]: active,
                [styles.selected]: selected
            })}
            data-testid={itemKey === TYPE ? 'network-type' : 'network'}
            id={id}
            ref={row}
            role="option"
            onClick={handleClick}
            onMouseEnter={handleEnter}
        >
            {children}
        </div>
    );
};
Row.propTypes = {
    active: PropTypes.bool,
    children: PropTypes.node,
    className: PropTypes.string,
    id: PropTypes.string,
    itemKey: PropTypes.string.isRequired,
    label: PropTypes.string,
    onActive: PropTypes.func.isRequired,
    onPick: PropTypes.func.isRequired,
    selected: PropTypes.bool
};

const Status = ({detail, state}) => {
    if (state === 'looking') {
        return (
            <FormattedMessage
                defaultMessage="Looking for networks…"
                description="List of Wi-Fi networks: the board looks for them, beside a spinner"
                id="gui.networkPicker.looking"
            />
        );
    }
    if (state === 'busy') {
        return (
            <FormattedMessage
                defaultMessage="The program on the board uses Bluetooth, and this board has memory for Wi-Fi or for Bluetooth, not for both. Upload a program without Bluetooth to see the networks." // eslint-disable-line @stylistic/max-len
                description="List of Wi-Fi networks: the board cannot look for them, as its one radio is taken"
                id="gui.networkPicker.busy"
            />
        );
    }
    if (state === 'failed') {
        return (
            <FormattedMessage
                defaultMessage="The board could not look for networks: {detail}"
                description="List of Wi-Fi networks: looking failed; {detail} is the technical reason"
                id="gui.networkPicker.failed"
                values={{detail}}
            />
        );
    }
    return (
        <FormattedMessage
            defaultMessage="The board sees no networks yet."
            description="List of Wi-Fi networks: the board found none, and keeps looking"
            id="gui.networkPicker.none"
        />
    );
};
Status.propTypes = {detail: PropTypes.string, state: PropTypes.string.isRequired};

const NetworkList = ({active, id, networks, value, onActive, onPick}) => {
    const {formatMessage} = useIntl();
    const {detail, rows, state} = networks;
    const box = useRef(null);
    const chosen = rows.find(({ssid}) => ssid === value) || null;
    const shown = [...(value ? [chosen || {ssid: value}] : []), ...rows.filter(row => row !== chosen)];
    useEffect(() => {
        // the list opens below the edge of a small dialog
        if (box.current.scrollIntoView) box.current.scrollIntoView({block: 'nearest'});
    }, [rows.length]);
    // the field keeps the focus, and with it the keys
    const keepFocus = useCallback(event => event.preventDefault(), []);
    return (
        <div
            className={styles.list}
            data-testid="network-list"
            id={id}
            ref={box}
            role="listbox"
            onMouseDown={keepFocus}
        >
            {shown.map(row => {
                const {rssi, secured, ssid} = row;
                // nothing is known of the chosen one before the first look
                const known = Boolean(chosen) || ssid !== value;
                const gone = known ? isGone(row) : state === 'ready';
                const level = known && !gone ? levelOf(rssi) : 0;
                const said = secured ? messages.signalSecured : messages.signal;
                return (
                    <Row
                        active={active === keyOf(ssid)}
                        className={gone ? styles.gone : null}
                        id={rowId(id, keyOf(ssid))}
                        itemKey={keyOf(ssid)}
                        key={ssid}
                        label={level ? formatMessage(said, {ssid, level}) : null}
                        selected={ssid === value}
                        onActive={onActive}
                        onPick={onPick}
                    >
                        {known || gone ? (
                            <WifiSymbol
                                gone={gone}
                                level={level}
                                secured={secured}
                            />
                        ) : <span className={styles.place} />}
                        <span className={styles.name}>{ssid}</span>
                        {gone ? (
                            <span className={styles.note}>
                                <FormattedMessage
                                    defaultMessage="Not found"
                                    description="List of Wi-Fi networks: the board does not see this one"
                                    id="gui.networkPicker.gone"
                                />
                            </span>
                        ) : null}
                    </Row>
                );
            })}
            {state === 'ready' && rows.length ? null : (
                <div
                    className={classNames(styles.row, styles.status)}
                    data-state={state}
                    data-testid="network-status"
                    role="status"
                >
                    {state === 'looking' ? (
                        <span className={styles.place}>
                            <Spinner
                                small
                                level="info"
                            />
                        </span>
                    ) : null}
                    <span>
                        <Status
                            detail={detail}
                            state={state}
                        />
                    </span>
                </div>
            )}
            <Row
                active={active === TYPE}
                className={styles.last}
                id={rowId(id, TYPE)}
                itemKey={TYPE}
                onActive={onActive}
                onPick={onPick}
            >
                <FormattedMessage
                    defaultMessage="Type the name…"
                    description="List of Wi-Fi networks: last row, for a network that hides its name"
                    id="gui.networkPicker.type"
                />
            </Row>
        </div>
    );
};
NetworkList.propTypes = {
    active: PropTypes.string,
    id: PropTypes.string.isRequired,
    networks: PropTypes.shape({
        detail: PropTypes.string,
        rows: PropTypes.arrayOf(PropTypes.object),
        state: PropTypes.string
    }).isRequired,
    onActive: PropTypes.func.isRequired,
    onPick: PropTypes.func.isRequired,
    value: PropTypes.string
};

/**
 * The field.
 * @param {object} props - `children`: the text field for a typed name; `scan`: see `useWifiNetworks`; `value`: the
 * network's name; `onChoose(ssid)`
 * @returns {React.ReactElement} the field and, while it is open, its list
 */
const NetworkPicker = ({children, disabled, label, scan, value, onChoose}) => {
    const {formatMessage} = useIntl();
    const id = useId();
    const [open, setOpen] = useState(false);
    const [typing, setTyping] = useState(false);
    const [active, setActive] = useState(null);
    const box = useRef(null);
    const networks = useWifiNetworks(scan, open);
    const show = useCallback(on => {
        setOpen(on);
        setActive(on && value ? keyOf(value) : null);
    }, [value]);
    const handleClick = useCallback(() => show(!open), [open, show]);
    const pick = useCallback(key => {
        show(false);
        setTyping(key === TYPE);
        if (key !== TYPE) onChoose(key.slice(keyOf('').length));
    }, [onChoose, show]);
    const wasTyping = useRef(false);
    useEffect(() => {
        if (typing && !wasTyping.current) box.current.querySelector('input').focus();
        wasTyping.current = typing;
    }, [typing]);
    useEffect(() => {
        if (!open) return;
        const outside = event => {
            if (!box.current.contains(event.target)) show(false);
        };
        document.addEventListener('mousedown', outside);
        return () => document.removeEventListener('mousedown', outside);
    }, [open, show]);
    const handleKey = useCallback(event => {
        const {key} = event;
        if (!open) {
            if (key === 'ArrowDown' && event.target.tagName === 'BUTTON') {
                event.preventDefault();
                show(true);
            }
            return;
        }
        const others = networks.rows.map(({ssid}) => ssid).filter(ssid => ssid !== value);
        const keys = [...(value ? [value] : []), ...others].map(keyOf).concat(TYPE);
        const at = keys.indexOf(active);
        if (key === 'ArrowDown') setActive(keys[Math.min(at + 1, keys.length - 1)]);
        else if (key === 'ArrowUp') setActive(keys[Math.max(at - 1, 0)]);
        else if (key === 'Enter' && active) pick(active);
        else if (key === 'Escape') show(false);
        else {
            if (key === 'Tab') show(false);
            return;
        }
        event.preventDefault();
        event.stopPropagation(); // Escape closes the list, not the dialog
    }, [active, networks, open, pick, show, value]);
    return (
        <div
            className={styles.picker}
            ref={box}
            onKeyDown={handleKey}
        >
            {typing ? children : null}
            <button
                aria-activedescendant={open && active ? rowId(id, active) : null}
                aria-controls={open ? id : null}
                aria-expanded={open}
                aria-haspopup="listbox"
                aria-label={typing ? formatMessage(messages.fromList) : `${label}: ${value}`}
                className={classNames(styles.field, {[styles.back]: typing})}
                data-testid="network-picker"
                disabled={disabled}
                role="combobox"
                type="button"
                onClick={handleClick}
            >
                {typing ? null : (
                    <span className={classNames(styles.name, {[styles.empty]: !value})}>
                        {value || (
                            <FormattedMessage
                                defaultMessage="Choose your network"
                                description="Closed list of Wi-Fi networks while none is chosen"
                                id="gui.networkPicker.choose"
                            />
                        )}
                    </span>
                )}
                <span className={styles.arrow} />
            </button>
            {open ? (
                <NetworkList
                    active={active}
                    id={id}
                    networks={networks}
                    value={value}
                    onActive={setActive}
                    onPick={pick}
                />
            ) : null}
        </div>
    );
};
NetworkPicker.propTypes = {
    children: PropTypes.node.isRequired,
    disabled: PropTypes.bool,
    label: PropTypes.string.isRequired,
    onChoose: PropTypes.func.isRequired,
    scan: PropTypes.func.isRequired,
    value: PropTypes.string
};

export default NetworkPicker;
