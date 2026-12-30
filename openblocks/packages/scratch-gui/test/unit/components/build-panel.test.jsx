import React from 'react';
import {fireEvent, waitFor, within} from '@testing-library/react';
import {EMPTY_ASSEMBLY, NO_TURN, addPiece, modulesWith, nextTile, raiseItem} from '@makerblocks/simulator';

import {renderWithIntl} from '../../helpers/intl-helpers.jsx';
import BuildPanel from '../../../src/components/simulation-tab/build-panel.jsx';
import {readPicture, readVideo} from '../../../src/lib/simulation/pictures';

// jsdom draws nothing on a canvas
jest.mock('../../../src/lib/simulation/pictures', () => ({readPicture: jest.fn(), readVideo: jest.fn()}));

const moduleOf = modulesWith({});
const FREE = {at: [0, 4, 0], turn: NO_TURN};
const build = (...places) => places.reduce((made, [use, place]) => addPiece(made, use, place).assembly, EMPTY_ASSEMBLY);

const show = (assembly, selected, more) => {
    const handlers = Object.fromEntries(['onAdd', 'onChange', 'onCourse', 'onDragPiece', 'onDropPiece', 'onEdit', 'onRedo',
        'onRoute', 'onSelect', 'onUndo'].map(name => [name, jest.fn()]));
    return Object.assign(renderWithIntl(<BuildPanel
        assembly={assembly}
        canRedo={false}
        canUndo
        isRoute={false}
        items={assembly.items.map(({id}) => ({id, name: id}))}
        moduleOf={moduleOf}
        selected={selected}
        {...handlers}
        {...more}
    />), {handlers});
};

describe('the constructor’s panel', () => {
    test('a click adds a piece; undo is offered, redo is not', () => {
        const {getByRole, handlers} = show(EMPTY_ASSEMBLY, null);
        fireEvent.click(getByRole('button', {name: 'Plate 9 × 5'}));
        expect(handlers.onAdd).toHaveBeenCalledWith('plate-9x5');
        expect(getByRole('button', {name: 'Undo'}).disabled).toBe(false);
        expect(getByRole('button', {name: 'Redo'}).disabled).toBe(true);
    });

    test('a joined piece turns around its joint, takes its next free hole, and comes off', () => {
        const joined = {to: 'beam-3+1', spot: 'top.1', by: 'bottom.1', roll: 0};
        const assembly = build(['beam-3', FREE], ['beam-5', joined],
            ['ball', {to: 'beam-5+1', spot: 'bottom.2', by: 'top', roll: 0}]);
        const {getByRole, handlers, queryByRole} = show(assembly, 'beam-5+1');
        const placeAfter = name => {
            fireEvent.click(getByRole('button', {name}));
            const [changed, id] = handlers.onEdit.mock.calls.pop();
            return changed.items.find(item => item.id === id).place;
        };
        expect(placeAfter('Turn')).toEqual(Object.assign({}, joined, {roll: 45}));
        expect(placeAfter('Next hole').by).toBe('bottom.3');
        expect(placeAfter('Take off')).toHaveProperty('at');
        expect(queryByRole('button', {name: 'Tip over'})).toBeNull();
        fireEvent.click(getByRole('button', {name: 'Color #0fa573'}));
        expect(handlers.onChange.mock.calls[0][0].items[1].color).toBe('#0fa573');
        fireEvent.click(getByRole('button', {name: 'Remove'}));
        expect(handlers.onChange.mock.calls[1][0].items.map(({id}) => id)).toEqual(['beam-3+1', 'ball+1']);
    });

    test('a hinge has a slider for its angle, within its limits', () => {
        const assembly = build(['hinge', FREE], ['beam-3', {to: 'hinge+1', spot: 'swivel', by: 'left', roll: 0}]);
        const {getByRole, handlers} = show(assembly, 'beam-3+1');
        const slider = getByRole('slider', {name: /Angle of the joint/});
        expect([slider.min, slider.max]).toEqual(['-120', '120']);
        fireEvent.change(slider, {target: {value: '60'}});
        expect(handlers.onEdit.mock.calls[0][0].items[1].place.roll).toBe(60);
    });

    test('a wired part is not removed or colored here', () => {
        const part = {version: 1, items: [{id: 'servo-1', use: 'servo', place: FREE}]};
        const {getByRole, queryByRole} = show(part, 'servo-1');
        expect(getByRole('button', {name: 'Tip over'})).toBeTruthy();
        expect(queryByRole('button', {name: 'Remove'})).toBeNull();
        expect(queryByRole('button', {name: /^Color/})).toBeNull();
    });

    test('an object of the world: its size, material, weight, and whether it is fixed', () => {
        const assembly = build(['block.30x30x30', FREE]);
        const {getByRole, getByTestId, getByLabelText, handlers} = show(assembly, 'block+1');
        const changed = () => handlers.onEdit.mock.calls.pop()[0].items[0];
        expect(getByTestId('simulation-weight').textContent).toBe('Weighs 16 g');
        fireEvent.change(getByLabelText('Height (mm)'), {target: {value: '2'}});
        expect(handlers.onEdit).not.toHaveBeenCalled();
        fireEvent.change(getByLabelText('Height (mm)'), {target: {value: '60'}});
        expect(changed().use).toBe('block.30x60x30');
        fireEvent.change(getByTestId('simulation-material'), {target: {value: 'steel'}});
        expect(changed().material).toBe('steel');
        fireEvent.click(getByRole('checkbox', {name: 'Stays where it is'}));
        expect(changed().fixed).toBe(true);
        fireEvent.click(getByTestId('simulation-objects'));
        fireEvent.click(getByRole('button', {name: 'Ramp'}));
        expect(handlers.onAdd).toHaveBeenCalledWith('ramp.80x40x160');
    });

    test('a lamp is as bright as its slider says, and the room has a light of its own', () => {
        const {getByTestId, handlers, queryByTestId} = show(build(['bulb.30x48x30', FREE]), 'bulb+1');
        expect(queryByTestId('simulation-material')).toBeNull();
        fireEvent.change(getByTestId('simulation-brightness'), {target: {value: '80'}});
        expect(handlers.onEdit.mock.calls[0][0].items[0].brightness).toBe(80);
        fireEvent.click(getByTestId('simulation-objects'));
        expect(getByTestId('simulation-room').value).toBe('50');
        fireEvent.change(getByTestId('simulation-room'), {target: {value: '0'}});
        expect(handlers.onChange.mock.calls[0][0].light).toBe(0);
    });

    test('a thing that starts somewhere near its place: not one that is joined', () => {
        const joined = {to: 'beam-3+1', spot: 'top.1', by: 'bottom.1', roll: 0};
        const assembly = build(['beam-3', FREE], ['beam-5', joined]);
        const free = show(assembly, 'beam-3+1');
        fireEvent.change(free.getByTestId('simulation-scatter'), {target: {value: '120'}});
        expect(free.handlers.onChange.mock.calls[0][0].items[0].scatter).toBe(120);
        free.unmount();
        expect(show(assembly, 'beam-5+1').queryByTestId('simulation-scatter')).toBeNull();
    });

    test('tiles with a line: each is offered; one becomes another, and its route goes along when it is asked to', () => {
        const straight = 'tile-straight.300x1x300';
        const {assembly: one, id} = addPiece(EMPTY_ASSEMBLY, straight, {at: [0, 0, 0], turn: NO_TURN});
        const next = nextTile(one, straight, id);
        const {assembly} = addPiece(one, next.use, next.place);
        const alone = show(assembly, 'tile+1');
        fireEvent.click(alone.getByTestId('simulation-tiles'));
        expect(alone.getAllByRole('button', {name: /left|right/i}).map(({textContent}) => textContent)).toEqual([
            'Curve left', 'Curve right', 'Wide curve left', 'Wide curve right',
            'Right angle left', 'Right angle right', 'Branch left', 'Branch right', 'Left or right'
        ]);
        fireEvent.click(alone.getByRole('button', {name: 'Crossing'}));
        expect(alone.handlers.onAdd).toHaveBeenCalledWith('tile-crossing.300x1x300');
        const edited = () => alone.handlers.onEdit.mock.calls.pop()[0].items;
        fireEvent.change(alone.getByTestId('simulation-tile'), {target: {value: 'tile-gap'}});
        expect(edited().map(({use}) => use)).toEqual(['tile-gap.300x1x300', straight]);
        fireEvent.change(alone.getByLabelText('Width (mm)'), {target: {value: '200'}});
        expect(edited().map(({use, place}) => [use, place.at[2]])).toEqual([
            ['tile-straight.200x1x200', 0], ['tile-straight.200x1x200', -200]
        ]);
        fireEvent.click(alone.getByRole('button', {name: 'Turn'}));
        expect(edited()[1].place.at).toEqual([0, 0, -300]);
        // it lies flat, and starts nowhere else
        expect(alone.getByRole('button', {name: 'Tip over'}).disabled).toBe(true);
        expect(alone.queryByTestId('simulation-scatter')).toBeNull();
        fireEvent.click(alone.getByLabelText('Whole route (2 tiles)'));
        expect(alone.handlers.onRoute).toHaveBeenCalledWith(true);
        alone.unmount();
        const whole = show(assembly, 'tile+1', {isRoute: true});
        fireEvent.click(whole.getByRole('button', {name: 'Turn'}));
        expect(whole.handlers.onEdit.mock.calls.pop()[0].items[1].place.at).toEqual([-300, 0, 0]);
        fireEvent.click(whole.getByRole('button', {name: 'Remove'}));
        expect(whole.handlers.onChange.mock.calls.pop()[0].items).toEqual([]);
    });

    test('how tiles look: line, road or walls, their colours, and a marker before a crossing', () => {
        const start = {at: [0, 0, 0], turn: NO_TURN};
        const {assembly: one, id} = addPiece(EMPTY_ASSEMBLY, 'tile-crossing.300x1x300', start);
        const next = nextTile(one, 'tile-colour.300x1x300', id);
        const {assembly} = addPiece(one, next.use, next.place);
        const alone = show(assembly, 'tile+1');
        const edited = () => alone.handlers.onEdit.mock.calls.pop()[0].items;
        const look = alone.getByTestId('simulation-look');
        expect(look.value).toBe('line');
        fireEvent.change(look, {target: {value: 'walls'}});
        expect(edited()[0]).toMatchObject({look: 'bare', use: 'tile-crossing.300x80x300'});
        fireEvent.change(look, {target: {value: 'both'}});
        const [both] = edited();
        expect(both.use).toBe('tile-crossing.300x80x300');
        expect(both.look).toBeUndefined();
        const color = (panel, name, hex) => fireEvent.click(within(panel.getByRole('group', {name}))
            .getByRole('button', {name: `Color ${hex}`}));
        color(alone, 'Line color', '#e0443a');
        expect(edited()[0].colors).toEqual({line: '#e0443a'});
        fireEvent.click(alone.getByRole('button', {name: 'Swap the two colors'}));
        expect(edited()[0].colors).toEqual({line: '#ffffff', ground: '#16181d'});
        const [field] = within(alone.getByRole('group', {name: 'Ground color'})).getAllByLabelText('Another color…');
        field.value = '#123456';
        field.dispatchEvent(new Event('change'));
        expect(edited()[0].colors).toEqual({ground: '#123456'});
        const marker = alone.getByTestId('simulation-marker');
        fireEvent.change(marker, {target: {value: 'left'}});
        expect(edited()[0].marker).toBe('left');
        fireEvent.change(marker, {target: {value: 'none'}});
        expect(edited()[0]).not.toHaveProperty('marker');
        // no walls yet, no square, and no robot to put there
        expect(alone.queryByRole('group', {name: 'Wall color'})).toBeNull();
        expect(alone.queryByRole('group', {name: 'Square color'})).toBeNull();
        expect(alone.getByTestId('simulation-robot').disabled).toBe(true);
        alone.unmount();
        const items = assembly.items.map(item => ({...item, use: item.use.replace('x1x', 'x80x')}));
        const walled = {...assembly, items};
        const whole = show(walled, 'tile+2', {isRoute: true});
        color(whole, 'Wall color', '#8b5cf6');
        expect(whole.handlers.onEdit.mock.calls.pop()[0].items.map(({colors}) => colors)).toEqual([
            {wall: '#8b5cf6'}, {wall: '#8b5cf6'}
        ]);
        fireEvent.change(whole.getByLabelText('Walls, height (mm)'), {target: {value: '120'}});
        expect(whole.handlers.onEdit.mock.calls.pop()[0].items.map(({use}) => use)).toEqual([
            'tile-crossing.300x120x300', 'tile-colour.300x120x300'
        ]);
        // the square is that of the one tile
        color(whole, 'Square color', '#2f7de1');
        expect(whole.handlers.onEdit.mock.calls.pop()[0].items.map(({color: own = null}) => own)).toEqual([
            null, '#2f7de1'
        ]);
    });

    test('a course takes the place of the tiles; the robot goes to its start', () => {
        const car = {
            version: 1,
            items: [
                {id: 'plate-15x9+1', use: 'plate-15x9', place: {at: [0, 40, 0], turn: NO_TURN}},
                {
                    id: 'motor',
                    use: 'dc-motor',
                    place: {to: 'plate-15x9+1', spot: 'bottom9.12', by: 'top.1', roll: 180}
                },
                {id: 'tile+1', use: 'tile-straight.200x1x200', place: {at: [0, 0, 0], turn: NO_TURN}}
            ]
        };
        const {getByRole, getByTestId, handlers, queryByTestId} = show(car, null);
        fireEvent.click(getByTestId('simulation-tiles'));
        expect(queryByTestId('simulation-to-start')).toBeNull();
        fireEvent.change(getByTestId('simulation-course'), {target: {value: 'maze'}});
        fireEvent.change(getByTestId('simulation-course-look'), {target: {value: 'walls'}});
        fireEvent.click(getByRole('button', {name: 'Replace the tiles by it'}));
        const [{items}, first] = handlers.onCourse.mock.calls.pop();
        const tiles = items.filter(({use}) => use.startsWith('tile-'));
        expect(tiles).toHaveLength(25);
        // as wide as those before
        expect(tiles.every(({look, use}) => look === 'bare' && use.endsWith('.200x80x200'))).toBe(true);
        expect(first).toBe('tile+1');
        expect(items.find(({id}) => id === 'plate-15x9+1').place).not.toEqual(car.items[0].place);
    });

    test('a mat: one of the pictures, or the person’s own', async () => {
        const {findByText, getByTestId, handlers, queryByTestId, queryByText} = show(build(['mat.600x1x400', FREE]), 'mat+1');
        const picture = getByTestId('simulation-picture');
        expect(picture.value).toBe('oval');
        fireEvent.change(picture, {target: {value: 'grey'}});
        expect(handlers.onEdit.mock.calls.pop()[0].items[0].picture).toBe('grey');
        const choose = () => fireEvent.change(getByTestId('simulation-picture-file'),
            {target: {files: [new File(['?'], 'track.png', {type: 'image/png'})]}});
        readPicture.mockRejectedValueOnce(new Error('no picture'));
        choose();
        await findByText('This picture cannot be read.');
        expect(handlers.onEdit).not.toHaveBeenCalled();
        const url = 'data:image/png;base64,iVBORw0KGgo=';
        readPicture.mockResolvedValueOnce({url, width: 300, height: 100});
        choose();
        await waitFor(() => expect(handlers.onEdit).toHaveBeenCalled());
        const [changed] = handlers.onEdit.mock.calls.pop();
        const [, key] = changed.items[0].picture.split('.');
        expect(changed.pictures).toEqual({[key]: url});
        // a mat keeps its size, and shows no video
        expect(changed.items[0].use).toBe('mat.600x1x400');
        expect(queryByText('This picture cannot be read.')).toBeNull();
        expect(queryByTestId('simulation-video-file')).toBeNull();
    });

    test('a picture that stands: it takes the shape of an own picture or video', async () => {
        const {findByText, getByTestId, handlers} = show(build(['picture.160x120x6', FREE]), 'picture+1');
        expect(getByTestId('simulation-picture').value).toBe('landscape');
        const choose = () => fireEvent.change(getByTestId('simulation-video-file'),
            {target: {files: [new File(['?'], 'dog.webm', {type: 'video/webm'})]}});
        readVideo.mockRejectedValueOnce(new Error('too large'));
        choose();
        await findByText('This video cannot be used. It can have up to 6 MB (MP4 or WebM).');
        const url = 'data:video/webm;base64,AAAA';
        readVideo.mockResolvedValueOnce({url, width: 640, height: 320});
        choose();
        await waitFor(() => expect(handlers.onEdit).toHaveBeenCalled());
        const [changed] = handlers.onEdit.mock.calls.pop();
        expect(changed.items[0]).toMatchObject({picture: 'video.video1', use: 'picture.160x80x6'});
        expect(changed.videos).toEqual({video1: url});
    });

    test('what stands free has a height above the table; what was lifted can stay in the air', () => {
        const lifted = raiseItem(build(['beam-5', FREE]), 'beam-5+1', 30, moduleOf);
        const {getByLabelText, handlers} = show(lifted, 'beam-5+1');
        const height = getByLabelText('Above the table (mm)');
        expect(height.value).toBe('30');
        fireEvent.change(height, {target: {value: '0'}});
        expect(handlers.onEdit.mock.calls.pop()[0].items[0]).not.toHaveProperty('raised');
        fireEvent.click(getByLabelText('Stays where it is'));
        expect(handlers.onEdit.mock.calls.pop()[0].items[0].fixed).toBe(false);
    });
});
