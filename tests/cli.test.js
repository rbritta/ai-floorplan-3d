// The CLI on a temporary copy of the example house: never touches real data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../bin/cli.js';
import { readConfig } from '../src/house.js';

let dir;
const run = async (...a) => {
  const lines = [];
  await main([...a, '--folder', dir], t => lines.push(t));
  return lines.join('\n');
};
const json = async (...a) => JSON.parse(await run(...a, '--json'));
before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-test-'));
  fs.cpSync(new URL('../examples/example-house', import.meta.url), dir, { recursive: true });
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('summary and items', async () => {
  assert.match(await run('summary'), /Example house/);
  const l = await json('items', '--type', 'door');
  assert.equal(l.length, 3);
});

test('set saves a new version and keeps the previous one', async () => {
  const r = await json('set', 'bedroom', 'w=5', 'notes=test');
  assert.equal(r.version, 2);
  const q = JSON.parse(await run('show', 'bedroom'));
  assert.equal(q.w, 5);
  assert.equal(q.notes, 'test');
  const h = await json('history');
  assert.equal(h.length, 1);
  await run('restore', h[0]);
  assert.equal(JSON.parse(await run('show', 'bedroom')).w, 4.8);
});

test('edge, move, add, remove, open and close', async () => {
  await run('edge', 'bathroom', 'y-', '8');
  assert.equal(JSON.parse(await run('show', 'bathroom')).y, 9.25);
  await run('move', 'table', '0.5', '0');
  assert.equal(JSON.parse(await run('show', 'table')).x, 7.75);
  await run('add', 'window', 'w-bedroom', 'room=bedroom', 'wall=x-');
  assert.equal(JSON.parse(await run('show', 'w-bedroom')).wall, 'x-');
  await run('remove', 'w-bedroom');
  await assert.rejects(run('show', 'w-bedroom'), /does not exist/);
  await run('open', 'bedroom', 'hall');
  assert.deepEqual(JSON.parse(await run('show', 'bedroom')).openTo, ['hall']);
  await run('close', 'bedroom', 'hall');
  assert.equal(JSON.parse(await run('show', 'bedroom')).openTo, undefined);
});

test('a copied scenario is independent', async () => {
  await run('copy', 'renovation', 'Renovation');
  await run('remove', 'table', '--scenario', 'renovation');
  assert.ok(JSON.parse(await run('show', 'table')).id);
  await assert.rejects(run('show', 'table', '--scenario', 'renovation'), /does not exist/);
  const l = await json('scenarios');
  assert.deepEqual(l.map(c => c.id).sort(), ['current', 'renovation']);
});

test('photos: describe and link without real images', async () => {
  const cat = { format: 1, photos: { 'f-01': { file: 'f-01.jpg', source: 'test', description: '', tags: [] } } };
  fs.writeFileSync(path.join(dir, 'photos', 'photos.json'), JSON.stringify(cat));
  await run('describe', 'f-01', 'living room with a sofa', '--tags', 'living,sofa');
  await run('link', 'living', 'f-01');
  const l = await json('photos', '--room', 'living');
  assert.equal(l[0].description, 'living room with a sofa');
  assert.deepEqual(l[0].tags, ['living', 'sofa']);
  await run('move-photo', 'f-01', 'living', 'kitchen');
  assert.deepEqual(
    (await json('photos', '--room', 'kitchen')).map(f => f.id),
    ['f-01'],
  );
});

test('a relative folder in the config is relative to the config file', () => {
  const f = path.join(dir, 'config.test.json');
  fs.writeFileSync(f, JSON.stringify({ houses: [{ id: 'x', folder: '.' }] }));
  assert.equal(readConfig(f).houses[0].folder, path.resolve(dir));
  fs.rmSync(f);
});
