// What the plan and the SVG export draw: names that never cover each other, and doors that open to the side the
// format says. Reads the example house, writes nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { box, holes, isDoor, isObject, isOutdoor, isRoom, summaryData } from '../src/core.js';
import { breaks, doorShape, freeParts, pieceSvg, placeLabels, roughWidth } from '../src/drawing.js';
import { toDxf, toSvg } from '../src/export.js';

const read = f => JSON.parse(fs.readFileSync(new URL(`../examples/example-house/${f}`, import.meta.url), 'utf8'));
const HOUSE = read('house.json'),
  ITEMS = read('scenarios/current.json').items.filter(r => r.onPlan !== false);
const areas = ITEMS.filter(r => isRoom(r) || isOutdoor(r) || isObject(r)).map(r => ({
  id: r.id,
  name: r.name,
  sub: '1.23 × 4.56',
  box: box(r),
  cuts: isObject(r) ? [] : holes(r, ITEMS).map(h => h.box),
  area: !isObject(r),
}));
/** The box a placed name takes, in pixels. */
const taken = (l, px) => {
  const w = Math.max(...l.lines.map(t => roughWidth(t, l.size)), l.sub ? roughWidth(l.sub, l.size * 0.8) : 0),
    h = (l.lines.length + (l.sub ? 0.8 : 0)) * l.size * 1.15;
  return [l.x * px - w / 2, l.y * px - h / 2, l.x * px + w / 2, l.y * px + h / 2];
};
const meet = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

test('names never cover each other, near or far, and more pieces are named the nearer one looks', () => {
  let before = 0;
  for (const px of [14, 23, 60, 140]) {
    const out = placeLabels(areas, { px }),
      boxes = out.map(l => taken(l, px));
    for (const [i, a] of boxes.entries())
      for (const [j, b] of boxes.entries())
        if (i < j) assert.ok(!meet(a, b), `${out[i].id} over ${out[j].id} at ${px}`);
    const pieces = out.filter(l => !areas.find(a => a.id === l.id).area);
    for (const l of pieces) {
      // a piece's name stays on the piece
      const [x0, y0, x1, y1] = areas.find(a => a.id === l.id).box.map(v => v * px),
        [a0, b0, a1, b1] = taken(l, px);
      assert.ok(a0 >= x0 && b0 >= y0 && a1 <= x1 && b1 <= y1, `${l.id} at ${px}`);
    }
    assert.ok(pieces.length >= before, `${pieces.length} pieces named at ${px}, ${before} before`);
    before = pieces.length;
  }
  assert.ok(before > 40, `${before} pieces named`);
  const rooms = areas.filter(a => a.area);
  assert.equal(placeLabels(rooms, { px: 60 }).length, rooms.length, 'every room is named');
});

test('the name of an L goes in the part the room still has, and the selected item is always named', () => {
  const L = { id: 'l', name: 'Room', box: [0, 0, 4, 4], cuts: [[1, 1, 4, 4]], area: true },
    [l] = placeLabels([L], { px: 50 });
  assert.ok(l.x < 1 || l.y < 1, `${l.x}, ${l.y} is in the room that cuts it`);
  assert.deepEqual(
    freeParts([0, 0, 4, 4], [[1, 1, 4, 4]]).map(p => p.join()),
    ['0,0,1,4', '0,0,4,1'],
  );
  const lamp = { id: 'lamp', name: 'A lamp with a long name', box: [1, 1, 1.1, 1.1] };
  assert.deepEqual(placeLabels([lamp], { px: 20 }), []);
  assert.equal(placeLabels([{ ...lamp, always: true }], { px: 20 })[0].lines[0], lamp.name);
  // a room a little too narrow lets its name out over its walls; one that would go far past them stays unnamed
  const strip = w => placeLabels([{ id: 's', name: 'Bathroom', box: [0, 0, w, 3], area: true }], { px: 50 });
  assert.equal(strip(0.6).length, 1);
  assert.equal(
    placeLabels([{ id: 's', name: 'Bathroomwithoutspaces', box: [0, 0, 0.3, 3], area: true }], { px: 50 }).length,
    0,
  );
  // nothing to write, nothing placed
  assert.deepEqual(placeLabels([{ ...L, name: ' ' }], { px: 50 }), []);
});

test('a name breaks between words, as even as it gets', () => {
  assert.deepEqual(breaks('Hall', 3, roughWidth), [['Hall']]);
  assert.deepEqual(breaks('Bathroom (toilet and shower)', 3, roughWidth), [
    ['Bathroom (toilet and shower)'],
    ['Bathroom (toilet', 'and shower)'],
    ['Bathroom', '(toilet and', 'shower)'],
  ]);
  // measures: a smaller name with its measure instead of a bigger one alone
  const it = { id: 'r', name: 'Room', sub: '10.00 × 10.00 (100 m²)', box: [0, 0, 1, 1], area: true };
  assert.equal(placeLabels([it], { px: 90 })[0].sub, undefined);
  assert.equal(placeLabels([it], { px: 90, room: [14, 9] })[0].size, 14);
  const m = placeLabels([it], { px: 90, room: [14, 9], measures: true })[0];
  assert.deepEqual([m.size, m.sub], [9, it.sub]);
});

test('a door is drawn opening into the room the summary says', () => {
  const { doors } = summaryData(HOUSE, ITEMS);
  let seen = 0;
  for (const d of ITEMS.filter(isDoor)) {
    const { opensInto } = doors.find(x => x.id === d.id),
      { leaf, arc } = doorShape(d, 1);
    assert.equal(!!arc, !!opensInto, d.id);
    if (d.opens === 'none') assert.equal(leaf, undefined);
    if (!arc) continue;
    // where the arc starts: the far end of the open leaf, turned with the door
    const [x, y] = arc
        .match(/^M(\S+) ([^A]+)A/)
        .slice(1)
        .map(Number),
      a = ((d.rot || 0) * Math.PI) / 180,
      px = d.x + x * Math.cos(a) - y * Math.sin(a),
      py = d.y + x * Math.sin(a) + y * Math.cos(a),
      at = ITEMS.filter(r => isRoom(r) || isOutdoor(r)).filter(r => {
        const [x0, y0, x1, y1] = box(r);
        return px >= x0 - 0.2 && px <= x1 + 0.2 && py >= y0 - 0.2 && py <= y1 + 0.2;
      });
    assert.ok(
      at.some(r => r.id === opensInto),
      `${d.id} drawn into ${at.map(r => r.id)}, not ${opensInto}`,
    );
    seen++;
  }
  assert.ok(seen > 6, `${seen} doors that swing`);
});

test('the SVG draws furniture by its parts, leaves lamps and cameras out and says each room once', () => {
  const svg = toSvg(HOUSE, ITEMS);
  for (const r of ITEMS.filter(isObject)) {
    const drawn = svg.includes(pieceSvg(r, 100));
    if (['pendant', 'camera', 'chandelier', 'light', 'strip'].includes(r.kind)) assert.equal(drawn, false, r.id);
    if (['toilet', 'bed', 'sofa', 'corner-sofa', 'car', 'tree'].includes(r.kind)) assert.equal(drawn, true, r.id);
  }
  const names = svg.slice(svg.indexOf('<g id="names"'));
  assert.equal(names.match(/>Pantry</g).length, 1);
  assert.match(names, />2\.45 × 2\.5 \(6\.13 m²\)</);
  // a hostile name or colour stays text
  const bad = toSvg(HOUSE, [
    { id: 'a', type: 'living', name: '<script>', x: 2, y: 2, w: 3, h: 3 },
    { id: 'b', type: 'object', kind: 'bed', name: '"><script>', color: '"><script>', x: 2, y: 2, w: 1, h: 2 },
  ]);
  assert.equal(bad.includes('<script>'), false);
});

test('DXF: the name of a level stands over the corner of the lot, wherever that is', () => {
  const room = (id, level) => ({ id, name: id, type: 'living', onPlan: true, level, x: 3, y: 3, w: 4, h: 4, rot: 0 });
  const d = toDxf({ lot: { x: -1, y: -2, width: 10, depth: 12 } }, [room('low', 0), room('high', 3)]).split('\n');
  const at = d.indexOf('level 0'),
    // the entity's own pairs: its place is the 10 and the 20 before the text
    val = code => d[d.lastIndexOf(code, at) + 1];
  assert.deepEqual([val('10'), val('20')], ['-1', '12.5']);
});
