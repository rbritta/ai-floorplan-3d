// The CLI on temporary copies of the example house, with a temporary config: never touches real data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { main, parse, GLOBAL } from '../bin/cli.js';
import { readConfig, openFromConfig, defaultConfig } from '../src/house.js';
import { configFor } from '../src/commands/render.js';
import { imageSize, fromPoints } from '../src/commands/settings.js';
import { insideFolder, withLock, open as openFolder } from '../src/house.js';
import { r3 } from '../src/core.js';
import { PLAYWRIGHT } from '../src/render.js';

const CLI = fileURLToPath(new URL('../bin/cli.js', import.meta.url));
// the tests work on the small house in tests/fixtures; the example in examples/ is the one the README and the demo show
const EXAMPLE = fileURLToPath(new URL('./fixtures/small-house', import.meta.url));
const SHOWCASE = fileURLToPath(new URL('../examples/example-house', import.meta.url));
let tmp, dir;
// the smallest JPEG: the static copy takes a photo only when it can take its metadata off
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2gAIAQEAAD8AAQID/9k=', 'base64');
const oldEnv = {};
const copyOf = name => {
  const d = path.join(tmp, name);
  fs.cpSync(EXAMPLE, d, { recursive: true });
  return d;
};
const run = async (...a) => {
  const lines = [];
  await main([...a, '--folder', dir], t => lines.push(t));
  return lines.join('\n');
};
const json = async (...a) => JSON.parse(await run(...a, '--json'));
const show = async id => JSON.parse(await run('show', id));
/** The CLI as a program: exit code and output. */
const spawn = (args, env = {}) =>
  new Promise(ok =>
    execFile(process.execPath, [CLI, ...args], { env: { ...process.env, ...env } }, (e, stdout, stderr) =>
      ok({ code: e ? e.code : 0, stdout, stderr }),
    ),
  );

before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-test-'));
  dir = copyOf('house');
  // nothing from the machine running the tests: every command that reads the config reads this one, and no other
  // FLOORPLAN3D_ variable picks a house for them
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

test('the config is beside the code in a clone, and in the user folder when it came from npm', () => {
  const at = (...p) => path.join(tmp, ...p),
    mine = at('me', '.ai-floorplan-3d', 'config.local.json');
  assert.equal(defaultConfig(at('ai-floorplan-3d'), at('me')), at('ai-floorplan-3d', 'config.local.json'));
  assert.equal(defaultConfig(at('app', 'node_modules', 'ai-floorplan-3d'), at('me')), mine);
  assert.equal(defaultConfig(at('_npx', 'a1', 'node_modules', 'ai-floorplan-3d'), at('me')), mine);
  // a folder that only has the words in its name is a clone like any other
  assert.equal(defaultConfig(at('my_node_modules', 'x'), at('me')), at('my_node_modules', 'x', 'config.local.json'));
});

test('options: --k=v, booleans never take the next word, did-you-mean', async () => {
  assert.deepEqual(parse(['items', '--type=door'], { ...GLOBAL, type: 'text' }).opts.type, 'door');
  const p = parse(['show', '--json', 'table'], GLOBAL);
  assert.equal(p.opts.json, true);
  assert.deepEqual(p.args, ['show', 'table']);
  assert.throws(() => parse(['summary', '--scenaro', 'x'], GLOBAL), /did you mean --scenario/);
  assert.throws(() => parse(['align', '--tol', 'abc'], { ...GLOBAL, tol: 'number' }), /number/);
  assert.equal((await json('items', '--type=door')).length, 5);
});

test('arguments: too few and too many say the usage', async () => {
  await assert.rejects(run('show'), /missing arguments.*show <id>/);
  await assert.rejects(run('show', 'a', 'b'), /too many arguments/);
  await assert.rejects(run('shwo', 'table'), /did you mean show/);
});

test('summary, items, area', async () => {
  assert.match(await run('summary'), /Example house · scenario As it is v1/);
  const d = await json('summary');
  assert.equal(d.scenario.version, 1);
  assert.ok(d.rooms.find(r => r.id === 'living').usable > 23);
  assert.equal((await json('items', '--type', 'door')).length, 5);
  const a = await json('area');
  assert.equal(a.rooms, 86.15);
  assert.equal(a.roomsAndGarage, 94.55);
  assert.ok(a.usable < a.rooms && a.built > a.rooms);
});

test('summary --plan leaves the objects out and counts them by room; --room gives one room and what is in it', async () => {
  const all = await run('summary'),
    plan = await run('summary', '--plan');
  // every line of the plan is in the whole summary, but the objects: one line counts them where they stand
  assert.match(all, /\n {2}table "Table" object:/);
  assert.doesNotMatch(plan, /"Table"/);
  assert.match(plan, /\nobjects: 1, not listed here \(kitchen 1\): summary --room <id> lists a room's/);
  const rest = plan.split('\n').filter(l => !l.startsWith('objects: '));
  for (const l of rest) assert.ok(all.split('\n').includes(l), l);
  assert.equal(rest.length, all.split('\n').length - 2);
  const pj = await json('summary', '--plan');
  assert.equal(pj.objects, undefined);
  assert.deepEqual(pj.objectCount, { total: 1, byRoom: { kitchen: 1 } });
  assert.equal(pj.rooms.length, 6);
  // the whole summary says the room each object stands in
  assert.equal((await json('summary')).objects.find(o => o.id === 'table').room, 'kitchen');

  // one room: itself, its objects, the doors that lead to it and its windows; the areas of the house stay out
  const k = await run('summary', '--room', 'kitchen');
  assert.match(k, /^Example house · scenario As it is v1/);
  assert.doesNotMatch(k, /\nareas: /);
  assert.match(k, /\nrooms:\n {2}kitchen "Kitchen"[^\n]*\nobjects:\n {2}table "Table"/);
  assert.doesNotMatch(k, /living "Living room"|doors:|windows:/);
  const l = await json('summary', '--room', 'living');
  assert.equal(l.only, 'living');
  assert.deepEqual(
    [l.rooms, l.objects, l.doors, l.windows, l.outdoor].map(x => x.map(i => i.id)),
    [['living'], [], ['d-bedroom', 'd-entry'], ['w-living'], []],
  );
  // an outdoor area is asked for the same way
  assert.deepEqual(
    (await json('summary', '--room', 'yard')).outdoor.map(r => r.id),
    ['yard'],
  );
  await assert.rejects(
    run('summary', '--room', 'kitchn'),
    /no room or outdoor area "kitchn" \(did you mean kitchen\?\)/,
  );
  await assert.rejects(run('summary', '--room', 'table'), /no room or outdoor area "table"/);
  await assert.rejects(run('summary', '--plan', '--room', 'kitchen'), /--plan or --room, not both/);
});

test('summary --room: the door onto a yard, the windows and walls of a room with drawn walls; --plan counts them', async () => {
  const d = copyOf('room-parts');
  // a door from the bedroom to the yard behind it, a bench in the yard, and the kitchen with its walls drawn
  await runIn(d, 'add', 'door', 'd-yard', 'x=3', 'y=12');
  await runIn(d, 'add', 'object', 'bench', 'kind=bench', 'x=3', 'y=14', 'w=1.5', 'h=0.5');
  await runIn(d, 'walls-around', 'kitchen');
  await runIn(d, 'add', 'window', 'w-free', 'x=9.875', 'y=5');
  const part = async id => {
    const r = await jsonIn(d, 'summary', '--room', id);
    return Object.fromEntries(['objects', 'walls', 'doors', 'windows'].map(k => [k, r[k].map(i => i.id).sort()]));
  };
  // the yard has no wall of its own: its door is the one that leads out onto it, and what stands there is its own
  assert.deepEqual(await part('yard'), { objects: ['bench'], walls: [], doors: ['d-back', 'd-yard'], windows: [] });
  const all = await jsonIn(d, 'summary');
  assert.deepEqual(
    all.doors.filter(x => x.onto).map(x => [x.id, x.between.join('/'), x.onto]),
    [
      ['d-back', 'hall/outside', 'yard'],
      ['d-yard', 'bedroom/outside', 'yard'],
    ],
  );
  assert.match((await runIn(d, 'summary', '--room', 'yard')).out, /d-yard .* between bedroom and outside \(yard\)/);
  // a window put on a drawn wall by its place belongs to the room that wall closes, and the walls are the room's
  const k = await part('kitchen');
  assert.deepEqual(k.windows, ['w-free']);
  assert.deepEqual(k.walls, ['kitchen-w1', 'kitchen-w2', 'kitchen-w3', 'kitchen-w4']);
  assert.deepEqual(all.windows.find(j => j.id === 'w-free').rooms, ['kitchen']);
  assert.match((await runIn(d, 'summary', '--room', 'kitchen')).out, /w-free .* turned 90° of kitchen /);
  // a wall between two rooms is listed with each; one that only the kitchen has is not the bedroom's
  assert.deepEqual(all.walls.find(w => w.id === 'kitchen-w4').rooms.sort(), ['kitchen', 'living']);
  assert.deepEqual((await part('bedroom')).walls, []);
  // the plan counts the walls as it counts the furniture
  const plan = await jsonIn(d, 'summary', '--plan');
  assert.deepEqual([plan.walls, plan.wallCount, plan.objectCount.byRoom.yard], [undefined, 4, 1]);
  assert.match(
    (await runIn(d, 'summary', '--plan')).out,
    /\ndrawn walls: 4, not listed here: summary --room <id> lists a room's, summary lists them all\n/,
  );

  // a door on a drawn wall 80 cm thick still opens into the room, on each of its four sides
  const h = path.join(tmp, 'thick-walls');
  await main(['new-house', 'thick-walls', h, '--width', '20', '--depth', '20', '--keep-default'], () => {});
  await runIn(h, 'add', 'living', 'a', 'x0=4', 'x1=10', 'y0=4', 'y1=10');
  await runIn(h, 'walls-around', 'a', '--thickness', '0.8');
  for (const [id, x, y] of [
    ['n', 7, 3.6],
    ['s', 7, 10.4],
    ['w', 3.6, 7],
    ['e', 10.4, 7],
  ])
    assert.match((await runIn(h, 'add', 'door', id, `x=${x}`, `y=${y}`)).out, /opens into a /, id);

  // where turning the door would not make it open into its room, it is left as it was: a shaft 30 cm deep between
  // the yard and a room, whose door would open past it, into the room behind
  const s = path.join(tmp, 'shallow');
  await main(['new-house', 'shallow', s, '--width', '12', '--depth', '12', '--keep-default'], () => {});
  await runIn(s, 'add', 'outdoor', 'yard', 'x0=0', 'x1=10', 'y0=0', 'y1=4');
  await runIn(s, 'add', 'service', 'shaft', 'x0=4', 'x1=6', 'y0=4', 'y1=4.3');
  await runIn(s, 'add', 'living', 'b', 'x0=4', 'x1=6', 'y0=4.3', 'y1=8');
  assert.match((await runIn(s, 'add', 'door', 'd', 'x=5', 'y=4')).out, /between outside and shaft, opens into yard /);
  assert.equal((await jsonIn(s, 'show', 'd')).side, undefined);
});

test('the room of an object is the one its middle is over: a room before an area, an outline by its shape', async () => {
  const d = copyOf('stands-in');
  // the yard becomes an L (its left half goes only to y = 15.975), and a deck lies half under the living room
  await runIn(d, 'set', 'yard', 'points=-4.8,-3.825;4.8,-3.825;4.8,3.825;0,3.825;0,0;-4.8,0');
  await runIn(d, 'add', 'outdoor', 'deck', 'x0=0.2', 'x1=5', 'y0=1', 'y1=5');
  for (const [id, x, y] of [
    ['in-notch', 3, 18], // inside the box of the yard, outside its outline
    ['in-yard', 7, 18],
    ['on-both', 2.6, 4], // over the living room and over the deck under it
    ['on-deck', 2.6, 2],
  ])
    await runIn(d, 'add', 'object', id, `x=${x}`, `y=${y}`, 'w=0.4', 'h=0.4');
  await runIn(d, 'set', 'laundry', 'onPlan=false');
  const all = await jsonIn(d, 'summary');
  assert.deepEqual(Object.fromEntries(all.objects.map(o => [o.id, o.room ?? null])), {
    table: 'kitchen',
    'in-notch': null,
    'in-yard': 'yard',
    'on-both': 'living',
    'on-deck': 'deck',
  });
  // what is off the plan is the house's, not a room's: one room's summary leaves it out
  assert.deepEqual(
    all.offPlan.map(r => r.id),
    ['laundry'],
  );
  assert.match((await runIn(d, 'summary')).out, /\noff the plan:\n {2}laundry /);
  assert.deepEqual((await jsonIn(d, 'summary', '--room', 'yard')).offPlan, []);
  assert.doesNotMatch((await runIn(d, 'summary', '--room', 'yard')).out, /off the plan/);
  // on the exported plan an area with an outline, or one a room cuts, has its box marked "max." and its real floor
  const svg = path.join(tmp, 'stands-in.svg');
  await runIn(d, 'export', '--svg', svg);
  const s = fs.readFileSync(svg, 'utf8');
  for (const label of ['>max. 9.6 × 7.65 (55.08 m²)<', '>max. 4.8 × 4.0 (9.6 m²)<'])
    assert.ok(s.includes(label), label);
});

test('set saves a new version, keeps the previous one, and restore brings it back', async () => {
  const r = await json('set', 'bedroom', 'w=5', 'notes=test', '--note', 'measured on site');
  assert.equal(r.version, 2);
  assert.equal((await show('bedroom')).w, 5);
  const h = await json('history');
  assert.equal(h.versions.length, 1);
  assert.deepEqual([h.versions[0].version, h.now.version, h.now.note], [1, 2, 'measured on site']);
  await run('restore', 'v1');
  assert.equal((await show('bedroom')).w, 4.8);
  await assert.rejects(run('restore', 'v99'), /no version 99/);
  await assert.rejects(run('set', 'bedroom', 'w=6', '--if-version', '1'), /changed \(version 3, you had 1\)/);
  await assert.rejects(run('set', 'bedroom', 'widht=3'), /no field "widht"/);
  await assert.rejects(run('set', 'bedroom', 'width=3'), /did you mean "w"/);
  await assert.rejects(run('set', 'w-living', 'room=garage'), /needs a room with walls/);
  await assert.rejects(run('set', 'd-entry', 'h=0.2'), /a door has no h/);
  await assert.rejects(run('set', 'bedroom', 'type=banana'), /type/);
  await assert.rejects(run('set', 'd-entry', 'opens=sideways'), /opens/);
});

test('edge carries the door, move slides a window, add, remove, open and close', async () => {
  await run('edge', 'living', 'y+', '8.5');
  assert.equal((await show('d-bedroom')).y, 8.5);
  await run('edge', 'living', 'y+', '8');
  await run('move', 'w-living', '0.5', '0');
  assert.equal((await show('w-living')).center, 1.7);
  await run('add', 'window', 'w-bedroom', 'room=bedroom', 'wall=x-');
  assert.equal((await show('w-bedroom')).wall, 'x-');
  await assert.rejects(run('add', 'window', 'w-nowhere'), /room/);
  await run('remove', 'bedroom');
  await assert.rejects(show('w-bedroom'), /does not exist/);
  await run('restore', (await json('history')).versions[0].file);
  await run('open', 'bedroom', 'hall');
  assert.deepEqual((await show('bedroom')).openTo, ['hall']);
  await run('close', 'bedroom', 'hall');
  assert.equal((await show('bedroom')).openTo, undefined);
  await assert.rejects(run('open', 'living', 'garage'), /only rooms/);
  // add: the id is the second word, an existing id is an error, a door takes rot from its wall
  await assert.rejects(run('add', 'door', 'd-x', 'x=5', 'y=5', 'id=kitchen'), /not id=/);
  await assert.rejects(run('add', 'living', 'kitchen', 'x=1', 'y=1', 'w=1', 'h=1'), /kitchen already exists/);
  await run('add', 'door', 'd-side', 'x=9.8', 'y=5');
  assert.equal((await show('d-side')).rot, 90);
  assert.equal((await show('kitchen')).name, 'Kitchen');
});

test('align shows, then --apply leaves nothing to warn about', async () => {
  const d = dir;
  dir = copyOf('align');
  try {
    assert.match(await run('align'), /bathroom/);
    await run('align', '--apply');
    assert.deepEqual(await json('validate'), []);
  } finally {
    dir = d;
  }
});

test('a copied scenario is independent; rename, remove and bring it back', async () => {
  await run('copy', 'renovation', 'Renovation');
  await run('remove', 'table', '--scenario', 'renovation');
  assert.ok((await show('table')).id);
  await assert.rejects(run('show', 'table', '--scenario', 'renovation'), /does not exist/);
  assert.deepEqual((await json('scenarios')).map(c => c.id).sort(), ['current', 'renovation']);
  await assert.rejects(run('copy'), /missing arguments/);
  await assert.rejects(run('copy', 'renovation'), /already exists/);
  await run('scenario-rename', 'renovation', 'New kitchen');
  assert.equal((await json('scenarios')).find(c => c.id === 'renovation').name, 'New kitchen');
  await assert.rejects(run('scenario-remove', 'current'), /default scenario/);
  const gone = await json('scenario-remove', 'renovation');
  assert.deepEqual(
    (await json('scenarios')).map(c => c.id),
    ['current'],
  );
  await run('restore', `v${gone.version}`, '--scenario', 'renovation');
  assert.equal((await json('scenarios')).find(c => c.id === 'renovation').name, 'New kitchen');
});

test('house settings, materials and fences, with their own history', async () => {
  await run('house-set', 'defaults.ceilingHeight=2.7', 'name=Beach house');
  assert.equal((await json('house')).house.defaults.ceilingHeight, 2.7);
  await assert.rejects(run('house-set', 'lot.width=-3'), /positive|number/);
  await assert.rejects(run('house-set', 'lot={"width":-5,"depth":"x"}'), /lot.width/);
  await assert.rejects(run('house-set', 'lot.widht=12'), /did you mean "width"/);
  await assert.rejects(run('house-set', 'defaults.wallThickness=2'), /wallThickness goes from 0.05 to 0.6/);
  await assert.rejects(run('house-set', 'baseImage={"file":"../x.jpg","x":0,"y":0,"width":1,"height":1}'), /inside/);
  await run('house-set', 'labels+={"text":"Main St","x":5,"y":-2,"style":"street"}');
  await run('house-set', 'labels.0.text=Back St');
  assert.equal((await json('house')).house.labels.at(-1).text, 'Main St');
  assert.equal((await json('house')).house.labels[0].text, 'Back St');
  await run('house-set', 'surroundings.0.color=#777777', '--in-scenario');
  assert.equal((await json('house')).effective.surroundings[0].color, '#777777');
  assert.notEqual((await json('house')).house.surroundings[0].color, '#777777');
  await run('material', 'oak', '--color', '#a0703c', '--name', 'Oak');
  await run('set', 'bedroom', 'floor=oak');
  await assert.rejects(run('material-remove', 'oak'), /in use|uses/);
  await run('fence-add', 'side', '--from', '4,14', '--to', '4,20', '--type', 'wall');
  assert.ok((await json('house')).house.fences.some(f => f.name === 'side'));
  // the same command again (a retry) adds nothing; another fence on a line that has one is refused
  const fences = (await json('house')).house.fences.length;
  assert.match(await run('fence-add', 'side', '--from', '4,14', '--to', '4,20', '--type', 'wall'), /is already there/);
  await assert.rejects(run('fence-add', 'twice', '--from', '4,20', '--to', '4,14', '--height', '2'), e => {
    assert.match(e.message, /already a fence from 4,14 to 4,20 \(side\)/);
    assert.equal(e.status, 409);
    return true;
  });
  await assert.rejects(run('fence-add', 'left', '--from', '0,0', '--to', '0,20'), /already a fence .*Left wall/);
  assert.equal((await json('house')).house.fences.length, fences);
  await assert.rejects(run('material-remove', 'toString'), /no material toString/);
  await run('fence-remove', 'side');
  const h = (await json('history', 'house')).versions;
  assert.ok(h.length >= 3);
  await run('restore', 'house', h[h.length - 1].file);
  assert.notEqual((await json('house')).house.name, 'Beach house');
});

test('photos: describe, link and move without real images', async () => {
  const cat = { format: 1, photos: { 'f-01': { file: 'f-01.jpg', source: 'test', description: '', tags: [] } } };
  fs.writeFileSync(path.join(dir, 'photos', 'photos.json'), JSON.stringify(cat));
  await run('describe', 'f-01', 'living room with a sofa', '--tags', 'living,sofa');
  await assert.rejects(run('describe', 'f-01', ''), /text|clear/);
  await run('link', 'living', 'f-01');
  const l = await json('photos', '--room', 'living');
  assert.equal(l[0].description, 'living room with a sofa');
  assert.deepEqual(l[0].tags, ['living', 'sofa']);
  await run('move-photo', 'f-01', 'living', 'kitchen');
  assert.deepEqual(
    (await json('photos', '--room', 'kitchen')).map(f => f.id),
    ['f-01'],
  );
  await assert.rejects(run('move-photo', 'nope', 'kitchen', 'living'), /nope/);
  assert.equal((await json('history', 'photos')).versions.length, 1, 'describe changed the catalog once');
  // a photo tagged "discard" stays in the catalog, out of the to-do lists
  await run('describe', 'f-01', '--tags', 'discard');
  await run('unlink', 'kitchen', 'f-01');
  assert.deepEqual(await json('photos', '--unassigned'), []);
  assert.equal((await json('photos')).length, 1);
});

test('export: SVG, DXF (not mirrored, with units, accents escaped) and a static copy', async () => {
  const svg = path.join(tmp, 'p.svg'),
    dxf = path.join(tmp, 'p.dxf'),
    site = path.join(tmp, 'site');
  await run('set', 'living', 'name=Living room \u00e7'); // a c with a cedilla
  await run('export', '--svg', svg, '--dxf', dxf, '--static', site);
  await run('set', 'living', 'name=Living room');
  assert.match(fs.readFileSync(svg, 'utf8'), /^<svg[^>]+viewBox/);
  const d = fs.readFileSync(dxf, 'utf8').split('\n');
  assert.equal(d.at(-2), 'EOF');
  for (const layer of ['LOT', 'WALLS', 'ROOMS', 'DOORS', 'WINDOWS', 'NAMES']) assert.ok(d.includes(layer), layer);
  // the entry door is on y=3 from the street; DXF's y points up, so it is 3 m below the top of a 20 m lot
  const i = d.findIndex((v, k) => v === 'DOORS' && d[k + 2] === '2' && d[k + 6] === '3');
  assert.ok(i > 0, 'entry door line');
  assert.equal(d[i + 4], '17');
  for (const f of [
    'index.html',
    'plan.html',
    '3d.html',
    'core.js',
    'furniture.js',
    'drawing.js',
    'static.json',
    'house.json',
    'vendor/three.min.js',
  ])
    assert.ok(fs.existsSync(path.join(site, f)), f);
  // every module a copied page imports is in the copy too, and so on down (the core is several files)
  const reached = new Set(),
    queue = ['plan.js', '3d.js'];
  while (queue.length) {
    const f = queue.pop();
    if (reached.has(f)) continue;
    reached.add(f);
    assert.ok(fs.existsSync(path.join(site, f)), `${f} is imported and not in the copy`);
    for (const [, dep] of fs.readFileSync(path.join(site, f), 'utf8').matchAll(/from '\.\/([\w.-]+\.js)'/g))
      queue.push(dep);
  }
  assert.ok(reached.has('validate.js') && reached.has('wall-grid.js'), 'the core is reached through core.js');
  // the copied pages say they are a copy, so they do not ask for a server first
  for (const f of ['plan.html', '3d.html'])
    assert.ok(fs.readFileSync(path.join(site, f), 'utf8').includes('<meta name="floorplan3d" content="static" />'), f);
  // and what the server says in a header: only files of their own site are loaded and run
  for (const f of ['plan.html', '3d.html'])
    assert.match(
      fs.readFileSync(path.join(site, f), 'utf8'),
      /<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self';[^"]*" \/>/,
      f,
    );
  assert.deepEqual(d.slice(0, 12), [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$ACADVER',
    '1',
    'AC1009',
    '9',
    '$INSUNITS',
    '70',
    '6',
  ]);
  assert.ok(d.some(v => v.startsWith('Living room \\U+00E7')));
  assert.ok(
    d.every(v => /^[\x20-\x7e]*$/.test(v)),
    'ASCII only',
  );
  // opened from disk, the page says it needs a web server
  assert.match(fs.readFileSync(path.join(site, 'plan.html'), 'utf8'), /id="st"[^>]*>This copy needs a web server/);
});

test('export --static: a file of the house never lands on a file of the copy, and names the person chose stay', async () => {
  const d = copyOf('static-own'),
    site = path.join(tmp, 'site-own');
  // a catalog edited by hand: a "model" that is a script of the house, named as a page of the copy
  fs.mkdirSync(path.join(d, 'models'), { recursive: true });
  fs.writeFileSync(path.join(d, 'plan.js'), '/* from the house */');
  fs.writeFileSync(path.join(d, 'models', 'ok.glb'), 'glTF-bytes');
  fs.writeFileSync(
    path.join(d, 'models', 'models.json'),
    JSON.stringify({
      format: 1,
      models: { bad: { file: 'plan.js' }, ok: { file: 'models/ok.glb', source: 'made here' } },
    }),
  );
  const sf = path.join(d, 'scenarios', 'current.json'),
    c = JSON.parse(fs.readFileSync(sf, 'utf8'));
  c.items.find(i => i.id === 'table').model = 'bad';
  c.items.push({ id: 'chair', name: 'Chair', type: 'object', x: 7, y: 5, w: 0.5, h: 0.5, model: 'ok' });
  fs.writeFileSync(sf, JSON.stringify(c));
  // layers and materials called like the fields the copy leaves out
  await runIn(d, 'house-set', 'layers.notes.name=Notes', 'layers.source.name=Source');
  await runIn(d, 'material', 'note', '--color', '#aabbcc', '--name', 'Note paper');
  await runIn(d, 'set', 'kitchen', 'notes=private words');
  // a finish whose picture, and an aerial photo, named as files of the copy: real pictures under those names
  fs.writeFileSync(path.join(d, 'static.json'), JPEG);
  fs.writeFileSync(path.join(d, '3d.html'), JPEG);
  const hf = path.join(d, 'house.json'),
    hj = JSON.parse(fs.readFileSync(hf, 'utf8'));
  hj.materials = { ...hj.materials, poster: { name: 'Poster', color: '#ffffff', image: 'static.json' } };
  hj.baseImage = { file: '3d.html', x: 0, y: 0, w: 10, h: 10 };
  fs.writeFileSync(hf, JSON.stringify(hj));
  const r = await jsonIn(d, 'export', '--static', site);
  assert.match(fs.readFileSync(path.join(site, 'plan.js'), 'utf8'), /^(?!\/\* from the house)/);
  assert.ok(r.skipped.includes('model bad'), r.skipped.join(' | '));
  assert.ok(r.skipped.includes('texture: static.json is the name of a file of the copy itself'), r.skipped.join(' | '));
  assert.ok(r.skipped.includes('baseImage: 3d.html is the name of a file of the copy itself'), r.skipped.join(' | '));
  assert.match(fs.readFileSync(path.join(site, '3d.html'), 'utf8'), /^<!doctype html>/i);
  assert.ok(Array.isArray(JSON.parse(fs.readFileSync(path.join(site, 'static.json'), 'utf8')).files));
  assert.equal(fs.readFileSync(path.join(site, 'models', 'ok.glb'), 'utf8'), 'glTF-bytes');
  // the catalog of the copy keeps where a model came from: its licence goes with it
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(site, 'models', 'models.json'), 'utf8')).models, {
    ok: { file: 'models/ok.glb', source: 'made here' },
  });
  const h = JSON.parse(fs.readFileSync(path.join(site, 'house.json'), 'utf8'));
  assert.deepEqual(Object.keys(h.layers).sort(), ['notes', 'source']);
  assert.equal(h.materials.note.name, 'Note paper');
  const out = JSON.parse(fs.readFileSync(path.join(site, 'scenarios', 'current.json'), 'utf8'));
  assert.equal(out.items.find(i => i.id === 'kitchen').notes, undefined, 'the notes of an item stay out');

  // exported again into the same folder: the earlier copy's own files go, and nothing else in the folder
  fs.writeFileSync(path.join(site, 'CNAME'), 'example.org');
  fs.writeFileSync(path.join(site, 'models', 'mine.glb'), 'not of the copy');
  await runIn(d, 'set', 'chair', 'model=');
  const again = await jsonIn(d, 'export', '--static', site);
  assert.equal(again.replaced, true);
  assert.equal(fs.existsSync(path.join(site, 'models', 'ok.glb')), false, 'no longer used: gone with the earlier copy');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(site, 'models', 'models.json'), 'utf8')).models, {});
  assert.equal(fs.readFileSync(path.join(site, 'CNAME'), 'utf8'), 'example.org');
  assert.equal(fs.existsSync(path.join(site, 'models', 'mine.glb')), true);
  const listed = JSON.parse(fs.readFileSync(path.join(site, 'static.json'), 'utf8')).files;
  assert.ok(listed.includes('plan.html') && listed.includes('static.json') && !listed.includes('CNAME'));
  for (const f of listed) assert.ok(fs.existsSync(path.join(site, f)), f);
  // a folder that is not a copy is left alone
  const other = path.join(tmp, 'not-a-copy');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'keep.txt'), 'mine');
  await assert.rejects(runIn(d, 'export', '--static', other), /is not empty: export to a new folder/);
  assert.deepEqual(fs.readdirSync(other), ['keep.txt']);
});

test('export --static: a copy that cannot be made leaves the folder as it was, and never writes over a file it did not put there', async () => {
  const d = copyOf('static-whole'),
    site = path.join(tmp, 'site-whole'),
    tree = () =>
      fs
        .readdirSync(site, { recursive: true, withFileTypes: true })
        .filter(e => e.isFile())
        .map(e => {
          const f = path.join(e.parentPath, e.name);
          return `${path.relative(site, f).split(path.sep).join('/')} ${fs.statSync(f).size}`;
        })
        .sort();
  // a photo whose thumbnail says where it was taken
  const exif = Buffer.concat([
    JPEG.subarray(0, 2),
    Buffer.from([0xff, 0xe1, 0x00, 0x14]),
    Buffer.from('Exif\0\0where-it-was'),
    JPEG.subarray(2),
  ]);
  fs.mkdirSync(path.join(d, 'photos', 'thumbs'), { recursive: true });
  fs.writeFileSync(path.join(d, 'photos', 'f-01.jpg'), exif);
  fs.writeFileSync(path.join(d, 'photos', 'thumbs', 'f-01.jpg'), exif);
  const catalog = photos =>
    fs.writeFileSync(path.join(d, 'photos', 'photos.json'), JSON.stringify({ format: 1, photos }));
  catalog({ 'f-01': { file: 'f-01.jpg' } });
  await runIn(d, 'link', 'living', 'f-01');
  await runIn(d, 'export', '--static', site);
  for (const f of ['photos/f-01.jpg', 'photos/thumbs/f-01.jpg']) {
    const bytes = fs.readFileSync(path.join(site, f));
    assert.ok(bytes.length > 4 && !bytes.includes('where-it-was'), `${f} goes out without its metadata`);
  }
  const before = tree();
  assert.ok(!before.some(f => f.startsWith('.')), 'nothing of the making stays');

  // the house changes, and a photo of it cannot be read (its file is a folder): the export stops half way
  await runIn(d, 'set', 'living', 'name=A much longer name for the living room');
  fs.mkdirSync(path.join(d, 'photos', 'f-02.jpg'));
  catalog({ 'f-01': { file: 'f-01.jpg' }, 'f-02': { file: 'f-02.jpg' } });
  await runIn(d, 'link', 'kitchen', 'f-02');
  await assert.rejects(runIn(d, 'export', '--static', site), /EISDIR|illegal operation on a directory/);
  assert.deepEqual(tree(), before, 'the earlier copy is whole, file by file');
  // into a new folder, the same failure leaves no folder that a later export would find "not empty"
  const fresh = path.join(tmp, 'site-fresh');
  await assert.rejects(runIn(d, 'export', '--static', fresh), /EISDIR|illegal operation on a directory/);
  assert.equal(fs.existsSync(fresh), false);
  // the cause gone, the same folder takes the new copy; so does one where only the making of a copy was left
  fs.rmdirSync(path.join(d, 'photos', 'f-02.jpg'));
  fs.writeFileSync(path.join(d, 'photos', 'f-02.jpg'), JPEG);
  fs.mkdirSync(path.join(fresh, '.floorplan3d-copy', 'photos'), { recursive: true });
  fs.writeFileSync(path.join(fresh, '.floorplan3d-copy', 'photos', 'f-01.jpg'), 'cut short');
  const first = await jsonIn(d, 'export', '--static', fresh);
  assert.deepEqual([first.replaced, first.skipped], [false, []]);
  assert.notEqual(fs.readFileSync(path.join(fresh, 'photos', 'f-01.jpg'), 'utf8'), 'cut short');
  assert.deepEqual(
    fs.readdirSync(fresh).filter(n => n.startsWith('.')),
    [],
  );
  assert.equal((await jsonIn(d, 'export', '--static', site)).replaced, true);
  assert.match(fs.readFileSync(path.join(site, 'scenarios', 'current.json'), 'utf8'), /A much longer name/);
  assert.ok(fs.existsSync(path.join(site, 'photos', 'f-02.jpg')));

  // a file somebody put in the folder, where a photo of the house now goes: the export stops and touches nothing
  fs.writeFileSync(path.join(site, 'photos', 'mine.jpg'), 'somebody else put this here');
  fs.writeFileSync(path.join(d, 'photos', 'mine.jpg'), JPEG);
  catalog({ 'f-01': { file: 'f-01.jpg' }, 'f-02': { file: 'f-02.jpg' }, mine: { file: 'mine.jpg' } });
  await runIn(d, 'link', 'bedroom', 'mine');
  const whole = tree();
  await assert.rejects(
    runIn(d, 'export', '--static', site),
    /has a file that the copy in it does not list, where this copy puts one of its own \(photos\/mine\.jpg\): move it away/,
  );
  assert.deepEqual(tree(), whole);
  assert.equal(fs.readFileSync(path.join(site, 'photos', 'mine.jpg'), 'utf8'), 'somebody else put this here');
  // a photo that leaves the house goes from the copy with it; the file put there by hand stays
  await runIn(d, 'unlink', 'bedroom', 'mine');
  await runIn(d, 'unlink', 'kitchen', 'f-02');
  await runIn(d, 'export', '--static', site);
  assert.deepEqual(fs.readdirSync(path.join(site, 'photos')).sort(), ['f-01.jpg', 'mine.jpg', 'photos.json', 'thumbs']);

  // a file of the copy that cannot be put in place (a folder stands where it goes): the files that came new with
  // this copy go back out, and the folder still takes the next one
  fs.writeFileSync(path.join(d, 'photos', 'f-00.jpg'), JPEG);
  catalog({ 'f-00': { file: 'f-00.jpg' }, 'f-01': { file: 'f-01.jpg' } });
  await runIn(d, 'link', 'kitchen', 'f-00');
  fs.rmSync(path.join(site, 'photos', 'f-01.jpg'));
  fs.mkdirSync(path.join(site, 'photos', 'f-01.jpg'));
  fs.writeFileSync(path.join(site, 'photos', 'f-01.jpg', 'in-the-way'), 'x');
  await assert.rejects(runIn(d, 'export', '--static', site));
  assert.equal(fs.existsSync(path.join(site, 'photos', 'f-00.jpg')), false, 'what came new is not left behind');
  fs.rmSync(path.join(site, 'photos', 'f-01.jpg'), { recursive: true });
  await runIn(d, 'export', '--static', site);
  assert.deepEqual(fs.readdirSync(path.join(site, 'photos')).sort(), [
    'f-00.jpg',
    'f-01.jpg',
    'mine.jpg',
    'photos.json',
    'thumbs',
  ]);

  // a list of "its own files" that names a file outside the folder is not the list of a copy: nothing is taken away
  const odd = path.join(tmp, 'site-odd');
  fs.mkdirSync(odd);
  fs.writeFileSync(path.join(tmp, 'beside.txt'), 'not of any copy');
  fs.writeFileSync(path.join(odd, 'static.json'), JSON.stringify({ files: ['static.json', '../beside.txt'] }));
  await assert.rejects(runIn(d, 'export', '--static', odd), /is not empty: export to a new folder/);
  assert.equal(fs.readFileSync(path.join(tmp, 'beside.txt'), 'utf8'), 'not of any copy');
  assert.deepEqual(fs.readdirSync(odd), ['static.json']);
});

test('export --static: names the disk takes for a file of the copy, and a scenario that cannot be read', async () => {
  const d = copyOf('static-names'),
    site = path.join(tmp, 'site-names');
  // pictures of finishes: in a folder named as one of the copy's own (in another case), named as a folder of the
  // copy, under a script of the copy, and one that is also a photo of the house
  fs.mkdirSync(path.join(d, 'Scenarios'), { recursive: true });
  for (const f of ['Scenarios/pic.jpg', 'photos/f-01.jpg', 'vendor']) fs.writeFileSync(path.join(d, f), JPEG);
  fs.mkdirSync(path.join(d, 'core.js'));
  fs.writeFileSync(path.join(d, 'core.js', 'pic.jpg'), JPEG);
  fs.writeFileSync(
    path.join(d, 'photos', 'photos.json'),
    JSON.stringify({ format: 1, photos: { 'f-01': { file: 'f-01.jpg' } } }),
  );
  await runIn(d, 'link', 'living', 'f-01');
  const hf = path.join(d, 'house.json'),
    hj = JSON.parse(fs.readFileSync(hf, 'utf8')),
    paper = image => ({ name: image, color: '#ffffff', image });
  hj.materials = {
    ...hj.materials,
    a: paper('Scenarios/pic.jpg'),
    c: paper('core.js/pic.jpg'),
    d: paper('vendor'),
    e: paper('photos/f-01.jpg'),
  };
  // the scenario the house opens on cannot be read
  hj.defaultScenario = 'reno';
  fs.writeFileSync(hf, JSON.stringify(hj));
  fs.writeFileSync(path.join(d, 'scenarios', 'reno.json'), '{ "name": "Renovation", "items": [');
  // on Windows, names that are another way to say a file of the copy
  const win = process.platform === 'win32';
  if (win) {
    fs.writeFileSync(path.join(d, 'windows.jpg'), JPEG);
    hj.materials.f = paper('data.js.');
    hj.materials.g = paper('plan.html::$DATA');
    hj.materials.h = paper('windows.jpg:other');
    fs.writeFileSync(path.join(d, 'data.js'), JPEG);
    fs.writeFileSync(path.join(d, 'plan.html'), JPEG);
    fs.writeFileSync(hf, JSON.stringify(hj));
  }
  const r = await jsonIn(d, 'export', '--static', site, '--scenario', 'current');
  for (const said of [
    'texture: Scenarios/pic.jpg is the name of a file of the copy itself',
    'texture: core.js/pic.jpg is taken on this disk for another file of the copy',
    'texture: vendor is taken on this disk for another file of the copy',
    'scenario reno (it cannot be read)',
    ...(win ? ['texture: plan.html::$DATA is taken on this disk for another file of the copy'] : []),
  ])
    assert.ok(r.skipped.includes(said), `${said} in ${r.skipped.join(' | ')}`);
  // (a name with a dot at its end, or a stream of another file, is not a file of the house to begin with)
  if (win)
    for (const name of ['data.js.', 'windows.jpg:other'])
      assert.ok(r.skipped.includes(`texture ${name}`), `${name} in ${r.skipped.join(' | ')}`);
  assert.ok(!r.skipped.some(x => /f-01/.test(x)), 'a photo that is also a finish is one file, named twice');
  // the pages and scripts of the copy are the copy's
  assert.match(fs.readFileSync(path.join(site, 'core.js'), 'utf8'), /^\/\/|^\/\*|^import|^export/);
  assert.match(fs.readFileSync(path.join(site, 'plan.html'), 'utf8'), /^<!doctype html>/i);
  assert.match(fs.readFileSync(path.join(site, 'data.js'), 'utf8'), /fetch\(/);
  assert.deepEqual(
    fs.readdirSync(path.join(site, 'vendor')),
    fs.readdirSync(path.join(SHOWCASE, '..', '..', 'app', 'vendor')),
  );
  assert.deepEqual(fs.readdirSync(path.join(site, 'scenarios')), ['current.json']);
  // and the copy opens on a scenario it has
  const st = JSON.parse(fs.readFileSync(path.join(site, 'static.json'), 'utf8'));
  assert.deepEqual([st.defaultScenario, st.scenarios.map(s => s.id)], ['current', ['current']]);
  for (const f of st.files) assert.ok(fs.statSync(path.join(site, f)).isFile(), f);
  // with no scenario left to read there is no copy to make
  fs.writeFileSync(path.join(d, 'scenarios', 'current.json'), '{');
  const { staticCopy } = await import('../src/export.js'),
    { open: openHouse } = await import('../src/house.js');
  assert.throws(() => staticCopy(openHouse(d), path.join(tmp, 'site-none')), /no scenario of this house can be read/);
  assert.equal(fs.existsSync(path.join(tmp, 'site-none')), false);
});

test('a JSON file saved with a byte order mark reads like any other', async () => {
  const d = copyOf('bom'),
    f = path.join(d, 'scenarios', 'current.json');
  fs.writeFileSync(f, '\uFEFF' + fs.readFileSync(f, 'utf8'));
  fs.writeFileSync(path.join(d, 'house.json'), '\uFEFF' + fs.readFileSync(path.join(d, 'house.json'), 'utf8'));
  assert.match((await runIn(d, 'summary', '--plan')).out, /^Example house/);
  assert.equal((await jsonIn(d, 'set', 'kitchen', 'notes=read')).ok, true);
});

test('a folder that refuses the lock is said so at once, not as "busy" after the whole wait', async () => {
  const d = copyOf('no-write'),
    lock = path.join(d, 'scenarios', 'current.json.lock'),
    real = fs.writeFileSync,
    before = process.env.FLOORPLAN3D_LOCK_WAIT;
  // the folder refuses every lock file, as one without permission to write does
  fs.writeFileSync = (f, ...a) => {
    if (String(f) === lock) throw Object.assign(new Error('EPERM: operation not permitted, open'), { code: 'EPERM' });
    return real(f, ...a);
  };
  process.env.FLOORPLAN3D_LOCK_WAIT = '30';
  const t0 = Date.now();
  try {
    await assert.rejects(runIn(d, 'set', 'kitchen', 'notes=x'), e => {
      assert.match(e.message, /cannot write in .*scenarios: EPERM/);
      assert.doesNotMatch(e.message, /busy/);
      return true;
    });
  } finally {
    fs.writeFileSync = real;
    if (before === undefined) delete process.env.FLOORPLAN3D_LOCK_WAIT;
    else process.env.FLOORPLAN3D_LOCK_WAIT = before;
  }
  assert.ok(Date.now() - t0 < 10000, 'well before the 30 s of the wait');
  // a lock someone holds is still "busy", after the wait
  real(lock, JSON.stringify({ pid: process.pid, host: os.hostname(), token: 'theirs', at: new Date().toISOString() }));
  process.env.FLOORPLAN3D_LOCK_WAIT = '0.3';
  try {
    await assert.rejects(runIn(d, 'set', 'kitchen', 'notes=x'), /is busy: another process holds/);
  } finally {
    if (before === undefined) delete process.env.FLOORPLAN3D_LOCK_WAIT;
    else process.env.FLOORPLAN3D_LOCK_WAIT = before;
    fs.rmSync(lock, { force: true });
  }
});

test('a refused lock is "cannot write" only when nobody holds it, and for 2 seconds on end', async () => {
  const d = copyOf('lock-refused'),
    lock = path.join(d, 'scenarios', 'current.json.lock'),
    real = fs.writeFileSync,
    eperm = () => Object.assign(new Error('EPERM: operation not permitted, open'), { code: 'EPERM' }),
    theirs = () =>
      real(
        lock,
        JSON.stringify({ pid: process.pid, host: os.hostname(), token: 'theirs', at: new Date().toISOString() }),
      );
  // what each try at the lock meets, by the time since the first
  const meets = async phases => {
    let t0 = 0;
    fs.writeFileSync = (f, ...a) => {
      if (String(f) !== lock) return real(f, ...a);
      t0 ||= Date.now();
      const [, act] = phases.find(([until]) => Date.now() - t0 < until) || [];
      return act ? act() : real(f, ...a);
    };
    try {
      return (await jsonIn(d, 'set', 'kitchen', `notes=${phases.length}`)).ok;
    } finally {
      fs.writeFileSync = real;
      fs.rmSync(lock, { force: true });
    }
  };
  // refused for a while, then held by someone, then refused again: 2.4 s of refusals, never 2 s on end
  assert.equal(
    await meets([
      [
        1200,
        () => {
          throw eperm();
        },
      ],
      [
        1500,
        () => {
          theirs();
          throw Object.assign(new Error('EEXIST'), { code: 'EEXIST' });
        },
      ],
      [
        2700,
        () => {
          fs.rmSync(lock, { force: true });
          throw eperm();
        },
      ],
    ]),
    true,
  );
  // Windows also refuses while the holder is letting go of its lock: someone holds it, so that is "busy", and the
  // wait goes on past the 2 s
  theirs();
  assert.equal(
    await meets([
      [
        2300,
        () => {
          throw eperm();
        },
      ],
      [
        2400,
        () => {
          fs.rmSync(lock, { force: true });
          throw eperm();
        },
      ],
    ]),
    true,
  );
});

test('a file is written whole or not at all: a rename Windows refuses for a moment is tried again', async () => {
  const { writeAtomic } = await import('../src/house.js'),
    d = fs.mkdtempSync(path.join(tmp, 'atomic-')),
    f = path.join(d, 'deep', 'file.json'),
    real = fs.renameSync;
  let tries = 0;
  // someone reads the old file (the server sending it, an antivirus): refused twice, then let through
  fs.renameSync = (...a) => {
    if (++tries < 3) throw Object.assign(new Error('EBUSY: resource busy or locked, rename'), { code: 'EBUSY' });
    return real(...a);
  };
  try {
    writeAtomic(f, 'first');
    assert.deepEqual([tries, fs.readFileSync(f, 'utf8'), fs.readdirSync(path.dirname(f))], [3, 'first', ['file.json']]);
    // a failure that waiting does not mend is thrown at once, the file is as it was, and no other name stays behind
    tries = 0;
    fs.renameSync = () => {
      tries++;
      throw Object.assign(new Error('ENOSPC: no space left on device, rename'), { code: 'ENOSPC' });
    };
    assert.throws(() => writeAtomic(f, 'second'), /ENOSPC/);
    assert.deepEqual([tries, fs.readFileSync(f, 'utf8'), fs.readdirSync(path.dirname(f))], [1, 'first', ['file.json']]);
  } finally {
    fs.renameSync = real;
  }
});

test('an overlay with no base, a base that goes round or one that cannot be read is listed as unreadable', async () => {
  const d = copyOf('odd-bases'),
    at = id => path.join(d, 'scenarios', id + '.json');
  for (const id of ['nobase', 'a', 'b', 'onbroken']) await runIn(d, 'copy', id, id, '--overlay');
  const edit = (id, change) => {
    const c = JSON.parse(fs.readFileSync(at(id), 'utf8'));
    change(c);
    fs.writeFileSync(at(id), JSON.stringify(c));
  };
  edit('nobase', c => delete c.base);
  edit('a', c => (c.base = 'b'));
  edit('b', c => (c.base = 'a'));
  edit('onbroken', c => (c.base = 'broken'));
  fs.writeFileSync(at('broken'), '{ "name": "Broken", "items": [');
  const said = Object.fromEntries((await jsonIn(d, 'scenarios')).map(s => [s.id, s.error]));
  assert.equal(said.current, undefined);
  assert.match(said.nobase, /^scenario nobase is an overlay and it has no base$/);
  assert.match(said.a, /^scenario a is an overlay and its base goes round \(a . b . a\)$/);
  assert.match(said.b, /^scenario b is an overlay and its base a cannot be read$/, 'the other half of the round');
  assert.match(said.onbroken, /^scenario onbroken is an overlay and its base broken cannot be read$/);
  assert.match(said.broken, /not valid JSON/);
  // the rest of the house goes on
  assert.match((await runIn(d, 'summary', '--plan')).out, /^Example house/);
});

test('an overlay whose base is gone is listed as unreadable, and the rest of the house goes on', async () => {
  const d = copyOf('lost-base');
  await runIn(d, 'copy', 'reno', 'Renovation', '--overlay');
  await runIn(d, 'copy', 'idea', 'Idea', '--scenario', 'reno');
  await runIn(d, 'material', 'spare', '--color', '#112233');
  const f = path.join(d, 'scenarios', 'reno.json'),
    c = JSON.parse(fs.readFileSync(f, 'utf8'));
  fs.writeFileSync(f, JSON.stringify({ ...c, base: 'gone' }));
  const list = await jsonIn(d, 'scenarios');
  assert.match(list.find(s => s.id === 'reno').error, /reno is an overlay and its base gone does not exist/);
  assert.equal(list.find(s => s.id === 'idea').error, undefined);
  await assert.rejects(runIn(d, 'summary', '--scenario', 'reno'), /reno is an overlay of gone, which does not exist/);
  // the copy to share goes out without it
  const site = path.join(tmp, 'site-lost-base');
  await runIn(d, 'export', '--static', site);
  assert.deepEqual(fs.readdirSync(path.join(site, 'scenarios')).sort(), ['current.json', 'idea.json']);
  // whether it uses a finish or a model cannot be told: said, and --force goes ahead
  await assert.rejects(runIn(d, 'material-remove', 'spare'), /cannot tell whether reno uses spare/);
  assert.equal((await jsonIn(d, 'material-remove', 'spare', '--force')).ok, true);
  await assert.rejects(runIn(d, 'model-remove', 'nothing'), /no model "nothing"/);
  // the same for a model no readable scenario uses
  fs.mkdirSync(path.join(d, 'models'), { recursive: true });
  fs.writeFileSync(path.join(d, 'models', 'lamp.glb'), 'glTF-bytes');
  fs.writeFileSync(
    path.join(d, 'models', 'models.json'),
    JSON.stringify({ format: 1, models: { lamp: { file: 'models/lamp.glb' } } }),
  );
  await assert.rejects(
    runIn(d, 'model-remove', 'lamp'),
    e => /cannot tell whether reno uses lamp: it cannot be read/.test(e.message) && e.status === 409,
  );
  assert.equal(fs.existsSync(path.join(d, 'models', 'lamp.glb')), true, 'refused: the file is still there');
  assert.equal((await jsonIn(d, 'model-remove', 'lamp', '--force')).removed, 'lamp');
  assert.equal(fs.existsSync(path.join(d, 'models', 'lamp.glb')), false);
});

test('material-remove sees the finishes a scenario names in its own settings, and validate a missing one', async () => {
  const d = copyOf('own-finish');
  await runIn(d, 'copy', 'alt', 'Alternative');
  await runIn(d, 'material', 'wood2', '--color', '#8a5a35');
  await runIn(d, 'material', 'wood3', '--color', '#6a4a25');
  await runIn(d, 'house-set', 'defaults.floors.living=wood2', '--in-scenario', '--scenario', 'alt');
  await runIn(
    d,
    'fence-add',
    'Front',
    '--from',
    '0,0',
    '--to',
    '5,0',
    '--material',
    'wood3',
    '--in-scenario',
    '--scenario',
    'alt',
  );
  await assert.rejects(runIn(d, 'material-remove', 'wood2'), /wood2 is in use: alt\/defaults/);
  await assert.rejects(runIn(d, 'material-remove', 'wood3'), /wood3 is in use: alt\/fences/);
  // taken out of one scenario, it is looked for in that one alone: "current" does not wear it, "alt" keeps it
  assert.equal((await jsonIn(d, 'material-remove', 'wood2', '--in-scenario')).ok, true);
  await assert.rejects(
    runIn(d, 'material-remove', 'wood2', '--in-scenario', '--scenario', 'alt'),
    /wood2 is in use: alt\/defaults/,
  );
  // a scenario with a finish of its own under a key does not wear the one of the house: that one goes, its own stays
  await runIn(d, 'material', 'paint', '--color', '#ffffff');
  await runIn(d, 'material', 'paint', '--color', '#101010', '--in-scenario', '--scenario', 'alt');
  await runIn(d, 'house-set', 'defaults.wall=paint', '--in-scenario', '--scenario', 'alt');
  assert.equal((await jsonIn(d, 'material-remove', 'paint')).ok, true);
  const file = f => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'));
  assert.equal(file('house.json').materials.paint, undefined);
  assert.equal(file('scenarios/alt.json').house.materials.paint.color, '#101010');
  assert.deepEqual(
    (await jsonIn(d, 'validate', '--scenario', 'alt')).filter(p => p.code === 'material'),
    [],
  );

  // every setting that names a finish holds it: the beams, the ground around the house, the lining of a roof
  const hf = path.join(d, 'house.json'),
    h = file('house.json');
  for (const k of ['beam1', 'turf', 'felt']) h.materials[k] = { name: k, color: '#777777' };
  h.defaults = { ...h.defaults, beam: 'beam1' };
  h.surroundings = [
    ...(h.surroundings || []),
    { id: 'lawn', name: 'Lawn', x0: -3, x1: 0, y0: 0, y1: 5, material: 'turf' },
  ];
  h.roofs = [...(h.roofs || []), { name: 'Porch', x0: 0, x1: 3, y0: -2, y1: 0, height: 2.5, lining: 'felt' }];
  fs.writeFileSync(hf, JSON.stringify(h));
  for (const [key, where] of [
    ['beam1', 'defaults'],
    ['turf', 'surroundings'],
    ['felt', 'roofs'],
  ])
    await assert.rejects(runIn(d, 'material-remove', key), new RegExp(`${key} is in use: ${where}`));
  // taken out all the same (a file edited by hand): validate names it
  delete h.materials.wood3;
  delete h.materials.felt;
  fs.writeFileSync(hf, JSON.stringify(h));
  const v = await jsonIn(d, 'validate', '--scenario', 'alt');
  for (const said of [
    /fences "Front" has material "wood3", which is not in materials/,
    /roofs "Porch" has lining "felt", which is not in materials/,
  ])
    assert.ok(
      v.some(p => p.code === 'material' && said.test(p.msg)),
      JSON.stringify(v.map(p => p.msg)),
    );
});

test('the measure on an exported plan is the inside one, or the box marked "max." with the real floor', async () => {
  const svg = path.join(tmp, 'show.svg'),
    dxf = path.join(tmp, 'show.dxf');
  await main(['export', '--svg', svg, '--dxf', dxf, '--folder', SHOWCASE], () => {});
  const s = fs.readFileSync(svg, 'utf8'),
    d = fs.readFileSync(dxf, 'utf8');
  // a plain room: wall face to wall face
  assert.match(s, />3\.85 × 3\.5 \(13\.48 m²\)</);
  assert.match(d, /Bedroom 2 3\.85 x 3\.5 \(13\.48 m\\U\+00B2\)/);
  // the office is an L (the powder room cuts it): 3.93 is its box, not its clear width
  assert.match(s, />max\. 3\.93 × 3\.58 \(12\.62 m²\)</);
  assert.match(d, /Office max\. 3\.93 x 3\.58 \(12\.62 m\\U\+00B2\)/);
  assert.doesNotMatch(s, />3\.93 × 3\.58</);
  // an area outside with a plain rectangle, and an object, are that rectangle
  assert.match(d, /\nPool 5\.1 x 3\.7\n/);
});

test('a drawn wall standing in a room takes its inside measure away, and edge --inside says so', async () => {
  const d = copyOf('drawn-in'),
    inside = async id => (await jsonIn(d, 'summary')).rooms.find(r => r.id === id).inside;
  assert.deepEqual(await inside('hall'), [4.725, 1.425]);
  // the bedroom gets thick walls drawn by hand, outside its outline: the one on x=5 stands 25 cm into the hall
  await runIn(d, 'walls-around', 'bedroom', '--thickness', '0.25');
  assert.equal(await inside('hall'), null, 'no tape measure is promised there');
  assert.deepEqual(await inside('laundry'), [2.225, 2.35], 'a room no drawn wall comes into keeps its own');
  await assert.rejects(
    runIn(d, 'edge', 'hall', 'x+', '4.5', '--inside'),
    /hall is not one rectangle inside \(another room cuts it, or a drawn wall stands in it\)/,
  );
  // on the exported plan its measure is marked as the box it fits in
  const svg = path.join(tmp, 'drawn-in.svg');
  await runIn(d, 'export', '--svg', svg);
  assert.match(fs.readFileSync(svg, 'utf8'), />max\. 4\.8 × 1\.5 \(6\.48 m²\)</);
  // the end of that wall reaches 25 cm into the corner of the kitchen, which is not a wall along one of its sides
  assert.deepEqual(await inside('kitchen'), [4.8, 4.925]);

  // whatever the size of the room and the thickness of the wall: a long room with the drawn wall on its short side,
  // where the floor that wall takes is a small part of the whole, and walls thinner than the house's
  for (const [x1, y1, thickness] of [
    [15, 3.5, 0.15],
    [13, 2.5, 0.15],
    [17, 4, 0.2],
    [17, 3, 0.25],
    [10, 5, 0.1],
    [9, 4, 0.1],
  ]) {
    const h = path.join(tmp, `drawn-in-${x1}-${y1}-${thickness}`);
    await main(['new-house', `in-${x1}-${String(thickness).slice(2)}`, h, '--width', '30', '--keep-default'], () => {});
    await runIn(h, 'add', 'living', 'a', 'x0=1', 'x1=5', 'y0=1', `y1=${y1}`);
    await runIn(h, 'add', 'living', 'b', 'x0=5', `x1=${x1}`, 'y0=1', `y1=${y1}`);
    const b = async () => (await jsonIn(h, 'summary')).rooms.find(r => r.id === 'b').inside;
    assert.deepEqual(await b(), [x1 - 5 - 0.075, y1 - 1], 'worked-out walls: wall face to wall face');
    await runIn(h, 'walls-around', 'a', '--thickness', String(thickness));
    assert.equal(await b(), null, `${x1 - 5} × ${y1 - 1} m beside a ${thickness} m wall`);
    await assert.rejects(runIn(h, 'edge', 'b', 'x+', '4', '--inside'), /b is not one rectangle inside/);
  }
});

test('export --static reads only inside the house folder and writes only inside its own', async () => {
  const d = copyOf('confined'),
    secret = path.join(tmp, 'secret.txt'),
    site = path.join(tmp, 'site-confined');
  fs.writeFileSync(secret, 'not for the site');
  // a house.json edited by hand, past the checks of house-set
  const hf = path.join(d, 'house.json'),
    h = JSON.parse(fs.readFileSync(hf, 'utf8'));
  h.baseImage = { file: '../secret.txt', x: 0, y: 0, width: 1, height: 1 };
  fs.writeFileSync(hf, JSON.stringify(h));
  fs.writeFileSync(
    path.join(d, 'photos', 'photos.json'),
    JSON.stringify({ format: 1, photos: { 'f-01': { file: '../../secret.txt' } } }),
  );
  const lines = [];
  await main(['export', '--static', site, '--all-photos', '--folder', d], t => lines.push(t));
  assert.match(lines.join('\n'), /left out .*photo f-01.*baseImage/);
  const all = fs.readdirSync(tmp, { recursive: true }).filter(f => /secret/.test(f));
  assert.deepEqual(all, ['secret.txt'], 'no copy of the secret anywhere');
  // and the catalog of the copy does not name the photo it left out (the page would ask for it)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(site, 'photos', 'photos.json'), 'utf8')).photos, {});
});

test('base: the image goes into base/ and keeps its proportions', async () => {
  const d = copyOf('aerial'),
    png = path.join(tmp, 'Aerial \u00e9 1.png'); // an accent and a space in the name
  // a PNG of 400 × 200 pixels: its header, a text block that says where it was taken, and its end
  const chunk = (type, data = Buffer.alloc(0)) => {
    const c = Buffer.alloc(12 + data.length);
    c.writeUInt32BE(data.length, 0);
    c.write(type, 4, 'latin1');
    data.copy(c, 8);
    return c;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(400, 0);
  ihdr.writeUInt32BE(200, 4);
  fs.writeFileSync(
    png,
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('tEXt', Buffer.from('Comment\0taken at 1.5 S 2.5 W')),
      chunk('IEND'),
    ]),
  );
  assert.deepEqual(imageSize(png), { width: 400, height: 200 });
  const jpg = path.join(tmp, 'x.jpg');
  fs.writeFileSync(jpg, Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 150, 1, 44, 3, 0, 0, 0, 0, 0, 0, 0]));
  assert.deepEqual(imageSize(jpg), { width: 300, height: 150 });
  // WebP, in its three kinds: extended, lossless and lossy
  const webp = (kind, body) => {
    const w = Buffer.alloc(40);
    w.write('RIFF', 0, 'latin1');
    w.write('WEBP', 8, 'latin1');
    w.write(kind, 12, 'latin1');
    body(w);
    const f = path.join(tmp, `x-${kind.trim()}.webp`);
    fs.writeFileSync(f, w);
    return imageSize(f);
  };
  assert.deepEqual(
    webp('VP8X', w => (w.writeUIntLE(639, 24, 3), w.writeUIntLE(479, 27, 3))),
    { width: 640, height: 480 },
  );
  assert.deepEqual(
    webp('VP8L', w => (w.writeUInt8(0x2f, 20), w.writeUInt32LE(799 | (599 << 14), 21))),
    { width: 800, height: 600 },
  );
  assert.deepEqual(
    webp('VP8 ', w => (w.writeUInt16LE(1024, 26), w.writeUInt16LE(768, 28))),
    { width: 1024, height: 768 },
  );
  const r = JSON.parse(
    await (async () => {
      const l = [];
      await main(['base', png, '--width', '20', '--folder', d, '--json'], t => l.push(t));
      return l.join('');
    })(),
  );
  // named by its content, so a new image never overwrites the one an earlier version points to
  assert.match(r.baseImage.file, /^base\/aerial-e-1-[0-9a-f]{8}\.png$/);
  assert.deepEqual({ ...r.baseImage, file: 0 }, { file: 0, x: -4, y: -4, width: 20, height: 10 });
  // only the picture is kept: what the file says about where it was taken stays out of the house folder
  const kept = fs.readFileSync(path.join(d, r.baseImage.file));
  assert.deepEqual([kept.includes('IHDR'), kept.includes('tEXt'), kept.includes('taken at')], [true, false, false]);
  assert.deepEqual(imageSize(path.join(d, r.baseImage.file)), { width: 400, height: 200 });
  fs.writeFileSync(path.join(tmp, 'torn.png'), fs.readFileSync(png).subarray(0, 33));
  await assert.rejects(runIn(d, 'base', path.join(tmp, 'torn.png')), /could not be read as a JPEG, PNG or WebP/);
  // one side alone keeps the proportions the photo is drawn with; both stretch it
  const wide = (await jsonIn(d, 'base', '--width', '30')).baseImage;
  assert.deepEqual([wide.width, wide.height], [30, 15]);
  const tall = (await jsonIn(d, 'base', '--height', '10')).baseImage;
  assert.deepEqual([tall.width, tall.height], [20, 10]);
  const both = (await jsonIn(d, 'base', '--width', '20', '--height', '12')).baseImage;
  assert.deepEqual([both.width, both.height], [20, 12]);
  // --points with a new image: the scale comes from the points
  const at = JSON.parse((await runIn(d, 'base', png, '--points', '0,0=0,0;400,0=10,0', '--json')).out).baseImage;
  assert.deepEqual([at.width, at.height, at.x, at.y], [10, 5, 0, 0]);
  // a refused change leaves base/ as it was
  const before = fs.readdirSync(path.join(d, 'base')).sort();
  fs.writeFileSync(
    path.join(tmp, 'other.jpg'),
    // a whole JPEG, however small: its size, a scan and its end
    Buffer.from([
      ...[0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 20, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      ...[0xff, 0xda, 0, 2, 7, 0xff, 0xd9],
    ]),
  );
  await assert.rejects(runIn(d, 'base', path.join(tmp, 'other.jpg'), '--if-version', '0'), /house.json changed/);
  assert.deepEqual(fs.readdirSync(path.join(d, 'base')).sort(), before);
  // another image starts over: where the old one was and its turn were measured on the old one
  await runIn(d, 'base', '--x', '1', '--y', '2', '--angle', '30', '--opacity', '0.5');
  const other = (await jsonIn(d, 'base', path.join(tmp, 'other.jpg'))).baseImage;
  assert.deepEqual([other.x, other.y, other.angle, other.opacity], [-4, -4, undefined, 0.5]);
  assert.equal(r3(other.width / other.height), 2, 'the proportions of the new image (20 × 10 pixels)');
  await assert.rejects(
    main(['base', '--opacity', '2', '--folder', d], () => {}),
    /opacity/,
  );
});

test('new-house adds to the config, next to it with a relative folder, as the default house', async () => {
  const cfg = process.env.FLOORPLAN3D_CONFIG;
  fs.writeFileSync(cfg, JSON.stringify({ houses: [] }));
  await main(['new-house', 'beach', path.join(tmp, 'beach'), '--name', 'Beach', '--width', '12'], () => {});
  const raw = JSON.parse(fs.readFileSync(cfg, 'utf8'));
  assert.deepEqual(raw.houses, [{ id: 'beach', folder: 'beach' }]);
  assert.equal(raw.default, 'beach');
  assert.equal(readConfig(cfg).houses[0].folder, path.join(tmp, 'beach'));
  const lines = [];
  await main(['summary', '--house', 'beach'], t => lines.push(t));
  assert.match(lines.join('\n'), /Beach · .*lot 12 ×/);
  await assert.rejects(
    main(['new-house', 'beach', path.join(tmp, 'beach2')], () => {}),
    /already/,
  );
  await assert.rejects(
    main(['new-house', 'Bad Id', path.join(tmp, 'x')], () => {}),
    /id/,
  );
  // --example copies the example house; the newest house is the one used without --house
  await main(['new-house', 'play', path.join(tmp, 'play'), '--example'], () => {});
  const l = [];
  await main(['summary'], t => l.push(t));
  assert.match(l.join('\n'), /^Example house/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'play', 'house.json'), 'utf8')).id, 'play');
});

test('with several houses and no default, the CLI asks which; render uses the id of the config', async () => {
  const cfg = path.join(tmp, 'config.two.json'),
    a = copyOf('two-a'),
    b = copyOf('two-b');
  fs.writeFileSync(
    cfg,
    JSON.stringify({
      houses: [
        { id: 'first', folder: a },
        { id: 'second', folder: b },
      ],
    }),
  );
  const config = readConfig(cfg);
  assert.throws(() => openFromConfig({ config }), /2 houses .* --house \(first, second\)/);
  assert.equal(openFromConfig({ config: { ...config, default: 'second' } }).folder, b);
  // the house.json of both says "example": the temporary server must be told "second"
  const H = openFromConfig({ config, house: 'second' });
  assert.deepEqual(
    configFor(() => H),
    { house: 'second' },
  );
  assert.equal(configFor(() => openFromConfig({ folder: a })).house, 'example');
});

test('as a program: exit codes and JSON errors', async () => {
  const d = copyOf('program');
  const missing = await spawn(['show', 'nope', '--folder', d, '--json']);
  assert.equal(missing.code, 3);
  assert.deepEqual(JSON.parse(missing.stdout), { ok: false, error: 'nope does not exist', status: 404 });
  assert.equal(JSON.parse((await spawn(['show', 'nope', '--folder', d, '--json=true'])).stdout).status, 404);
  assert.equal((await spawn(['add', 'living', 'kitchen', 'x=1', 'y=1', 'w=1', 'h=1', '--folder', d])).code, 4);
  assert.equal((await spawn(['set', 'kitchen', 'notes=x', '--if-version', '0', '--folder', d])).code, 4);
  assert.equal((await spawn(['show', 'nope', '--folder', d])).stderr.trim(), 'error: nope does not exist');
  assert.equal((await spawn(['validate', '--folder', d])).code, 0);
  const f = path.join(d, 'scenarios', 'current.json'),
    c = JSON.parse(fs.readFileSync(f, 'utf8'));
  c.items.find(i => i.id === 'd-entry').opens = 'sideways';
  fs.writeFileSync(f, JSON.stringify(c));
  assert.equal((await spawn(['validate', '--folder', d])).code, 2);
  assert.equal((await spawn(['frobnicate', '--folder', d])).code, 1);
});

test('parallel writes from many processes all land', async () => {
  const d = copyOf('parallel');
  const ids = ['living', 'kitchen', 'bedroom', 'bathroom', 'hall', 'garage', 'yard', 'table'];
  const done = await Promise.all(ids.map(id => spawn(['set', id, `notes=from ${id}`, '--folder', d])));
  assert.deepEqual(
    done.map(r => r.code),
    ids.map(() => 0),
  );
  const c = JSON.parse(fs.readFileSync(path.join(d, 'scenarios', 'current.json'), 'utf8'));
  assert.equal(c.version, 1 + ids.length);
  for (const id of ids) assert.equal(c.items.find(i => i.id === id).notes, `from ${id}`);
  assert.equal(fs.readdirSync(path.join(d, 'history', 'current')).length, ids.length);
});

test('a relative folder in the config is relative to the config file', () => {
  const f = path.join(tmp, 'config.relative.json');
  fs.writeFileSync(f, JSON.stringify({ houses: [{ id: 'x', folder: '.' }] }));
  assert.equal(readConfig(f).houses[0].folder, path.resolve(tmp));
});

/** A command in a folder of its own: its output and exit code. */
const runIn = async (d, ...a) => {
  const lines = [];
  const code = await main([...a, '--folder', d], t => lines.push(t));
  return { out: lines.join('\n'), code };
};
const jsonIn = async (d, ...a) => JSON.parse((await runIn(d, ...a, '--json')).out);

test('edge --inside takes a tape measure; add, open and validate --strict say what is left', async () => {
  const d = copyOf('tape');
  // the bedroom shares its y- side with the living room: inside it loses half a wall there
  assert.match(
    (await runIn(d, 'edge', 'bedroom', 'y+', '3.5', '--inside')).out,
    /at 11\.575 \(inside 3\.5 m along y\)/,
  );
  assert.deepEqual((await jsonIn(d, 'summary')).rooms.find(r => r.id === 'bedroom').inside, [4.725, 3.5]);
  assert.equal((await jsonIn(d, 'show', 'bedroom')).y - 3.575 / 2, 8, 'the other side stays');
  await assert.rejects(runIn(d, 'edge', 'yard', 'y+', '5', '--inside'), /between its walls/);
  assert.match((await runIn(d, 'add', 'door', 'd-far', 'x=50', 'y=50')).out, /no room edge within 30 cm: rot 0 kept/);
  assert.match((await runIn(d, 'validate')).out, /d-far .*not on any wall/);
  await runIn(d, 'remove', 'd-far');
  assert.match((await runIn(d, 'open', 'living', 'bedroom')).out, /d-bedroom stood on it/);
  assert.equal((await runIn(d, 'validate')).code, 2);
  await runIn(d, 'close', 'living', 'bedroom');
  assert.equal((await runIn(d, 'validate')).code, 0);
  assert.equal((await runIn(d, 'validate', '--strict')).code, 2, 'the example has warnings');
  // furniture is checked too: a cabinet right behind the entry door
  assert.match(
    (await runIn(d, 'add', 'object', 'chest', 'kind=cabinet', 'x=2.5', 'y=3.4', 'w=1.2', 'h=0.5')).out,
    /chest/,
  );
  const chest = (await jsonIn(d, 'validate')).filter(p => p.code === 'door-hits-object');
  assert.deepEqual(
    chest.map(p => [p.level, p.other]),
    [['warning', 'chest']],
  );
  await runIn(d, 'remove', 'chest');
  assert.match((await runIn(d, 'move', 'bedroom', '0.5', '0')).out, /bathroom now cuts bedroom/);
  assert.match((await runIn(d, 'show', 'bedroom')).out, /^\{"id":"bedroom"/);
});

test('--version prints the version of the package, as text and as JSON, and takes nothing else', async () => {
  const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const said = async (...a) => {
    const lines = [];
    assert.equal(await main(a, t => lines.push(t)), 0);
    return lines.join('\n');
  };
  assert.equal(await said('--version'), version);
  assert.deepEqual(JSON.parse(await said('--version', '--json')), { ok: true, version });
  await assert.rejects(
    main(['--version', '--house', 'x'], () => {}),
    /unknown option --house/,
  );
  assert.match(await said('help'), /--version prints the version/);
});

test('guide prints the documents of the package, lists them, and help names it', async () => {
  const said = async (...a) => {
    const lines = [];
    assert.equal(await main(a, t => lines.push(t)), 0);
    return lines.join('\n');
  };
  const file = n => fs.readFileSync(new URL(`../${n}`, import.meta.url), 'utf8');
  const list = await said('guide');
  for (const w of ['agents', 'recipes', 'format', 'features', 'design', 'changelog'])
    assert.match(list, new RegExp(`^guide ${w} `, 'm'));
  assert.equal(await said('guide', 'agents'), file('AGENTS.md').trimEnd());
  assert.equal(await said('guide', 'RECIPES.md'), file('RECIPES.md').trimEnd());
  const j = JSON.parse(await said('guide', 'format', '--json'));
  assert.equal(j.name, 'format');
  assert.equal(j.text, file('FORMAT.md'));
  assert.equal(fs.readFileSync(j.file, 'utf8'), j.text);
  assert.deepEqual(
    JSON.parse(await said('guide', '--json')).documents.map(g => g.name),
    ['agents', 'recipes', 'format', 'features', 'design', 'changelog'],
  );
  await assert.rejects(
    main(['guide', 'recipe'], () => {}),
    e => /no guide "recipe" \(did you mean recipes\?\)/.test(e.message) && e.status === 404,
  );
  assert.match(await said('help'), /guide agents prints how an AI agent works with a house/);
  // every document it prints goes out in the package
  const { files } = JSON.parse(file('package.json'));
  for (const g of JSON.parse(await said('guide', '--json')).documents) assert.ok(files.includes(path.basename(g.file)));
});

test('a new door between a room and the outside opens into the room, on any side, unless side= says', async () => {
  const d = copyOf('door-side');
  const add = async (...a) => (await runIn(d, 'add', 'door', ...a)).out;
  // the kitchen's x+ wall, the living room's x- wall, the kitchen's y- wall and the bedroom's y+ wall
  assert.match(await add('dk', 'x=9.8', 'y=5'), /between kitchen and outside, opens into kitchen/);
  assert.match(await add('dl', 'x=0.2', 'y=5'), /between outside and living, opens into living/);
  assert.match(await add('dy', 'x=7', 'y=3'), /opens into kitchen/);
  assert.match(await add('dh', 'x=3', 'y=12'), /between bedroom and outside, opens into bedroom/);
  const sides = Object.fromEntries(
    (await jsonIn(d, 'summary')).doors.filter(x => /^d[klyh]$/.test(x.id)).map(x => [x.id, x.opensInto]),
  );
  assert.deepEqual(sides, { dk: 'kitchen', dl: 'living', dy: 'kitchen', dh: 'bedroom' });
  // said, it is kept; between two rooms the side is the usual one; the JSON answer carries it
  assert.match(await add('dout', 'x=3', 'y=3', 'side=1'), /between outside and living, opens into outside/);
  const inner = await jsonIn(d, 'add', 'door', 'dd', 'x=5', 'y=11');
  assert.deepEqual(inner.between, ['bedroom', 'hall']);
  assert.equal(inner.opensInto, 'hall');
  assert.equal((await jsonIn(d, 'show', 'dd')).side, 1);
  assert.equal((await jsonIn(d, 'show', 'dk')).side + (await jsonIn(d, 'show', 'dl')).side, 0);
  // a sliding door opens into nothing
  assert.doesNotMatch(await add('ds', 'x=9.8', 'y=6.5', 'opens=slide'), /opens into/);
  await assert.rejects(runIn(d, 'set', 'dk', 'side=in'), /side must be one of 1, -1 \(got "in"\): 1 opens towards/);
});

/** The commands a recipe gives in `backticks`, by their first words, as the words the CLI takes. */
const recipeCommand = (section, start) => {
  const text = fs.readFileSync(new URL('../RECIPES.md', import.meta.url), 'utf8');
  const part = text.slice(text.indexOf(`## ${section}\n`)).split(/\n## /)[0];
  const cmd = [...part.matchAll(/`([^`]+)`/g)].map(m => m[1]).find(c => c.startsWith(start));
  assert.ok(cmd, `the recipe "${section}" has a command that starts with "${start}"`);
  return [...cmd.matchAll(/(?:[^\s"]+|"[^"]*")+/g)].map(m => m[0].replace(/"/g, ''));
};

test('the mezzanine recipe, run as written on the example house, leaves its desk on the slab', async () => {
  const d = path.join(tmp, 'recipe-mezzanine');
  fs.cpSync(SHOWCASE, d, { recursive: true });
  for (const start of ['set office ceilingHeight', 'add object loft', 'place desk-up'])
    await runIn(d, ...recipeCommand('A mezzanine', start));
  const office = await jsonIn(d, 'summary', '--room', 'office');
  const desk = office.objects.find(o => o.id === 'desk-up');
  assert.equal(desk.on, 'loft');
  assert.deepEqual(
    (await jsonIn(d, 'validate')).filter(p => ['desk-up', 'loft'].includes(p.id)),
    [],
  );
  // the picture it gives looks from above the slab at a point over it
  const cam = recipeCommand('A mezzanine', 'render --camera')[2]
    .split(' ')
    .map(p => p.split(',').map(Number));
  const loft = office.objects.find(o => o.id === 'loft');
  const over = ([x, y, z]) => x > loft.x[0] && x < loft.x[1] && y > loft.y[0] && y < loft.y[1] && z > 2.65;
  assert.equal(cam.length, 2);
  assert.ok(cam.every(over), 'it looks from a point over the slab at another, both above its top');
  assert.ok(cam[0][2] > cam[1][2], 'and down, from eye height');
});

test('the playwright-core the error asks for is the one the README names and the CI installs', async () => {
  const file = n => fs.readFileSync(new URL(`../${n}`, import.meta.url), 'utf8');
  assert.match(PLAYWRIGHT, /^\d+\.\d+\.\d+$/);
  for (const f of ['README.md', '.github/workflows/ci.yml', '.github/workflows/release.yml']) {
    const named = [...file(f).matchAll(/playwright-core@([0-9.]+[0-9])/g)].map(m => m[1]);
    assert.ok(named.length, `${f} names a version`);
    assert.deepEqual([...new Set(named)], [PLAYWRIGHT], f);
  }
  process.env.FLOORPLAN3D_PLAYWRIGHT = path.join(tmp, 'no-such-playwright');
  try {
    const { browser } = await import('../src/render.js');
    await assert.rejects(browser(), new RegExp(`npm i playwright-core@${PLAYWRIGHT.replace(/\./g, '\\.')}"`));
  } finally {
    delete process.env.FLOORPLAN3D_PLAYWRIGHT;
  }
});

test('the floor plan recipe, run as written, gives the inside measure the plan prints', async () => {
  const d = path.join(tmp, 'recipe-plan');
  await main(['new-house', 'recipe-plan', d, '--width', '10', '--depth', '20', '--keep-default'], () => {});
  for (const start of [
    'house-set defaults.wallThickness',
    'add living living',
    'add service kitchen',
    'edge living x+',
    'add door d-living',
    'add window w-living',
  ])
    await runIn(d, ...recipeCommand('From a floor plan', start));
  const s = await jsonIn(d, 'summary', '--plan');
  const living = s.rooms.find(r => r.id === 'living');
  assert.deepEqual(living.inside, [4.6, 5]);
  assert.deepEqual(s.doors.find(x => x.id === 'd-living').between, ['outside', 'living']);
  assert.equal(s.doors.find(x => x.id === 'd-living').opensInto, 'living');
  // what is left is what the recipe says validate will point out: the room with no door yet
  assert.deepEqual(
    (await jsonIn(d, 'validate')).map(p => `${p.id} ${p.code}`),
    ['kitchen no-way-in'],
  );
});

test('who cuts whom names each room whole, also with an id a hand-edited file should not have', async () => {
  const d = copyOf('cuts');
  const f = path.join(d, 'scenarios', 'current.json');
  // ">" is not allowed in an id, but a file edited by hand can carry one: the answer still tells the two rooms apart
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replaceAll('"hall"', '"ha>ll"'));
  const moved = (await runIn(d, 'move', 'bedroom', '0.5', '0')).out;
  assert.match(moved, /ha>ll now cuts bedroom \(an L: it takes the overlap\)/);
  assert.match((await runIn(d, 'move', 'bedroom', '-0.5', '0')).out, /ha>ll no longer cuts bedroom/);
});

test('view3d: house-set says how the 3D opens, house shows it, validate tells when its scenario is gone', async () => {
  const d = copyOf('opens');
  await runIn(d, 'copy', 'renovation', 'Renovation');
  await runIn(
    d,
    'house-set',
    'view3d.scenario=renovation',
    'view3d.view=low',
    'view3d.night=true',
    'view3d.labels=false',
    'view3d.camera={"from":[22,-9,20],"to":[5,10,0]}',
  );
  assert.deepEqual((await jsonIn(d, 'house')).house.view3d, {
    scenario: 'renovation',
    view: 'low',
    night: true,
    labels: false,
    camera: { from: [22, -9, 20], to: [5, 10, 0] },
  });
  assert.match(
    (await runIn(d, 'house')).out,
    /^3D opens: scenario renovation · view low · at night · without the names · camera from 22, -9, 20 to 5, 10, 0$/m,
  );
  await assert.rejects(runIn(d, 'house-set', 'view3d.scenario=nope'), /scenario nope does not exist/);
  await assert.rejects(runIn(d, 'house-set', 'view3d={"scenario":"nope"}'), /scenario nope does not exist/);
  await assert.rejects(runIn(d, 'house-set', 'view3d.night=true', '--in-scenario'), /view3d belong to the house/);
  await assert.rejects(runIn(d, 'house-set', 'view3d.view=side'), /one of front, open, low, top/);
  await assert.rejects(runIn(d, 'house-set', 'view3d.camera.to=[5,10]'), /\[x, y, height\]/);
  await assert.rejects(runIn(d, 'house-set', 'view3d.hide=lights'), /layers\.<key>\.hidden=true/);
  // a scenario whose id is digits stays text
  await runIn(d, 'copy', '2030', 'Later');
  await runIn(d, 'house-set', 'view3d.scenario=2030');
  assert.equal((await jsonIn(d, 'house')).house.view3d.scenario, '2030');
  assert.equal((await runIn(d, 'validate')).out.includes('view3d'), false);
  // the scenario goes away: the setting stays, and validate says what the page does with it
  await runIn(d, 'scenario-remove', '2030');
  const told = (await jsonIn(d, 'validate')).find(p => p.path === 'view3d.scenario');
  assert.equal(told.level, 'warning');
  assert.equal(told.code, 'house');
  assert.match(told.msg, /2030 is not a scenario of this house: the 3D page opens on the default one/);
  await runIn(d, 'house-set', 'view3d=');
  assert.equal('view3d' in (await jsonIn(d, 'house')).house, false);
  assert.doesNotMatch((await runIn(d, 'house')).out, /3D opens/);
});

test('--if-version and --note on every kind of change; names like constructor find nothing', async () => {
  const d = copyOf('guards');
  await assert.rejects(runIn(d, 'summary', '--note', 'x'), /summary takes no --if-version or --note/);
  await assert.rejects(
    runIn(d, 'house-set', 'name=X', '--if-version', '5'),
    /house.json changed \(version 0, you had 5\)/,
  );
  assert.equal((await jsonIn(d, 'house-set', 'name=X', '--if-version', '0', '--note', 'new name')).version, 1);
  const hh = await jsonIn(d, 'history', 'house');
  assert.deepEqual([hh.now.version, hh.now.note, hh.now.origin], [1, 'new name', 'cli']);
  await assert.rejects(runIn(d, 'house-set', 'version=3'), /written by the tool/);
  await assert.rejects(runIn(d, 'house-set', '__proto__.x=1'), /invalid path/);
  await assert.rejects(runIn(d, 'house-set', 'constructor=1'), /invalid path/);
  await assert.rejects(runIn(d, 'set', 'bedroom', 'constructor=1'), /no field "constructor"/);
  await assert.rejects(runIn(d, 'set', 'living', 'ceilingHeight=260'), /in metres.*2\.6\?/);
  // restore and remove check the version too, and keep the note
  await runIn(d, 'set', 'table', 'notes=a');
  await assert.rejects(runIn(d, 'restore', 'v1', '--if-version', '1'), /changed \(version 2, you had 1\)/);
  await runIn(d, 'restore', 'v1', '--if-version', '2', '--note', 'undo the note');
  const h = await jsonIn(d, 'history');
  assert.match(h.now.note, /^back to version 1: undo the note/);
  // newest first; without --note, the note is the command line
  assert.equal(h.versions[0].note, 'set table notes=a');
  // a removed scenario: its history still answers, and a copy to its id goes on after its last version
  await runIn(d, 'copy', 'reno', 'Reno');
  await assert.rejects(runIn(d, 'scenario-remove', 'reno', '--if-version', '7'), /version 1, you had 7/);
  await runIn(d, 'scenario-remove', 'reno', '--note', 'not this one');
  assert.deepEqual(
    (await jsonIn(d, 'scenarios', '--removed')).map(x => x.id),
    ['reno'],
  );
  const gone = await jsonIn(d, 'history', '--scenario', 'reno');
  assert.equal(gone.removed, true);
  const again = await jsonIn(d, 'copy', 'reno', 'Reno again');
  assert.equal(again.version, 2);
  assert.match(again.msg, /used before, so it goes on after version 1/);
  // the photo catalog has versions and notes as well
  fs.writeFileSync(
    path.join(d, 'photos', 'photos.json'),
    JSON.stringify({ format: 1, photos: { 'f-01': { file: 'f-01.jpg' } } }),
  );
  await runIn(d, 'describe', 'f-01', 'a sofa', '--note', 'seen on site');
  const ph = await jsonIn(d, 'history', 'photos');
  assert.deepEqual([ph.now.version, ph.now.note], [1, 'seen on site']);
  await assert.rejects(runIn(d, 'describe', 'f-01', 'b', '--if-version', '0'), /version 1, you had 0/);
});

test('a street or sidewalk of house.json takes photos by its id, and the static copy carries them', async () => {
  const d = copyOf('outside-photos'),
    site = path.join(tmp, 'site-outside');
  fs.writeFileSync(path.join(d, 'photos', 'f-01.jpg'), JPEG);
  fs.writeFileSync(
    path.join(d, 'photos', 'photos.json'),
    JSON.stringify({ format: 1, photos: { 'f-01': { file: 'f-01.jpg' } } }),
  );
  await assert.rejects(runIn(d, 'link', 'sidewalk', 'f-01'), /does not exist/);
  await runIn(d, 'house-set', 'surroundings.3.id=sidewalk');
  assert.match((await runIn(d, 'link', 'sidewalk', 'f-01')).out, /f-01 on sidewalk/);
  assert.deepEqual((await jsonIn(d, 'house')).house.surroundings[3].photos, ['f-01']);
  assert.match((await runIn(d, 'photos')).out, /^f-01 +sidewalk/m);
  await jsonIn(d, 'export', '--static', site);
  assert.ok(fs.existsSync(path.join(site, 'photos', 'f-01.jpg')));
  await runIn(d, 'unlink', 'sidewalk', 'f-01');
  assert.equal((await jsonIn(d, 'house')).house.surroundings[3].photos, undefined);
  await assert.rejects(runIn(d, 'house-set', 'surroundings.3.photos=7'), /list/);
});

test('geo puts the plan on the Earth, with Street View links; the static copy leaves it out', async () => {
  const d = copyOf('geo'),
    site = path.join(tmp, 'site-geo');
  await assert.rejects(runIn(d, 'geo'), /no geo/);
  await assert.rejects(runIn(d, 'house-set', 'geo.lat=123'), /geo\.lat goes from -90 to 90/);
  await runIn(d, 'house-set', 'geo.lat=-23.41', 'geo.lon=-51.89');
  const g = await jsonIn(d, 'geo');
  assert.equal(g.corners.length, 4);
  assert.deepEqual([g.corners[0].lat, g.corners[0].lon], [-23.41, -51.89]);
  const p = await jsonIn(d, 'geo', '5', '-3', '--toward', '5,10');
  assert.equal(p.heading, 180, 'from the street, looking at the house');
  assert.match(p.streetView, /map_action=pano&viewpoint=-23\.409973,-51\.889951&heading=180/);
  await runIn(d, 'export', '--static', site);
  assert.doesNotMatch(fs.readFileSync(path.join(site, 'house.json'), 'utf8'), /"geo"/);
});

test('the static copy takes only the photos on show and leaves the notes out', async () => {
  const d = copyOf('static-photos'),
    site = path.join(tmp, 'site-photos');
  for (const f of ['f-01', 'f-02', 'f-03']) fs.writeFileSync(path.join(d, 'photos', f + '.jpg'), JPEG);
  fs.writeFileSync(
    path.join(d, 'photos', 'photos.json'),
    JSON.stringify({
      format: 1,
      photos: {
        'f-01': { file: 'f-01.jpg', source: 'phone' },
        'f-02': { file: 'f-02.jpg' },
        'f-03': { file: 'f-03.jpg', tags: ['discard'] },
      },
    }),
  );
  await runIn(d, 'link', 'living', 'f-01');
  await runIn(d, 'link', 'kitchen', 'f-03');
  await runIn(d, 'set', 'kitchen', 'notes=the price we offered');
  const r = await jsonIn(d, 'export', '--static', site);
  assert.deepEqual(fs.readdirSync(path.join(site, 'photos')).sort(), ['f-01.jpg', 'photos.json']);
  assert.equal(r.photosLeftOut, 2);
  const c = fs.readFileSync(path.join(site, 'scenarios', 'current.json'), 'utf8');
  assert.doesNotMatch(c, /price we offered/);
  assert.doesNotMatch(fs.readFileSync(path.join(site, 'photos', 'photos.json'), 'utf8'), /phone/);
  await runIn(d, 'export', '--static', path.join(tmp, 'site-all'), '--all-photos', '--with-notes');
  assert.match(fs.readFileSync(path.join(tmp, 'site-all', 'scenarios', 'current.json'), 'utf8'), /price we offered/);
  assert.equal(fs.readdirSync(path.join(tmp, 'site-all', 'photos')).length, 4);
});

test('a link that leads out of the house folder counts as outside', t => {
  const d = copyOf('links'),
    out = path.join(tmp, 'outside');
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, 'secret.jpg'), 'x');
  try {
    fs.symlinkSync(out, path.join(d, 'photos', 'away'), 'junction');
  } catch {
    return t.skip('no links here');
  }
  assert.equal(insideFolder(d, 'photos/away/secret.jpg'), null);
  assert.equal(insideFolder(d, '../outside/secret.jpg'), null);
  assert.equal(insideFolder(d, 'photos/none.jpg'), path.join(d, 'photos', 'none.jpg'));
});

test('base --points places the image from two pixels', async () => {
  assert.deepEqual(fromPoints('0,0=0,0;400,0=20,0', { width: 400, height: 200 }), {
    x: 0,
    y: 0,
    width: 20,
    height: 10,
    angle: 0,
  });
  // the image's x runs down the lot: turned 90°, around its centre
  assert.deepEqual(fromPoints('0,0=0,0;400,0=0,20', { width: 400, height: 200 }), {
    x: -15,
    y: 5,
    width: 20,
    height: 10,
    angle: 90,
  });
  assert.throws(() => fromPoints('1,2=3', { width: 1, height: 1 }), /two pixels/);
});

test('a lock left by a process that died is taken over at once', () => {
  const d = copyOf('stale'),
    f = path.join(d, 'scenarios', 'current.json');
  fs.writeFileSync(f + '.lock', JSON.stringify({ pid: 2 ** 22 + 7, host: os.hostname(), token: 'x', at: Date.now() }));
  const t0 = Date.now();
  assert.equal(
    withLock(f, () => 'done'),
    'done',
  );
  assert.ok(Date.now() - t0 < 2000);
  assert.ok(!fs.existsSync(f + '.lock'));
});

test('a broken file is named in the error; render and compare refuse what is not there', async () => {
  const d = copyOf('broken');
  await assert.rejects(runIn(d, 'render', '--level', '7', '--out', path.join(tmp, 'x.jpg')), /no level 7/);
  await assert.rejects(runIn(d, 'compare', 'd-entry', '--out', path.join(tmp, 'y.jpg')), /is a door/);
  await assert.rejects(runIn(d, 'render', '--inside', 'nope'), /nope does not exist/);
  fs.writeFileSync(
    path.join(d, 'photos', 'photos.json'),
    JSON.stringify({ format: 1, photos: { a: { file: 'a.jpg' }, b: { file: 'b.jpg' }, c: { file: 'c.jpg' } } }),
  );
  await assert.rejects(runIn(d, 'sheet', '--all', '--per-page', '2', '--page', '3'), /--page goes from 1 to 2/);
  fs.writeFileSync(path.join(d, 'house.json'), '{ "id": ');
  await assert.rejects(runIn(d, 'summary'), /house\.json is not valid JSON/);
});

test('houses: --default, --remove and new-house --keep-default work on the config only', async () => {
  const cfg = path.join(tmp, 'config.houses.json'),
    was = process.env.FLOORPLAN3D_CONFIG;
  process.env.FLOORPLAN3D_CONFIG = cfg;
  try {
    const say = async (...a) => {
      const l = [];
      await main(a, t => l.push(t));
      return l.join('\n');
    };
    await say('new-house', 'one', path.join(tmp, 'h-one'), '--example');
    await say('new-house', 'two', path.join(tmp, 'h-two'), '--keep-default');
    assert.equal(JSON.parse(fs.readFileSync(cfg, 'utf8')).default, 'one');
    await say('houses', '--default', 'two');
    assert.equal(JSON.parse(fs.readFileSync(cfg, 'utf8')).default, 'two');
    await say('houses', '--remove', 'two');
    const raw = JSON.parse(fs.readFileSync(cfg, 'utf8'));
    assert.deepEqual([raw.houses.map(h => h.id), raw.default], [['one'], undefined]);
    assert.ok(fs.existsSync(path.join(tmp, 'h-two', 'house.json')), 'the folder stays');
    await assert.rejects(say('houses', '--house', 'one'), /works on the config/);
    await assert.rejects(say('houses', '--remove', 'nope'), /not in/);
    // a default that is not one of the houses stops the other commands, but not the ones that repair it
    fs.writeFileSync(cfg, JSON.stringify({ ...JSON.parse(fs.readFileSync(cfg, 'utf8')), default: 'gone' }));
    await assert.rejects(say('summary'), /default is "gone"/);
    assert.match(await say('houses'), /default is "gone"/);
    await say('new-house', 'three', path.join(tmp, 'h-three'), '--keep-default');
    assert.equal(JSON.parse(fs.readFileSync(cfg, 'utf8')).default, 'three', 'a broken default is not kept');
    await say('houses', '--default', 'one');
    assert.equal(JSON.parse(fs.readFileSync(cfg, 'utf8')).default, 'one');
    // a house folder that already exists goes back in (two was taken out above)
    await say('houses', '--add', 'two', path.join(tmp, 'h-two'));
    assert.ok(JSON.parse(fs.readFileSync(cfg, 'utf8')).houses.some(h => h.id === 'two'));
    await assert.rejects(say('houses', '--add', 'two', path.join(tmp, 'h-two')), /already in/);
    await assert.rejects(say('houses', '--add', 'four', tmp), /no house\.json/);
  } finally {
    if (was === undefined) delete process.env.FLOORPLAN3D_CONFIG;
    else process.env.FLOORPLAN3D_CONFIG = was;
  }
});

test('the command example in AGENTS.md runs and does what it says', async () => {
  const md = fs.readFileSync(new URL('../AGENTS.md', import.meta.url), 'utf8');
  const code = md
    .match(/```js\n(\/\/ src\/commands\/example\.js[\s\S]*?)```/)[1]
    .replace(
      /'\.\.\/(\w+)\.js'/g,
      (_, f) => `'${pathToFileURL(fileURLToPath(new URL(`../src/${f}.js`, import.meta.url))).href}'`,
    );
  const file = path.join(tmp, 'example-command.mjs');
  fs.writeFileSync(file, code);
  const [cmd] = (await import(pathToFileURL(file).href)).default;
  assert.equal(cmd.writes, true);
  const d = copyOf('agents-example'),
    h = openFolder(d);
  let said = '';
  cmd.run({
    args: ['2.9'],
    opts: { type: 'private' },
    change: fn => h.change('current', fn),
    done: msg => (said = msg),
  });
  const items = h.scenario('current').items;
  assert.equal(said, 'ceiling 2.9');
  for (const i of items) assert.equal(i.ceilingHeight === 2.9, i.type === 'private', `${i.id} (${i.type})`);
});

test('edges as summary gives them, known floors, busy files, photo links on restore, scenario nulls', async () => {
  const d = copyOf('more-guards');
  // x0 x1 y0 y1, as summary prints them, instead of centre and size
  await runIn(d, 'add', 'object', 'box', 'x0=6', 'x1=7', 'y0=4', 'y1=4.5');
  assert.deepEqual((({ x, y, w, h }) => [x, y, w, h])(await jsonIn(d, 'show', 'box')), [6.5, 4.25, 1, 0.5]);
  await runIn(d, 'set', 'box', 'x1=7.5');
  assert.deepEqual((({ x, w }) => [x, w])(await jsonIn(d, 'show', 'box')), [6.75, 1.5], 'the other edges stay');
  await assert.rejects(runIn(d, 'set', 'box', 'x=1', 'x0=2'), /not both/);
  await assert.rejects(runIn(d, 'add', 'object', 'b2', 'x0=6', 'x1=7'), /needs all four/);
  // a floor that is not a material is refused, with the keys there are
  await assert.rejects(runIn(d, 'set', 'kitchen', 'floor=tiles'), /no material "tiles".*did you mean "tile"/);
  await assert.rejects(
    runIn(d, 'add', 'private', 'study', 'x0=1', 'x1=2', 'y0=14', 'y1=15', 'floor=marble'),
    /no material/,
  );
  // another process holding the file: busy, exit code 5
  const f = path.join(d, 'scenarios', 'current.json');
  fs.writeFileSync(f + '.lock', JSON.stringify({ pid: process.pid, host: os.hostname(), token: 't', at: Date.now() }));
  try {
    const busy = await spawn(['set', 'kitchen', 'notes=x', '--folder', d], { FLOORPLAN3D_LOCK_WAIT: '0.3' });
    assert.equal(busy.code, 5, busy.stderr);
    assert.match(busy.stderr, /is busy/);
  } finally {
    fs.rmSync(f + '.lock', { force: true });
  }
  // restore keeps the photo links of now, and says so; --with-photos brings back those of then
  fs.writeFileSync(
    path.join(d, 'photos', 'photos.json'),
    JSON.stringify({ format: 1, photos: { 'f-01': { file: 'f-01.jpg' } } }),
  );
  const before = (await jsonIn(d, 'history')).now.version;
  await runIn(d, 'link', 'kitchen', 'f-01');
  assert.match((await runIn(d, 'restore', `v${before}`)).out, /1 item\(s\) kept the photo links they have now/);
  assert.deepEqual((await jsonIn(d, 'show', 'kitchen')).photos, ['f-01']);
  assert.equal((await jsonIn(d, 'restore', `v${before}`, '--with-photos')).relinked, 1);
  assert.equal((await jsonIn(d, 'show', 'kitchen')).photos, undefined);
  // in a scenario, an empty value takes the house's setting away there (null), leaving house.json as it is
  await runIn(d, 'house-set', 'defaults.parapet=1.2', '--in-scenario');
  await runIn(d, 'house-set', 'defaults.parapet=', '--in-scenario');
  const sc = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.equal(sc.house.defaults.parapet, null);
  // the same for a layer of the scenario's own, in a house with no layers: it was refused as "not an object"
  await runIn(d, 'house-set', 'layers.shed={"name":"Shed"}', '--in-scenario');
  await runIn(d, 'house-set', 'layers.shed=', '--in-scenario');
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).house.layers.shed, null);
  // copy checks the version of what it copies
  const now = (await jsonIn(d, 'history')).now.version;
  await assert.rejects(
    runIn(d, 'copy', 'reno', 'Reno', '--if-version', String(now - 1)),
    new RegExp(`you had ${now - 1}`),
  );
  assert.equal((await jsonIn(d, 'copy', 'reno', 'Reno', '--if-version', String(now))).ok, true);
});

test('the outputs in the README are what the CLI prints', async () => {
  const md = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const d = path.join(tmp, 'readme');
  fs.cpSync(SHOWCASE, d, { recursive: true });
  const sum = md.split('`summary` gives the plan as text')[1].split('```\n')[1];
  // the README cuts each part to its first items (two rooms, one of the rest) and says how many more there are
  const cut = [];
  let part = null;
  const close = () => {
    if (!part) return;
    const keep = part.title === 'rooms:' ? 2 : 1;
    cut.push(part.title, ...part.items.slice(0, keep));
    if (part.items.length > keep) cut.push(`  … ${part.items.length - keep} more`);
  };
  for (const line of (await runIn(d, 'summary')).out.trim().split('\n')) {
    if (line.startsWith('  ')) part.items.push(line);
    else if (line.endsWith(':')) {
      close();
      part = { title: line, items: [] };
    } else cut.push(line);
  }
  close();
  assert.equal(cut.join('\n'), sum.trim());
  const session = md.match(/```\n(\$ node bin\/cli\.js validate\n[\s\S]*?)```/)[1];
  const steps = session.split(/^\$ node bin\/cli\.js /m).filter(Boolean);
  assert.ok(steps.length >= 3);
  for (const s of steps) {
    const [cmd, ...want] = s.trimEnd().split('\n');
    assert.equal((await runIn(d, ...cmd.split(' '))).out.trim(), want.join('\n').trim(), cmd);
  }
});

test('a shared wall measured from inside moves the rooms beyond it; the config and the history say what they hold', async () => {
  const d = copyOf('round-5');
  await runIn(d, 'align', '--apply');
  // the kitchen shares its y+ side with the bathroom and the laundry: the wall moves, and both follow it
  const r = await jsonIn(d, 'edge', 'kitchen', 'y+', '4.1', '--inside');
  assert.deepEqual(r.movedAlong.sort(), ['bathroom', 'laundry']);
  const s = await jsonIn(d, 'summary');
  assert.equal(s.rooms.find(x => x.id === 'kitchen').inside[1], 4.1);
  for (const id of ['bathroom', 'laundry']) assert.equal(s.rooms.find(x => x.id === id).y[0], r.at, id);
  // the photo catalog comes back from its history
  fs.writeFileSync(
    path.join(d, 'photos', 'photos.json'),
    JSON.stringify({ format: 1, photos: { 'f-01': { file: 'f-01.jpg' } } }),
  );
  await runIn(d, 'describe', 'f-01', 'first');
  await runIn(d, 'describe', 'f-01', 'second');
  await runIn(d, 'restore', 'photos', 'v1');
  assert.equal((await jsonIn(d, 'photos'))[0].description, 'first');
  // why a scenario was removed shows in its history; a copy has its date
  await runIn(d, 'copy', 'reno', 'Reno');
  const copied = (await jsonIn(d, 'history', '--scenario', 'reno')).now;
  assert.match(copied.updated, /^\d{4}-\d\d-\d\dT/);
  assert.equal(copied.origin, 'copy');
  await runIn(d, 'scenario-remove', 'reno', '--note', 'not now');
  assert.match(JSON.stringify((await jsonIn(d, 'history', '--scenario', 'reno')).versions), /not now/);
  // an option for another kind of export is refused, not left out
  await assert.rejects(runIn(d, 'export', '--dxf', path.join(tmp, 'p.dxf'), '--level', '3'), /--level goes with --svg/);
  await assert.rejects(runIn(d, 'export', '--svg', path.join(tmp, 'p.svg'), '--all-photos'), /goes with --static/);
  // an option that took the command's name as its value: no command, an error
  assert.equal((await spawn(['--house', 'validate'])).code, 1);
  // only an image goes under the plan: a static copy takes that file along
  await assert.rejects(
    runIn(d, 'house-set', 'baseImage={"file":"scenarios/current.json","x":0,"y":0,"width":5,"height":5}'),
    /JPEG, PNG or WebP/,
  );
  // a house change the rooms do not fit is refused, like a room bigger than the lot
  await assert.rejects(runIn(d, 'house-set', 'lot.width=3'), /bigger than the lot/);
});

test('config: tools by a relative path are found next to it, allowedHosts is a list', () => {
  const f = path.join(tmp, 'cfg-tools.json');
  fs.writeFileSync(f, JSON.stringify({ houses: [], playwright: './pw/playwright-core', ffmpeg: 'ffmpeg' }));
  const c = readConfig(f);
  assert.equal(c.playwright, path.join(tmp, 'pw', 'playwright-core'));
  assert.equal(c.ffmpeg, 'ffmpeg', 'a bare name stays a name, found on the PATH');
  fs.writeFileSync(f, JSON.stringify({ houses: [], allowedHosts: 'plans.example.org' }));
  assert.throws(() => readConfig(f), /allowedHosts is a list/);
});

test('a lock with this process number that this process does not hold is left over after 2 minutes', () => {
  const d = copyOf('same-pid'),
    f = path.join(d, 'scenarios', 'current.json');
  fs.writeFileSync(f + '.lock', JSON.stringify({ pid: process.pid, host: os.hostname(), token: 'old', at: 0 }));
  const old = new Date(Date.now() - 10 * 60000);
  fs.utimesSync(f + '.lock', old, old);
  const t0 = Date.now();
  assert.equal(
    withLock(f, () => 'done'),
    'done',
  );
  assert.ok(Date.now() - t0 < 2000);
});

test('a lock whose holder just finished is not taken from the next one, not even for a moment', () => {
  const f = path.join(tmp, 'counter.json'),
    lock = f + '.lock',
    GONE = 999999991,
    NEXT = 999999992,
    holder = (pid, token) => JSON.stringify({ pid, host: os.hostname(), token, at: 0 });
  fs.writeFileSync(lock, holder(GONE, 'first'));
  const { kill } = process,
    { renameSync, rmSync } = fs,
    touched = [];
  let asked = 0;
  // the lock is read while the first process has it; by the time that process is looked for, it has finished and
  // gone, and the next one holds the lock
  process.kill = pid => {
    if (pid === GONE) {
      fs.writeFileSync(lock, holder(NEXT, 'second'));
      throw Object.assign(new Error('gone'), { code: 'ESRCH' });
    }
    if (++asked === 3) rmSync(lock); // the next one finishes too
    return true;
  };
  const held = () => fs.existsSync(lock) && JSON.parse(fs.readFileSync(lock, 'utf8')).token === 'second';
  fs.renameSync = (a, b) => (a === lock && held() && touched.push('moved'), renameSync(a, b));
  fs.rmSync = (a, o) => (a === lock && held() && touched.push('removed'), rmSync(a, o));
  try {
    assert.equal(
      withLock(f, () => asked),
      3,
    );
  } finally {
    process.kill = kill;
    Object.assign(fs, { renameSync, rmSync });
  }
  assert.deepEqual(touched, []);
  assert.deepEqual(
    fs.readdirSync(tmp).filter(x => x.startsWith('counter.json.')),
    [],
  );
});

test('furniture lists kinds and presets; place puts a piece against a wall, facing into the room', async () => {
  const d = copyOf('furnish');
  const list = await jsonIn(d, 'furniture');
  assert.ok(list.kinds.some(k => k.kind === 'bed') && list.presets.some(p => p.preset === 'bed-queen'));
  assert.ok((await jsonIn(d, 'furniture', '--layer', 'cameras')).kinds.every(k => k.layer === 'cameras'));
  await assert.rejects(runIn(d, 'furniture', 'bedd'), /did you mean bed/);
  // bedroom: x 0.2–5 (outer wall at x-, a shared one at x+), y 8–12 (shared at y-, outer at y+); walls 15 cm
  const bed = await jsonIn(d, 'place', 'bed', 'bed-queen', 'room=bedroom', 'wall=y+');
  assert.equal(bed.facing, 'y-');
  assert.deepEqual(bed.x, [1.738, 3.388]);
  assert.deepEqual(bed.y, [9.9, 12]);
  const wr = await jsonIn(d, 'place', 'wr', 'wardrobe', 'room=bedroom', 'wall=x+', 'at=start');
  assert.equal(wr.facing, 'x-');
  assert.deepEqual(wr.x, [4.325, 4.925], 'its back on the inner face of the shared wall');
  assert.deepEqual(wr.y, [8.075, 9.875], 'from the corner');
  assert.deepEqual(wr.overlaps, []);
  const ns = await jsonIn(d, 'place', 'ns', 'nightstand', 'room=bedroom', 'wall=y+', 'at=1.3');
  assert.deepEqual(ns.overlaps, [{ id: 'bed', cm: 26 }]);
  const n2 = await jsonIn(d, 'place', 'ns2', 'nightstand', 'room=bedroom', 'wall=y+', 'x=4');
  assert.deepEqual(n2.x, [3.75, 4.25], 'x= on a y wall is its centre along it');
  assert.deepEqual(n2.y, [11.6, 12]);
  const sh = await jsonIn(d, 'place', 'sh', 'shower', 'room=living', 'wall=y-', 'x=1.2');
  assert.deepEqual(sh.covers, ['w-living'], 'its riser would come out of the window');
  assert.deepEqual((await jsonIn(d, 'place', 'sh', 'shower', 'room=living', 'wall=y-', 'at=end')).covers, []);
  await assert.rejects(runIn(d, 'show', 'lamp'), /does not exist/);
  await jsonIn(d, 'place', 'lamp', 'pendant', 'room=bedroom');
  const l = JSON.parse((await runIn(d, 'show', 'lamp')).out);
  assert.equal(l.z, 1.9, 'a pendant hangs from the ceiling (2.8 less its 0.9)');
  assert.deepEqual([l.x, l.y], [2.563, 10.038]);
  // placed again: moves, keeps its name
  await runIn(d, 'set', 'wr', 'name=Wardrobe');
  await jsonIn(d, 'place', 'wr', 'wardrobe', 'room=bedroom', 'wall=y-', 'at=end', 'across=2.4');
  const w2 = JSON.parse((await runIn(d, 'show', 'wr')).out);
  assert.equal(w2.name, 'Wardrobe');
  assert.equal(w2.facing, undefined, 'y+ is the default: not kept');
  assert.deepEqual([w2.w, w2.h], [2.4, 0.6]);
  await assert.rejects(runIn(d, 'place', 'x', 'wardrobe'), /say where/);
  await assert.rejects(runIn(d, 'place', 'x', 'wardrobe', 'room=bedroom', 'w=2'), /across= deep=/);
  await assert.rejects(runIn(d, 'place', 'living', 'sofa', 'room=bedroom'), /is a living, not an object/);
  assert.match((await runIn(d, 'items', '--layer', 'lights')).out, /^lamp .*\[pendant z 1\.9 lights\]/);
});

test('a group moves and turns as one; an id in it moves alone unless --group', async () => {
  const d = copyOf('groups');
  await runIn(d, 'place', 'bar', 'bar', 'room=kitchen', 'wall=y+');
  await runIn(d, 'place', 'stool', 'stool', 'room=kitchen', 'x=7.4', 'y=6.9');
  assert.match((await runIn(d, 'group', 'bar-set', 'bar', 'stool')).out, /in group bar-set/);
  assert.deepEqual(await jsonIn(d, 'group'), { 'bar-set': ['bar', 'stool'] });
  const at = async id => JSON.parse((await runIn(d, 'show', id)).out);
  const [b0, s0] = [await at('bar'), await at('stool')];
  await runIn(d, 'move', 'bar-set', '0.5', '0');
  assert.deepEqual([(await at('bar')).x, (await at('stool')).x], [b0.x + 0.5, s0.x + 0.5]);
  await runIn(d, 'move', 'stool', '0', '-0.2');
  assert.equal((await at('bar')).y, b0.y, 'an id moves alone');
  await runIn(d, 'move', 'stool', '0', '0.2', '--group');
  assert.equal((await at('bar')).y, r3(b0.y + 0.2), '--group moves its group');
  await runIn(d, 'turn', 'bar-set', '180');
  const b2 = await at('bar');
  assert.equal(b2.facing, 'y+', 'a bar on the y+ wall faced y-; half a turn faces it y+');
  assert.ok((await at('stool')).y > b2.y, 'the stool, in front of the bar (lower y), went to the other side');
  await assert.rejects(runIn(d, 'move', 'nothing', '1', '1'), /no item or group/);
  await assert.rejects(runIn(d, 'group', 'Bar Set', 'bar'), /lowercase/);
  await assert.rejects(runIn(d, 'group', 'g', 'kitchen'), /only objects/);
  await runIn(d, 'ungroup', 'bar-set');
  assert.deepEqual(await jsonIn(d, 'group'), {});
});

test('set and add refuse a field that would make another item; set turns a room given by its edges', async () => {
  const d = copyOf('fields');
  await assert.rejects(runIn(d, 'set', 'living', 'id=salon'), /an id does not change/);
  await assert.rejects(
    runIn(d, 'add', 'living', 'r3', 'x0=1', 'x1=2', 'y0=14', 'y1=15', 'type=door'),
    /the type is the first word/,
  );
  await assert.rejects(runIn(d, 'show', 'r3'), /does not exist/);
  // the same type said twice is no harm
  await runIn(d, 'add', 'living', 'r3', 'x0=1', 'x1=2', 'y0=14', 'y1=15', 'type=living');
  // turned and given by its edges in one go: the edges are the ones asked for
  await runIn(d, 'set', 'living', 'rot=90', 'x0=0.2', 'x1=5', 'y0=3', 'y1=8');
  const s = (await jsonIn(d, 'summary')).rooms.find(r => r.id === 'living');
  assert.deepEqual(
    [s.x, s.y],
    [
      [0.2, 5],
      [3, 8],
    ],
  );
  assert.equal((await show2(d, 'living')).rot, 90);
  // what is off the plan says so in the list
  await runIn(d, 'set', 'table', 'onPlan=false');
  assert.match((await runIn(d, 'items', '--type', 'object')).out, /^table .*\[off the plan\]$/m);
  // a default material is set whole, like any other
  await runIn(d, 'house-set', 'materials.wall={"name":"Wall","color":"#eeeeee"}');
  assert.deepEqual((await jsonIn(d, 'house')).house.materials.wall, { name: 'Wall', color: '#eeeeee' });
});
const show2 = async (d, id) => JSON.parse((await runIn(d, 'show', id)).out);

test('edge --inside carries the door on the wall once, and a room open to it comes along', async () => {
  const d = copyOf('tape-door');
  // the wall between living and bedroom (y=8) has d-bedroom on it: a tape correction of a few centimetres
  const r = await runIn(d, 'edge', 'living', 'y+', '5.03', '--inside');
  assert.match(r.out, /bedroom moved along/);
  assert.equal(r.out.match(/d-bedroom/g).length, 1, 'carried once');
  const wall = (await jsonIn(d, 'summary')).rooms.find(x => x.id === 'living').y[1];
  assert.equal((await show2(d, 'd-bedroom')).y, wall, 'the door is on the wall');
  assert.ok(!(await runIn(d, 'validate').catch(e => ({ out: e.message }))).out.includes('d-bedroom'));
  // living is open to the kitchen: no wall between them, and still one line
  assert.match((await runIn(d, 'edge', 'living', 'x+', '4.5', '--inside')).out, /kitchen moved along/);
  const rooms = (await jsonIn(d, 'summary')).rooms;
  assert.equal(rooms.find(x => x.id === 'kitchen').x[0], rooms.find(x => x.id === 'living').x[1]);
});

test('place in an L-shaped room, placed again, turned, and what it refuses', async () => {
  const d = copyOf('place-l');
  // a closet takes the x+ y+ corner of the bedroom (x 0.2–5, y 8–12)
  await runIn(d, 'add', 'private', 'closet', 'x0=3.5', 'x1=5', 'y0=10.5', 'y1=12');
  const bed = await jsonIn(d, 'place', 'bed', 'bed-queen', 'room=bedroom', 'wall=y+');
  assert.ok(bed.x[1] <= 3.5, 'on the part of the wall the bedroom still has');
  assert.match(bed.msg, /closet takes the rest/);
  assert.deepEqual(bed.overlaps, []);
  const rug = await jsonIn(d, 'place', 'rug', 'rug', 'room=bedroom');
  assert.ok(rug.x[1] <= 3.5 || rug.y[1] <= 10.5, 'the middle is the middle of its own floor');
  // placed again: the size it was given stays, with the name of the kind or of another preset of it
  await jsonIn(d, 'place', 'bed', 'bed-queen', 'room=bedroom', 'wall=x-', 'across=1.4');
  const again = await jsonIn(d, 'place', 'bed', 'bed', 'room=bedroom', 'wall=x-');
  assert.deepEqual([again.changed, again.x, again.y], [false, [0.2, 2.3], [9.338, 10.738]]);
  // a lamp keeps hanging from the ceiling of the room it goes to; a piece keeps the height it was hung at
  await jsonIn(d, 'place', 'lamp', 'pendant', 'room=bedroom');
  assert.equal((await jsonIn(d, 'place', 'lamp', 'pendant', 'room=living')).z, 1.9);
  await jsonIn(d, 'place', 'tv', 'tv', 'room=living', 'wall=y-', 'z=1.1');
  assert.equal((await jsonIn(d, 'place', 'tv', 'tv', 'room=living', 'wall=x-')).z, 1.1);
  // another kind under the same id starts over: no height left from the piece it was
  const sofa = await jsonIn(d, 'place', 'tv', 'sofa', 'room=living', 'wall=x-');
  assert.deepEqual([sofa.z, sofa.height], [0, 0.9]);
  assert.equal((await show2(d, 'tv')).z, undefined);
  // its side against the wall: facing= turns the front, and the box turns with it
  const side = await jsonIn(d, 'place', 'sf', 'sofa', 'room=living', 'wall=x-', 'facing=y+');
  assert.deepEqual([side.x, r3(side.y[1] - side.y[0])], [[0.2, 2.3], 0.95]);
  // off the grid, without a wall
  await jsonIn(d, 'place', 'ch', 'armchair', 'room=living', 'x=2', 'y=5', 'rot=45');
  assert.equal((await show2(d, 'ch')).rot, 45);
  for (const [args, why] of [
    [['room=living', 'at=start'], /at= goes with wall=/],
    [['room=living', 'wall=x-', 'at=middle'], /at= is start, center, end, or metres/],
    [['room=living', 'wall=x-', 'rot=45'], /rot= does not go with wall=/],
    [['room=living', 'wall=x-', 'x=3'], /wall=x- already says x/],
    [['room=living', 'wall=x-', 'at=1', 'y=4'], /at= or y=, not both/],
    [['room=table'], /table is an object: room= is a room or an outdoor area/],
  ])
    await assert.rejects(runIn(d, 'place', 'a', 'sofa', ...args), why);
  await assert.rejects(
    runIn(d, 'place', 'a', 'corner-sofa', 'room=living', 'wall=x-', 'corner=x+'),
    /the end an L sofa turns at is beside its front/,
  );
  // a kind says the states it can be in
  assert.deepEqual((await jsonIn(d, 'furniture', 'dishwasher')).states, ['open']);
  assert.match((await runIn(d, 'furniture', 'dishwasher')).out, /states: open \(set <id> open=true\)/);
});

test('--help alone, an empty option, and names like constructor', async () => {
  const d = copyOf('names');
  assert.match((await runIn(d, '--help')).out, /^ai-floorplan-3d <command>/);
  assert.equal((await jsonIn(d, 'validate', '--help')).ok, true);
  for (const k of ['scenario', 'house', 'folder'])
    await assert.rejects(
      main(['summary', `--${k}=`, ...(k === 'folder' ? [] : ['--folder', d])], () => {}),
      new RegExp(`--${k} is empty`),
    );
  assert.equal((await show2(d, 'table')).notes, '', 'nothing was written');
  await assert.rejects(
    runIn(d, 'model-add', 'x.glb', 'k', '--note', 'hi'),
    /model-add takes no --if-version or --note/,
  );
  await assert.rejects(runIn(d, 'models', 'constructor'), /no model "constructor"/);
  await assert.rejects(runIn(d, 'describe', '__proto__', 'x'), /no photo __proto__/);
  await assert.rejects(runIn(d, 'photos', '--room', 'livng'), /did you mean living/);
  await assert.rejects(runIn(d, 'move', 'tostring', '1', '0'), /no item or group "tostring"/);
  // a group may be called anything, and the commands that read the groups go on working
  await runIn(d, 'group', 'constructor', 'table');
  assert.match((await runIn(d, 'group')).out, /^constructor +1 objects/);
  await runIn(d, 'turn', 'constructor');
  await runIn(d, 'ungroup', 'constructor');
  assert.equal((await show2(d, 'table')).group, undefined);
});

test('adding a house keeps the one in use; new-house never writes over a plan', async () => {
  const cfg = path.join(tmp, 'config.keep.json'),
    was = process.env.FLOORPLAN3D_CONFIG;
  process.env.FLOORPLAN3D_CONFIG = cfg;
  try {
    const say = async (...a) => {
      const l = [];
      await main(a, t => l.push(t));
      return l.join('\n');
    };
    const used = () => JSON.parse(fs.readFileSync(cfg, 'utf8')).default;
    // one house and no "default": it is the one every command uses, without being named
    const a = copyOf('keep-a'),
      b = copyOf('keep-b'),
      alone = () => fs.writeFileSync(cfg, JSON.stringify({ houses: [{ id: 'a', folder: a }] }));
    alone();
    await say('houses', '--add', 'b', b);
    assert.equal(used(), 'a');
    alone();
    await say('new-house', 'c', path.join(tmp, 'keep-c'), '--keep-default');
    assert.equal(used(), 'a');
    await say('new-house', 'e', path.join(tmp, 'keep-e'));
    assert.equal(used(), 'e', 'without --keep-default the new house is the one in use');
    // a house that lost its house.json still has its plan and its history
    const lost = copyOf('keep-lost'),
      plan = path.join(lost, 'scenarios', 'current.json'),
      before = fs.readFileSync(plan, 'utf8');
    fs.rmSync(path.join(lost, 'house.json'));
    await assert.rejects(say('new-house', 'lost', lost), /already holds the scenarios of a house/);
    await assert.rejects(say('new-house', 'lost', lost, '--example'), /already holds the scenarios of a house/);
    assert.equal(fs.readFileSync(plan, 'utf8'), before);
    // the example goes into an empty folder only; a plain new house may share a folder with other files
    const busy = path.join(tmp, 'keep-busy');
    fs.mkdirSync(busy);
    fs.writeFileSync(path.join(busy, 'notes.txt'), 'measurements');
    await assert.rejects(say('new-house', 'busy', busy, '--example'), /is not empty/);
    await say('new-house', 'busy', busy);
    assert.equal(fs.readFileSync(path.join(busy, 'notes.txt'), 'utf8'), 'measurements');
  } finally {
    if (was === undefined) delete process.env.FLOORPLAN3D_CONFIG;
    else process.env.FLOORPLAN3D_CONFIG = was;
  }
});

test('a photo moves between a room and a street; a video named to import is left out', async () => {
  const d = copyOf('street-photos');
  fs.writeFileSync(
    path.join(d, 'photos', 'photos.json'),
    JSON.stringify({ format: 1, photos: { 'f-01': { file: 'f-01.jpg' } } }),
  );
  await runIn(d, 'house-set', 'surroundings.3.id=sidewalk');
  await runIn(d, 'link', 'sidewalk', 'f-01');
  const street = async () => (await jsonIn(d, 'house')).house.surroundings[3].photos;
  assert.match((await runIn(d, 'move-photo', 'f-01', 'sidewalk', 'living')).out, /f-01: sidewalk → living/);
  assert.deepEqual([await street(), (await show2(d, 'living')).photos], [undefined, ['f-01']]);
  await runIn(d, 'move-photo', 'f-01', 'living', 'sidewalk');
  assert.deepEqual([await street(), (await show2(d, 'living')).photos], [['f-01'], []]);
  await assert.rejects(runIn(d, 'move-photo', 'f-01', 'kitchen', 'sidewalk'), /kitchen does not have f-01/);
  await assert.rejects(runIn(d, 'move-photo', 'f-01', 'sidewalk', 'nowhere'), /nowhere does not exist/);
  assert.deepEqual(await street(), ['f-01'], 'a move that fails takes nothing away');
  // a stale --if-version is refused before anything is written, in either direction
  await assert.rejects(
    runIn(d, 'move-photo', 'f-01', 'sidewalk', 'living', '--if-version', '0'),
    /the scenario changed \(version \d+, you had 0\)/,
  );
  assert.deepEqual([await street(), (await show2(d, 'living')).photos], [['f-01'], []], 'nothing moved');
  await runIn(d, 'move-photo', 'f-01', 'sidewalk', 'living');
  await assert.rejects(
    runIn(d, 'move-photo', 'f-01', 'living', 'sidewalk', '--if-version', '0'),
    /the scenario changed \(version \d+, you had 0\)/,
  );
  assert.deepEqual([await street(), (await show2(d, 'living')).photos], [undefined, ['f-01']], 'nor back');
  await runIn(d, 'move-photo', 'f-01', 'living', 'sidewalk');
  // a video is not a photo: frames pulls photos from it
  const clip = path.join(tmp, 'clip.mp4');
  fs.writeFileSync(clip, 'not really a video');
  const r = await jsonIn(d, 'import', clip);
  assert.deepEqual([r.imported, r.skipped.map(s => s.why)], [[], ['a video: frames pulls photos from it']]);
});

test('the small print of add, set, place and import: what is refused says what to give instead', async () => {
  const d = copyOf('small-print');
  // a door and a window are not boxes
  await assert.rejects(runIn(d, 'set', 'd-bedroom', 'x0=1.5'), /a door is its centre on the wall and its width/);
  await assert.rejects(
    runIn(d, 'add', 'door', 'dx', 'x0=1', 'x1=2', 'y0=11.95', 'y1=12.05'),
    /a door is its centre on the wall and its width/,
  );
  await assert.rejects(
    runIn(d, 'add', 'window', 'wx', 'room=living', 'wall=x-', 'x0=1', 'x1=2', 'y0=3', 'y1=4'),
    /a window is told along its wall/,
  );
  // a door turned 45° needs a drawn wall that goes that way; a count is a whole number; an angle is not centimetres
  const turned = await jsonIn(d, 'set', 'd-bedroom', 'rot=45');
  assert.match(JSON.stringify(turned.problems), /turned 45°, it needs a drawn wall/);
  await runIn(d, 'set', 'd-bedroom', 'rot=180');
  await runIn(d, 'place', 'wr', 'wardrobe', 'room=bedroom', 'wall=x+');
  await assert.rejects(runIn(d, 'set', 'wr', 'opens=slide', 'leaves=2.5'), /leaves is a whole number/);
  await runIn(d, 'set', 'wr', 'opens=slide', 'leaves=3');
  await assert.rejects(
    runIn(d, 'add', 'object', 'cam', 'kind=camera', 'x=1', 'y=13', 'w=0.1', 'h=0.1', 'fov=400'),
    /fov is in degrees, from 1 to 360 \(got 400\)$/,
  );
  // a light's own strength is a factor, not a length: no guess of centimetres
  await assert.rejects(
    runIn(d, 'add', 'object', 'spot', 'kind=light', 'x=1', 'y=13', 'w=0.3', 'h=0.3', 'z=2.5', 'brightness=30'),
    /brightness is a factor of the usual light, from 0\.05 to 5 \(got 30\)$/,
  );
  await runIn(d, 'add', 'object', 'spot', 'kind=light', 'x=1', 'y=13', 'w=0.3', 'h=0.3', 'z=2.5', 'brightness=0.3');
  assert.equal((await jsonIn(d, 'show', 'spot')).brightness, 0.3);
  await assert.rejects(runIn(d, 'set', 'bedroom', 'ceilingHeight=280'), /ceilingHeight is in metres.*: 2\.8\?/);
  // the word after history and restore
  await assert.rejects(runIn(d, 'restore', 'scenario', 'v1'), /"scenario" is not something with versions here/);
  await assert.rejects(runIn(d, 'group', '--note', 'x'), /group without ids only lists/);
  // a piece against the wall where a door is: place says so (a rug is walked over)
  const wr = await jsonIn(d, 'place', 'sf', 'wardrobe', 'room=living', 'wall=y+', 'at=1.0');
  assert.deepEqual(wr.blocks, ['d-bedroom']);
  assert.match(wr.msg, /in the way of door d-bedroom/);
  assert.deepEqual((await jsonIn(d, 'place', 'sf', 'wardrobe', 'room=living', 'wall=y+', 'at=end')).blocks, []);
  assert.deepEqual((await jsonIn(d, 'place', 'mat', 'rug', 'room=living', 'wall=y+', 'at=1.2')).blocks, []);
  // a file edited by hand: the commands that say what is wrong with it still run
  const f = path.join(d, 'scenarios', 'current.json'),
    raw = JSON.parse(fs.readFileSync(f, 'utf8'));
  raw.items.push(null, { name: 'No id', type: 'object', x: 1, y: 1, w: 1, h: 1 });
  fs.writeFileSync(f, JSON.stringify(raw));
  const v = await runIn(d, 'validate');
  assert.equal(v.code, 2);
  assert.match(v.out, /an item is not an object/);
  assert.match(v.out, /item without id/);
  assert.match((await runIn(d, 'items')).out, /^\(no id\) +object/m);
});
