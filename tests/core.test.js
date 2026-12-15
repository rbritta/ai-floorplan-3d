// The geometry core on the example house and on small made-up plans: no file is written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  box,
  fromBox,
  holes,
  netArea,
  unionArea,
  build,
  levels,
  levelOf,
  index,
  houseFor,
  validate,
  proposeAlignment,
  edgePairs,
  carryOpenings,
  checkItem,
  cleanItem,
  parseValue,
  suggest,
  areas,
  windowLine,
  summary,
  floorOf,
} from '../src/core.js';

const house = JSON.parse(fs.readFileSync(new URL('../examples/example-house/house.json', import.meta.url)));
const items = JSON.parse(
  fs.readFileSync(new URL('../examples/example-house/scenarios/current.json', import.meta.url)),
).items;
const byId = index(items);
/** Wall rectangles that contain the point. */
const wallsAt = (b, x, y) => b.walls.filter(w => w.x0 <= x && x <= w.x1 && w.y0 <= y && y <= w.y1);
const room = (id, x0, y0, x1, y1, more = {}) => ({
  id,
  name: id,
  type: 'living',
  x: (x0 + x1) / 2,
  y: (y0 + y1) / 2,
  w: x1 - x0,
  h: y1 - y0,
  ...more,
});

test('box and fromBox honour a 90° rotation', () => {
  const r = { x: 5, y: 5, w: 4, h: 2, rot: 90 };
  assert.deepEqual(box(r), [4, 3, 6, 7]);
  assert.deepEqual(fromBox(r, [4, 3, 6.5, 7]), { x: 5.25, y: 5, h: 2.5, w: 4 });
});

test('the smaller area cuts the larger one, only on its own level', () => {
  const a = room('a', 0, 0, 4, 4),
    b = room('b', 1, 1, 2, 2, { type: 'bathroom' }),
    c = room('c', 2.5, 2.5, 3.5, 3.5, { level: 3 });
  assert.deepEqual(holes(a, [a, b, c]), [{ id: 'b', box: [1, 1, 2, 2] }]);
  assert.deepEqual(holes(b, [a, b]), []);
  assert.equal(netArea(a, [a, b, c]), 15);
});

test('areas are exact for overlapping rectangles', () => {
  const a = room('a', 0, 0, 4, 4),
    b = room('b', 3, 3, 6, 5);
  assert.equal(unionArea([a, b]), 16 + 6 - 1);
  assert.equal(
    unionArea([a, b], r => r.id === 'b'),
    6,
  );
});

test('walls: one wall on a shared line, none between open rooms, openings carved', () => {
  const b = build(house, items, 0);
  // living and bedroom share y=8: one wall, half on each side
  const shared = wallsAt(b, 3.5, 8);
  assert.ok(shared.length > 0);
  assert.ok(Math.abs(Math.min(...shared.map(w => w.y0)) - 7.925) < 1e-9);
  assert.ok(Math.abs(Math.max(...shared.map(w => w.y1)) - 8.075) < 1e-9);
  // living is open to kitchen
  assert.deepEqual(wallsAt(b, 5, 5.5), []);
  // the door is a hole in that wall, the window a piece with glass
  assert.ok(wallsAt(b, 2, 8).every(w => w.op && w.op.kind === 'door'));
  assert.ok(wallsAt(b, 1.2, 2.9).some(w => w.op && w.op.kind === 'window'));
  assert.deepEqual(b.doors['d-bedroom'], { ok: true, rooms: ['living', 'bedroom'] });
  assert.deepEqual(b.doors['d-entry'].rooms, [null, 'living']);
  assert.equal(b.windows['w-living'].ok, true);
  assert.equal(b.occupied(2.6, 5.5), true);
  assert.equal(b.occupied(0.5, 0.5), false);
});

test('a door away from every wall is reported', () => {
  const lost = { id: 'd-lost', type: 'door', opens: 'swing', x: 2.6, y: 5.5, w: 0.8, rot: 0 };
  const b = build(house, [...items, lost], 0);
  assert.equal(b.doors['d-lost'].ok, false);
  assert.ok(validate(house, [...items, lost]).some(p => p.id === 'd-lost' && /not on any wall/.test(p.msg)));
});

test('a thicker wall makes the usable area smaller and the built area larger', () => {
  const thin = areas(items, house),
    thick = areas(items, { ...house, defaults: { ...house.defaults, wallThickness: 0.3 } });
  assert.equal(thin.rooms, thick.rooms);
  assert.ok(thick.usable < thin.usable);
  assert.ok(thick.built > thin.built);
  assert.ok(thin.usable < thin.rooms && thin.rooms < thin.built);
});

test('levels: an upper floor has its own walls and areas, and a window follows its room', () => {
  const upper = [
    ...items,
    room('loft', 0.2, 3, 5, 8, { type: 'private', level: 3 }),
    { id: 'w-loft', type: 'window', room: 'loft', wall: 'y-', w: 1, center: 2, sill: 1, top: 2.2 },
  ];
  const ids = index(upper);
  assert.deepEqual(levels(upper), [0, 3]);
  assert.equal(levelOf(ids['w-loft'], ids), 3);
  const b3 = build(house, upper, 3);
  assert.ok(b3.walls.length > 0);
  assert.equal(b3.windows['w-loft'].ok, true);
  assert.equal(b3.occupied(2.6, 5.5), true);
  assert.equal(b3.occupied(7, 5.5), false);
  assert.equal(areas(upper, house).rooms, areas(items, house).rooms + 24);
});

test('scenario settings go over the house; null removes', () => {
  const h = houseFor(
    { name: 'A', defaults: { ceilingHeight: 2.8, wall: 'paint' } },
    { house: { defaults: { ceilingHeight: 3, wall: null } } },
  );
  assert.deepEqual(h, { name: 'A', defaults: { ceilingHeight: 3 } });
  assert.equal(houseFor(house, { items: [] }), house);
});

test('item checks: unknown fields, wrong values, a door has no h', () => {
  const p = checkItem({ id: 'x', type: 'living', x: 1, y: 1, w: 2, h: 2, flor: 'wood' });
  assert.equal(p.length, 1);
  assert.equal(p[0].unknown, true);
  assert.match(p[0].msg, /did you mean "floor"/);
  assert.ok(checkItem({ id: 'd', type: 'door', x: 1, y: 1, w: 0.8, opens: 'sideways' }).some(q => q.field === 'opens'));
  assert.ok(checkItem({ id: 'bad id', type: 'object', x: 1, y: 1, w: 1, h: 1 }).some(q => q.field === 'id'));
  assert.deepEqual(cleanItem({ id: 'd', type: 'door', x: 1.23456, y: 2, w: 0.8, h: 0.15 }), {
    type: 'door',
    x: 1.235,
    y: 2,
    w: 0.8,
  });
  assert.deepEqual(parseValue('openTo', 'a, b'), ['a', 'b']);
  assert.equal(parseValue('w', '2.5'), 2.5);
  assert.equal(suggest('kitchn', ['kitchen', 'living']), 'kitchen');
});

test('edge pairs, alignment and validate agree on the example', () => {
  const pairs = edgePairs(items);
  assert.deepEqual(pairs.map(p => [p.kind, p.a, p.b]).sort(), [
    ['gap', 'kitchen', 'bathroom'],
    ['step', 'bedroom', 'bathroom'],
  ]);
  const { changes, skipped } = proposeAlignment(items, { house });
  assert.deepEqual(changes, { bathroom: { y: 9.25, h: 2.5 } });
  assert.deepEqual(skipped, []);
  const fixed = items.map(r => (changes[r.id] ? { ...r, ...changes[r.id] } : r));
  assert.deepEqual(edgePairs(fixed), []);
  assert.deepEqual(validate(house, fixed), []);
});

test('a door on a room side follows the side; a window slides with the room', () => {
  const living = byId.living;
  const door = byId['d-bedroom'],
    win = byId['w-living'];
  // the bottom side (y+ = 8) moves to 8.5: the door on it comes along
  const taller = { ...living, y: living.y + 0.25, h: living.h + 0.5 };
  assert.deepEqual(carryOpenings(living, taller, [door, win]), { 'd-bedroom': { y: 8.5 } });
  // the whole room moves right: the window slides along its wall, the door too
  const moved = { ...living, x: living.x + 1 };
  assert.deepEqual(carryOpenings(living, moved, [door, win]), {
    'd-bedroom': { x: 3 },
    'w-living': { center: 2.2 },
  });
});

test('window line, summary and finish defaults', () => {
  assert.deepEqual(windowLine(byId['w-living'], byId.living), { o: 'h', c: 3, a: 0.45, b: 1.95 });
  const s = summary(house, items, { name: 'As it is' });
  assert.match(s, /living "Living room" living/);
  assert.match(s, /d-bedroom .* between living and bedroom/);
  assert.match(s, /areas: rooms 80\.4 m²/);
  assert.equal(floorOf(byId.bedroom, house), 'wood');
  assert.equal(floorOf({ type: 'bathroom' }, { defaults: { floors: { bathroom: 'banho' } } }), 'banho');
});
