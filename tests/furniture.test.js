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
import { checkItem } from '../src/core.js';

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
