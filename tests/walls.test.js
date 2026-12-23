// Drawn walls: their geometry (joints, slopes, curves, openings of any shape, the faces the 3D draws), and what the
// commands, the checks and the exports do with them, on a copy of the small house.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../bin/cli.js';
import { buildWalls, cellFaces, crossesItself, gapCells, openingStrips, signedArea, wallPath } from '../src/walls.js';
import { fromOutline, outlineOf, nearestDrawnWall, areas, validate } from '../src/core.js';
import { png } from './make.js';

const near = (a, b, tol = 1e-6, msg = '') =>
  assert.ok(
    [a].flat(4).length === [b].flat(4).length && [a].flat(4).every((x, i) => Math.abs(x - [b].flat(4)[i]) <= tol),
    `${msg} ${JSON.stringify(a)} ≈ ${JSON.stringify(b)}`,
  );
const wall = (id, from, to, more = {}) => ({ id, type: 'wall', from, to, thickness: 0.2, height: 2.5, ...more });
const areaOf = w => w.cells.reduce((s, c) => s + Math.abs(signedArea(c.pts)), 0);
/** The surface of the faces of a wall by their tag, in m². */
function surfaces(w, cells = w.cells, more = {}) {
  const out = {};
  cellFaces(cells, { length: w.path.length, capped: w.capped, ...more }, (tag, pts) => {
    let sum = [0, 0, 0];
    for (let i = 1; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]].map(p => p.map((v, d) => v - pts[0][d]));
      sum = [
        sum[0] + a[1] * b[2] - a[2] * b[1],
        sum[1] + a[2] * b[0] - a[0] * b[2],
        sum[2] + a[0] * b[1] - a[1] * b[0],
      ];
    }
    out[tag] = (out[tag] || 0) + Math.hypot(...sum) / 2;
  });
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Math.round(v * 1e4) / 1e4]));
}

test('two walls that meet share one corner; a third one goes to the middle of the joint', () => {
  const [a, b] = buildWalls([wall('a', [0, 0], [4, 0]), wall('b', [4, 0], [4, 3])]).walls;
  near(a.outline, [
    [0, -0.1],
    [4.1, -0.1],
    [3.9, 0.1],
    [0, 0.1],
  ]);
  near([areaOf(a), areaOf(b)], [0.8, 0.6]);
  assert.deepEqual(
    [a.capped, b.capped],
    [
      [true, false],
      [false, true],
    ],
  );
  const three = buildWalls([wall('a', [0, 0], [4, 0]), wall('b', [4, 0], [8, 0]), wall('c', [4, 0], [4, 3])]).walls,
    whole = three.reduce((s, w) => s + areaOf(w), 0);
  near(whole, 8 * 0.2 + 2.9 * 0.2, 1e-9, 'no overlap and no hole at the joint');
  // a low wall against a high one: the high one is seen above it
  const [, high] = buildWalls([wall('low', [0, 0], [2, 0], { height: 1 }), wall('high', [2, 0], [4, 0])]).walls;
  assert.deepEqual(high.capped, [true, true]);
});

test('a curved wall keeps its thickness and its length; a sloping one its two heights', () => {
  const [w] = buildWalls([wall('w', [0, 0], [4, 0], { arc: 180 })]).walls;
  near(w.path.length, 2 * Math.PI, 1e-9);
  assert.ok(Math.abs(areaOf(w) - 2 * Math.PI * 0.2) < 0.01);
  near(
    wallPath({ from: [0, 0], to: [4, 0], arc: 180 }).pts[w.path.pts.length >> 1],
    [2, -2],
    0.01,
    'clockwise goes up',
  );
  const [s] = buildWalls([wall('s', [0, 0], [4, 0], { heightTo: 1.5 })]).walls;
  near([surfaces(s).left, surfaces(s).right], [8, 8]);
  near(surfaces(s).end, 0.2 * (2.5 + 1.5));
});

test('openings: a door to the floor, a window with its sill, a round one, one in a curve, one off the wall', () => {
  const door = { id: 'd', x: 2, y: 0, rot: 0, w: 1, reach: 0.1, bot: 0, top: 2 },
    win = { ...door, id: 'w', bot: 1, top: 2 };
  const one = o => buildWalls([wall('w', [0, 0], [4, 0])], [o]);
  let b = one(door);
  assert.deepEqual([b.openings.d.cover, b.openings.d.walls], [1, ['w']]);
  // the sides of the door are 0.8 of the cut; the rest is inside the wall, over it, where nobody sees it
  assert.deepEqual(surfaces(b.walls[0]), { left: 8, right: 8, end: 1, top: 0.8, cut: 1.2, under: 0.2 });
  b = one(win);
  assert.deepEqual(surfaces(b.walls[0]), { left: 9, right: 9, end: 1, top: 0.8, cut: 1.6, under: 0.2, sill: 0.2 });
  // what the opening took is where the glass goes
  near(
    gapCells(b.walls[0].cells, 0).reduce((s, c) => s + Math.abs(signedArea(c.pts)), 0),
    0.2,
  );
  const round = Array.from({ length: 48 }, (_, i) => [
    0.5 + Math.cos((i * Math.PI) / 24) / 2,
    0.5 + Math.sin((i * Math.PI) / 24) / 2,
  ]);
  b = one({ ...win, cut: round });
  assert.ok(Math.abs(10 - surfaces(b.walls[0]).left - Math.PI / 4) < 0.01, 'a circle 1 m wide is gone from each side');
  // half on the wall, and none of it
  near(one({ ...door, x: 0 }).openings.d.cover, 0.5);
  assert.equal(one({ ...door, y: 1 }).openings.d.cover, 0);
  assert.equal(one({ ...door, rot: 90 }).openings.d.cover, 0, 'a door across the wall takes nothing of it');
  const curved = buildWalls([wall('w', [0, 0], [4, 0], { arc: 90 })], [{ ...door, y: -0.83, reach: 0.3 }]);
  assert.ok(curved.openings.d.cover > 0.99);
  // the strips of a triangle standing on its base
  assert.deepEqual(
    openingStrips([
      [0, 0],
      [1, 0],
      [0.5, 1],
    ]),
    [
      { t0: 0, t1: 0.5, gaps: [[0, 0, 0, 1]] },
      { t0: 0.5, t1: 1, gaps: [[0, 0, 1, 0]] },
    ],
  );
});

test('a picture on a side starts at its corner on the from end, and the paint goes round to the centre line', () => {
  const { walls } = buildWalls([wall('a', [1, 1], [4, 1]), wall('b', [4, 1], [4, 4])]),
    seen = { left: [], right: [] };
  cellFaces(walls[0].halves(), { length: 3, capped: walls[0].capped }, (tag, pts, uv, side) => {
    if (tag in seen) {
      assert.equal(side, tag);
      seen[tag].push(...uv.map(p => p[0]));
    }
  });
  near([Math.min(...seen.right), Math.max(...seen.right)], [0, 2.9]);
  // seen from in front, the left side runs back to its start
  near([Math.min(...seen.left), Math.max(...seen.left)], [-3.1, 0]);
  const low = surfaces(walls[0], walls[0].cells, { most: 1 });
  near([low.right, low.top], [2.9, 0.6], 1e-6, 'the view with low walls');
});

test('skirting boards: along their side, left out at the doors', () => {
  const { walls } = buildWalls(
    [wall('a', [0, 0], [4, 0], { skirtingRight: { height: 0.1, thickness: 0.02, material: 'white' } })],
    [{ id: 'd', x: 2, y: 0, rot: 0, w: 1, reach: 0.1, bot: 0, top: 2 }],
  );
  const [s] = walls[0].skirting;
  assert.deepEqual([walls[0].skirting.length, s.side, s.material], [1, 'right', 'white']);
  near(
    s.cells.filter(c => c.spans.length).reduce((t, c) => t + Math.abs(signedArea(c.pts)), 0),
    3 * 0.02,
  );
});

test('outlines: a room of any shape, its centre, its size and its area', () => {
  const L = [
      [1, 1],
      [5, 1],
      [5, 3],
      [3, 3],
      [3, 5],
      [1, 5],
    ],
    r = { id: 'l', type: 'living', walls: 'drawn', ...fromOutline(L) };
  assert.deepEqual([r.x, r.y, r.w, r.h], [3, 3, 4, 4]);
  near(outlineOf(r), L);
  assert.ok(!crossesItself(L));
  assert.ok(
    crossesItself([
      [0, 0],
      [1, 1],
      [1, 0],
      [0, 1],
    ]),
  );
  const house = { defaults: { wallThickness: 0.2 }, lot: { width: 10, depth: 10 } };
  const a = areas([r], house);
  assert.ok(JSON.stringify(a).includes('12'), JSON.stringify(a));
});

let tmp, dir;
const oldEnv = {};
before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-walls-'));
  dir = path.join(tmp, 'house');
  fs.cpSync(fileURLToPath(new URL('./fixtures/small-house', import.meta.url)), dir, { recursive: true });
  for (const k of Object.keys(process.env).filter(k => k.startsWith('FLOORPLAN3D_'))) {
    oldEnv[k] = process.env[k];
    delete process.env[k];
  }
  process.env.FLOORPLAN3D_CONFIG = path.join(tmp, 'config.json');
});
after(() => {
  delete process.env.FLOORPLAN3D_CONFIG;
  Object.assign(process.env, oldEnv);
  fs.rmSync(tmp, { recursive: true, force: true });
});
const run = async (...a) => {
  const lines = [];
  await main([...a, '--folder', dir], t => lines.push(t));
  return lines.join('\n');
};
const show = async id => JSON.parse(await run('show', id));
const problems = async () => JSON.parse(await run('validate', '--json'));

test('the commands: a room of five sides far from the house, its walls, a door and a window on them', async () => {
  const before = await problems();
  await run('add', 'living', 'studio', 'outline=20,0 25,0 25,3 23,5 20,5', 'name=Studio');
  assert.equal((await show('studio')).points.length, 5);
  assert.match(await run('walls-around', 'studio', '--thickness', '0.2'), /5 walls around studio: studio-w1/);
  assert.match(await run('walls-around', 'studio'), /has its walls/, 'none twice');
  const w = await show('studio-w1');
  assert.deepEqual([w.from, w.to, w.thickness], [[19.9, -0.1], [25.1, -0.1], 0.2]);
  // the door takes the turn of the wall it is on, here the slanted one
  await run('add', 'door', 'd-studio', 'x=24.07', 'y=4.07', 'w=0.8');
  const d = await show('d-studio');
  assert.equal(((d.rot % 180) + 180) % 180, 135);
  await run('add', 'window', 'win-studio', 'x=22', 'y=-0.1', 'w=1.5', 'sill=1', 'top=2');
  assert.equal((await show('win-studio')).rot, 0);
  assert.deepEqual(
    (await problems()).filter(p => !before.some(q => q.msg === p.msg)).filter(p => p.level === 'error'),
    [],
  );
  assert.match(await run('items', '--type', 'wall'), /studio-w1\s+wall\s+19\.9,-0\.1 to 25\.1,-0\.1 \(5\.2 m\)/);
  // turned round, sent to another place
  await run('move', 'studio-w1', '0', '-1');
  assert.deepEqual((await show('studio-w1')).from, [19.9, -1.1]);
  assert.match(JSON.stringify(await problems()), /win-studio/, 'the window lost its wall');
  await run('move', 'studio-w1', '0', '1');
  assert.deepEqual((await show('studio-w1')).from, [19.9, -0.1]);
  await assert.rejects(run('add', 'wall', 'x', 'x0=1', 'y0=1', 'x1=2', 'y1=2'), /from one point to another/);
  await assert.rejects(run('add', 'wall', 'x', 'from=1,1', 'to=1,1'), /./);
  await assert.rejects(run('add', 'window', 'x', 'w=1'), /a window needs room=/);
  await assert.rejects(run('set', 'studio-w1', 'left=nothing'), /no material "nothing"/);
  await assert.rejects(
    run('set', 'studio-w1', 'skirtingLeft={"height":0.1,"material":"nothing"}'),
    /no material "nothing"/,
  );
  const items = JSON.parse(fs.readFileSync(path.join(dir, 'scenarios', 'current.json'), 'utf8')).items;
  assert.equal(nearestDrawnWall(items, { x: 22, y: 0.3 }).rot, 0);
});

test('set type=: a room made a terrace leaves behind what a terrace has not, and says it', async () => {
  await run('add', 'living', 'deck', 'outline=30,0 34,0 34,3 30,5', 'name=Deck', 'ceilingHeight=2.4');
  await run('set', 'deck', 'walls=drawn');
  assert.match(
    await run('set', 'deck', 'type=outdoor'),
    /deck changed; left behind, not of this type: .*ceilingHeight/,
  );
  const d = await show('deck');
  assert.deepEqual([d.type, d.walls, d.ceilingHeight, d.points.length], ['outdoor', undefined, undefined, 4]);
  await assert.rejects(run('set', 'deck', 'type=living', 'height=3'), /has no field "height"/);
  await run('remove', 'deck');
});
test('a finish with a picture: kept once in textures/, its size from its proportions, back to a colour', async () => {
  const pic = path.join(tmp, 'Rött tegel.png');
  fs.writeFileSync(pic, png([150, 70, 40], 40, 20));
  await run('material', 'brick', '--image', pic, '--size', '0.5', '--angle', '45', '--offset', '0.1,0.2');
  const mat = () => JSON.parse(fs.readFileSync(path.join(dir, 'house.json'), 'utf8')).materials.brick;
  const m = mat();
  assert.match(m.image, /^textures\/rott-tegel-[0-9a-f]{8}\.\w+$/);
  assert.deepEqual([m.size, m.angle, m.offset, m.color], [[0.5, 0.25], 45, [0.1, 0.2], '#cccccc']);
  assert.ok(fs.existsSync(path.join(dir, m.image)));
  await run('set', 'studio-w1', 'left=brick', 'skirtingRight={"height":0.1,"material":"brick"}');
  assert.match(await run('house'), /brick #cccccc textures\/rott/);
  const site = path.join(tmp, 'site');
  await run('export', '--static', site);
  assert.ok(fs.existsSync(path.join(site, m.image)), 'the static copy takes the picture along');
  await assert.rejects(run('material', 'white', '--size', '0.5'), /white has none|are of a picture/);
  await assert.rejects(run('material', 'brick', '--size', 'big'), /--size is width x height/);
  fs.writeFileSync(path.join(tmp, 'no.png'), 'no picture');
  await assert.rejects(run('material', 'brick', '--image', path.join(tmp, 'no.png')), /not an image that can be read/);
  // a picture that is gone is said, and the colour is drawn
  fs.renameSync(path.join(dir, m.image), path.join(tmp, 'gone'));
  assert.match(JSON.stringify(await problems()), /material brick: textures\/rott.* is not in the house folder/);
  fs.renameSync(path.join(tmp, 'gone'), path.join(dir, m.image));
  await run('material', 'brick', '--image', 'none', '--color', '#aa5533');
  assert.deepEqual(mat(), { color: '#aa5533' });
});

test('fit: furniture into a slanted wall, a door on it with something behind', async () => {
  const fits = async () => (await problems()).filter(p => [p.id, p.other].includes('s-table'));
  await run('add', 'object', 's-table', 'kind=table', 'x=22', 'y=2', 'w=1', 'h=0.8');
  assert.deepEqual(await fits(), []);
  // the slanted wall goes from 25,3 to 23,5, the door in the middle of it: a corner beside the door
  await run('move', 's-table', '2.2', '1.1');
  const now = await fits();
  assert.ok(
    now.some(p => p.id === 's-table' && /into a wall/.test(p.msg)),
    JSON.stringify(now),
  );
  // in front of the door: it stands in the way of its leaf and in no wall
  await run('move', 's-table', '-0.5', '0.6');
  assert.deepEqual(
    (await fits()).map(p => [p.id, p.code]),
    [['d-studio', 'door-hits-object']],
  );
  await run('remove', 's-table');
});

test('the exports draw the walls, their openings and the outlines', async () => {
  const svg = path.join(tmp, 'plan.svg'),
    dxf = path.join(tmp, 'plan.dxf');
  await run('export', '--svg', svg, '--dxf', dxf);
  assert.match(fs.readFileSync(svg, 'utf8'), /<path d="M[^"]+" fill="#30363d"/);
  assert.match(fs.readFileSync(svg, 'utf8'), /<path d="M[^"]+" fill="#9cc7de"/);
  // the door of the slanted wall, as a line of 0.8 m at 45°
  const lines = fs
      .readFileSync(dxf, 'utf8')
      .split(/\r?\n/)
      .map(l => l.trim()),
    found = [];
  lines.forEach((l, i) => {
    if (l !== 'DOORS' || lines[i - 1] !== '8') return;
    const at = code => Number(lines[lines.indexOf(code, i) + 1]);
    found.push([at('10'), at('20'), at('11'), at('21')]);
  });
  assert.ok(
    found.some(
      ([x1, y1, x2, y2]) => Math.abs(Math.abs(x2 - x1) - 0.566) < 0.01 && Math.abs(Math.abs(y2 - y1) - 0.566) < 0.01,
    ),
    JSON.stringify(found),
  );
});

test('validate: an outline that crosses itself, an opening on no wall, a wall off the numbers', () => {
  const house = JSON.parse(fs.readFileSync(path.join(dir, 'house.json'), 'utf8')),
    said = items =>
      validate(house, items)
        .map(p => `${p.level} ${p.id} ${p.msg}`)
        .join('\n');
  assert.match(
    said([
      {
        id: 'bow',
        type: 'living',
        walls: 'drawn',
        ...fromOutline([
          [0, 0],
          [4, 4],
          [4, 0],
          [0, 4],
        ]),
      },
    ]),
    /bow .*cross/,
  );
  assert.match(said([wall('w', [0, 0], [4, 0]), { id: 'd', type: 'door', x: 2, y: 2, rot: 30, w: 0.8 }]), /d .*wall/);
});
