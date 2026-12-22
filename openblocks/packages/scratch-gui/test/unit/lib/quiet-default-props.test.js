import quietDefaultProps from '../../../src/lib/quiet-default-props';

test('only React\'s notes about its next major version are dropped', () => {
    const error = jest.fn();
    const warn = jest.fn();
    const target = {error, warn};
    quietDefaultProps(target);
    target.error('Warning: %s: Support for defaultProps will be removed from function components …%s', 'Box', '');
    target.error('Warning: findDOMNode is deprecated and will be removed in the next major release. Instead, …%s', '');
    target.warn('Warning: componentWillReceiveProps has been renamed, and is not recommended for use. …%s', 'Tabs');
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    target.error('Warning: Failed %s type', 'prop');
    target.error(new Error('real'));
    target.warn('a real warning');
    expect(error).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);
});
