// The CLI on temporary copies of the example house, with a temporary config: never touches real data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main, parse, GLOBAL } from '../bin/cli.js';
import { readConfig } from '../src/house.js';

const CLI = fileURLToPath(new URL('../bin/cli.js', import.meta.url));
const EXAMPLE = fileURLToPath(new URL('../examples/example-house', import.meta.url));
let tmp, dir, oldConfig;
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
  // every command that reads the config reads this one
  oldConfig = process.env.FLOORPLAN3D_CONFIG;
  process.env.FLOORPLAN3D_CONFIG = path.join(tmp, 'config.json');
});
after(() => {
  if (oldConfig === undefined) delete process.env.FLOORPLAN3D_CONFIG;
  else process.env.FLOORPLAN3D_CONFIG = oldConfig;
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('options: --k=v, booleans never take the next word, did-you-mean', async () => {
  assert.deepEqual(parse(['items', '--type=door'], { ...GLOBAL, type: 'text' }).opts.type, 'door');
  const p = parse(['show', '--json', 'table'], GLOBAL);
  assert.equal(p.opts.json, true);
  assert.deepEqual(p.args, ['show', 'table']);
  assert.throws(() => parse(['summary', '--scenaro', 'x'], GLOBAL), /did you mean --scenario/);
  assert.throws(() => parse(['align', '--tol', 'abc'], { ...GLOBAL, tol: 'number' }), /number/);
  assert.equal((await json('items', '--type=door')).length, 3);
});

test('arguments: too few and too many say the usage', async () => {
  await assert.rejects(run('show'), /missing arguments.*show <id>/);
  await assert.rejects(run('show', 'a', 'b'), /too many arguments/);
  await assert.rejects(run('shwo', 'table'), /did you mean show/);
});

test('summary, items, area', async () => {
  assert.match(await run('summary'), /Example house/);
  assert.equal((await json('items', '--type', 'door')).length, 3);
  const a = await json('area');
  assert.equal(a.rooms, 80.4);
  assert.ok(a.usable < a.rooms && a.built > a.rooms);
});

test('set saves a new version, keeps the previous one, and restore brings it back', async () => {
  const r = await json('set', 'bedroom', 'w=5', 'notes=test');
  assert.equal(r.version, 2);
  assert.equal((await show('bedroom')).w, 5);
  const h = await json('history');
  assert.equal(h.length, 1);
  await run('restore', h[0]);
  assert.equal((await show('bedroom')).w, 4.8);
  await assert.rejects(run('set', 'bedroom', 'widht=3'), /no field "widht"/);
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
  await run('restore', (await json('history'))[0]);
  await run('open', 'bedroom', 'hall');
  assert.deepEqual((await show('bedroom')).openTo, ['hall']);
  await run('close', 'bedroom', 'hall');
  assert.equal((await show('bedroom')).openTo, undefined);
  await assert.rejects(run('open', 'living', 'garage'), /only rooms/);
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

test('a copied scenario is independent', async () => {
  await run('copy', 'renovation', 'Renovation');
  await run('remove', 'table', '--scenario', 'renovation');
  assert.ok((await show('table')).id);
  await assert.rejects(run('show', 'table', '--scenario', 'renovation'), /does not exist/);
  assert.deepEqual((await json('scenarios')).map(c => c.id).sort(), ['current', 'renovation']);
  await assert.rejects(run('copy'), /missing arguments/);
});

test('house settings, materials and fences, with their own history', async () => {
  await run('house-set', 'defaults.ceilingHeight=2.7', 'name=Beach house');
  assert.equal((await json('house')).house.defaults.ceilingHeight, 2.7);
  await assert.rejects(run('house-set', 'lot.width=-3'), /positive|number/);
  await run('material', 'oak', '--color', '#a0703c', '--name', 'Oak');
  await run('set', 'bedroom', 'floor=oak');
  await assert.rejects(run('material-remove', 'oak'), /in use|uses/);
  await run('fence-add', 'side', '--from', '0,0', '--to', '0,20', '--type', 'wall');
  assert.ok((await json('house')).house.fences.some(f => f.name === 'side'));
  await run('fence-remove', 'side');
  const h = await json('history', 'house');
  assert.ok(h.length >= 3);
  await run('restore', 'house', h[h.length - 1]);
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
  assert.equal((await json('history', 'photos')).length, 1, 'describe changed the catalog once');
});

test('export: SVG, DXF (not mirrored) and a static copy', async () => {
  const svg = path.join(tmp, 'p.svg'),
    dxf = path.join(tmp, 'p.dxf'),
    site = path.join(tmp, 'site');
  await run('export', '--svg', svg, '--dxf', dxf, '--static', site);
  assert.match(fs.readFileSync(svg, 'utf8'), /^<svg[^>]+viewBox/);
  const d = fs.readFileSync(dxf, 'utf8').split('\n');
  assert.equal(d.at(-2), 'EOF');
  for (const layer of ['LOT', 'WALLS', 'ROOMS', 'DOORS', 'WINDOWS', 'NAMES']) assert.ok(d.includes(layer), layer);
  // the entry door is on y=3 from the street; DXF's y points up, so it is 3 m below the top of a 20 m lot
  const i = d.findIndex((v, k) => v === 'DOORS' && d[k + 2] === '2' && d[k + 6] === '3');
  assert.ok(i > 0, 'entry door line');
  assert.equal(d[i + 4], '17');
  for (const f of ['index.html', 'plan.html', '3d.html', 'core.js', 'static.json', 'house.json', 'vendor/three.min.js'])
    assert.ok(fs.existsSync(path.join(site, f)), f);
});

test('new-house adds to the config, next to it with a relative folder', async () => {
  const cfg = process.env.FLOORPLAN3D_CONFIG;
  fs.writeFileSync(cfg, JSON.stringify({ houses: [] }));
  await main(['new-house', 'beach', path.join(tmp, 'beach'), '--name', 'Beach', '--width', '12'], () => {});
  const raw = JSON.parse(fs.readFileSync(cfg, 'utf8'));
  assert.deepEqual(raw.houses, [{ id: 'beach', folder: 'beach' }]);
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
});

test('as a program: exit codes and JSON errors', async () => {
  const d = copyOf('program');
  const missing = await spawn(['show', 'nope', '--folder', d, '--json']);
  assert.equal(missing.code, 3);
  assert.deepEqual(JSON.parse(missing.stdout), { ok: false, error: 'nope does not exist', status: 404 });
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
