import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  box,
  fromBox,
  holes,
  build,
  validate,
  proposeAlignment,
  nearlyAligned,
  areas,
  windowLine,
  summary,
  floorOf,
} from '../src/core.js';

const house = JSON.parse(fs.readFileSync(new URL('../examples/example-house/house.json', import.meta.url)));
const items = JSON.parse(
  fs.readFileSync(new URL('../examples/example-house/scenarios/current.json', import.meta.url)),
).items;

test('box and fromBox honour a 90° rotation', () => {
  const r = { x: 5, y: 5, w: 4, h: 2, rot: 90 };
  assert.deepEqual(box(r), [4, 3, 6, 7]);
  assert.deepEqual(fromBox(r, [4, 3, 6.5, 7]), { x: 5.25, y: 5, h: 2.5, w: 4 });
});

test('the smaller item cuts the larger one (L-shaped room)', () => {
  const a = { id: 'a', type: 'living', x: 2, y: 2, w: 4, h: 4 },
    b = { id: 'b', type: 'bathroom', x: 3.5, y: 3.5, w: 1, h: 1 };
  assert.deepEqual(holes(a, [a, b]), [[3, 3, 4, 4]]);
  assert.deepEqual(holes(b, [a, b]), []);
});

test('walls: living room and kitchen are open to each other', () => {
  const { seg, L } = build(house, items),
    s = L.findIndex(r => r.id === 'living'),
    k = L.findIndex(r => r.id === 'kitchen');
  assert.ok(seg.length > 10);
  assert.ok(!seg.some(x => (x.A === s && x.B === k) || (x.A === k && x.B === s)));
  const b = L.findIndex(r => r.id === 'bedroom');
  assert.ok(
    seg.some(x => (x.A === s && x.B === b) || (x.A === b && x.B === s)),
    'living room and bedroom share a wall',
  );
});

test('validate finds the nearly aligned edge and align fixes it', () => {
  const p = nearlyAligned(items);
  assert.ok(p.some(x => x.b === 'bathroom' || x.a === 'bathroom'));
  const { changes } = proposeAlignment(items);
  assert.deepEqual(Object.keys(changes), ['bathroom']);
  const fixed = items.map(r => (changes[r.id] ? { ...r, ...changes[r.id] } : r));
  assert.equal(nearlyAligned(fixed).length, 0);
  assert.ok(!validate(house, fixed).some(x => x.msg.includes('same wall')));
});

test('validate has nothing to say about the example doors', () => {
  assert.deepEqual(
    validate(house, items).filter(x => x.msg.includes('door')),
    [],
  );
});

test('areas, window line, summary and floor defaults', () => {
  const a = areas(items);
  assert.ok(a.rooms > 70 && a.rooms < 90, String(a.rooms));
  const w = windowLine(
    items.find(r => r.id === 'w-living'),
    items.find(r => r.id === 'living'),
  );
  assert.deepEqual(w, { o: 'h', c: 3, a: 0.45, b: 1.95 });
  assert.match(summary(house, items, { name: 'As it is' }), /living "Living room" living/);
  assert.equal(
    floorOf(
      items.find(r => r.id === 'bedroom'),
      house,
    ),
    'wood',
  );
  assert.equal(floorOf({ type: 'bathroom' }, { defaults: { floors: { bathroom: 'banho' } } }), 'banho');
});
