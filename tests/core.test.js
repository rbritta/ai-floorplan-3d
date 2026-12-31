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
  toGeo,
  mapLinks,
  headingOnPlan,
  roofPitches,
  groundBox,
  pitchAt,
  wallsUnderRoof,
  lotBox,
  mezzanineTiers,
  isMezzanine,
} from '../src/core.js';

const house = JSON.parse(fs.readFileSync(new URL('./fixtures/small-house/house.json', import.meta.url)));
const items = JSON.parse(
  fs.readFileSync(new URL('./fixtures/small-house/scenarios/current.json', import.meta.url)),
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

test('an open side has a beam and no glass below it, unless glass closes it', () => {
  const opOf = extra => {
    const its = items.map(i => (i.id === 'w-living' ? { ...i, open: true, ...extra } : i));
    return wallsAt(build(house, its, 0), 1.2, 2.9).find(w => w.op).op;
  };
  assert.deepEqual([opOf({}).clere, opOf({}).glass], [true, false]);
  assert.deepEqual([opOf({ glass: true }).clere, opOf({ glass: true }).glass], [true, true]);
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
  // a null where the house has nothing to remove leaves nothing behind, whatever the depth
  assert.deepEqual(
    houseFor({ name: 'A' }, { house: { layers: { pool: null, shed: { name: 'Shed', color: null } } } }),
    {
      name: 'A',
      layers: { shed: { name: 'Shed' } },
    },
  );
});

test('item checks: unknown fields, wrong values, a door has no h', () => {
  const p = checkItem({ id: 'x', name: 'X', type: 'living', x: 1, y: 1, w: 2, h: 2, flor: 'wood' });
  assert.equal(p.length, 1);
  assert.equal(p[0].unknown, true);
  assert.match(p[0].msg, /did you mean "floor"/);
  assert.ok(
    checkItem({ id: 'd', name: 'd', type: 'door', x: 1, y: 1, w: 0.8, opens: 'sideways' }).some(
      q => q.field === 'opens',
    ),
  );
  assert.ok(checkItem({ id: 'bad id', type: 'object', x: 1, y: 1, w: 1, h: 1 }).some(q => q.field === 'id'));
  assert.deepEqual(cleanItem({ id: 'd', name: 'd', type: 'door', x: 1.23456, y: 2, w: 0.8, h: 0.15 }), {
    name: 'd',
    type: 'door',
    x: 1.2345,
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
    ['step', 'bathroom', 'laundry'],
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
  assert.match(s, /areas: rooms 86\.15 m²/);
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
    ['bathroom', 'hall', 'laundry'],
  );
  const lot = { lot: { width: 10, depth: 10 } };
  const plan = [
    room('a', 0.05, 1, 4, 4),
    { id: 'd', name: 'd', type: 'door', x: 2, y: 4, w: 5, rot: 0 },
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
    { id: 'd', name: 'd', type: 'door', x: 2.5, y: 10, w: 0.8, rot: 0 },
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
  assert.equal(d.areas.roomsAndGarage, 94.55);
  assert.match(summary(house, items, { name: 'As it is', version: 7 }), /scenario As it is v7/);
});

test('a side shared with another room has its wall on the edge: the inside measure loses half a wall', () => {
  const b = build(house, items, 0);
  assert.deepEqual(b.sides.living, { 'x-': 'outer', 'y-': 'outer', 'x+': 'open', 'y+': 'shared' });
  // 15 cm walls: the side towards the bedroom loses 7.5 cm
  assert.deepEqual(b.inside.living, [4.8, 4.925]);
  // a straight wall along the shared side, even where the room beyond it stops
  const lot = { lot: { width: 20, depth: 20 }, defaults: { wallThickness: 0.15 } },
    plan = [room('a', 1, 1, 5, 9), room('b', 5, 1, 9, 5)];
  const c = build(lot, plan, 0);
  assert.equal(c.sides.a['x+'], 'shared');
  for (const y of [2, 4, 6, 8]) assert.ok(wallsAt(c, 4.95, y).length, `wall at y=${y}`);
});

test('the usable floor of a room is never more than the room, whatever the grid makes of it', () => {
  const lot = { lot: { width: 20, depth: 20 }, defaults: { wallThickness: 0.15 } };
  for (let k = 0; k < 10; k++)
    for (const x0 of [1, 1.013, 1.037]) {
      const w = 4 + k / 100,
        b = build(lot, [room('a', x0, 1, x0 + w, 6)], 0);
      assert.ok(b.usable.a <= w * 5 + 1e-9, `w=${w} x0=${x0}: usable ${b.usable.a} > ${w * 5}`);
    }
});

test('lookups ignore names like constructor; sizes in centimetres are caught', () => {
  assert.match(checkItem({ id: 'x', type: 'constructor' })[0].msg, /unknown type "constructor"/);
  assert.deepEqual(
    checkItem(room('x', 0, 0, 3, 3, { ceilingHeight: 260 })).map(p => p.msg),
    ['ceilingHeight is in metres, from 1.5 to 20 (got 260): 2.6?'],
  );
  assert.equal(parseValue('w', '1,5'), 1.5);
  assert.equal(parseValue('w', '.5'), 0.5);
  assert.match(checkHouse({ ...house, fences: [{ from: [0, 0] }] })[0].msg, /fences.0 needs to/);
  assert.match(checkHouse({ ...house, fences: [{ from: [0, 0], to: [1, 1], type: 'moat' }] })[0].msg, /moat/);
  assert.match(checkHouse({ ...house, labels: [{ x: 1, y: 1 }] })[0].msg, /labels.0 needs text/);
});

test('view3d, how the 3D page opens: a known view, true or false, a camera that looks from one point at another', () => {
  const view3d = {
    scenario: 'renovation',
    view: 'low',
    night: true,
    labels: false,
    camera: { from: [22, -9, 20], to: [7.5, 12, 0] },
  };
  assert.deepEqual(checkHouse({ ...house, view3d }), []);
  const said = v =>
    checkHouse({ ...house, view3d: v })
      .map(p => `${p.level} ${p.path}: ${p.msg}`)
      .join('\n');
  assert.match(said({ view: 'side' }), /^error view3d\.view: .*one of front, open, low, top/);
  assert.match(said({ night: 'yes' }), /view3d\.night must be true or false/);
  assert.match(said({ scenario: 7 }), /view3d\.scenario must be text/);
  assert.match(said({ camera: { from: [1, 2], to: [1, 2, 3] } }), /view3d\.camera\.from must be \[x, y, height\]/);
  assert.match(said({ camera: { from: [1, 2, 3] } }), /view3d\.camera needs to/);
  assert.match(said({ camera: { from: [1, 2, 3], to: [1, 2, 3] } }), /from and to are the same/);
  assert.match(said({ camera: [1, 2, 3] }), /view3d\.camera is an object/);
  assert.match(said({ hide: ['cameras'] }), /view3d has no "hide".*layers\.<key>\.hidden=true/);
  assert.match(said('low'), /view3d is an object/);
});

test('validate: codes, a wall running into a door, storeys', () => {
  const lot = { lot: { width: 20, depth: 20 }, defaults: { wallThickness: 0.15 } },
    way = [
      { id: 'e', name: 'e', type: 'door', x: 3, y: 1, w: 0.9, rot: 0 },
      { id: 'f', name: 'f', type: 'door', x: 7, y: 1, w: 0.9, rot: 0 },
    ];
  const across = validate(lot, [
    room('a', 1, 1, 5, 5),
    room('b', 5, 1, 9, 5),
    { id: 'd', name: 'd', type: 'door', x: 5, y: 5, w: 1.2, rot: 0 },
    ...way,
  ]);
  assert.deepEqual(
    across.map(p => [p.level, p.id, p.code, p.at]),
    [['warning', 'd', 'door-across-wall', 5]],
  );
  const far = validate(lot, [
    room('a', 1, 1, 5, 5),
    way[0],
    { id: 'x', name: 'x', type: 'door', x: 15, y: 15, w: 0.9 },
  ]);
  assert.deepEqual(
    far.map(p => [p.level, p.id, p.code]),
    [['error', 'x', 'door-not-on-wall']],
  );
  const codes = plan => validate(lot, plan).map(p => `${p.id} ${p.code}`);
  assert.ok(codes([room('a', 1, 1, 5, 5), way[0], room('u', 1, 1, 5, 5, { level: 1 })]).includes('u level-cut'));
  assert.ok(codes([room('a', 1, 1, 5, 5), way[0], room('u', 5, 1, 9, 5, { level: 0.5 })]).includes('u level-step'));
  assert.ok(codes([room('a', 1, 1, 5, 5), way[0], room('u', 10, 10, 14, 14, { level: 3 })]).includes('u floating'));
  // a door that reaches the corner, a door upstairs to nothing, a turned room, a window past the end of its wall
  assert.ok(codes([room('a', 1, 1, 5, 5), { ...way[0], x: 1.4 }]).includes('e door-corner'));
  assert.ok(!codes([room('a', 1, 1, 5, 5), way[0]]).includes('e door-corner'));
  const upstairs = [
    room('a', 1, 1, 5, 5),
    way[0],
    room('u', 1, 1, 5, 5, { level: 3 }),
    { id: 'o', name: 'o', type: 'door', x: 3, y: 5, w: 0.9, rot: 0, level: 3 },
  ];
  assert.ok(codes(upstairs).includes('o door-to-nothing'));
  const balcony = { id: 'b', name: 'b', type: 'outdoor', x: 3, y: 6.15, w: 4, h: 2, level: 3 };
  assert.ok(!codes([...upstairs, balcony]).includes('o door-to-nothing'), 'a balcony is something to step on');
  // a basement is under the ground floor, not the ground floor: the front door still leads in from the street, and
  // the basement is reached like an upper floor (anything that leads into it)
  const cellar = room('c', 1, 1, 5, 5, { level: -3 }),
    down = { id: 'k', name: 'k', type: 'door', x: 3, y: 5, w: 0.9, rot: 0, level: -3 };
  assert.deepEqual(codes([room('a', 1, 1, 5, 5), way[0]]), []);
  const ladder = { id: 'l', name: 'l', type: 'object', kind: 'steps', x: 2, y: 2, w: 1, h: 2, height: 3, level: -3 };
  assert.deepEqual(codes([room('a', 1, 1, 5, 5), way[0], cellar, ladder]), ['c no-way-in']);
  assert.deepEqual(codes([room('a', 1, 1, 5, 5), way[0], cellar, ladder, down]), []);
  // the ground floor is still checked against what is under it: a cellar whose ceiling comes up into it (level -1,
  // ceiling 3) is told, one that ends under it is not, and a ground floor wider than its cellar floats on nothing
  const low = room('c', 1, 1, 5, 5, { level: -1 });
  assert.deepEqual(codes([room('a', 1, 1, 5, 5), way[0], low, { ...ladder, level: -1 }, { ...down, level: -1 }]), [
    'a level-cut',
  ]);
  const wide = room('a', 1, 1, 9, 9);
  assert.deepEqual(codes([wide, way[0], cellar, ladder, down]), []);
  // a floor drawn a little under 0 is the ground floor all the same, and the floor above it is the upper one
  const sunk = [
    room('a', 1, 1, 5, 5, { level: -0.1 }),
    { ...way[0], level: -0.1 },
    room('u', 1, 1, 5, 5, { level: 2.9 }),
    room('v', 5, 1, 9, 5, { level: 2.9 }),
    { id: 'i', name: 'i', type: 'door', x: 5, y: 3, w: 0.8, rot: 90, level: 2.9 },
    { ...ladder, level: -0.1 },
  ];
  assert.deepEqual(
    codes(sunk).filter(c => !/floating/.test(c)),
    [],
  );
  // a house wholly below the street has its highest level for ground
  assert.deepEqual(codes([room('a', 1, 1, 5, 5, { level: -3 }), { ...way[0], level: -3 }]), []);
  assert.deepEqual(
    codes([
      room('a', 1, 1, 5, 5, { level: -3 }),
      { ...way[0], level: -3 },
      room('d', 1, 1, 5, 5, { level: -6 }),
      { ...ladder, level: -6 },
    ]),
    ['d no-way-in'],
  );
  // on a slope the house is entered from below: the hall at -3 has the front door, and the rooms at 0 are reached
  // from inside, like an upper floor. Without that door below, level 0 is where the way in is missed
  const slope = [
    room('h', 1, 1, 5, 5, { level: -3 }),
    room('a', 1, 1, 5, 5),
    room('b', 5, 1, 9, 5),
    { id: 'i', name: 'i', type: 'door', x: 5, y: 3, w: 0.8, rot: 90 },
    { ...ladder, level: -3 },
  ];
  assert.deepEqual(codes([...slope, { ...way[0], level: -3 }]), []);
  assert.deepEqual(codes(slope).sort(), ['a no-way-in', 'b no-way-in', 'h no-way-in']);

  // two floors and nothing to go up by: what counts is a piece of kind steps or named for it, tall enough, on the plan
  const two = [room('a', 1, 1, 5, 5), way[0], room('u', 1, 1, 5, 5, { level: 3 })],
    piece = (name, more = {}) => ({ id: 'p', name, type: 'object', x: 2, y: 2, w: 1, h: 2, height: 3, ...more }),
    wayUp = o => !codes([...two, o]).includes('null no-stairs');
  assert.ok(!wayUp({ ...piece('Sofa'), height: 0.8 }));
  for (const name of [
    'Staircase',
    'Stairs',
    'Spiral stairs',
    'Escada',
    'Escalera',
    'Treppe',
    'Escalier',
    'Scala a chiocciola',
    'Leiter',
    'Aufzug',
    'Ascensor',
    '\u00c9chelle',
    'Escalator',
    'Degraus',
    'Elevator',
    'Service lift',
    'Access ramp',
  ])
    assert.ok(wayUp(piece(name)), name);
  assert.ok(wayUp({ ...piece('p'), kind: 'steps' }), 'kind steps');
  assert.ok(wayUp({ ...piece('p'), kind: 'steps', height: 1.8 }), 'most of the rise');
  for (const [name, height] of [
    ['Trampoline', 3],
    ['Forklift toy', 3],
    ['Doorsteps mat', 3],
    ['Weightlifting bench', 3],
    ['Lift-top coffee table', 0.45],
    ['Ladder shelf', 1.4],
    ['Under-stairs cabinet', 0.9],
    ['Stair light', 0.3],
    ['Ramp for the dog', 0.4],
  ])
    assert.ok(!wayUp(piece(name, { height })), name);
  assert.ok(!wayUp({ ...piece('step'), kind: 'steps', height: 0.34 }), 'the steps at the front door');
  assert.ok(!wayUp({ ...piece('Staircase'), onPlan: false }), 'stairs taken off the plan');
  // a stairwell drawn as a room
  assert.ok(wayUp({ ...room('s', 5, 1, 7, 5), name: 'Stairs', type: 'circulation' }));
  assert.ok(!wayUp({ ...room('s', 5, 1, 7, 5), name: 'Hall', type: 'circulation' }));
  // a room one step down (a sunken living room) is on the same floor: one steps into it
  const step = [room('a', 1, 1, 5, 5), way[0], room('u', 5, 1, 9, 5, { level: -0.18 })];
  assert.ok(!codes(step).includes('null no-stairs'), codes(step).join());
  assert.ok(codes([step[0], step[1], room('u', 5, 1, 9, 5, { level: -0.3 })]).includes('null no-stairs'));
  // a split level: the rise is 90 cm, and four steps are the stairs
  const split = [room('a', 1, 1, 5, 5), way[0], room('u', 5, 1, 9, 5, { level: 0.9 })];
  assert.ok(codes(split).includes('null no-stairs'));
  assert.ok(!codes([...split, { ...piece('p'), kind: 'steps', height: 0.7 }]).includes('null no-stairs'));

  // a door taller than the ceiling of a room it leads to: the lower of the two rooms, and not one open to the roof
  assert.deepEqual(codes([room('a', 1, 1, 5, 5), { ...way[0], height: 5 }]), ['e door-top']);
  const inner = { id: 'i', name: 'i', type: 'door', x: 5, y: 3, w: 0.8, rot: 90, height: 2.6 },
    pair = more => [room('a', 1, 1, 5, 5), room('b', 5, 1, 9, 5, more), way[0], inner];
  assert.deepEqual(codes(pair({})), []);
  assert.deepEqual(codes(pair({ ceilingHeight: 2.4 })), ['i door-top']);
  assert.deepEqual(codes(pair({ ceilingHeight: 2.4, vaulted: true })), []);
  assert.deepEqual(codes([room('a', 1, 1, 5, 5, { ceilingHeight: 2.2 }), way[0]]), []);
  assert.deepEqual(codes([room('a', 1, 1, 5, 5, { ceilingHeight: 2.2 }), { ...way[0], opens: 'pivot' }]), [
    'e door-top',
  ]);
  // two storeys joined by nothing: said once, until there are stairs (a piece of that kind, or one named so)
  const up = [room('a', 1, 1, 5, 5), way[0], room('u', 1, 1, 5, 5, { level: 3 }), room('v', 5, 1, 9, 5, { level: 3 })],
    between = { id: 'uv', name: 'uv', type: 'door', x: 5, y: 3, w: 0.8, rot: 90, level: 3 },
    stairs = { id: 's', name: 'Up', type: 'object', kind: 'steps', x: 2, y: 2, w: 1, h: 2, height: 3 };
  assert.ok(codes([...up, between]).includes('null no-stairs'));
  assert.ok(!codes([...up, between, stairs]).includes('null no-stairs'));
  assert.ok(
    !codes([...up, between, { ...stairs, kind: undefined, name: 'Spiral staircase' }]).includes('null no-stairs'),
  );
  // a house drawn wholly above 0 (a flat on the third floor) has its lowest level for ground
  assert.deepEqual(codes([room('a', 1, 1, 5, 5, { level: 9 }), { ...way[0], level: 9 }]), []);
  assert.ok(codes([room('a', 1, 1, 5, 5), way[0], room('t', 10, 10, 14, 13, { rot: 30 })]).includes('t rotated'));
  const past = validate(lot, [
    room('a', 1, 1, 5, 5),
    way[0],
    { id: 'w', name: 'w', type: 'window', room: 'a', wall: 'x+', w: 1.2, center: 4.8 },
  ]).find(p => p.id === 'w');
  assert.equal(past && past.code, 'window-off-wall');
  const gone = validate(lot, [
    room('a', 1, 1, 5, 5),
    way[0],
    { id: 'w', name: 'w', type: 'window', room: 'a', wall: 'x+', w: 1.2, center: 51 },
  ]).find(p => p.id === 'w');
  assert.deepEqual([gone.level, gone.code], ['error', 'window-not-on-wall']);
  // the built area far from the reference (a deed, a listing)
  const deed = { ...lot, references: { areas: { source: 'deed', built: 10 } } };
  const ref = validate(deed, [room('a', 1, 1, 5, 5), way[0]]).find(p => p.code === 'reference-area');
  assert.equal(ref && ref.area, 'built');
  assert.match(ref.msg, /85% above the reference \(10\.0 m², deed\)/);
  assert.ok(
    !validate({ ...lot, references: { areas: { built: 17.5 } } }, [room('a', 1, 1, 5, 5), way[0]]).some(
      p => p.code === 'reference-area',
    ),
  );
});

test('a door on another level stays when a room side moves', () => {
  const before = room('a', 1, 1, 5, 5),
    after = room('a', 1, 1, 5, 6),
    doors = [
      { id: 'd0', name: 'd0', type: 'door', x: 3, y: 5, w: 0.9 },
      { id: 'd1', name: 'd1', type: 'door', x: 3, y: 5, w: 0.9, level: 3 },
    ];
  assert.deepEqual(carryOpenings(before, after, doors, 0.15), { d0: { y: 6 } });
});

test('the plan on the Earth: a point of the plan as lat, lon, and links to the map and Street View', () => {
  // a 15 × 25 m lot whose top looks 31.8° east of north, its corner 0, 0 placed from a city cadastre
  const h = { lot: { width: 15, depth: 25 }, north: { angle: -31.8 }, geo: { lat: -23.410793546, lon: -51.889833974 } };
  const near = (p, lat, lon) =>
    assert.ok(Math.abs(p.lat - lat) < 2e-6 && Math.abs(p.lon - lon) < 2e-6, JSON.stringify(p));
  near(toGeo(h, 15, 0), -23.410865161, -51.88970936);
  near(toGeo(h, 15, 25), -23.411056837, -51.889838692);
  assert.equal(toGeo({ lot: h.lot }, 1, 1), null, 'no geo, no place');
  assert.equal(headingOnPlan({}, [0, 10], [0, 0]), 0, 'without a north arrow the top of the plan is north');
  assert.equal(headingOnPlan({}, [0, 0], [10, 0]), 90);
  assert.equal(headingOnPlan(h, [0, 10], [0, 0]), 32);
  const l = mapLinks(h, 20, 3);
  assert.match(
    l.streetView,
    /^https:\/\/www\.google\.com\/maps\/@\?api=1&map_action=pano&viewpoint=-23\.\d+,-51\.\d+&heading=\d+/,
  );
  assert.match(l.osm, /openstreetmap\.org/);
  assert.equal(mapLinks({}, 1, 1), null);
});

test('a door in a wall two walls thick is not a wall running into it', () => {
  const lot = { lot: { width: 20, depth: 20 }, defaults: { wallThickness: 0.15 } },
    way = { id: 'e', name: 'e', type: 'door', x: 3, y: 1, w: 0.9, rot: 0 },
    codes = plan => validate(lot, plan).map(p => `${p.id} ${p.code}`);
  // two rooms a little apart: each has its own wall, and together they fill the gap
  for (const gap of [0.2, 0.3, 0.33]) {
    const plan = [
      room('a', 1, 1, 5, 5),
      room('b', 1, 5 + gap, 5, 9),
      way,
      { id: 'd', name: 'd', type: 'door', x: 3, y: 5, w: 0.9, rot: 0 },
    ];
    assert.ok(!codes(plan).includes('d door-across-wall'), `a gap of ${gap} m`);
  }
  // the same door where the wall between two other rooms ends: that one does run into it
  const plan = [
    room('a', 1, 1, 5, 5),
    room('b', 1, 5.3, 3, 9),
    room('c', 3, 5.3, 5, 9),
    way,
    { id: 'f', name: 'f', type: 'door', x: 2, y: 9, w: 0.9, rot: 0 },
    { id: 'g', name: 'g', type: 'door', x: 4, y: 9, w: 0.9, rot: 0 },
    { id: 'd', name: 'd', type: 'door', x: 3, y: 5, w: 1.2, rot: 0 },
  ];
  assert.ok(codes(plan).includes('d door-across-wall'));
});

test('a wall goes on straight past the corner: the outer side of the next room on the line stays on it', () => {
  const lot = { lot: { width: 20, depth: 20 }, defaults: { wallThickness: 0.15 } };
  // a and b share the line x=5; c, behind a, ends on the same line with nothing beyond it
  const plan = [room('a', 1, 1, 5, 5), room('b', 5, 1, 9, 5), room('c', 1, 5, 5, 9)],
    b = build(lot, plan, 0);
  assert.equal(b.sides.c['x+'], 'shared');
  assert.deepEqual(b.inside.c, [3.925, 3.925], 'half a wall less on x+ (the line) and on y- (shared with a)');
  // the wall of c is the 15 cm around the line, like the one between a and b: no step of half a wall at y=5
  for (const y of [2, 4, 6, 8]) {
    assert.ok(wallsAt(b, 4.96, y).length, `wall inside the line at y=${y}`);
    assert.ok(wallsAt(b, 5.04, y).length, `wall outside the line at y=${y}`);
  }
  assert.equal(wallsAt(b, 5.12, 7).length, 0, 'nothing past the 15 cm beside c');
  // a room on the same line but away from them keeps an outer wall of its own
  const far = build(lot, [...plan, room('d', 1, 12, 5, 15)], 0);
  assert.equal(far.sides.d['x+'], 'outer');
  // and a line no room shares stays outer for all
  assert.equal(build(lot, [room('a', 1, 1, 5, 5), room('c', 1, 5, 5, 9)], 0).sides.c['x+'], 'outer');
});

test('a parapet per room: its outer walls end higher, and so does the wall it shares with a lower room', () => {
  const lot = { lot: { width: 20, depth: 20 }, defaults: { wallThickness: 0.15, ceilingHeight: 3, parapet: 0.5 } };
  const top = (b, x, y) => Math.max(...wallsAt(b, x, y).map(w => w.h));
  const plain = build(lot, [room('a', 1, 1, 5, 5), room('b', 5, 1, 9, 5)], 0);
  assert.equal(top(plain, 0.95, 3), 3.5, 'ceiling plus the parapet of the house');
  assert.equal(top(plain, 5, 3), 3, 'between two rooms: up to the ceiling');
  const tall = build(lot, [room('a', 1, 1, 5, 5, { parapet: 2 }), room('b', 5, 1, 9, 5)], 0);
  assert.equal(top(tall, 0.95, 3), 5, "a's own parapet");
  assert.equal(top(tall, 9.05, 3), 3.5, "b keeps the house's");
  assert.equal(top(tall, 5, 3), 5, 'the wall between them shows above the lower roof');
  // the same parapet on both sides is one volume: the wall inside it stops at the ceiling
  const both = build(lot, [room('a', 1, 1, 5, 5, { parapet: 2 }), room('b', 5, 1, 9, 5, { parapet: 2 })], 0);
  assert.equal(top(both, 5, 3), 3);
  // with the roof off, the taller volume comes off with it: no wall ends above the house's parapet
  const off = build(lot, [room('a', 1, 1, 5, 5, { parapet: 2 }), room('b', 5, 1, 9, 5, { parapet: 0.2 })], 0, {
    roofless: true,
  });
  assert.equal(top(off, 0.95, 3), 3.5);
  assert.equal(top(off, 9.05, 3), 3.2, 'a lower parapet stays lower');
  assert.deepEqual(
    checkItem(room('x', 0, 0, 3, 3, { parapet: 12, vaulted: true })).map(p => p.msg),
    ['parapet is in metres, from 0 to 10 (got 12): 0.12?'],
  );
});

test('roofs: one pitch, two from a ridge, a level slab; the walls under one go up to it', () => {
  const shed = { x0: 0, x1: 6, y0: 0, y1: 10, height: 3, slope: 35, falls: 'y+' };
  assert.deepEqual(roofPitches(shed), [{ x0: 0, x1: 6, y0: 0, y1: 10, axis: 1, z0: 6.5, z1: 3 }]);
  assert.equal(pitchAt(roofPitches(shed)[0], 3, 10), 3, 'low where it falls to');
  assert.equal(pitchAt(roofPitches(shed)[0], 3, 0), 6.5, '35 cm up per metre');
  const gable = roofPitches({ x0: 0, x1: 8, y0: 0, y1: 10, height: 3, slope: 25, falls: 'x' });
  assert.deepEqual(
    gable.map(p => [p.x0, p.x1, p.z0, p.z1]),
    [
      [0, 4, 3, 4],
      [4, 8, 4, 3],
    ],
    'a ridge in the middle, 1 m up',
  );
  assert.deepEqual(roofPitches({ x0: 0, x1: 2, y0: 0, y1: 3, height: 2.5 })[0].z1, 2.5, 'no slope: level');
  // a wall along the slope goes up to the pitch; one that already ends above it stays
  const pitches = roofPitches(shed);
  assert.deepEqual(wallsUnderRoof(pitches, { x0: 0, x1: 0.15, y0: 0, y1: 10 }, 3.5), [
    { x0: 0, x1: 0.15, y0: 0, y1: 8.571429, axis: 1, z0: 6.5, z1: 3.5 },
  ]);
  assert.deepEqual(wallsUnderRoof(pitches, { x0: 0, x1: 6, y0: 9.85, y1: 10 }, 3.5), [], 'the low wall ends above it');
  assert.deepEqual(wallsUnderRoof(pitches, { x0: 7, x1: 8, y0: 0, y1: 1 }, 3), [], 'not under the roof');
  // a canopy under the main roof stops the wall first
  const canopy = roofPitches({ x0: 0, x1: 6, y0: 0, y1: 2, height: 4 });
  assert.deepEqual(
    wallsUnderRoof([...pitches, ...canopy], { x0: 2, x1: 3, y0: 0.5, y1: 0.65 }, 3).map(q => [q.z0, q.z1]),
    [[4, 4]],
  );
  // a roof that covers only part of a wall under a higher one: the wall stops at it there, and goes on up past it
  assert.deepEqual(
    wallsUnderRoof([...pitches, ...canopy], { x0: 2, x1: 2.15, y0: 1, y1: 5 }, 3).map(q => [q.y0, q.y1, q.z0, q.z1]),
    [
      [1, 2, 4, 4],
      [2, 5, 5.8, 4.75],
    ],
  );
  // and where one roof goes through another, up to the lower of the two on each side
  const crossing = [
    { x0: 0, x1: 10, y0: 0, y1: 2, height: 3.5, slope: 20, falls: 'x-' },
    { x0: 0, x1: 10, y0: 0, y1: 2, height: 3.5, slope: 20, falls: 'x+' },
  ].flatMap(roofPitches);
  assert.deepEqual(
    wallsUnderRoof(crossing, { x0: 0, x1: 10, y0: 1, y1: 1.15 }, 3).map(q => [q.x0, q.x1, q.z0, q.z1]),
    [
      [0, 5, 3.5, 4.5],
      [5, 10, 4.5, 3.5],
    ],
  );
  // house.json: a rectangle, a slope with the side it falls to
  const said = roofs => checkHouse({ ...house, roofs }).map(p => p.msg);
  assert.deepEqual(said([shed, { ...shed, falls: 'x', open: true, lining: 'wood', name: 'Main' }]), []);
  assert.match(said([{ ...shed, falls: undefined }])[0], /roofs.0 has a slope: falls says to which side/);
  assert.match(said([{ ...shed, x1: 0 }])[0], /roofs.0 is a rectangle/);
  assert.match(said([{ ...shed, falls: 'north' }])[0], /one of x-, x\+, y-, y\+, x, y/);
  assert.match(said([{ x0: 0, x1: 1, y0: 0, y1: 1 }])[0], /roofs.0 needs height/);
});

test('a piece of ground is a rectangle or a shape of its own', () => {
  const said = s => checkHouse({ ...house, surroundings: [s] }).map(p => p.msg),
    points = [
      [13, 0],
      [15, 0],
      [15, 2],
    ];
  assert.deepEqual(said({ name: 'Lawn', x0: 0, x1: 15, y0: 0, y1: 25 }), []);
  assert.deepEqual(said({ name: 'Corner', points, level: 0.05 }), []);
  assert.match(said({ name: 'Lawn', x0: 0, x1: 15, y0: 0 })[0], /surroundings.0 needs y1 .*or points/);
  assert.match(said({ name: 'Both', x0: 0, points })[0], /has x0 and points/);
  assert.match(said({ name: 'Line', points: points.slice(1) })[0], /at least 3/);
  assert.deepEqual(groundBox({ points }), [13, 0, 15, 2]);
  assert.deepEqual(groundBox({ x0: 1, x1: 3, y0: 2, y1: 5 }), [1, 2, 3, 5]);
});

test('a lot whose corner is not the plan’s 0, 0: the checks against the lot line follow it', () => {
  assert.deepEqual(lotBox({ lot: { width: 15, depth: 25 } }), [0, 0, 15, 25]);
  assert.deepEqual(lotBox({ lot: { width: 15, depth: 25, y: -1.4 } }), [0, -1.4, 15, 23.6]);
  const at = (lot, r) =>
    validate({ lot, defaults: { wallThickness: 0.15 } }, [r])
      .map(p => p.code)
      .filter(c => /lot/.test(c));
  const back = room('a', 1, 20, 5, 24.5);
  assert.deepEqual(at({ width: 15, depth: 25 }, back), []);
  assert.deepEqual(at({ width: 15, depth: 25, y: -1.4 }, back), ['outside-lot'], 'the lot ends at 23.6');
  assert.deepEqual(at({ width: 15, depth: 25, y: -1.4 }, room('a', 1, 20, 5, 23.5)), ['past-lot'], 'its wall does');
  assert.deepEqual(at({ width: 15, depth: 25, y: -1.4 }, room('a', 1, -1, 5, 3)), [], 'in front of the plan’s 0');
  assert.match(checkHouse({ ...house, lot: { width: 15, depth: 25, y: 'front' } })[0].msg, /lot.y must be a number/);
});

test('a mezzanine takes with it what stands over it, by where each piece is; what goes past it stays', () => {
  const piece = (id, x, y, z, height, more = {}) => ({
    id,
    name: id,
    type: 'object',
    x,
    y,
    w: 0.6,
    h: 0.6,
    ...(z ? { z } : {}),
    height,
    ...more,
  });
  // a slab over x 2–5, y 1–4, from 2.5 to 2.65 m
  const loft = { id: 'loft', name: 'Loft', type: 'object', kind: 'mezzanine', x: 3.5, y: 2.5, w: 3, h: 3, z: 2.5 },
    plan = [
      room('a', 1, 1, 6, 5, { ceilingHeight: 5 }),
      loft,
      piece('desk', 3, 2, 2.65, 0.75, { kind: 'desk' }),
      piece('screen', 3, 2, 3.4, 0.5, { kind: 'monitor' }),
      piece('lamp', 4, 3, 4.9, 0.05, { kind: 'light' }),
      piece('rail', 3.5, 4.01, 2.65, 1.1, { w: 3, h: 0.04 }), // along the very edge of the slab
      piece('stool', 3, 2, 0, 0.75, { kind: 'stool' }),
      piece('pendant', 4, 3, 1.9, 0.6, { kind: 'pendant' }), // hung under the slab
      piece('stairs', 2.5, 3, 0, 2.65, { kind: 'steps' }), // from the floor up to it
      piece('wardrobe', 4.5, 1.5, 0, 2.6, { kind: 'wardrobe' }), // comes up past the underside
      piece('sofa', 5.6, 2, 0, 0.9, { kind: 'sofa' }), // beside the slab
      piece('spot', 5.6, 2, 4.9, 0.05, { kind: 'light' }), // over the open part of the room
      piece('upstairs', 3, 2, 0.5, 0.75, { level: 3 }),
      { ...piece('away', 3, 2, 2.65, 0.75), onPlan: false },
    ];
  const { on, under } = mezzanineTiers(plan);
  assert.deepEqual([...on.keys()].sort(), ['desk', 'lamp', 'loft', 'rail', 'screen']);
  assert.ok([...on.values()].every(id => id === 'loft'));
  assert.deepEqual([...under.keys()].sort(), ['pendant', 'stool']);
  assert.ok(isMezzanine(loft) && !isMezzanine(plan[2]) && !isMezzanine(room('m', 1, 1, 2, 2, { kind: 'mezzanine' })));
  // a slab turned 90° covers its box as turned; two slabs side by side are one floor
  const turned = { ...loft, w: 1, h: 3, rot: 90 }; // x 2–5, y 2–3
  assert.deepEqual(
    [...mezzanineTiers([turned, piece('in', 4.8, 2.5, 2.65, 1), piece('out', 3.5, 1.5, 2.65, 1)]).on.keys()],
    ['loft', 'in'],
  );
  const corner = { ...loft, id: 'corner', x: 1.5, w: 1 }; // x 1–2
  assert.equal(mezzanineTiers([loft, corner, piece('printer', 1.6, 2, 2.65, 0.5)]).on.get('printer'), 'corner');
  // no mezzanine, nothing goes with it; the summary says what stands on one
  const none = mezzanineTiers(plan.filter(r => r.id !== 'loft'));
  assert.deepEqual([none.on.size, none.under.size], [0, 0]);
  const data = summaryData(house, plan).objects;
  assert.equal(data.find(o => o.id === 'desk').on, 'loft');
  assert.ok(!('on' in data.find(o => o.id === 'loft')) && !('on' in data.find(o => o.id === 'stool')));
  assert.match(summary(house, plan), /desk "desk" object: .* desk facing y\+ z 2\.65 on loft/);
  assert.match(summary(house, plan), /loft "Loft" object: .* mezzanine facing y\+ z 2\.5 layer structure/);
});
