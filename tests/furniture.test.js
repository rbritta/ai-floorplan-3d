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
