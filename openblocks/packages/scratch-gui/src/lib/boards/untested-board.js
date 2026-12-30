/**
 * OpenBlock / MakerBlocks: a board whose support nobody has tried on the real board yet (manifest status "wip"): it
 * can be used and its firmware installed, after a warning. The warning comes once per board while the page is open.
 */
import {defineMessages} from 'react-intl';

const untestedMessages = defineMessages({
    title: {
        id: 'gui.untestedBoard.title',
        defaultMessage: '{board}: not tested yet',
        description: 'Title of the warning shown when a board is chosen that nobody has tried with MakerBlocks yet'
    },
    warning: {
        id: 'gui.untestedBoard.warning',
        defaultMessage: 'Nobody has tested MakerBlocks on this board yet. Its blocks and its firmware may contain ' +
            'mistakes. You use them at your own risk.',
        description: 'Warning about a board that nobody has tried yet, in a window of its own and before its ' +
            'firmware is installed'
    },
    understood: {
        id: 'gui.untestedBoard.understood',
        defaultMessage: 'I understand',
        description: 'Button that closes the warning about a board that nobody has tried yet'
    }
});

const warned = new Set();

/**
 * @param {string} deviceId - a board's device id
 * @returns {boolean} whether the person has seen the warning about it since the page was opened
 */
const isWarned = deviceId => warned.has(deviceId);

/**
 * The person has seen the warning about a board.
 * @param {string} deviceId - its device id
 */
const rememberWarned = deviceId => {
    warned.add(deviceId);
};

export {isWarned, rememberWarned, untestedMessages};
