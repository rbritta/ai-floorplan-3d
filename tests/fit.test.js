// How the furniture fits: overlaps, walls, doors and windows, on a small made-up plan. No file is written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitProblems, overlapsOf } from '../src/fit.js';

// one room of 4 × 4 m (its inside is 1 to 5), a door on its y- wall and a window on its x+ wall; walls of 15 cm
const HOUSE = { lot: { width: 10, depth: 10 }, defaults: { wallThickness: 0.15 } };
const ROOM = { id: 'room', type: 'living', name: 'Room', x: 3, y: 3, w: 4, h: 4 };
const DOOR = { id: 'door', type: 'door', name: 'Door', x: 3, y: 0.925, w: 0.8, side: -1 }; // opens into the room
const WINDOW = { id: 'win', type: 'window', name: 'Window', room: 'room', wall: 'x+', w: 1.2, center: 3 };
const obj = (id, kind, x0, y0, x1, y1, more = {}) => ({
  id,
  type: 'object',
  name: id,
  kind,
  x: (x0 + x1) / 2,
  y: (y0 + y1) / 2,
  w: x1 - x0,
  h: y1 - y0,
  ...more,
});
const fit = (...items) => fitProblems(HOUSE, [ROOM, DOOR, WINDOW, ...items]);
const codes = (...items) => fit(...items).map(p => `${p.id} ${p.code}`);

test('two pieces drawn into each other are told once, on the smaller one', () => {
  const bed = obj('bed', 'bed', 1, 2.9, 3, 4.5, { facing: 'x+' }),
    chest = obj('chest', 'cabinet', 1, 4.3, 2.2, 4.75);
  const [p, ...more] = fit(bed, chest);
  assert.deepEqual(
    [p.level, p.id, p.code, p.other, p.dist, more.length],
    ['warning', 'chest', 'object-overlap', 'bed', 0.2, 0],
  );
  assert.match(p.msg, /^20 cm into bed/);
  // side by side, put together on purpose (a group), on another level or over it: nothing to say
  assert.deepEqual(codes(bed, { ...chest, y: chest.y + 0.2 }), []);
  assert.deepEqual(codes({ ...bed, group: 'g' }, { ...chest, group: 'g' }), []);
  assert.deepEqual(codes(bed, { ...chest, level: 3 }), []);
  assert.deepEqual(codes(bed, { ...chest, z: 1.5 }), []);
  // a piece of wall is never the one to move
  const stub = obj('stub', 'wall', 2.9, 3.4, 3.05, 4.4, { height: 2.6 });
  assert.equal(fit(bed, stub)[0].id, 'bed');
});

test('a mezzanine rests in the walls and carries what stands on it; what comes up into it is told', () => {
  // drawn to the lines of the room, half a wall into each side
  const loft = obj('loft', 'mezzanine', 0.925, 0.925, 5.075, 3, { z: 2.5 });
  assert.deepEqual(codes(loft), []);
  assert.deepEqual(codes(obj('block', 'box', 0.925, 2, 2, 3, { height: 1 })), ['block object-in-wall']);
  // (in a room tall enough for someone to stand up there: under 2.8 m the desk would go through the ceiling)
  const desk = obj('desk', 'desk', 1.2, 1.2, 2.6, 1.8, { z: 2.65 }),
    sofa = obj('sofa', 'sofa', 1.2, 2, 3.2, 2.9);
  assert.deepEqual(
    fitProblems(HOUSE, [{ ...ROOM, ceilingHeight: 5 }, DOOR, WINDOW, loft, desk, sofa]).map(p => `${p.id} ${p.code}`),
    [],
  );
  assert.deepEqual(codes(loft, desk, sofa), ['desk object-above-ceiling']);
  assert.deepEqual(codes(loft, obj('tall', 'wardrobe', 1.2, 2.2, 3, 2.8, { height: 2.6 })), ['tall object-overlap']);
});

test('what does not touch is not told: under a table top, in the corner of an L sofa, beside a turned armchair', () => {
  const sofa = obj('sofa', 'corner-sofa', 1, 2, 4, 4.2, { corner: 'x+' });
  assert.deepEqual(codes(sofa, obj('coffee', 'table', 1.4, 3.3, 2.4, 3.9, { height: 0.4 })), []);
  assert.deepEqual(
    codes(obj('desk', 'table', 1, 3, 3, 4), obj('pouf', 'box', 1.6, 3.2, 2.2, 3.8, { height: 0.4 })),
    [],
  );
  // the box around a chair at 45° reaches the cabinet, the chair does not
  const chair = obj('chair', 'armchair', 2, 3, 2.72, 3.72, { rot: 45 });
  assert.deepEqual(codes(chair, obj('chest', 'cabinet', 2.75, 3.65, 3.5, 4.1)), []);
  assert.deepEqual(codes(chair, obj('chest', 'cabinet', 2.5, 3.2, 3.5, 3.6)), ['chest object-overlap']);
  // a rug goes under, a curtain gives way, a sink is set into its counter
  assert.deepEqual(codes(obj('sofa', 'sofa', 1, 4, 3, 5), obj('rug', 'rug', 1, 3, 4, 4.6)), []);
  assert.deepEqual(codes(obj('sofa', 'sofa', 1, 4, 3, 5), obj('curtain', 'curtain', 1, 4.9, 3, 5)), []);
  assert.deepEqual(codes(obj('top', 'counter', 1, 4.4, 3, 5), obj('oven', 'oven', 1.5, 4.4, 2.1, 5, { z: 0.15 })), []);
});

test('a piece that goes through the ceiling is told, with the room and by how much', () => {
  // the room's ceiling is the default, 2.8 m
  const high = obj('high', 'wardrobe', 1.2, 4.2, 2.4, 4.8, { z: 2, height: 2.3, facing: 'y-' });
  const [p, ...more] = fit(high);
  assert.deepEqual([p.id, p.code, p.other, p.dist, more.length], ['high', 'object-above-ceiling', 'room', 1.5, 0]);
  assert.match(p.msg, /its top is at 4\.3 m, above the ceiling of room \(2\.8 m\)/);
  // up to the ceiling is fine, and so is a lamp hanging from it or a tree in the yard
  assert.deepEqual(codes(obj('tall', 'wardrobe', 1.2, 4.2, 2.4, 4.8, { height: 2.8, facing: 'y-' })), []);
  assert.deepEqual(codes(obj('lamp', 'pendant', 2.8, 2.8, 3.2, 3.2, { z: 2.2, height: 0.6 })), []);
  assert.deepEqual(codes(obj('tree', 'tree', 7, 7, 9, 9, { height: 6 })), []);
  // a room open to the roof has no ceiling of its own to go through
  assert.deepEqual(
    fitProblems(HOUSE, [{ ...ROOM, vaulted: true }, DOOR, WINDOW, high]).map(q => q.code),
    [],
  );
  // to the centimetre: 2 cm past the ceiling is the plaster, 5 cm is not
  const tall = h => codes(obj('tall', 'wardrobe', 1.2, 4.2, 2.4, 4.8, { height: h, facing: 'y-' }));
  assert.deepEqual([tall(2.82), tall(2.85)], [[], ['tall object-above-ceiling']]);
  // what stands over the room is not in it: a water tank on the slab, and a piece of the floor above
  assert.deepEqual(codes(obj('tank', 'box', 2, 2, 3, 3, { z: 2.95, height: 1.2 })), []);
  assert.deepEqual(codes(obj('bed-up', 'bed', 2, 2, 3.6, 4, { level: 3, height: 3.5 })), []);
  // what goes through the ceiling on purpose: a chimney (a plain box from the floor, well past it), the stairs by
  // their kind or their name, a piece of wall. A box only a little too tall is still a mistake, as is one hung high
  assert.deepEqual(codes(obj('chimney', 'box', 4, 4, 4.8, 4.8, { height: 5 })), []);
  assert.deepEqual(codes({ ...obj('flue', 'box', 4, 4, 4.8, 4.8, { height: 5 }), kind: undefined }), []);
  assert.deepEqual(codes(obj('crate', 'box', 4, 4, 4.8, 4.8, { height: 3 })), ['crate object-above-ceiling']);
  assert.deepEqual(codes(obj('duct', 'box', 4, 4, 4.8, 4.8, { z: 1, height: 4 })), ['duct object-above-ceiling']);
  assert.deepEqual(codes(obj('up', 'steps', 3.9, 2, 4.9, 4.8, { height: 3.15, facing: 'y+' })), []);
  assert.deepEqual(codes(obj('spiral', 'box', 3.6, 3.6, 4.8, 4.8, { height: 3.15, name: 'Spiral staircase' })), []);
  assert.deepEqual(codes(obj('gable', 'wall', 1.5, 4.85, 4.5, 5, { height: 4 })), []);
  // in an L, the room that takes the corner is the one the piece stands in: its ceiling counts, not the bigger room's
  const big = { ...ROOM, ceilingHeight: 5 },
    nook = { id: 'nook', type: 'bathroom', name: 'Nook', x: 4.25, y: 4.25, w: 1.5, h: 1.5, ceilingHeight: 2.4 },
    shelf = obj('shelf', 'shelf', 4, 4.2, 4.9, 4.5, { height: 2.6, facing: 'y-' });
  assert.deepEqual(
    fitProblems(HOUSE, [big, nook, DOOR, shelf])
      .filter(q => q.code === 'object-above-ceiling')
      .map(q => [q.id, q.other]),
    [['shelf', 'nook']],
  );
});

test('a piece inside a wall', () => {
  assert.deepEqual(codes(obj('chest', 'cabinet', 1, 4.55, 2.2, 5)), []);
  const [p] = fit(obj('chest', 'cabinet', 1, 4.65, 2.2, 5.1));
  assert.deepEqual([p.id, p.code, p.dist], ['chest', 'object-in-wall', 0.1]);
});

test('a door that does not open all the way, by how much, and which piece stops it', () => {
  // hinged at x 2.6, it opens into the room; a cabinet beside the hinge is where the open leaf would lie
  const chest = obj('chest', 'cabinet', 1.4, 1, 2.55, 1.5);
  assert.deepEqual(codes(chest), []);
  const [p] = fit(obj('chest', 'cabinet', 1.4, 1.3, 2.8, 1.7));
  assert.deepEqual([p.id, p.code, p.other], ['door', 'door-hits-object', 'chest']);
  assert.ok(p.angle > 45 && p.angle < 75, `it opens ${p.angle}°`);
  // the other way round it opens to the outside; a pot in the way stops it as well; what hangs above it does not
  assert.deepEqual(codes(obj('pot', 'plant', 2.7, 1.1, 3.1, 1.5)).sort(), [
    'door door-blocked',
    'door door-hits-object',
  ]);
  assert.deepEqual(codes(obj('shelf', 'shelf', 2.5, 1, 3.5, 1.3, { z: 2.2, height: 0.5 })), []);
  const sliding = fitProblems(HOUSE, [ROOM, { ...DOOR, opens: 'slide' }, obj('chest', 'cabinet', 1.4, 1.3, 2.8, 1.7)]);
  assert.deepEqual(sliding, [], 'a sliding door needs only the passage');
});

test('a passage with too little left to walk through', () => {
  const open = { ...DOOR, opens: 'none' },
    at = (...items) => fitProblems(HOUSE, [ROOM, open, ...items]).map(p => [p.code, p.free, p.others]);
  assert.deepEqual(at(obj('bench', 'bench', 1.4, 1.2, 2.8, 1.5)), [], '60 cm are left');
  assert.deepEqual(at(obj('bench', 'bench', 1.4, 1.2, 3, 1.5)), [['door-blocked', 0.4, ['bench']]]);
  // one on each side: what counts is the widest way between them
  assert.deepEqual(at(obj('a', 'bench', 1.4, 1.2, 2.8, 1.5), obj('b', 'bench', 3.2, 1.2, 4.4, 1.5)), [
    ['door-blocked', 0.4, ['a', 'b']],
  ]);
  assert.deepEqual(at(obj('bench', 'bench', 1.4, 1.6, 4, 1.9)), [], 'half a metre away one walks around it');
});

test('a window behind a tall piece; a curtain, a low piece or a shower does not count', () => {
  const at = (kind, height) => obj('p', kind, 4.4, 2.4, 5, 3.6, { facing: 'x-', height });
  const [p] = fit(at('wardrobe', 2.3));
  assert.deepEqual([p.id, p.code, p.other, p.share], ['p', 'window-covered', 'win', 1]);
  assert.deepEqual(codes(at('cabinet', 0.8)), []);
  assert.deepEqual(codes(at('curtain', 2.6)), []);
  assert.deepEqual(codes(at('shower', 2.1)), []);
});

test('items the plan cannot place are left to validate', () => {
  assert.deepEqual(
    codes(null, {}, { id: 'x', type: 'object' }, { id: 'y', type: 'nothing', x: 1, y: 1, w: 1, h: 1 }),
    [],
  );
  const bed = obj('bed', 'bed', 1, 2.9, 3, 4.5),
    chest = obj('chest', 'cabinet', 1, 4.3, 2.2, 4.75);
  assert.deepEqual(overlapsOf([ROOM, bed, chest], chest), [{ id: 'bed', cm: 20 }]);
  assert.deepEqual(overlapsOf([ROOM, bed], obj('rug', 'rug', 1, 1, 4, 4)), []);
});
