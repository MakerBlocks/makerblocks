import {Blocks} from '../../../src/containers/blocks.jsx';

describe('Blocks container onWorkspaceUpdate', () => {
    let instance;

    beforeEach(() => {
        // Minimal mock instance — just enough for onWorkspaceUpdate to run
        instance = {
            getToolboxXML: jest.fn().mockReturnValue(null),
            onWorkspaceMetricsChange: jest.fn(),
            onCodeNeedUpdateDebounced: jest.fn(),
            defineCategoryBlocks: jest.fn(),
            defineOtherBoard: Blocks.prototype.defineOtherBoard,
            toolboxUpdateChangeListener: jest.fn(),
            props: {
                vm: {editingTarget: null, otherBoardsInProject: () => []},
                workspaceMetrics: {targets: {}},
                updateToolboxState: jest.fn()
            },
            workspace: {
                removeChangeListener: jest.fn(),
                addChangeListener: jest.fn(),
                clearUndo: jest.fn()
            },
            ScratchBlocks: {
                Events: {
                    disable: jest.fn(),
                    enable: jest.fn()
                },
                utils: {
                    xml: {
                        textToDom: jest.fn().mockReturnValue(document.createElement('xml'))
                    }
                },
                clearWorkspaceAndLoadFromXml: jest.fn()
            }
        };
    });

    test('Events.enable() is called after a successful workspace load', () => {
        Blocks.prototype.onWorkspaceUpdate.call(instance, {xml: '<xml/>'});

        expect(instance.ScratchBlocks.Events.disable).toHaveBeenCalled();
        expect(instance.ScratchBlocks.Events.enable).toHaveBeenCalled();
    });

    test('Events.enable() is called even when clearWorkspaceAndLoadFromXml throws', () => {
        instance.ScratchBlocks.clearWorkspaceAndLoadFromXml.mockImplementation(() => {
            throw new Error('workspace load failed');
        });

        Blocks.prototype.onWorkspaceUpdate.call(instance, {xml: '<xml/>'});

        expect(instance.ScratchBlocks.Events.disable).toHaveBeenCalled();
        expect(instance.ScratchBlocks.Events.enable).toHaveBeenCalled();
    });

    test('Events.enable() is called even when textToDom throws', () => {
        instance.ScratchBlocks.utils.xml.textToDom.mockImplementation(() => {
            throw new Error('XML parse failed');
        });

        Blocks.prototype.onWorkspaceUpdate.call(instance, {xml: 'invalid xml'});

        expect(instance.ScratchBlocks.Events.disable).toHaveBeenCalled();
        expect(instance.ScratchBlocks.Events.enable).toHaveBeenCalled();
    });

    test('the Python is made again for the workspace now shown', () => {
        Blocks.prototype.onWorkspaceUpdate.call(instance, {xml: '<xml/>'});

        expect(instance.onCodeNeedUpdateDebounced).toHaveBeenCalled();
    });

    test('the blocks of another board in the project are defined before the workspace is drawn', () => {
        const category = {id: 'makerblocks_wireless'};
        instance.props.vm = {
            editingTarget: null,
            otherBoardsInProject: () => [{deviceId: 'makerblocks', categories: [category]}],
            runtime: {boards: {get: () => null}, analysisRealDeviceId: id => id}
        };
        let definedWhenDrawn = null;
        instance.ScratchBlocks.clearWorkspaceAndLoadFromXml.mockImplementation(() => {
            definedWhenDrawn = instance.defineCategoryBlocks.mock.calls.map(call => call[0]);
        });

        Blocks.prototype.onWorkspaceUpdate.call(instance, {xml: '<xml/>'});

        expect(definedWhenDrawn).toEqual([category]);
    });
});

describe('Blocks container: the My Blocks category', () => {
    test('has the archive\'s buttons after "Make a Block", in the editor\'s language', () => {
        const element = type => document.createElement(type);
        const makeABlock = element('button');
        const call = element('block');
        const instance = {
            ScratchBlocks: {ScratchProcedures: {getProceduresCategory: () => [makeABlock, call]}},
            props: {
                messages: {'gui.makerblocks.myBlocks.exportButton': 'Exportieren'},
                onOpenAddMyBlocks: jest.fn(),
                onOpenExportMyBlocks: jest.fn()
            }
        };
        const workspace = {registerButtonCallback: jest.fn()};
        const contents = Blocks.prototype.getProceduresCategory.call(instance, workspace);
        expect(contents[0]).toBe(makeABlock);
        expect(contents[3]).toBe(call);
        expect(contents.slice(1, 3).map(button => button.getAttribute('text')))
            .toEqual(['+ Add from archive', 'Exportieren']);
        const callbacks = new Map(workspace.registerButtonCallback.mock.calls);
        expect(contents.slice(1, 3).map(button => callbacks.get(button.getAttribute('callbackKey'))))
            .toEqual([instance.props.onOpenAddMyBlocks, instance.props.onOpenExportMyBlocks]);
    });
});
