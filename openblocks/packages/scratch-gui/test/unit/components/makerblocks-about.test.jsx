import React from 'react';
import {render, screen, act} from '@testing-library/react';
import {IntlProvider} from 'react-intl';
import {Provider} from 'react-redux';
import configureStore from 'redux-mock-store';
import {aboutLinks, boardSoftware, editorVersion, openAbout} from '../../../src/lib/makerblocks-about';
import MakerBlocksAbout from '../../../src/components/makerblocks-about/makerblocks-about.jsx';

const fakeVm = boards => ({runtime: {boards: {list: () => boards}}});
const board = (name, version, apiVersion) => ({manifest: {name, firmware: {version, apiVersion}}});

describe('the About box (docs/design-repo-migration.md decision 12)', () => {
    const RELEASE = {tag: 'v2.0.0', ahead: 0, commit: '28bd463'};
    const AFTER = {tag: 'v2.0.0', ahead: 3, commit: '5e1f0aa'};
    const DEVELOPMENT = {tag: null, ahead: 0, commit: '28bd463'};

    test('the version is the release tag the editor was built from, or the commits since it', () => {
        expect(editorVersion(RELEASE)).toEqual({
            kind: 'release',
            version: 'v2.0.0',
            notes: 'https://github.com/MakerBlocks/makerblocks/releases/tag/v2.0.0'
        });
        expect(editorVersion(AFTER)).toEqual({
            kind: 'after',
            version: 'v2.0.0 + 3 · 5e1f0aa',
            notes: 'https://github.com/MakerBlocks/makerblocks/compare/v2.0.0...5e1f0aa'
        });
        expect(editorVersion(DEVELOPMENT)).toEqual({
            kind: 'development',
            version: '28bd463',
            notes: 'https://github.com/MakerBlocks/makerblocks/commits/28bd463'
        });
        expect(editorVersion({tag: null, ahead: 0, commit: null}).notes)
            .toBe('https://github.com/MakerBlocks/makerblocks/commits/main');
    });

    test('links: the source (the AGPL offer), the release notes of this version, the guide, issues', () => {
        expect(aboutLinks(RELEASE)).toEqual({
            source: 'https://github.com/MakerBlocks/makerblocks',
            releaseNotes: 'https://github.com/MakerBlocks/makerblocks/releases/tag/v2.0.0',
            guide: 'https://github.com/MakerBlocks/makerblocks.github.io/wiki',
            issues: 'https://github.com/MakerBlocks/makerblocks/issues/new/choose'
        });
    });

    test('the board software comes from the registered boards; boards without firmware are left out', () => {
        const vm = fakeVm([board('SpotPear C3-1.44', '0510ba1bcb', '1.9.0'), {manifest: {name: 'No firmware'}}]);
        expect(boardSoftware(vm)).toEqual([{name: 'SpotPear C3-1.44', version: '0510ba1bcb', apiVersion: '1.9.0'}]);
        expect(boardSoftware(null)).toEqual([]);
    });

    test('opens on the event, shows the version, the boards, the links and both "not affiliated" lines', () => {
        const store = configureStore()({locales: {isRtl: false}});
        render(
            <Provider store={store}>
                <IntlProvider locale="en">
                    <MakerBlocksAbout
                        build={RELEASE}
                        vm={fakeVm([board('SpotPear S3-1.28 LCD BOX', '93cabc4b66', '1.9.0')])}
                    />
                </IntlProvider>
            </Provider>
        );
        expect(screen.queryByText(/Version v2\.0\.0/)).toBeNull();
        act(() => openAbout());
        expect(screen.getByText(/Version v2\.0\.0 ·/)).toBeTruthy();
        expect(screen.getByRole('link', {name: /What's new in v2\.0\.0/})).toBeTruthy();
        expect(screen.getByText(/SpotPear S3-1\.28 LCD BOX/).textContent).toContain('93cabc4b66');
        expect(screen.getByRole('link', {name: /Source code/}).getAttribute('href'))
            .toBe('https://github.com/MakerBlocks/makerblocks');
        expect(screen.getByText(/Not affiliated with the Scratch Foundation or with the makers of the boards/)).toBeTruthy();
    });

    test.each([
        ['a build after the release names the commits since it', {tag: 'v2.0.0', ahead: 3, commit: '5e1f0aa'},
            /Version v2\.0\.0 \+ 3 · 5e1f0aa ·/, /What's new in v2\.0\.0 \+ 3 · 5e1f0aa/,
            'https://github.com/MakerBlocks/makerblocks/compare/v2.0.0...5e1f0aa'],
        ['a build before any release is a development build', {tag: null, ahead: 0, commit: '28bd463'},
            /Development build 28bd463 ·/, /Changes in this build/,
            'https://github.com/MakerBlocks/makerblocks/commits/28bd463']
    ])('%s', (_, build, versionText, linkText, href) => {
        const store = configureStore()({locales: {isRtl: false}});
        render(
            <Provider store={store}>
                <IntlProvider locale="en">
                    <MakerBlocksAbout
                        build={build}
                        vm={fakeVm([])}
                    />
                </IntlProvider>
            </Provider>
        );
        act(() => openAbout());
        expect(screen.getByText(versionText)).toBeTruthy();
        expect(screen.getByRole('link', {name: linkText}).getAttribute('href')).toBe(href);
    });
});
