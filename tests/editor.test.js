// The plan editor in a real browser against the server: what it saves, and what it keeps when a save fails.
// Skips when playwright-core or Chrome is missing.
/* global window, document -- the waits run in the page */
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

test(
  'dragging an object drags its group, Alt drags only it, and the group turns as one',
  { timeout: 60000 },
  async t => {
    if (skip) return t.skip(skip);
    open(dir).change('current', c => {
      c.items.push(
        {
          id: 'bar',
          name: 'Bar',
          type: 'object',
          onPlan: true,
          photos: [],
          notes: '',
          order: 90,
          kind: 'bar',
          x: 2,
          y: 14,
          w: 2,
          h: 0.6,
          rot: 0,
          group: 'bar-set',
        },
        {
          id: 'stool',
          name: 'Stool',
          type: 'object',
          onPlan: true,
          photos: [],
          notes: '',
          order: 91,
          kind: 'stool',
          x: 2,
          y: 14.6,
          w: 0.4,
          h: 0.4,
          rot: 0,
          group: 'bar-set',
        },
      );
    });
    const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(base + 'plan.html');
    await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
    const [b0, s0] = [item('bar'), item('stool')];
    await drag(p, 'bar', 100);
    assert.ok(await until(() => item('bar').x !== b0.x && item('stool').x !== s0.x), 'both saved');
    const [b1, s1] = [item('bar'), item('stool')];
    assert.ok(Math.abs(b1.x - b0.x - (s1.x - s0.x)) < 0.002, 'by the same distance');
    assert.equal(s1.y, s0.y);
    await p.keyboard.down('Alt');
    await drag(p, 'stool', 80);
    await p.keyboard.up('Alt');
    assert.ok(await until(() => item('stool').x !== s1.x), 'Alt: the stool moved');
    assert.equal(item('bar').x, b1.x, 'and the bar stayed');
    // the group turns about its centre: the stool goes from in front of the bar to its left
    await p.locator('g.room[data-id="bar"] .rb').click();
    await p.click('#b-g90');
    assert.ok(await until(() => item('bar').facing === 'x-' && item('stool').facing === 'x-'), 'both turned');
    assert.deepEqual([item('bar').w, item('bar').h], [0.6, 2]);
    assert.deepEqual(errors, []);
    await p.close();
  },
);

test(
  'the 3D page keeps its layers in the side panel, and records a take for the video',
  { timeout: 60000 },
  async t => {
    if (skip) return t.skip(skip);
    const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(base + '3d.html?lang=en');
    await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
    await p.locator('#pn details.sec .lyrb').waitFor();
    await p.locator('#b-rec').click();
    await new Promise(r => setTimeout(r, 300));
    await p.locator('#pn input[data-labels]').uncheck();
    assert.ok(await p.evaluate(() => document.body.classList.contains('nolabels')), 'the names are hidden');
    await new Promise(r => setTimeout(r, 300));
    await p.locator('#b-rec').click();
    const { listVideos } = await import('../src/videos.js');
    assert.ok(await until(() => listVideos(dir).length === 1), 'the take reached the server');
    const [v] = listVideos(dir);
    assert.equal(v.state, 'queued', 'this server makes no videos');
    const { take } = JSON.parse(fs.readFileSync(path.join(dir, 'videos', v.id + '.json'), 'utf8'));
    assert.deepEqual(
      take.events.filter(e => e.act).map(e => e.cap),
      ['Layer Labels off'],
    );
    assert.ok(take.duration >= 0.5 && take.start.cam.p.length === 3);
    // the list in the panel shows it
    await p.locator('#pn .vids .vr').first().waitFor();
    assert.deepEqual(errors, []);
    await p.close();
  },
);

test(
  'picking a view by hand leaves the camera where it is; From above looks down on the same spot',
  { timeout: 60000 },
  async t => {
    if (skip) return t.skip(skip);
    const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(base + '3d.html?lang=en');
    await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
    await p.evaluate(() => window.floorplan3d.pos([20, 9, -4], [6, 0, 10]));
    const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.05);
    const here = await p.evaluate(() => window.floorplan3d.camera);
    for (const v of ['front', 'low', 'open']) {
      await p.selectOption('#view', v);
      const c = await p.evaluate(() => window.floorplan3d.camera);
      assert.ok(near(c.p, here.p) && near(c.t, here.t), `${v} kept the camera`);
    }
    await p.selectOption('#view', 'top');
    const c = await p.evaluate(() => window.floorplan3d.camera);
    assert.ok(near(c.t, here.t), 'the same spot');
    assert.ok(
      Math.abs(c.p[0] - c.t[0]) < 0.05 && Math.abs(c.p[2] - c.t[2]) < 0.05 && c.p[1] > c.t[1] + 7,
      'straight above it',
    );
    assert.deepEqual(errors, []);
    await p.close();
  },
);

test(
  'a piece with states switches in the 3D panel: a dishwasher open, then shut, saved',
  { timeout: 60000 },
  async t => {
    if (skip) return t.skip(skip);
    open(dir).change('current', c => {
      c.items.push({
        id: 'dw',
        name: 'Dishwasher',
        type: 'object',
        onPlan: true,
        photos: [],
        notes: '',
        order: 95,
        kind: 'dishwasher',
        x: 3,
        y: 14,
        w: 0.6,
        h: 0.6,
        rot: 0,
      });
    });
    const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(base + '3d.html?lang=en');
    await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
    const { listVideos, removeVideo } = await import('../src/videos.js');
    for (const v of listVideos(dir)) removeVideo(dir, v.id);
    await p.evaluate(() => window.floorplan3d.select('dw'));
    await p.locator('#b-rec').click();
    await new Promise(r => setTimeout(r, 300));
    await p.locator('#pn input[data-var="open"]').check();
    assert.ok(await until(() => item('dw').open === true), 'saved open');
    await p.locator('#b-rec').click();
    assert.ok(await until(() => listVideos(dir).length === 1), 'the take with the switch reached the server');
    const [v] = listVideos(dir);
    const { take } = JSON.parse(fs.readFileSync(path.join(dir, 'videos', v.id + '.json'), 'utf8'));
    assert.deepEqual(
      take.events.filter(e => e.act === 'variant').map(e => [e.id, e.k, e.v, e.cap]),
      [['dw', 'open', true, 'Dishwasher: Door open']],
    );
    await p.waitForFunction(() => window.floorplan3d.items.find(r => r.id === 'dw')?.open === true);
    await p.evaluate(() => window.floorplan3d.select('dw'));
    await p.locator('#pn input[data-var="open"]').uncheck();
    assert.ok(await until(() => item('dw') && !item('dw').open), 'saved shut');
    assert.deepEqual(errors, []);
    await p.close();
  },
);

test('the red trash asks first, then deletes the video', { timeout: 60000 }, async t => {
  if (skip) return t.skip(skip);
  const { addTake, listVideos, removeVideo } = await import('../src/videos.js');
  for (const v of listVideos(dir)) removeVideo(dir, v.id);
  const cam = { p: [4, 12, 22], q: [5, 0, 7], f: 50 };
  const id = addTake(dir, { v: 1, w: 640, h: 400, duration: 1, start: { cam }, events: [{ t: 1, cam }] });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(base + '3d.html?lang=en');
  await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
  const vids = p.locator('#pn .vids details');
  await vids.waitFor();
  await vids.evaluate(d => (d.open = true));
  await p.locator(`#pn [data-del="${id}"]`).click();
  await p.locator('#vdel button[value="no"]').click();
  assert.equal(listVideos(dir).length, 1, 'Cancel keeps it');
  await p.locator(`#pn [data-del="${id}"]`).click();
  await p.locator('#vdel button[value="yes"]').click();
  assert.ok(await until(() => listVideos(dir).length === 0), 'Delete takes it away');
  await p.locator('#pn .vids details').waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  await p.close();
});
