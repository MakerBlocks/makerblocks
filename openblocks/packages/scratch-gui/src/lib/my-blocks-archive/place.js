/**
 * OpenBlock / MakerBlocks: puts imported My Blocks on the workspace as one change, which one undo takes back
 * (docs/design-my-blocks-archive.md). The VM follows the workspace's events, as it does for every other change.
 */

/** Between two scripts, and between the first one and the edge of an empty workspace, in workspace units. */
const GAP = 40;

/**
 * @param {object} ScratchBlocks - scratch-blocks
 * @param {string} xml - a definition's stack
 * @returns {Element} it as workspace XML
 */
const domOf = (ScratchBlocks, xml) =>
    ScratchBlocks.utils.xml.textToDom(`<xml xmlns="http://www.w3.org/1999/xhtml">${xml}</xml>`);

/**
 * Where the scripts go: below what is on the workspace, or at the top left of an empty one's view.
 * @param {Workspace} workspace - the workspace
 * @returns {{x: number, y: number}} the first one's place
 */
const freePlace = workspace => {
    if (workspace.getTopBlocks(false).length) {
        const box = workspace.getBlocksBoundingBox();
        return {x: box.left, y: box.bottom + GAP};
    }
    const view = workspace.getMetricsManager().getViewMetrics(true);
    return {x: view.left + GAP, y: view.top + GAP};
};

/**
 * Gives a variable of the VM its imported value.
 * @param {VirtualMachine} vm - the VM
 * @param {{id: string, value: *}} variable - the imported variable
 */
const setValue = (vm, {id, value}) => {
    const variable = vm.editingTarget.lookupVariableById(id);
    if (variable) variable.value = Array.isArray(value) ? value.slice() : value;
};

/**
 * Makes a variable, list or message in the VM, with its value, and on the workspace.
 * @param {object} ScratchBlocks - scratch-blocks
 * @param {Workspace} workspace - the workspace
 * @param {VirtualMachine} vm - the VM
 * @param {object} variable - one of `variables` of `vm.prepareMyBlocks`
 */
const makeVariable = (ScratchBlocks, workspace, vm, variable) => {
    const {Events} = ScratchBlocks;
    const {id, name, type, isLocal} = variable;
    (isLocal ? vm.editingTarget : vm.runtime.getTargetForStage()).createVariable(id, name, type);
    setValue(vm, variable);
    Events.fromJson(
        {type: Events.VAR_CREATE, varId: id, varName: name, varType: type, isLocal, isCloud: false}, workspace
    ).run(true);
};

/**
 * Makes the VM's comment for one on the workspace.
 * @param {object} ScratchBlocks - scratch-blocks
 * @param {Workspace} workspace - the workspace
 * @param {VirtualMachine} vm - the VM
 * @param {{id: string, blockId: string}} comment - the comment
 */
const tellComment = (ScratchBlocks, workspace, vm, {id, blockId}) => {
    const block = workspace.getBlockById(blockId);
    const icon = block && block.getIcon(ScratchBlocks.icons.IconType.COMMENT);
    if (!icon) return;
    const {x, y} = icon.getBubbleLocation();
    const {width, height} = icon.getBubbleSize();
    vm.editingTarget.createComment(id, null, icon.getText(), x, y, width, height, icon.getBubble().isCollapsed());
    vm.editingTarget.comments[id].blockId = blockId;
};

/**
 * Put imported My Blocks on the workspace of the sprite being edited.
 * @param {object} ScratchBlocks - scratch-blocks
 * @param {Workspace} workspace - the workspace
 * @param {VirtualMachine} vm - the VM
 * @param {object} prepared - `vm.prepareMyBlocks`; all its blocks are defined in scratch-blocks
 * @returns {Array.<string>} the ids of the definitions
 * @throws {Error} when a block cannot be made; the workspace is then as it was
 */
const placeMyBlocks = (ScratchBlocks, workspace, vm, prepared) => {
    const {Events, Xml, renderManagement, utils} = ScratchBlocks;
    const stacks = prepared.definitions.map(definition =>
        Object.assign({dom: domOf(ScratchBlocks, definition.xml)}, definition));
    const unknown = stacks.flatMap(({dom}) => Array.from(dom.querySelectorAll('block, shadow')))
        .map(element => element.getAttribute('type'))
        .find(type => !Object.prototype.hasOwnProperty.call(ScratchBlocks.Blocks, type));
    if (unknown) throw new Error(`My Blocks archive: no block ${unknown}`);

    const groupBefore = Events.getGroup();
    Events.setGroup(true);
    const group = Events.getGroup();
    const placed = [];
    // Comments in workspace XML are moved and opened a moment after they are made, which would be a change of its own
    // to undo: they are made here instead.
    const comments = stacks.flatMap(stack => stack.comments);
    try {
        prepared.variables.forEach(variable => makeVariable(ScratchBlocks, workspace, vm, variable));
        const place = freePlace(workspace);
        // A comment's icon ends the event group as it loads, so the blocks are made without events, and the event
        // for each whole stack is fired afterwards.
        Events.disable();
        try {
            stacks.forEach(({id, dom}) => {
                Xml.domToWorkspace(dom, workspace);
                placed.push(workspace.getBlockById(id));
            });
            renderManagement.triggerQueuedRenders(workspace);
            comments.forEach(comment => {
                const block = workspace.getBlockById(comment.blockId);
                block.setCommentText(comment.text);
                const icon = block.getIcon(ScratchBlocks.icons.IconType.COMMENT);
                icon.setBubbleSize(new utils.Size(comment.width, comment.height));
                if (Number.isFinite(comment.x) && Number.isFinite(comment.y)) {
                    icon.setBubbleLocation(new utils.Coordinate(comment.x, comment.y));
                }
                icon.setBubbleVisible(!comment.minimized);
            });
            renderManagement.triggerQueuedRenders(workspace);
            stacks.forEach(({replaces}, i) => {
                const old = replaces && workspace.getBlockById(replaces);
                const to = old ? old.getRelativeToSurfaceXY() : place;
                const from = placed[i].getRelativeToSurfaceXY();
                placed[i].moveBy(to.x - from.x, to.y - from.y);
                if (!old) place.y += placed[i].getHeightWidth().height + GAP;
            });
        } finally {
            Events.enable();
        }
        Events.setGroup(group);
        stacks.forEach(({replaces}) => {
            const old = replaces && workspace.getBlockById(replaces);
            if (old) old.dispose(false);
        });
        placed.forEach(block => Events.fire(new (Events.get(Events.BLOCK_CREATE))(block)));
        comments.forEach(comment => tellComment(ScratchBlocks, workspace, vm, comment));
    } catch (error) {
        Events.disable();
        try {
            stacks.map(({id}) => workspace.getBlockById(id)).filter(Boolean)
                .forEach(block => block.dispose(false));
        } finally {
            Events.enable();
        }
        const map = workspace.getVariableMap();
        prepared.variables.map(({id}) => map.getVariableById(id)).filter(Boolean)
            .forEach(variable => map.deleteVariable(variable));
        throw error;
    } finally {
        Events.setGroup(groupBefore);
    }
    // Redo makes the variables again without their values, and the blocks without telling the VM of their comments. The
    // VM has made them when this runs, as it listens for longer.
    workspace.addChangeListener(event => {
        if (event.recordUndo) return;
        if (event.type === Events.VAR_CREATE) {
            prepared.variables.filter(({id}) => id === event.varId).forEach(variable => setValue(vm, variable));
        } else if (event.type === Events.BLOCK_CREATE) {
            comments.filter(({blockId}) => event.ids.includes(blockId))
                .forEach(comment => tellComment(ScratchBlocks, workspace, vm, comment));
        }
    });
    return stacks.map(({id}) => id);
};

export default placeMyBlocks;
