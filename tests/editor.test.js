// The plan editor in a real browser against the server: what it saves, and what it keeps when a save fails.
// Skips when playwright-core or Chrome is missing.
/* global window -- the waits run in the page */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser } from '../src/render.js';
import { createServer } from '../src/server.js';
import { open } from '../src/house.js';

let tmp,
  dir,
  srv,
  base,
  b,
  skip = '';
before(async () => {
  try {
    b = await browser();
  } catch (e) {
    skip = e.message.split('\n')[0];
    return;
  }
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-test-'));
  dir = path.join(tmp, 'example');
  fs.cpSync(new URL('./fixtures/small-house', import.meta.url), dir, { recursive: true });
  srv = createServer({ config: { houses: [{ id: 'example', folder: dir }] } });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${srv.address().port}/h/example/`;
});
after(async () => {
  if (b) await b.close();
  if (srv) await new Promise(ok => srv.close(ok));
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

const item = id =>
  open(dir)
    .scenario('current')
    .items.find(i => i.id === id);
const until = async (ok, ms = 15000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms;) {
    if (await ok()) return true;
    await new Promise(r => setTimeout(r, 100));
  }
  return false;
};
/** Drags an item on the plan by dx screen pixels. */
async function drag(p, id, dx) {
  // the plan may still be drawing when the page says it is ready: wait for the item before measuring it
  const box = p.locator(`g.room[data-id="${id}"] .rb`);
  await box.waitFor({ state: 'visible' });
  const r = await box.boundingBox();
  await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await p.mouse.down();
  for (let i = 1; i <= 5; i++) await p.mouse.move(r.x + r.width / 2 + (dx * i) / 5, r.y + r.height / 2);
  await p.mouse.up();
}

test(
  'a save that does not get through is kept, sent again, and keeps the page on its scenario',
  { timeout: 60000 },
  async t => {
    if (skip) return t.skip(skip);
    const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(base + 'plan.html');
    await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
    // the server is unreachable for the first save, and busy (423, another process holds the file) for the second
    let refused = 0;
    await p.route('**/api/scenarios/current/items', route => {
      refused++;
      if (refused === 1) return route.abort();
      if (refused === 2)
        return route.fulfill({ status: 423, contentType: 'application/json', body: '{"error":"busy"}' });
      return route.continue();
    });
    const x0 = item('table').x;
    await drag(p, 'table', 120);
    assert.ok(await until(() => refused >= 1), 'the first save was tried');
    assert.ok(await until(() => item('table').x !== x0), 'sent again until it got through');
    assert.ok(await until(async () => (await p.textContent('#st')) === 'Saved'));
    assert.deepEqual(errors, []);
    await p.close();
  },
);

test('a room and the door it carries are saved together, or not at all', { timeout: 60000 }, async t => {
  if (skip) return t.skip(skip);
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  await p.goto(base + 'plan.html');
  await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
  const bodies = [];
  p.on('request', r => {
    if (r.method() === 'POST' && r.url().endsWith('/items')) bodies.push(JSON.parse(r.postData()));
  });
  // the bedroom's door is on its y- side: moving the bedroom along y carries it
  const r = await p.locator('g.room[data-id="bedroom"] .rb').boundingBox();
  await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await p.mouse.down();
  for (let i = 1; i <= 5; i++) await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2 + i * 12);
  await p.mouse.up();
  assert.ok(await until(() => bodies.length > 0));
  const ids = bodies[0].changes.map(c => c.id).sort();
  assert.deepEqual(ids, ['bedroom', 'd-bedroom'], 'one request with both');
  assert.ok(await until(() => item('d-bedroom').y !== 8), 'the door went with its side');
  await p.close();
});
