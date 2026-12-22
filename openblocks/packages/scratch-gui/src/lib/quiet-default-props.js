/**
 * OpenBlock / MakerBlocks: development builds of React 18 warn once for each function component with `defaultProps`:
 * about thirty here, of Scratch's and of libraries, which filled the console and hid what matters. They are about the
 * next major version of React. Only that message is dropped; production builds have none.
 * @param {object} [target] - the console
 */
const quietDefaultProps = (target = console) => {
    const say = target.error;
    target.error = (...args) => {
        if (typeof args[0] === 'string' && args[0].includes('Support for defaultProps will be removed')) return;
        say.apply(target, args);
    };
};

if (process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test') quietDefaultProps();

export default quietDefaultProps;
