/**
 * OpenBlock / MakerBlocks: the default project is Scratch's with the MakerBlocks character (two costumes, maker-a and maker-b) in place
 * of the Scratch Cat (docs/design-repo-migration.md decision 12).
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import makerblocksDefaultProject, {MAKER_COSTUMES} from '../../../src/lib/makerblocks-default-project';
import scratchDefaultProject from '../../../src/lib/default-project';

const DIR = path.join(__dirname, '../../../src/lib/makerblocks-default-project');
const md5 = file => crypto.createHash('md5').update(fs.readFileSync(path.join(DIR, file)))
    .digest('hex');

describe('the MakerBlocks default project', () => {
    test('the costume ids are the md5 of the SVG files (Scratch names assets by their md5)', () => {
        expect(MAKER_COSTUMES.map(c => [c.name, c.id])).toEqual([
            ['maker-a', md5('maker-a.svg')],
            ['maker-b', md5('maker-b.svg')]
        ]);
    });

    test('Sprite1 wears the MakerBlocks character; the stage and the sounds are Scratch\'s', () => {
        const assets = makerblocksDefaultProject();
        const project = JSON.parse(assets[0].data);
        const sprite = project.targets.find(t => !t.isStage);
        expect(sprite.costumes.map(c => c.name)).toEqual(['maker-a', 'maker-b']);
        expect(sprite.costumes.map(c => c.md5ext)).toEqual(MAKER_COSTUMES.map(c => `${c.id}.svg`));
        expect(sprite.costumes[0]).toMatchObject({dataFormat: 'svg', bitmapResolution: 1, rotationCenterX: 50});
        const scratch = JSON.parse(scratchDefaultProject()[0].data);
        expect(project.targets.find(t => t.isStage)).toEqual(scratch.targets.find(t => t.isStage));
        expect(sprite.sounds).toEqual(scratch.targets.find(t => !t.isStage).sounds);
    });

    test('the assets hold the character and no longer the cat', () => {
        const ids = makerblocksDefaultProject().map(a => a.id);
        const cat = JSON.parse(scratchDefaultProject()[0].data).targets.find(t => !t.isStage)
            .costumes.map(c => c.assetId);
        expect(ids).toEqual(expect.arrayContaining(MAKER_COSTUMES.map(c => c.id)));
        cat.forEach(id => expect(ids).not.toContain(id));
        const character = makerblocksDefaultProject().find(a => a.id === MAKER_COSTUMES[0].id);
        expect(character).toMatchObject({assetType: 'ImageVector', dataFormat: 'SVG'});
    });
});
