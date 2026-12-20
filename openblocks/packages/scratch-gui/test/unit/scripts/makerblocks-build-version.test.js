const {buildVersion, parseDescribe} = require('../../../scripts/makerblocks-build-version');

describe('the editor\'s version comes from git when it is built', () => {
    test('git describe gives the newest vX.Y.Z tag, the commits since it and the commit', () => {
        expect(parseDescribe('v2.0.0-0-g28bd463')).toEqual({tag: 'v2.0.0', ahead: 0, commit: '28bd463'});
        expect(parseDescribe('v2.1.10-12-g5e1f0aa\n')).toEqual({tag: 'v2.1.10', ahead: 12, commit: '5e1f0aa'});
        expect(parseDescribe('fw-bbc-microbit-1.1.1_2.1.2-0-gabcdef0')).toBeNull();
        expect(parseDescribe('')).toBeNull();
    });

    test('a tag on the commit is a release; without a tag the commit alone names the build', () => {
        const git = answers => args => {
            const answer = answers[args[0]];
            if (answer instanceof Error) throw answer;
            return answer;
        };
        expect(buildVersion(git({'describe': 'v2.0.0-0-g28bd463', 'rev-parse': '28bd463\n'})))
            .toEqual({tag: 'v2.0.0', ahead: 0, commit: '28bd463'});
        expect(buildVersion(git({'describe': new Error('No names found'), 'rev-parse': '28bd463\n'})))
            .toEqual({tag: null, ahead: 0, commit: '28bd463'});
        expect(buildVersion(git({'describe': new Error('not a git repository'),
            'rev-parse': new Error('not a git repository')})))
            .toEqual({tag: null, ahead: 0, commit: null});
    });
});
