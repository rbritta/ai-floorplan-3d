// The server on a temporary copy of the example house.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../src/server.js';
import { open } from '../src/house.js';

let dir, srv, base;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-test-'));
  fs.cpSync(new URL('../examples/example-house', import.meta.url), dir, { recursive: true });
  srv = createServer({ config: { port: 0, houses: [{ id: 'example', folder: dir }] } });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${srv.address().port}/h/example/`;
});
after(async () => {
  await new Promise(ok => srv.close(ok));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('serves the pages, the core and the house', async () => {
  for (const f of [
    'plan.html',
    '3d.html',
    'plan.js',
    '3d.js',
    'data.js',
    'strings.js',
    'core.js',
    'vendor/three.min.js',
  ]) {
    const r = await fetch(base + f);
    assert.equal(r.status, 200, f);
    await r.arrayBuffer();
  }
  const c = await (await fetch(base + 'api/house')).json();
  assert.equal(c.house.id, 'example');
  assert.equal(c.defaultScenario, 'current');
  assert.equal((await fetch(base + '../../etc/passwd')).status, 404);
});

test('saves an item and checks the origin and the read-only header', async () => {
  const put = (body, h = {}) =>
    fetch(base + 'api/scenarios/current/items/table', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...h },
      body: JSON.stringify(body),
    });
  const r = await put({ item: { name: 'Big table', type: 'object', x: 7, y: 5, w: 2, h: 1, height: 0.75 } });
  assert.equal(r.status, 200);
  assert.equal(
    open(dir)
      .scenario('current')
      .items.find(i => i.id === 'table').name,
    'Big table',
  );
  assert.equal((await put({ item: {} }, { origin: 'https://other.site' })).status, 403);
  assert.equal((await put({ item: {} }, { 'x-floorplan-readonly': '1' })).status, 403);
  const d = await fetch(base + 'api/scenarios/current/items/table', {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(d.status, 200);
  assert.ok(
    !open(dir)
      .scenario('current')
      .items.some(i => i.id === 'table'),
  );
});

test('copies a scenario from the browser', async () => {
  const r = await fetch(base + 'api/scenarios', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ from: 'current', id: 'renovation-1', name: 'Renovation 1' }),
  });
  assert.equal(r.status, 201);
  assert.ok(
    open(dir)
      .scenarios()
      .some(c => c.id === 'renovation-1'),
  );
});
