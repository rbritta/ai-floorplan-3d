// Furniture kinds: every part stays inside the object's box, whatever the kind and the facing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FURNITURE,
  KINDS,
  PRESETS,
  FACINGS,
  LAYERS,
  furnitureParts,
  heightOf,
  layerOf,
  kindOf,
  partsBox,
  turnOf,
  variantsOf,
} from '../src/furniture.js';
import { checkItem, turnObjects, box, r3 } from '../src/core.js';

const E = 1e-6;

test('every part of every kind stays inside the box, for each facing', () => {
  for (const kind of KINDS)
    for (const facing of FACINGS) {
      const [a, d] = FURNITURE[kind].size,
        turned = facing === 'x-' || facing === 'x+',
        w = turned ? d : a,
        hh = turned ? a : d,
        item = { id: 'p', type: 'object', kind, facing, x: 3, y: 4, w, h: hh, z: 0.4 },
        b = [3 - w / 2, 4 - hh / 2, 3 + w / 2, 4 + hh / 2],
        parts = furnitureParts(item, b),
        top = 0.4 + heightOf(item);
      assert.ok(parts.length > 0, `${kind} draws something`);
      for (const p of parts) {
        const where = `${kind} ${facing} ${p.part || p.shape}`;
        assert.ok(p.x0 >= b[0] - E && p.x1 <= b[2] + E, `${where}: x ${p.x0}–${p.x1} in ${b[0]}–${b[2]}`);
        assert.ok(p.y0 >= b[1] - E && p.y1 <= b[3] + E, `${where}: y ${p.y0}–${p.y1} in ${b[1]}–${b[3]}`);
        assert.ok(p.z0 >= 0.4 - E && p.z1 <= top + E, `${where}: z ${p.z0}–${p.z1} in 0.4–${top}`);
        assert.ok(p.x1 >= p.x0 && p.y1 >= p.y0 && p.z1 >= p.z0, `${where}: not inside out`);
        assert.match(p.color, /^#[0-9a-f]{6}$/i, `${where}: a colour`);
      }
    }
});

test('presets name a kind; layers, heights and the plain box', () => {
  for (const [name, p] of Object.entries(PRESETS)) {
    assert.ok(FURNITURE[p.kind], `${name}: kind ${p.kind}`);
    assert.equal(p.size.length, 3, `${name}: across, deep, height`);
  }
  assert.equal(layerOf({ kind: 'camera' }), 'cameras');
  assert.equal(layerOf({ kind: 'sofa' }), 'furniture');
  assert.equal(layerOf({ kind: 'camera', layer: 'security' }), 'security', 'layer= wins over the kind');
  assert.equal(layerOf({}), 'furniture');
  for (const k of KINDS) assert.ok(!FURNITURE[k].layer || LAYERS[FURNITURE[k].layer], `${k}: a known layer`);
  assert.equal(heightOf({ kind: 'wardrobe' }), FURNITURE.wardrobe.size[2]);
  assert.equal(heightOf({ kind: 'wardrobe', height: 2.6 }), 2.6);
  assert.equal(kindOf({ kind: 'spaceship' }), 'box');
});

test('objects take kind, facing, z, layer, target, fov and range; bad ones are refused', () => {
  const ok = {
    id: 'cam',
    name: 'Camera',
    type: 'object',
    x: 1,
    y: 1,
    w: 0.2,
    h: 0.2,
    kind: 'camera',
    facing: 'x-',
    z: 2.6,
    layer: 'cameras',
    target: [5, 6],
    fov: 90,
    range: 12,
  };
  assert.deepEqual(checkItem(ok), []);
  const bad = (field, v) => checkItem({ ...ok, [field]: v }).some(p => p.field === field);
  assert.ok(bad('kind', 'spaceship'));
  assert.ok(bad('facing', 'up'));
  assert.ok(bad('layer', 'Big Layer'));
  assert.ok(bad('target', [1]));
  assert.ok(bad('fov', 0));
  assert.ok(bad('z', -1));
});

test('a sliding wardrobe draws its doors on two tracks; leaves counts the doors', () => {
  const item = { id: 'w', type: 'object', kind: 'wardrobe', opens: 'slide', leaves: 2, x: 2, y: 2, w: 1.8, h: 0.6 },
    b = [1.1, 1.7, 2.9, 2.3],
    parts = furnitureParts(item, b),
    doors = parts.filter(p => p.part === 'door');
  assert.equal(doors.length, 2);
  assert.notEqual(doors[0].y0, doors[1].y0, 'one in front of the other');
  for (const p of parts)
    assert.ok(p.x0 >= b[0] - E && p.x1 <= b[2] + E && p.y0 >= b[1] - E && p.y1 <= b[3] + E, `${p.part} inside`);
  const swing = furnitureParts({ ...item, opens: undefined, leaves: 3 }, b);
  assert.equal(swing.filter(p => p.part === 'door').length, 3);
  assert.deepEqual(checkItem({ ...item, name: 'W' }), []);
  assert.ok(checkItem({ ...item, name: 'W', leaves: -1 }).some(p => p.field === 'leaves'));
});

test('basins sets how many a sink or a vanity has', () => {
  const v = { id: 'v', type: 'object', kind: 'vanity', facing: 'y+', x: 1, y: 1, w: 1.8, h: 0.55 },
    b = [0.1, 0.725, 1.9, 1.275],
    sinks = item => furnitureParts(item, b).filter(p => p.part === 'sink').length;
  assert.equal(sinks(v), 2);
  assert.equal(sinks({ ...v, basins: 1 }), 1);
  const s = { ...v, kind: 'sink', w: 1 };
  assert.equal(furnitureParts(s, [0.5, 0.725, 1.5, 1.275]).filter(p => p.part === 'basin').length, 2);
  assert.equal(furnitureParts({ ...s, basins: 1 }, [0.5, 0.725, 1.5, 1.275]).filter(p => p.part === 'basin').length, 1);
  assert.deepEqual(checkItem({ ...v, name: 'V', basins: 1 }), []);
});

test('an L sofa turns forward at its corner end, inside its box', () => {
  const item = { id: 's', type: 'object', kind: 'corner-sofa', facing: 'y+', x: 3, y: 2, w: 3, h: 2.2 },
    b = [1.5, 0.9, 4.5, 3.1],
    inBox = parts => parts.every(p => p.x0 >= b[0] - E && p.x1 <= b[2] + E && p.y0 >= b[1] - E && p.y1 <= b[3] + E),
    front = parts => parts.filter(p => p.part !== 'base' && p.y1 > b[3] - 0.3);
  const right = furnitureParts({ ...item, corner: 'x+' }, b),
    left = furnitureParts({ ...item, corner: 'x-' }, b);
  assert.ok(inBox(right) && inBox(left));
  assert.ok(front(right).length && front(right).every(p => p.x0 > 3), 'return at the x+ end');
  assert.ok(front(left).length && front(left).every(p => p.x1 < 3), 'return at the x- end');
  assert.deepEqual(furnitureParts(item, b), right, 'x+ without corner');
  assert.deepEqual(checkItem({ ...item, name: 'S', corner: 'x-' }), []);
  assert.ok(checkItem({ ...item, name: 'S', corner: 'up' }).some(p => p.field === 'corner'));
});

test('a piece turned off the grid is drawn on its own box, to be turned around its centre', () => {
  const chair = { id: 'c', type: 'object', kind: 'armchair', x: 5, y: 5, w: 0.8, h: 0.6, rot: 45 };
  assert.equal(turnOf(chair), 45);
  assert.equal(turnOf({ ...chair, rot: 90 }), 0);
  assert.equal(turnOf({ ...chair, rot: -45 }), 315);
  assert.deepEqual(partsBox(chair, [0, 0, 1, 1]), [4.6, 4.7, 5.4, 5.3]);
  assert.deepEqual(partsBox({ ...chair, rot: 180 }, [0, 0, 1, 1]), [0, 0, 1, 1]);
});

test('a dishwasher with open: true lies its door in front of its box', () => {
  const at = (item = {}) => {
    const it = { id: 'd', type: 'object', kind: 'dishwasher', facing: 'y-', x: 3, y: 4, w: 0.6, h: 0.6, ...item };
    return furnitureParts(it, [2.7, 3.7, 3.3, 4.3]);
  };
  const shut = at();
  assert.ok(!shut.some(p => p.part === 'plate'), 'shut: no plates');
  assert.equal(shut.filter(p => p.part === 'side').length, 2, 'the cabinets around it show');
  const open = at({ open: true }),
    door = open.find(p => p.part === 'door');
  assert.ok(door.z1 - door.z0 < 0.05, 'the door lies flat');
  assert.ok(door.y0 < 3.7 - 0.3 && door.y1 <= 3.7 + 1e-6, 'in front, facing y-');
  assert.ok(open.some(p => p.part === 'plate') && open.some(p => p.part === 'lower rack'));
  assert.deepEqual(variantsOf({ kind: 'dishwasher' }), ['open']);
  assert.deepEqual(variantsOf({ kind: 'sofa' }), []);
});

test('a counter with open: true is hollow, with its doors swung out in pairs', () => {
  const at = (item = {}) =>
    furnitureParts(
      { id: 'c', type: 'object', kind: 'counter', facing: 'x+', x: 0.5, y: 2, w: 0.6, h: 0.8, leaves: 2, ...item },
      [0.2, 1.6, 0.8, 2.4],
    );
  const shut = at(),
    open = at({ open: true }),
    doors = open.filter(p => p.part === 'door');
  assert.equal(shut.filter(p => p.part === 'door').length, 2, 'as many doors as leaves');
  assert.ok(
    shut.every(p => p.x1 <= 0.8 + 1e-6),
    'shut: within its box',
  );
  assert.ok(!open.some(p => p.part === 'body'), 'open: nothing fills it');
  assert.equal(doors.length, 2);
  assert.ok(
    doors.every(p => p.x1 > 1.1 && p.y1 - p.y0 < 0.03),
    'the doors stand out in front, facing x+',
  );
  assert.ok(Math.abs(doors[0].y0 - doors[1].y0) > 0.7, 'hinged at the two ends');
  assert.deepEqual(variantsOf({ kind: 'counter' }), ['open']);
});

test('a counter with undercut is open under its doors, shut or open', () => {
  const item = { id: 'c', type: 'object', kind: 'counter', facing: 'x+', x: 0.5, y: 2, w: 0.6, h: 0.5, undercut: 0.14 },
    at = more => furnitureParts({ ...item, ...more }, [0.2, 1.75, 0.8, 2.25]),
    // what stands in the way of a robot 10 cm high leaving through the front
    inTheWay = parts => parts.filter(p => p.z0 < 0.1 && p.x1 > 0.3 && p.y0 < 1.95 && p.y1 > 2.05);
  for (const open of [undefined, true]) {
    const parts = at({ open }),
      door = parts.filter(p => p.part === 'door');
    assert.deepEqual(inTheWay(parts), [], 'nothing at the floor');
    assert.equal(door.length, 1);
    assert.equal(door[0].z0, 0.14, 'the door stops above the gap');
    assert.ok(!parts.some(p => p.part === 'body'), 'hollow');
  }
  assert.ok(inTheWay(at({ undercut: undefined })).length, 'without it, the plinth is there');
  assert.ok(
    at({ undercut: 5 }).every(p => p.z1 > p.z0),
    'more than the height still leaves a door',
  );
  assert.deepEqual(checkItem({ ...item, name: 'C' }), []);
  assert.ok(checkItem({ ...item, name: 'C', undercut: -1 }).some(p => p.field === 'undercut'));
});

test('a 3D printer has its spool unit on top when it is high enough for one', () => {
  const at = height =>
    furnitureParts(
      { id: 'p', type: 'object', kind: '3d-printer', facing: 'x+', x: 1, y: 1, w: 0.41, h: 0.39, height, z: 0.75 },
      [0.795, 0.805, 1.205, 1.195],
    );
  assert.equal(at(0.7).filter(p => p.part === 'spool').length, 4);
  assert.ok(!at(0.46).some(p => p.part === 'spool' || p.part === 'spool unit'));
  assert.ok(
    at(0.46).some(p => p.part === 'door' && p.x0 > 1.1),
    'the door is at its front, facing x+',
  );
});

test('a grill with a corner is open in front and at that end, inside its box', () => {
  const b = [0.2, 1.6, 0.85, 2.35],
    item = { id: 'g', type: 'object', kind: 'grill', facing: 'x+', x: 0.525, y: 1.975, w: 0.65, h: 0.75 },
    grate = furnitureParts({ ...item, corner: 'y-' }, b).find(p => p.part === 'grate').z0,
    // what stands beside the grate at each end of the firebox
    ends = corner => {
      const parts = furnitureParts({ ...item, corner }, b);
      assert.ok(
        parts.every(p => p.x0 >= b[0] - E && p.x1 <= b[2] + E && p.y0 >= b[1] - E && p.y1 <= b[3] + E),
        `${corner}: inside its box`,
      );
      const walls = parts.filter(p => p.z0 < grate && p.z1 > grate + 0.1 && p.x1 > 0.6);
      return [walls.some(p => p.y0 < 1.65), walls.some(p => p.y1 > 2.3)];
    };
  assert.deepEqual(ends('y-'), [false, true], 'open at y-');
  assert.deepEqual(ends('y+'), [true, false], 'open at y+');
  assert.deepEqual(ends(undefined), [true, true], 'only the front');
});

test('a bathtub is hollow: nothing over its bottom but the filler', () => {
  const [w, d, h] = FURNITURE.bathtub.size,
    parts = furnitureParts({ id: 't', type: 'object', kind: 'bathtub', facing: 'y+', x: 0, y: 0, w, h: d }, [
      -w / 2,
      -d / 2,
      w / 2,
      d / 2,
    ]),
    over = parts.filter(p => p.x0 < 0.4 && p.x1 > 0.4 && p.y0 < 0 && p.y1 > 0);
  assert.deepEqual(
    over.map(p => p.part),
    ['bottom'],
  );
  assert.ok(over[0].z1 < h / 2, 'deep enough to lie in');
});

test('every text of the pages is there in each language', async () => {
  const { stringsFor } = await import('../app/strings.js');
  const en = stringsFor('en'),
    pt = stringsFor('pt-BR');
  assert.notEqual(pt, en);
  // the names of the texts, and of the texts inside a group (kinds, types...), are the same in both
  const names = (o, at = '') =>
    Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? names(v, `${at}${k}.`) : [`${at}${k}`]));
  const [a, b] = [names(en).sort(), names(pt).sort()];
  assert.deepEqual(
    a.filter(k => !b.includes(k)),
    [],
    'in English only',
  );
  // the finishes of a new house have their English names in the house template itself
  assert.deepEqual(
    b.filter(k => !a.includes(k) && !k.startsWith('materialNames.')),
    [],
    'in Portuguese only',
  );
});

test('every kind and every state has a name on the pages, in each language', async () => {
  const { stringsFor } = await import('../app/strings.js');
  for (const l of ['en', 'pt-BR']) {
    const T = stringsFor(l);
    assert.deepEqual(
      KINDS.filter(k => !T.kinds[k]),
      [],
      `${l}: kinds without a name`,
    );
    for (const k of new Set(KINDS.flatMap(kind => variantsOf({ kind }))))
      assert.ok(T['variant_' + k] && T['variant_' + k + '_off'], `${l}: state ${k}`);
  }
});

test('a quarter turn draws the same piece turned: an L sofa keeps its end, a piece off the grid turns once', () => {
  // the parts as the pages draw them (a piece off the grid is turned around its centre), as sets of corners
  const drawn = it => {
    const a = (turnOf(it) * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a);
    return furnitureParts(it, partsBox(it, box(it))).map(p =>
      [
        [p.x0, p.y0],
        [p.x1, p.y0],
        [p.x1, p.y1],
        [p.x0, p.y1],
      ].map(([x, y]) => [r3(it.x + (x - it.x) * c - (y - it.y) * s), r3(it.y + (x - it.x) * s + (y - it.y) * c)]),
    );
  };
  const key = parts =>
    parts
      .map(p =>
        p
          .map(q => q.join(','))
          .sort()
          .join(' '),
      )
      .sort()
      .join(' | ');
  // what a quarter turn around the piece's centre gives: every corner turned
  const quarter = (parts, it) => parts.map(p => p.map(([x, y]) => [r3(it.x - (y - it.y)), r3(it.y + (x - it.x))]));
  const sofa = { id: 's', type: 'object', name: 's', x: 5, y: 5, w: 2.9, h: 2.1, kind: 'corner-sofa' };
  const cases = {
    'L sofa, corner x-': { ...sofa, facing: 'y+', corner: 'x-' },
    'L sofa, corner x+': { ...sofa, facing: 'y+', corner: 'x+' },
    'L sofa, nothing said': sofa,
    'L sofa facing y-': { ...sofa, facing: 'y-' },
    'L sofa facing x-': { ...sofa, w: 2.1, h: 2.9, facing: 'x-' },
    'L sofa facing x+': { ...sofa, w: 2.1, h: 2.9, facing: 'x+' },
    'L sofa facing x+, corner y-': { ...sofa, w: 2.1, h: 2.9, facing: 'x+', corner: 'y-' },
    'plain sofa': { ...sofa, kind: 'sofa', h: 0.9 },
    'sofa at 45 degrees': { ...sofa, kind: 'sofa', w: 2.4, h: 0.9, rot: 45 },
    'armchair at 45 degrees facing x+': { ...sofa, kind: 'armchair', w: 0.9, h: 0.8, rot: 45, facing: 'x+' },
    'sofa with rot 90': { ...sofa, kind: 'sofa', w: 2.4, h: 0.9, rot: 90, facing: 'x+' },
  };
  for (const [name, it] of Object.entries(cases)) {
    let now = it,
      want = drawn(it);
    for (let q = 1; q <= 4; q++) {
      [now] = turnObjects([now], 1);
      want = quarter(want, it);
      assert.equal(key(drawn(now)), key(want), `${name}, ${q} quarter turn(s)`);
      assert.deepEqual(checkItem(now), [], `${name}: still a valid item`);
    }
  }
  // off the grid only the angle changes: its front and its size are told in its own box
  const [chair] = turnObjects([cases['armchair at 45 degrees facing x+']], 1);
  assert.deepEqual([chair.rot, chair.facing, chair.w, chair.h], [135, 'x+', 0.9, 0.8]);
  // an end that was never said and is still the one drawn by default stays unsaid
  assert.equal(turnObjects([sofa], 4)[0].corner, undefined);
});

test('lamps that stand close together shine as one; far ones stay, a spot stays alone, and there are never too many', async () => {
  const { mergeLamps, lampPower, brightnessOf } = await import('../src/furniture.js');
  // a light shines as its kind does, times its own brightness
  assert.equal(lampPower({ kind: 'light' }), 0.8);
  assert.equal(lampPower({ kind: 'strip' }), 0.35);
  assert.equal(lampPower({ kind: 'light', brightness: 0.25 }), 0.2);
  assert.equal(brightnessOf({ kind: 'floodlight', brightness: 2 }), 2);
  assert.equal(brightnessOf({ kind: 'light', brightness: 'x' }), 1);
  const lamp = (x, y, more = {}) => ({ x, y, h: 2.5, power: 0.8, reach: 6, ...more });
  // three pendants over a table, 60 cm apart, and a lamp in another room
  const out = mergeLamps([lamp(1, 1), lamp(1, 1.6), lamp(1, 2.2), lamp(8, 8, { power: 0.35, reach: 12 })]);
  assert.equal(out.length, 2);
  assert.deepEqual(Object.fromEntries(Object.entries(out[0]).map(([k, v]) => [k, +v.toFixed(2)])), {
    x: 1,
    y: 1.6,
    h: 2.5,
    power: 2.4,
    reach: 6,
  });
  assert.deepEqual(out[1], lamp(8, 8, { power: 0.35, reach: 12 }));
  // a spot with a target is not a lamp to add to another, however close
  assert.equal(mergeLamps([lamp(1, 1), lamp(1, 1.2, { alone: true })]).length, 2);
  // more than may be: the closest ones join, and no light is lost
  const many = Array.from({ length: 40 }, (_, i) => lamp(i * 3, 0));
  const few = mergeLamps(many, { most: 10 });
  assert.equal(few.length, 10);
  assert.equal(+few.reduce((s, l) => s + l.power, 0).toFixed(2), 32);
});
