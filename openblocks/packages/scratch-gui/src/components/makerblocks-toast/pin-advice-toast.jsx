/**
 * OpenBlock / MakerBlocks: the toast that says why a pin just chosen in a block's dropdown needs care (the BOOT
 * button, the bootloader's serial port, the battery's power hold, a part wired there). The pin plan announces it
 * (lib/makerblocks-pin-plan.js, `announceChosenPin`) every time such a pin is chosen; it closes by itself after a
 * few seconds. The block keeps its ⚠ badge with the same texts in its tooltip.
 */
import React, {useCallback, useEffect, useState} from 'react';
import {FormattedMessage} from 'react-intl';

import {PIN_ADVICE_TOAST_EVENT, PIN_ADVICE_TOAST_MS} from '../../lib/makerblocks-toast';
import styles from './connected-toast.css';

const PinAdviceToast = () => {
    const [detail, setDetail] = useState(null);
    useEffect(() => {
        let timer = null;
        const show = event => {
            setDetail(event.detail || null);
            clearTimeout(timer);
            timer = setTimeout(() => setDetail(null), PIN_ADVICE_TOAST_MS);
        };
        window.addEventListener(PIN_ADVICE_TOAST_EVENT, show);
        return () => {
            window.removeEventListener(PIN_ADVICE_TOAST_EVENT, show);
            clearTimeout(timer);
        };
    }, []);
    const handleDismiss = useCallback(() => setDetail(null), []);
    if (!detail || !detail.texts || !detail.texts.length) return null;
    const error = detail.level === 'error';
    return (
        <div
            className={styles.toast}
            data-testid="pin-advice-toast"
            data-tone={error ? 'error' : 'warning'}
            role="status"
        >
            <div className={styles.icon}>
                <svg
                    aria-hidden="true"
                    height="22"
                    viewBox="0 0 16 16"
                    width="22"
                >
                    <path
                        d="M8 .9l7.4 13.2a1 1 0 0 1-.9 1.4H1.5a1 1 0 0 1-.9-1.4z"
                        fill={error ? '#e64c3c' : '#ff7a00'}
                    />
                    <path
                        d="M8 5.6v4.6"
                        stroke="#fff"
                        strokeLinecap="round"
                        strokeWidth="2"
                    />
                    <circle
                        cx="8"
                        cy="12.7"
                        fill="#fff"
                        r="1.1"
                    />
                </svg>
            </div>
            <div className={styles.body}>
                <strong className={styles.title}>
                    {error ? (
                        <FormattedMessage
                            defaultMessage="This pin cannot be used here"
                            description="Heading of the toast shown when a pin chosen in a block cannot be used for it"
                            id="gui.makerblocksToast.pinError"
                        />
                    ) : (
                        <FormattedMessage
                            defaultMessage="Take care with this pin"
                            description="Heading of the toast shown when a pin chosen in a block has a warning"
                            id="gui.makerblocksToast.pinWarning"
                        />
                    )}
                </strong>
                {detail.texts.map(text => (
                    <span
                        className={styles.text}
                        key={text}
                    >
                        {text}
                    </span>
                ))}
            </div>
            <button
                aria-label="Dismiss"
                className={styles.dismiss}
                onClick={handleDismiss}
            >
                {'×'}
            </button>
        </div>
    );
};

export default PinAdviceToast;
