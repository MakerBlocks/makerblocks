import quietDefaultProps from '../../../src/lib/quiet-default-props';

test('only the defaultProps notice is dropped', () => {
    const error = jest.fn();
    const target = {error};
    quietDefaultProps(target);
    target.error('Warning: %s: Support for defaultProps will be removed from function components …%s', 'Box', '');
    expect(error).not.toHaveBeenCalled();
    target.error('Warning: Failed %s type', 'prop');
    target.error(new Error('real'));
    expect(error).toHaveBeenCalledTimes(2);
});
