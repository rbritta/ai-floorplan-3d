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
  summaryData,
  floorOf,
  grid,
  checkHouse,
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
  assert.deepEqual(b.doors['d-bedroom'], { ok: true, cover: 1, rooms: ['living', 'bedroom'] });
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

test('an outdoor area never cuts a room; a room cuts the yard it stands on', () => {
  const living = room('living', 0, 0, 5, 5),
    porch = room('porch', 4, 1, 7, 3, { type: 'outdoor' }),
    yard = room('yard', -1, -1, 20, 20, { type: 'outdoor' });
  assert.deepEqual(holes(living, [living, porch, yard]), []);
  assert.deepEqual(
    holes(porch, [living, porch, yard]).map(h => h.id),
    ['living'],
  );
  assert.equal(netArea(porch, [living, porch]), 4);
});

test('the grid divides half a wall, even when a far room makes it coarser', () => {
  const near = [room('a', 0, 0, 4, 4), room('b', 4, 0, 8, 4)];
  assert.equal(grid(near, 0.15).S, 0.025);
  assert.equal(grid(near, 0.12).half * grid(near, 0.12).S * 2, 0.12);
  const far = [...near, room('z', 58, 43, 62, 47)],
    g = grid(far, 0.15);
  assert.ok(g.S > 0.025 && g.coarse);
  assert.ok(Math.abs(g.half * g.S * 2 - 0.15) < 1e-9, `wall ${g.half * g.S * 2}`);
  const wall = build({ lot: { width: 70, depth: 50 } }, far).walls.filter(w => w.x0 > 3.8 && w.x1 < 4.2);
  assert.ok(Math.abs(wall[0].x1 - wall[0].x0 - 0.15) < 0.002, 'the shared wall keeps its 15 cm');
  assert.ok(validate({ lot: { width: 70, depth: 50 } }, far).some(p => /less exact/.test(p.msg)));
});

test('sizes are metres: a huge rotated room is refused, and its area does not hang', () => {
  assert.match(checkItem({ id: 'r', type: 'living', x: 1, y: 1, w: 3000, h: 4 })[0].msg, /metres.*at most 500/);
  const t = Date.now();
  unionArea([{ id: 'r', type: 'living', x: 100, y: 100, w: 200, h: 200, rot: 30 }]);
  assert.ok(Date.now() - t < 1000);
});

test('house checks: lot, unknown keys, ranges, an aerial photo inside the folder', () => {
  assert.deepEqual(checkHouse(house), []);
  const msgs = checkHouse({
    lot: { width: -5, depth: 'x', widht: 3 },
    defaults: { wallThickness: 2 },
    baseImage: { file: '../x.jpg', x: 0, y: 0, width: 1, height: 1, opacity: 3 },
  }).map(p => p.msg);
  for (const re of [
    /widht.*did you mean "width"/,
    /lot.width/,
    /lot.depth/,
    /wallThickness/,
    /opacity/,
    /baseImage.file/,
  ])
    assert.ok(
      msgs.some(m => re.test(m)),
      `${re} in ${msgs.join(' | ')}`,
    );
});

test('validate: a room with no way in, a wall past the lot, a door wider than its wall', () => {
  const noBack = items.filter(r => r.id !== 'd-back');
  assert.deepEqual(
    validate(house, noBack)
      .filter(p => /no way in/.test(p.msg))
      .map(p => p.id)
      .sort(),
    ['bathroom', 'hall'],
  );
  const lot = { lot: { width: 10, depth: 10 } };
  const plan = [
    room('a', 0.05, 1, 4, 4),
    { id: 'd', type: 'door', x: 2, y: 4, w: 5, rot: 0 },
    { id: 'd2', type: 'door', x: 2.2, y: 1, w: 1, rot: 0 },
    { id: 'w', type: 'window', room: 'a', wall: 'y-', w: 1, center: 2.3, top: 3.5 },
  ];
  const p = validate(lot, plan).map(x => `${x.id}: ${x.msg}`);
  for (const re of [
    /^a: its outer wall goes past the lot line \(x- 10 cm\)/,
    /^d: only \d+% .* wider than its wall/,
    /^w: top 3.5 m is above the ceiling/,
    /^w: overlaps d2/,
  ])
    assert.ok(
      p.some(m => re.test(m)),
      `${re} in ${p.join(' | ')}`,
    );
});

test('align: one pass for a line drawn twice, the door moved once; a chain of steps is left alone', () => {
  const lot = { lot: { width: 20, depth: 20 } };
  const plan = [
    room('a', 0.5, 5, 5, 10),
    room('b', 0.5, 10, 5, 14, { type: 'private' }),
    room('c', 5.15, 5, 11.85, 10.1),
    { id: 'd', type: 'door', x: 2.5, y: 10, w: 0.8, rot: 0 },
  ];
  const p = proposeAlignment(plan, { house: lot });
  assert.deepEqual(p.changes, { a: { y: 7.55, h: 5.1 }, b: { y: 12.05, h: 3.9 }, d: { y: 10.1 } });
  const after = plan.map(r => ({ ...r, ...p.changes[r.id] }));
  assert.deepEqual(
    validate(lot, after).filter(x => /overlap|off the wall/.test(x.msg)),
    [],
  );
  assert.deepEqual(proposeAlignment(plan, { house: lot, keep: 'a' }).changes, { c: { y: 7.5, h: 5 } });
  const chain = [room('a', 0, 0, 3, 3), room('b', 0, 3, 3.1, 6), room('c', 0, 6, 3.2, 9), room('d', 0, 9, 3.3, 12)];
  const q = proposeAlignment(chain, { house: lot, tol: 0.25 });
  assert.deepEqual(q.changes, {});
  assert.match(q.skipped[0].why, /spread over 30 cm/);
});

test('summary data: version, usable area per room, doors between rooms', () => {
  const d = summaryData(house, items, { id: 'current', name: 'As it is', version: 7 });
  assert.deepEqual(d.scenario, { id: 'current', name: 'As it is', version: 7 });
  const living = d.rooms.find(r => r.id === 'living');
  assert.equal(living.area, 24);
  assert.ok(living.usable > 23 && living.usable < 24);
  assert.deepEqual(d.doors.find(x => x.id === 'd-back').between, ['hall', 'outside']);
  assert.equal(d.areas.roomsAndGarage, 88.8);
  assert.match(summary(house, items, { name: 'As it is', version: 7 }), /scenario As it is v7/);
});
