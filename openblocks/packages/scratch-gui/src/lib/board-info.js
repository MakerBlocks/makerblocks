/**
 * OpenBlock / MakerBlocks: opens the Board information window (components/board-info/board-info.jsx, mounted once in
 * the menu bar).
 */
const OPEN_EVENT = 'makerblocks-open-board-info';

const openBoardInfo = () => window.dispatchEvent(new window.CustomEvent(OPEN_EVENT));

/**
 * @param {function} listener - called when the window is asked for
 * @returns {function} stop listening
 */
const onOpenBoardInfo = listener => {
    window.addEventListener(OPEN_EVENT, listener);
    return () => window.removeEventListener(OPEN_EVENT, listener);
};

export {onOpenBoardInfo, openBoardInfo};
