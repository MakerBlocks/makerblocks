/**
 * OpenBlock / MakerBlocks: the default project of MakerBlocks. Scratch's own (`./default-project`), with the
 * MakerBlocks character (three blocks, the front one smiling) in place of the Scratch Cat: two costumes, `maker-a` and
 * `maker-b` (squashed, laughing), so "next
 * costume" in a loop bounces (docs/design-repo-migration.md decision 12; the Scratch Cat is a Scratch trademark).
 */
import scratchDefaultProject from './default-project';
import makerA from '!raw-loader!./makerblocks-default-project/maker-a.svg?';
import makerB from '!raw-loader!./makerblocks-default-project/maker-b.svg?';

/** The character.s costumes: the id is the md5 of the SVG file (a unit test keeps them in step). */
export const MAKER_COSTUMES = [
    {id: '28f3c6c8d021b38bae69360cc6117dd2', name: 'maker-a', svg: makerA, rotationCenterX: 50, rotationCenterY: 45},
    {id: 'e79a51dff150847ee12ab724c5dc4cd8', name: 'maker-b', svg: makerB, rotationCenterX: 50, rotationCenterY: 45}
];

const textEncoder = () => {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder();
    // the same fallback as Scratch's default project
    const {TextEncoder: Fallback} = require('fastestsmallesttextencoderdecoder');
    return new Fallback();
};

/**
 * The default project's assets, the project JSON first, as Scratch's `default-project` returns them.
 * @param {Function} [translator] - Scratch's translator for the default names
 * @returns {Array<object>} the project and its assets
 */
const makerblocksDefaultProject = translator => {
    const assets = scratchDefaultProject(translator);
    const project = JSON.parse(assets[0].data);
    const sprite = project.targets.find(target => !target.isStage);
    const catIds = new Set(sprite.costumes.map(costume => costume.assetId));
    sprite.costumes = MAKER_COSTUMES.map(costume => ({
        assetId: costume.id,
        name: costume.name,
        bitmapResolution: 1,
        md5ext: `${costume.id}.svg`,
        dataFormat: 'svg',
        rotationCenterX: costume.rotationCenterX,
        rotationCenterY: costume.rotationCenterY
    }));
    const encoder = textEncoder();
    return [
        Object.assign({}, assets[0], {data: JSON.stringify(project)}),
        ...assets.slice(1).filter(asset => !catIds.has(asset.id)),
        ...MAKER_COSTUMES.map(costume => ({
            id: costume.id,
            assetType: 'ImageVector',
            dataFormat: 'SVG',
            data: encoder.encode(costume.svg)
        }))
    ];
};

export default makerblocksDefaultProject;
