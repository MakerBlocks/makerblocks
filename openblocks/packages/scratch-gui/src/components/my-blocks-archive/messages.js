/** OpenBlock / MakerBlocks: the words of the My Blocks archive (docs/design-my-blocks-archive.md). */
import {defineMessages} from 'react-intl';

/** The buttons of the My Blocks category. */
const buttonMessages = defineMessages({
    add: {
        id: 'gui.makerblocks.myBlocks.addButton',
        defaultMessage: '+ Add from archive',
        description: 'Button in the My Blocks category that opens a project file and copies My Blocks out of it'
    },
    export: {
        id: 'gui.makerblocks.myBlocks.exportButton',
        defaultMessage: 'Export',
        description: 'Button in the My Blocks category that saves My Blocks in a file for other projects'
    }
});

/** What is said about a My Block, by the `kind` of the note (lib/my-blocks-archive/choices.js). */
const noteMessages = defineMessages({
    comesAlong: {
        id: 'gui.makerblocks.myBlocks.note.comesAlong',
        defaultMessage: '{count, plural, one {Comes along: {names} uses it.} other {Comes along: {names} use it.}}',
        description: 'This My Block is taken too because other chosen ones use it; {names} are those blocks'
    },
    usesYours: {
        id: 'gui.makerblocks.myBlocks.note.usesYours',
        defaultMessage: '{names} will use yours.',
        description: 'The project has a My Block of this name; the added blocks {names} will use the one of the project'
    },
    uses: {
        id: 'gui.makerblocks.myBlocks.note.uses',
        defaultMessage: 'Uses {names}.',
        description: 'The other My Blocks that this one uses'
    },
    brings: {
        id: 'gui.makerblocks.myBlocks.note.brings',
        defaultMessage: 'Variables, lists and messages: {names}',
        description: 'The variables, lists and broadcast messages that come with a My Block'
    },
    yourVariables: {
        id: 'gui.makerblocks.myBlocks.note.yourVariables',
        defaultMessage: 'Your project already has {names}: the block will use yours.',
        description: 'Variables or lists of the same name exist in the project and are used, not made again'
    },
    costumesAndSounds: {
        id: 'gui.makerblocks.myBlocks.note.costumesAndSounds',
        defaultMessage: 'Costumes and sounds are not copied. This block names {names}.',
        description: 'A My Block names costumes or sounds, which stay behind'
    },
    extension: {
        id: 'gui.makerblocks.myBlocks.note.extension',
        defaultMessage: 'Adds the extension {name}.',
        description: 'Adding this My Block also adds an extension to the project'
    },
    pack: {
        id: 'gui.makerblocks.myBlocks.note.pack',
        defaultMessage: 'Adds the block pack {name}.',
        description: 'Adding this My Block also adds a block pack to the project'
    },
    packMissing: {
        id: 'gui.makerblocks.myBlocks.note.packMissing',
        defaultMessage: 'Needs the block pack {name}, which cannot be loaded. Its blocks come in grey and do ' +
            'nothing until you add the pack.',
        description: 'A My Block uses blocks of a pack that is not available'
    },
    otherBoard: {
        id: 'gui.makerblocks.myBlocks.note.otherBoard',
        defaultMessage: 'Has blocks for the board {board}. You can add it, but those blocks only work with that board.',
        description: 'A My Block has blocks of another board than the one the project uses'
    },
    otherBoardPack: {
        id: 'gui.makerblocks.myBlocks.note.otherBoardPack',
        defaultMessage: 'Has blocks of {pack} for the board {board}. Choose that board first, then open the ' +
            'archive again.',
        description: 'A My Block has blocks of a block pack that works only with another board, so it cannot be added'
    },
    unknownBoard: {
        id: 'gui.makerblocks.myBlocks.note.unknownBoard',
        defaultMessage: 'Has blocks for a board this editor does not know ({name}), so it cannot be added.',
        description: 'A My Block was made for a board that the editor does not have; {name} is its technical name'
    },
    unknownBlocks: {
        id: 'gui.makerblocks.myBlocks.note.unknownBlocks',
        defaultMessage: 'Has blocks this editor does not know ({name}), so it cannot be added.',
        description: 'A My Block uses blocks that the editor does not have; {name} is their technical name'
    },
    usedBlocked: {
        id: 'gui.makerblocks.myBlocks.note.usedBlocked',
        defaultMessage: 'Uses a My Block that cannot be added.',
        description: 'A My Block cannot be added because another one it uses cannot'
    },
    usedLacks: {
        id: 'gui.makerblocks.myBlocks.note.usedLacks',
        defaultMessage: 'Uses a My Block that does not fit your project. See what that one says.',
        description: 'Another My Block that this one uses needs a board or block pack that is missing'
    },
    pins: {
        id: 'gui.makerblocks.myBlocks.note.pins',
        defaultMessage: 'Your board does not have {names}. Choose other pins in the blocks.',
        description: 'A My Block uses pins that the board of the project does not have; {names} are the pins'
    },
    wiring: {
        id: 'gui.makerblocks.myBlocks.note.wiring',
        defaultMessage: 'Names a part of the Wiring tab. The wiring is not copied: add that part to yours.',
        description: 'A My Block names a part of the wiring diagram, which stays behind'
    },
    missing: {
        id: 'gui.makerblocks.myBlocks.note.missing',
        defaultMessage: 'Uses My Blocks that its own project does not have: {names}',
        description: 'A My Block uses other My Blocks that do not exist in its own project either'
    },
    name: {
        id: 'gui.makerblocks.myBlocks.note.name',
        defaultMessage: '“{name}”',
        description: 'A name in quotation marks: of a My Block, a variable, a costume or a pin, in a list of names'
    },
    newName: {
        id: 'gui.makerblocks.myBlocks.note.newName',
        defaultMessage: 'Is added as “{name}”.',
        description: 'A My Block gets a number in its name, as another chosen one has the same name'
    }
});

/** Why an archive cannot be used, by the `code` of the error. */
const errorMessages = defineMessages({
    'address': {
        id: 'gui.makerblocks.myBlocks.error.address',
        defaultMessage: 'This is not a web address. It should look like this: https://example.com/blocks.sb3',
        description: 'What was typed cannot be read as a web address'
    },
    'unreachable': {
        id: 'gui.makerblocks.myBlocks.error.unreachable',
        defaultMessage: 'This address cannot be read. Many sites do not let other pages read their files. Download ' +
            'the file in your browser, then choose “Open a file” here.',
        description: 'The site does not answer, or does not allow reading from another site. “Open a file” is ' +
            'gui.makerblocks.myBlocks.openFile'
    },
    'status': {
        id: 'gui.makerblocks.myBlocks.error.status',
        defaultMessage: 'The site did not give the file (error {status}). Check the address.',
        description: 'The site answered with an HTTP error, for example 404'
    },
    'too-big': {
        id: 'gui.makerblocks.myBlocks.error.tooBig',
        defaultMessage: 'This file is larger than {size} MB, so it is not read.',
        description: 'The archive is over the size limit'
    },
    'not-a-project': {
        id: 'gui.makerblocks.myBlocks.error.notAProject',
        defaultMessage: 'This is not a project file (.sb3) or sprite file (.sprite3).',
        description: 'The file is something else, or damaged'
    },
    'scratch-2': {
        id: 'gui.makerblocks.myBlocks.error.scratch2',
        defaultMessage: 'This file is from Scratch 2. Open it as a project and save it again, then use the new file.',
        description: 'The file has the older format of Scratch 2'
    },
    'add': {
        id: 'gui.makerblocks.myBlocks.error.add',
        defaultMessage: 'The blocks could not be added.',
        description: 'Something went wrong while the chosen My Blocks were added'
    },
    'save': {
        id: 'gui.makerblocks.myBlocks.error.save',
        defaultMessage: 'The archive could not be saved.',
        description: 'Something went wrong while the chosen My Blocks were saved in a file'
    }
});

export {buttonMessages, errorMessages, noteMessages};
