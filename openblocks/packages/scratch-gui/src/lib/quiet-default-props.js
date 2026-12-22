/**
 * OpenBlock / MakerBlocks: development builds of React 18 note what its next major version drops, once for each
 * component: about thirty with `defaultProps`, and the older ways of a few of Scratch's components and of libraries
 * (the pop-up of the direction picker). They filled the console and hid what matters. Only these messages are dropped;
 * production builds have none.
 */
const NEXT_MAJOR = [
    'Support for defaultProps will be removed',
    'findDOMNode is deprecated and will be removed in the next major release',
    'componentWillMount has been renamed',
    'componentWillReceiveProps has been renamed'
];

/**
 * @param {object} [target] - the console
 */
const quietDefaultProps = (target = console) => {
    ['error', 'warn'].forEach(level => {
        const say = target[level];
        target[level] = (...args) => {
            if (typeof args[0] === 'string' && NEXT_MAJOR.some(text => args[0].includes(text))) return;
            say.apply(target, args);
        };
    });
};

if (process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test') quietDefaultProps();

export default quietDefaultProps;
