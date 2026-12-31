// The plan editor in a real browser against the server: what it saves, and what it keeps when a save fails.
// Skips when playwright-core or Chrome is missing; the tests of the 3D page also skip when that Chrome has no WebGL.
/* global window, document -- the waits run in the page */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { browser } from '../src/render.js';
import { createServer } from '../src/server.js';
import { open } from '../src/house.js';
import { main } from '../bin/cli.js';
import { writeGlb } from '../src/models.js';
import { noBrowser, noWebglIn } from './webgl.js';
import { boxOf, centreOf } from './page.js';

let tmp,
  dir,
  srv,
  base,
  b,
  skip = '',
  noWebgl = '';
// the servers of the tests that have a house of their own: one whose test failed half way is closed at the end
const own = new Set();
const shut = s =>
  new Promise(ok => {
    s.close(ok);
    s.closeAllConnections();
  });
before(async () => {
  try {
    b = await browser();
  } catch (e) {
    skip = noBrowser(e);
    return;
  }
  noWebgl = await noWebglIn(b);
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-test-'));
  dir = path.join(tmp, 'example');
  fs.cpSync(new URL('./fixtures/small-house', import.meta.url), dir, { recursive: true });
  srv = createServer({ config: { houses: [{ id: 'example', folder: dir }] } });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${srv.address().port}/h/example/`;
});
after(async () => {
  if (b) await b.close();
  // a server left listening would keep this file from ever ending
  for (const s of [...own, ...(srv ? [srv] : [])]) await shut(s);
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
  const [x, y] = await centreOf(p.locator(`g.room[data-id="${id}"] .rb`));
  await p.mouse.move(x, y);
  await p.mouse.down();
  for (let i = 1; i <= 5; i++) await p.mouse.move(x + (dx * i) / 5, y);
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
  const [x, y] = await centreOf(p.locator('g.room[data-id="bedroom"] .rb'));
  await p.mouse.move(x, y);
  await p.mouse.down();
  for (let i = 1; i <= 5; i++) await p.mouse.move(x, y + i * 12);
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
    let [b1, s1] = [item('bar'), item('stool')];
    assert.ok(Math.abs(b1.x - b0.x - (s1.x - s0.x)) < 0.002, 'by the same distance');
    assert.equal(s1.y, s0.y);
    // a change from elsewhere just before it is let go does not leave the rest of the group behind
    const [mx, my] = await centreOf(p.locator('g.room[data-id="bar"] .rb'));
    await p.mouse.move(mx, my);
    await p.mouse.down();
    for (let i = 1; i <= 5; i++) await p.mouse.move(mx - i * 12, my);
    const seen = await p.evaluate(() => window.floorplan3d.ready);
    open(dir).change('current', c => void (c.items.find(i => i.id === 'stool').notes = 'to reupholster'));
    await p.waitForFunction(n => window.floorplan3d.ready > n, seen);
    await p.mouse.up();
    assert.ok(await until(() => item('bar').x < b1.x - 0.1), 'the bar moved');
    assert.ok(await until(() => Math.abs(item('bar').x - item('stool').x - (b1.x - s1.x)) < 0.002), 'the stool too');
    assert.equal(item('stool').notes, 'to reupholster', 'and what was changed elsewhere is kept');
    [b1, s1] = [item('bar'), item('stool')];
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
    if (skip || noWebgl) return t.skip(skip || noWebgl);
    const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(base + '3d.html?lang=en');
    await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
    await p.locator('#pn details.sec .lyrb').waitFor();
    // this house has no photos: the panel does not promise any
    assert.equal(await p.locator('#pn > p.mu').first().textContent(), 'Tap a room to walk in.');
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
    if (skip || noWebgl) return t.skip(skip || noWebgl);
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
  'walking into a room steps past a column in the way; no name covers another; the menu counts all it lists',
  { timeout: 60000 },
  async t => {
    if (skip || noWebgl) return t.skip(skip || noWebgl);
    const h = await ownHouse('walk', d => {
      const f = path.join(d, 'scenarios', 'current.json'),
        sc = JSON.parse(fs.readFileSync(f, 'utf8'));
      // right in front of who stands in the kitchen's first corner
      sc.items.push({
        id: 'column',
        name: 'Column',
        type: 'object',
        onPlan: true,
        x: 6.35,
        y: 4.25,
        w: 0.4,
        h: 0.4,
        rot: 0,
        height: 2.6,
      });
      sc.items.find(i => i.id === 'bathroom').name = 'Bathroom of the two bedrooms';
      sc.items.find(i => i.id === 'laundry').name = 'Laundry and ironing room';
      fs.writeFileSync(f, JSON.stringify(sc));
    });
    const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(h.base + '3d.html?lang=en&view=top');
    await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
    const names = await p.evaluate(() =>
      [...document.querySelectorAll('#labels span')]
        .filter(e => e.style.display !== 'none')
        .map(e => {
          const r = e.getBoundingClientRect();
          return [e.textContent, r.left, r.top, r.right, r.bottom];
        }),
    );
    assert.ok(names.length > 6);
    for (const [i, a] of names.entries())
      for (const c of names.slice(i + 1))
        assert.ok(
          Math.min(a[3], c[3]) - Math.max(a[1], c[1]) <= 0.5 || Math.min(a[4], c[4]) - Math.max(a[2], c[2]) <= 0.5,
          `${a[0]} and ${c[0]} apart`,
        );
    const menu = await p.evaluate(() => [
      document.querySelector('.sec summary b').textContent,
      document.querySelectorAll('.sec .lyrb input').length,
    ]);
    assert.equal(menu[0], `${menu[1]}/${menu[1]}`);
    const from = async (id, corner) => {
      await p.evaluate(([i, c]) => window.floorplan3d.enter(i, c), [id, corner]);
      const { p: at, t: to } = await p.evaluate(() => window.floorplan3d.camera);
      return { x: at[0], y: at[2], down: (at[1] - to[1]) / Math.hypot(at[0] - to[0], at[2] - to[2]) };
    };
    const clear = await from('kitchen', 'x+y+'),
      past = await from('kitchen', 'x-y-');
    assert.ok(Math.abs(clear.x - 9.05) < 0.1 && Math.abs(clear.y - 7.2) < 0.15, `the corner: ${clear.x}, ${clear.y}`);
    assert.ok(past.x > 6.5 || past.y > 4.4, `past the column: ${past.x}, ${past.y}`);
    assert.ok(past.down < 0.3, 'looking across the room, not at the floor');
    assert.deepEqual(errors, []);
    await p.close();
    await h.close();
  },
);

test(
  'a piece with states switches in the 3D panel: a dishwasher open, then shut, saved',
  { timeout: 60000 },
  async t => {
    if (skip || noWebgl) return t.skip(skip || noWebgl);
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
    // the page shows the house and its videos once the take is with the server: only then is the piece picked again
    await p.waitForFunction(() => !document.querySelector('#pn input[data-var]'));
    await p.evaluate(() => window.floorplan3d.select('dw'));
    await p.locator('#pn input[data-var="open"]').uncheck();
    assert.ok(await until(() => item('dw') && !item('dw').open), 'saved shut');
    assert.deepEqual(errors, []);
    await p.close();
  },
);

test('the 3D panel promises photos only in a house that has some', { timeout: 60000 }, async t => {
  if (skip || noWebgl) return t.skip(skip || noWebgl);
  const h = await ownHouse('photos', d => {
    const f = path.join(d, 'scenarios', 'current.json'),
      sc = JSON.parse(fs.readFileSync(f, 'utf8'));
    sc.items.find(i => i.id === 'kitchen').photos = ['k1'];
    fs.writeFileSync(f, JSON.stringify(sc));
  });
  const said = async () => {
    const p = await pageOf(h.base + '3d.html?lang=en');
    try {
      return await p.locator('#pn > p.mu').first().textContent();
    } finally {
      await p.close();
    }
  };
  try {
    // a photo an item names and the house does not have (a copy made without its photos) is no photo to see
    assert.equal(await said(), 'Tap a room to walk in.');
    fs.mkdirSync(path.join(h.dir, 'photos'), { recursive: true });
    fs.writeFileSync(
      path.join(h.dir, 'photos', 'photos.json'),
      JSON.stringify({ format: 1, photos: { k1: { file: 'k1.jpg' } } }),
    );
    assert.equal(await said(), 'Tap a room to see its photos and walk in.');
    // a street with a photo counts as a room does
    const sf = path.join(h.dir, 'scenarios', 'current.json'),
      sc = JSON.parse(fs.readFileSync(sf, 'utf8'));
    sc.items.find(i => i.id === 'kitchen').photos = [];
    fs.writeFileSync(sf, JSON.stringify(sc));
    assert.equal(await said(), 'Tap a room to walk in.');
    const hf = path.join(h.dir, 'house.json'),
      hj = JSON.parse(fs.readFileSync(hf, 'utf8'));
    hj.surroundings = [
      ...(hj.surroundings || []),
      { id: 'street', name: 'Street', x0: -5, x1: 15, y0: -6, y1: 0, photos: ['k1'] },
    ];
    fs.writeFileSync(hf, JSON.stringify(hj));
    assert.equal(await said(), 'Tap a room to see its photos and walk in.');
  } finally {
    await h.close();
  }
});

test('by day nothing pale burns out: the house from above, and a room walked into', { timeout: 60000 }, async t => {
  if (skip || noWebgl) return t.skip(skip || noWebgl);
  // the share of the picture that is at the limit (a channel at 254 or more of 255) or white (red, green and blue
  // all at 235 or more): counted on the page, from what it drew
  const share = (p, what) =>
    p.evaluate(what => {
      const gl = document.querySelector('#stage canvas'),
        c = document.createElement('canvas');
      c.width = 320;
      c.height = Math.round((320 * gl.height) / gl.width);
      const g = c.getContext('2d');
      g.drawImage(gl, 0, 0, c.width, c.height);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4)
        if (what === 'limit' ? Math.max(d[i], d[i + 1], d[i + 2]) >= 254 : Math.min(d[i], d[i + 1], d[i + 2]) >= 235)
          n++;
      return n / (d.length / 4);
    }, what);
  const pct = x => `${(x * 100).toFixed(1)}%`;
  const p = await pageOf(base + '3d.html?lang=en&night=0&labels=0&view=low');
  try {
    // from above, in the sun: a tile floor keeps its colour, with no channel at the top of its range
    await p.waitForTimeout(900);
    const top = await share(p, 'limit');
    assert.ok(top < 0.005, `${pct(top)} of the house from above has a colour at its limit`);
    // in the kitchen (a tile floor, the walls and the ceiling in their usual pale finishes): floor, walls and
    // ceiling are told apart
    await p.evaluate(() => window.floorplan3d.enter('kitchen'));
    await p.waitForTimeout(900);
    const white = await share(p, 'white');
    assert.ok(white < 0.1, `${pct(white)} of the kitchen from inside is white`);
    assert.deepEqual(p.errors, []);
  } finally {
    await p.close();
  }
});

test(
  'the guides of the 3D page: what is behind a window, the lines of what is seen, the picture left as it was',
  { timeout: 60000 },
  async t => {
    if (skip || noWebgl) return t.skip(skip || noWebgl);
    const p = await pageOf(base + '3d.html?lang=en&night=0&labels=0');
    try {
      // in the living room, 2.5 m from its window and facing it: the middle of the picture is glass, and under it
      // is the wall the window is in, at the same distance from the eye
      await p.evaluate(() => {
        window.floorplan3d.enter('living');
        window.floorplan3d.pos([1.2, 1.55, 5.5], [1.2, 1.55, 3]);
      });
      await p.waitForTimeout(900);
      const got = await p.evaluate(async () => {
        const gl = document.querySelector('#stage canvas');
        const small = () => {
          const c = document.createElement('canvas');
          c.width = 64;
          c.height = 48;
          const g = c.getContext('2d');
          g.drawImage(gl, 0, 0, 64, 48);
          return [...g.getImageData(0, 0, 64, 48).data];
        };
        const read = async url => {
          const im = new window.Image();
          im.src = url;
          await im.decode();
          const c = document.createElement('canvas');
          c.width = im.width;
          c.height = im.height;
          const g = c.getContext('2d');
          g.drawImage(im, 0, 0);
          const d = g.getImageData(0, 0, im.width, im.height).data;
          return {
            w: im.width,
            h: im.height,
            at: (fx, fy) => d[(Math.floor(fy * im.height) * im.width + Math.floor(fx * im.width)) * 4],
            d,
          };
        };
        const before = small(),
          made = window.floorplan3d.guides(),
          depth = await read(made.depth),
          lines = await read(made.lines);
        await new Promise(ok => window.requestAnimationFrame(() => window.requestAnimationFrame(ok)));
        let on = 0,
          other = 0;
        for (let i = 0; i < lines.d.length; i += 4) lines.d[i] === 255 ? on++ : lines.d[i] === 0 || other++;
        return {
          kinds: Object.keys(made),
          only: Object.keys(window.floorplan3d.guides(['lines'])),
          sizes: [depth.w, depth.h, lines.w, lines.h, gl.width, gl.height],
          glass: depth.at(0.5, 0.5),
          wall: depth.at(0.5, 0.92),
          on: on / (lines.d.length / 4),
          other,
          // across the middle of the picture, from the wall on the left into the glass: the edge of the window
          frame: Array.from({ length: Math.floor(lines.w / 2) }, (_, x) => lines.at(x / lines.w, 0.5)).filter(
            v => v === 255,
          ).length,
          same: JSON.stringify(before) === JSON.stringify(small()),
          before: gl.toDataURL(),
        };
      });
      assert.deepEqual(got.kinds, ['depth', 'lines']);
      assert.deepEqual(got.only, ['lines']);
      assert.deepEqual(
        got.sizes.slice(0, 4),
        [...got.sizes.slice(4), ...got.sizes.slice(4)],
        'the size the picture is drawn in',
      );
      // glass is seen through: behind it is the yard, farther than the wall, so darker
      assert.ok(got.glass < got.wall - 40, `behind the glass ${got.glass}, the wall under it ${got.wall}`);
      assert.equal(got.other, 0, 'a line is white and the rest is black');
      assert.ok(got.on > 0.001 && got.on < 0.15, `${(got.on * 100).toFixed(2)}% of the picture is line`);
      assert.ok(got.frame >= 1, 'the edge of the window is a line');
      assert.ok(got.same, 'the picture is as it was before the guides were made');
      // from above the street, looking down at the house: the sky is nothing, and the far end of the ground is as
      // dark as the sky over it, with no step between them. The page goes on drawing: the picture is another one now
      const read = () =>
        p.evaluate(async () => {
          const gl = document.querySelector('#stage canvas'),
            im = new window.Image(),
            made = window.floorplan3d.guides(['depth']);
          im.src = made.depth;
          await im.decode();
          const d = document.createElement('canvas');
          d.width = im.width;
          d.height = im.height;
          const g = d.getContext('2d');
          g.drawImage(im, 0, 0);
          const x = Math.floor(im.width * 0.05),
            down = Array.from({ length: im.height }, (_, y) => g.getImageData(x, y, 1, 1).data[0]);
          return { picture: gl.toDataURL(), depth: made.depth, sky: down[0], ground: down.find(v => v > 0) };
        });
      await p.evaluate(() => {
        window.floorplan3d.setView('open');
        window.floorplan3d.pos([5, 6, -6], [5, 0, 10]);
      });
      await p.waitForTimeout(900);
      const open = await read();
      assert.equal(open.sky, 0);
      assert.ok(open.ground > 0 && open.ground < 10, `the far end of the ground is ${open.ground}`);
      assert.notEqual(open.picture, got.before);
      // with the walls cut low, from the same place: the guides are of the walls as the picture has them
      await p.evaluate(() => window.floorplan3d.setView('low', true));
      await p.waitForTimeout(900);
      const low = await read();
      assert.notEqual(low.picture, open.picture, 'the walls are cut in the picture');
      assert.notEqual(low.depth, open.depth, 'and in its depth');
      assert.deepEqual(p.errors, []);
    } finally {
      await p.close();
    }
  },
);

test('the red trash asks first, then deletes the video', { timeout: 60000 }, async t => {
  if (skip || noWebgl) return t.skip(skip || noWebgl);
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
  await vids.evaluate(d => {
    d.open = true;
    d.dataset.same = '1';
  });
  // the list is read again every 2 s while the video waits: it is not made anew, or the section would fold back
  // and the trash would go from under the click
  await new Promise(r => setTimeout(r, 2600));
  assert.equal(
    await p.evaluate(() => (document.querySelector('#pn .vids details[data-same]') || {}).open),
    true,
    'the list was left as it was',
  );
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

test('the guides of a model: a sheet shown from both of its sides is there from both', { timeout: 60000 }, async t => {
  if (skip || noWebgl) return t.skip(skip || noWebgl);
  // one leaning sheet of 1 × 1.5 m, as a curtain or the leaf of a plant comes in a model, in the middle of the yard
  const points = Buffer.from(new Float32Array([-0.5, 0, -0.1, 0.5, 0, -0.1, 0.5, 1.5, 0.1, -0.5, 1.5, 0.1]).buffer),
    corners = Buffer.from(new Uint16Array([0, 1, 2, 0, 2, 3]).buffer),
    file = path.join(tmp, 'sheet.glb');
  fs.writeFileSync(
    file,
    writeGlb(
      {
        asset: { version: '2.0' },
        buffers: [{ byteLength: 60 }],
        bufferViews: [
          { buffer: 0, byteOffset: 0, byteLength: 48 },
          { buffer: 0, byteOffset: 48, byteLength: 12 },
        ],
        accessors: [
          { bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [-0.5, 0, -0.1], max: [0.5, 1.5, 0.1] },
          { bufferView: 1, componentType: 5123, count: 6, type: 'SCALAR' },
        ],
        materials: [{ doubleSided: true }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
        nodes: [{ mesh: 0 }],
        scenes: [{ nodes: [0] }],
        scene: 0,
      },
      Buffer.concat([points, corners]),
    ),
  );
  const h = await ownHouse('sheet', async (d, cli) => {
    await cli('model-add', file, 'sheet');
    await cli('place', 'sheet', 'sheet', 'room=yard');
  });
  const p = await pageOf(h.base + '3d.html?lang=en&night=0&labels=0&view=open');
  try {
    await p.waitForFunction(() => !window.floorplan3d.loading);
    // from 2 m, on each side of the middle of the yard: the middle of the picture is the sheet, far nearer than the
    // wall behind it
    const from = side =>
      p.evaluate(async side => {
        window.floorplan3d.pos([5, 0.75, 15.975 + 2 * side], [5, 0.75, 15.975]);
        await new Promise(ok => window.requestAnimationFrame(() => window.requestAnimationFrame(ok)));
        const im = new window.Image();
        im.src = window.floorplan3d.guides(['depth']).depth;
        await im.decode();
        const c = document.createElement('canvas');
        c.width = im.width;
        c.height = im.height;
        const g = c.getContext('2d');
        g.drawImage(im, 0, 0);
        const at = part => g.getImageData(Math.floor(im.width * part), Math.floor(im.height / 2), 1, 1).data[0];
        return { middle: at(0.5), beside: at(0.1) };
      }, side);
    for (const side of [1, -1]) {
      const got = await from(side);
      assert.ok(got.middle - got.beside > 100, `from ${side > 0 ? 'one side' : 'the other'}: ${JSON.stringify(got)}`);
    }
    assert.deepEqual(p.errors, []);
  } finally {
    await p.close();
    await h.close();
  }
});

/** A house of its own with its server, for a test that must not see what the others left. */
async function ownHouse(name, prepare = () => {}) {
  const d = path.join(tmp, name);
  fs.cpSync(new URL('./fixtures/small-house', import.meta.url), d, { recursive: true });
  await prepare(d, (...a) => main([...a, '--folder', d], () => {}));
  const s = createServer({ config: { houses: [{ id: 'example', folder: d }] } });
  await new Promise(ok => s.listen(0, '127.0.0.1', ok));
  own.add(s);
  return {
    dir: d,
    base: `http://127.0.0.1:${s.address().port}/h/example/`,
    item: (id, scenario = 'current') =>
      open(d)
        .scenario(scenario)
        .items.find(i => i.id === id),
    house: () => open(d).house,
    close: () => {
      own.delete(s);
      return shut(s);
    },
  };
}
/** A page of a house, ready, with its errors kept. */
async function pageOf(url, viewport = { width: 1400, height: 900 }, more = {}) {
  const p = await b.newPage({ viewport, ...more });
  p.errors = [];
  p.on('pageerror', e => p.errors.push(e.message));
  try {
    await p.goto(url);
    await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
  } catch (e) {
    await p.close();
    throw e;
  }
  return p;
}

test('an address that names a scenario the house no longer has opens the usual one', { timeout: 60000 }, async t => {
  if (skip || noWebgl) return t.skip(skip || noWebgl);
  const h = await ownHouse('gone', (d, cli) => cli('copy', 'draft', 'Draft'));
  const drawn = async p => {
    await p.waitForFunction(() => !window.floorplan3d.loading);
    return p.evaluate(() => window.floorplan3d.drawn);
  };
  let p = await pageOf(h.base + '3d.html?lang=en&scenario=draft');
  try {
    const items = await drawn(p);
    assert.ok(items.length > 0);
    assert.equal(await p.locator('#scenario').inputValue(), 'draft');
    await p.close();
    // the draft is removed while its address is still in a tab, a bookmark or a message
    await main(['scenario-remove', 'draft', '--folder', h.dir], () => {});
    p = await pageOf(h.base + '3d.html?lang=en&scenario=draft');
    assert.deepEqual(await drawn(p), items);
    assert.deepEqual(p.errors, []);
    await p.goto(h.base + 'plan.html?lang=en&scenario=draft');
    await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
    await p.waitForFunction(() => document.querySelector('g.room'));
    assert.deepEqual(p.errors, []);
  } finally {
    await p.close();
  }
});

test(
  'the Fences line of the layers takes the fences of the lot out of the 3D view; the address does too',
  { timeout: 60000 },
  async t => {
    if (skip || noWebgl) return t.skip(skip || noWebgl);
    // a gate post, an object, is part of the front railing: its layer says so
    const h = await ownHouse('fences', (d, cli) =>
      cli('add', 'object', 'post', 'kind=pole', 'x=7', 'y=0', 'w=0.12', 'h=0.12', 'layer=fences'),
    );
    const p = await pageOf(h.base + '3d.html?lang=en');
    try {
      const line = p.locator('#pn input[data-fences]'),
        fences = async () => {
          await p.waitForFunction(() => !window.floorplan3d.loading);
          return p.evaluate(() => window.floorplan3d.fences);
        };
      assert.equal(await line.isChecked(), true);
      assert.equal(await p.locator('#pn label:has(input[data-fences])').textContent(), 'Fences');
      assert.ok((await fences()) > 0, 'the fences of the lot are drawn');
      const drawn = () => p.evaluate(() => window.floorplan3d.drawn),
        items = await drawn();
      assert.ok(items.includes('post'));
      await line.uncheck();
      assert.equal(await fences(), 0);
      // the post goes with them and nothing else does, in any view
      assert.deepEqual(
        await drawn(),
        items.filter(id => id !== 'post'),
      );
      for (const view of ['front', 'low', 'top']) {
        await p.selectOption('#view', view);
        assert.equal(await fences(), 0, view);
      }
      // the browser keeps the choice; the address wins over it
      await p.goto(h.base + '3d.html?lang=en');
      await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
      assert.equal(await p.locator('#pn input[data-fences]').isChecked(), false);
      assert.equal(await fences(), 0);
      await p.goto(h.base + '3d.html?lang=en&fences=1');
      await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
      assert.ok((await fences()) > 0);
      // hidden as a layer is the line switched off
      await p.goto(h.base + '3d.html?lang=en&hide=fences');
      await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
      assert.equal(await fences(), 0);
      assert.equal(await p.locator('#pn input[data-fences]').isChecked(), false);
      // the plan draws no fences of the lot: its line is there for the post alone
      await p.goto(h.base + 'plan.html?lang=en&fences=1');
      await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
      await p.waitForFunction(() => document.querySelector('g.room[data-id="post"]'));
      await p.locator('#layers summary').click();
      await p.locator('#layers input[data-fences]').uncheck();
      await p.waitForFunction(() => !document.querySelector('g.room[data-id="post"]'));
      // a house with no fences and no piece of one has no such line
      await main(['remove', 'post', '--folder', h.dir], () => {});
      fs.writeFileSync(path.join(h.dir, 'house.json'), JSON.stringify({ ...h.house(), fences: [] }));
      await p.goto(h.base + '3d.html?lang=en&fences=1');
      await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
      await p.locator('#pn details.sec .lyrb').waitFor();
      assert.equal(await p.locator('input[data-fences]').count(), 0);
      assert.deepEqual(p.errors, []);
    } finally {
      await p.close();
      await h.close();
    }
  },
);

test(
  'the Mezzanine button hides the mezzanine and what stands on it, in 3D and on the plan; the address does too',
  { timeout: 90000 },
  async t => {
    if (skip || noWebgl) return t.skip(skip || noWebgl);
    const h = await ownHouse('mezzanine', d => {
      const f = path.join(d, 'scenarios', 'current.json'),
        sc = JSON.parse(fs.readFileSync(f, 'utf8')),
        piece = (id, kind, x, y, w, hh, more = {}) => ({
          id,
          name: id,
          type: 'object',
          onPlan: true,
          kind,
          x,
          y,
          w,
          h: hh,
          rot: 0,
          ...more,
        });
      // the living room (x 0.2–5, y 3–8) made 5 m high, with a floor half way up over one end of it
      sc.items.find(i => i.id === 'living').ceilingHeight = 5;
      sc.items.push(
        piece('loft', 'mezzanine', 1.65, 4.55, 2.7, 2.9, { z: 2.5 }),
        piece('desk', 'desk', 1.2, 3.6, 1.4, 0.6, { z: 2.65 }),
        piece('lamp', 'light', 2, 5, 0.3, 0.3, { z: 4.9 }),
        piece('stool', 'stool', 1, 5, 0.4, 0.4),
        piece('stairs', 'steps', 2.5, 4.5, 0.9, 2.6, { height: 2.65 }),
      );
      fs.writeFileSync(f, JSON.stringify(sc));
    });
    const p = await pageOf(h.base + '3d.html?lang=en&view=top');
    try {
      const btn = p.locator('#b-mez'),
        all = ['loft', 'desk', 'lamp', 'stool', 'stairs', 'table'],
        drawn = async () => {
          await p.waitForFunction(() => !window.floorplan3d.loading);
          const ids = await p.evaluate(() => window.floorplan3d.drawn);
          return all.filter(id => ids.includes(id));
        };
      assert.deepEqual([await btn.textContent(), await btn.getAttribute('aria-pressed')], ['Mezzanine', 'true']);
      assert.deepEqual(await drawn(), all);
      // one press: the slab and what is on it or above it go; the stairs and what is under it stay
      await btn.click();
      assert.equal(await btn.getAttribute('aria-pressed'), 'false');
      assert.deepEqual(await drawn(), ['stool', 'stairs', 'table']);
      for (const view of ['front', 'low', 'open']) {
        await p.selectOption('#view', view);
        assert.deepEqual(await drawn(), ['stool', 'stairs', 'table'], view);
      }
      await btn.click();
      assert.deepEqual(await drawn(), all);
      await btn.click();
      // the browser keeps the choice, and the plan of the same house opens on the floor under the mezzanine
      await p.goto(h.base + 'plan.html?lang=en');
      await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
      const onPlan = () => p.evaluate(ids => ids.filter(id => document.querySelector(`g.room[data-id="${id}"]`)), all);
      assert.equal(await p.locator('#b-mez').getAttribute('aria-pressed'), 'false');
      assert.deepEqual(await onPlan(), ['stool', 'stairs', 'table']);
      // seen from above, the mezzanine covers what is under it: each press shows one of the two floors
      await p.locator('#b-mez').click();
      await p.waitForFunction(() => document.querySelector('g.room[data-id="loft"]'));
      assert.deepEqual(await onPlan(), ['loft', 'desk', 'lamp', 'stairs', 'table']);
      // the address wins over what the browser kept
      await p.goto(h.base + '3d.html?lang=en&mezzanine=0');
      await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
      assert.deepEqual(await drawn(), ['stool', 'stairs', 'table']);
      assert.equal(await p.locator('#b-mez').getAttribute('aria-pressed'), 'false');
      // a house with no mezzanine has no such button
      await p.goto(base + '3d.html?lang=en');
      await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
      assert.equal(await p.locator('#b-mez').isHidden(), true);
      assert.deepEqual(p.errors, []);
    } finally {
      await p.close();
      await h.close();
    }
  },
);

test(
  'a field typed and left by a click on another item is saved to the item it was typed on',
  { timeout: 60000 },
  async t => {
    if (skip) return t.skip(skip);
    const h = await ownHouse('typed'),
      p = await pageOf(h.base + 'plan.html?lang=en');
    try {
      const bedroom = JSON.stringify(h.item('bedroom')),
        x0 = h.item('table').x;
      // a corner of the bedroom clear of its door and of every piece
      const pickBedroom = async () => {
        // typing draws the plan again on the next frame: let that frame pass, then measure the room that stays
        await p.evaluate(() => new Promise(ok => window.requestAnimationFrame(() => window.requestAnimationFrame(ok))));
        const r = await boxOf(p.locator('g.room[data-id="bedroom"] .rb'));
        await p.mouse.click(r.x + 14, r.y + 14);
      };
      await p.locator('g.room[data-id="table"] .rb').click();
      await p.locator('#f-name').fill('Dining table');
      await pickBedroom();
      assert.ok(await until(() => h.item('table').name === 'Dining table'), 'the name went to the table');
      await p.locator('g.room[data-id="table"] .rb').click();
      await p.locator('#f-x').fill('8');
      await pickBedroom();
      assert.ok(await until(() => h.item('table').x === 8), 'the number went to the table');
      assert.equal(JSON.stringify(h.item('bedroom')), bedroom, 'the item clicked on is as it was');
      // undo takes that last change back from the table
      await p.keyboard.press('Control+z');
      assert.ok(await until(() => h.item('table').x === x0));
      assert.equal(JSON.stringify(h.item('bedroom')), bedroom);
      // an object made a room: what only an object has (its height) goes, instead of stopping the save
      await p.locator('g.room[data-id="table"] .rb').click();
      await p.selectOption('#f-type', 'living');
      assert.ok(await until(() => h.item('table').type === 'living'), 'saved as a room');
      assert.equal(h.item('table').height, undefined);
      assert.deepEqual(p.errors, []);
    } finally {
      await p.close();
      await h.close();
    }
  },
);

test(
  'undo gives back only what it took; a room deleted comes back with its windows; Delete asks for each item',
  { timeout: 60000 },
  async t => {
    if (skip) return t.skip(skip);
    const h = await ownHouse('undo'),
      p = await pageOf(h.base + 'plan.html?lang=en');
    try {
      const t0 = h.item('table');
      await p.evaluate(() => window.floorplan3d.select('table'));
      await p.keyboard.press('ArrowRight');
      assert.ok(await until(() => h.item('table').x !== t0.x), 'moved and saved');
      // someone else (the CLI, another page) changes other fields of the same item
      open(h.dir).change('current', c => {
        const x = c.items.find(i => i.id === 'table');
        x.notes = 'measured on site';
        x.color = '#112233';
      });
      assert.ok(
        await until(() => p.evaluate(() => window.floorplan3d.items.find(i => i.id === 'table').notes !== '')),
        'the page got it',
      );
      await p.keyboard.press('Control+z');
      assert.ok(await until(() => h.item('table').x === t0.x), 'the move is undone');
      await new Promise(r => setTimeout(r, 400));
      assert.deepEqual([h.item('table').notes, h.item('table').color], ['measured on site', '#112233']);
      // a room goes with its windows, and comes back with them
      await p.evaluate(() => window.floorplan3d.select('living'));
      await p.click('#b-del');
      await p.click('#b-del');
      assert.ok(await until(() => !h.item('living') && !h.item('w-living')), 'the room and its window are gone');
      await p.keyboard.press('Control+z');
      assert.ok(await until(() => !!h.item('living') && !!h.item('w-living')), 'both are back');
      // undo pressed while the removal is still on its way: its answer, coming late, does not take them away again
      await new Promise(r => setTimeout(r, 500));
      await p.route(/\/api\//, async route => {
        if (route.request().method() === 'GET') return route.continue();
        const answer = await route.fetch();
        await new Promise(r => setTimeout(r, 700));
        await route.fulfill({ response: answer });
      });
      await p.evaluate(() => window.floorplan3d.select('living'));
      await p.click('#b-del');
      await p.click('#b-del');
      assert.ok(await until(() => !h.item('living') && !h.item('w-living')), 'gone again');
      await p.keyboard.press('Control+z');
      assert.ok(await until(() => !!h.item('living') && !!h.item('w-living')), 'back, though the answer came late');
      await new Promise(r => setTimeout(r, 900));
      await p.unroute(/\/api\//);
      // Delete pressed on one item does not count as the first press on another
      await p.evaluate(() => window.floorplan3d.select('table'));
      await p.click('#b-del');
      await p.evaluate(() => window.floorplan3d.select('bedroom'));
      await p.click('#b-del');
      await new Promise(r => setTimeout(r, 800));
      assert.ok(h.item('bedroom') && h.item('table'), 'nothing was deleted by one press');
      assert.deepEqual(p.errors, []);
    } finally {
      await p.close();
      await h.close();
    }
  },
);

test(
  'See from outside leaves the room, and a street stays picked when the scene is drawn again',
  { timeout: 180000 },
  async t => {
    if (skip || noWebgl) return t.skip(skip || noWebgl);
    const h = await ownHouse('outside', (d, run) => run('house-set', 'surroundings.3.id=sidewalk')),
      p = await pageOf(h.base + '3d.html?lang=en');
    try {
      const view = () => p.evaluate(() => document.querySelector('#view').value),
        eye = () => p.evaluate(() => window.floorplan3d.camera.p.map(v => Math.round(v * 100) / 100));
      const far = await eye();
      await p.evaluate(() => window.floorplan3d.select('living'));
      await p.click('#b-in');
      assert.equal(await view(), 'inside');
      assert.equal((await eye())[1], 1.6, 'at eye height');
      await p.evaluate(() => window.floorplan3d.select('living'));
      await p.click('#b-out');
      assert.deepEqual([await view(), await eye()], ['open', far], 'out of the room, the whole house in view');
      // a street is of the house, not of the scenario: a change to the scenario leaves it picked
      await p.evaluate(() => window.floorplan3d.select('sidewalk'));
      const title = await p.textContent('#pn h2');
      const n = await p.evaluate(() => window.floorplan3d.ready);
      open(h.dir).change('current', c => {
        c.items.find(i => i.id === 'yard').notes = 'mown';
      });
      await p.waitForFunction(k => window.floorplan3d.ready > k, n);
      assert.equal(await p.textContent('#pn h2'), title);
      assert.ok((await p.locator('#b-out').count()) === 1, 'still the panel of the street');
      assert.deepEqual(p.errors, []);
    } finally {
      await p.close();
      await h.close();
    }
  },
);

test(
  'a replay: labels in a narrow video, an act that comes with a camera, a piece shut until the take opens it',
  { timeout: 180000 },
  async t => {
    if (skip || noWebgl) return t.skip(skip || noWebgl);
    const h = await ownHouse('replay', async (d, run) => {
      await run('place', 'dw', 'dishwasher', 'room=kitchen', 'wall=y+');
      await run('copy', 'reno', 'Renovation');
      // on disk the renovation has it open already, as a take that opened it leaves it
      await run('set', 'dw', 'open=true', '--scenario', 'reno');
      await run('add', 'object', 'island', 'kind=counter', 'x=2', 'y=5', 'w=2', 'h=0.9', '--scenario', 'reno');
    });
    const cam = x => ({ p: [x, 12, 22], q: [5, 0, 7], f: 50 }),
      take = {
        v: 1,
        w: 473,
        h: 840,
        duration: 2,
        start: { scenario: 'current', view: 'open', cam: cam(4) },
        events: [
          { t: 0.2, cam: cam(5), act: 'scenario', id: 'reno', cap: 'View: Renovation' },
          { t: 0.8, act: 'variant', id: 'dw', k: 'open', v: true, cap: 'Dishwasher: Door open' },
        ],
      };
    // the video is tall and narrow: the page that plays it back is as wide as the video
    const replay = async tk => {
      const p = await pageOf(h.base + '3d.html?lang=en&replay=1&scenario=current', { width: 473, height: 840 });
      await p.evaluate(x => window.floorplan3d.replay.start(x), tk);
      return p;
    };
    const labels = p =>
        p.evaluate(() => [...document.querySelectorAll('#labels > *')].filter(s => s.style.display !== 'none').length),
      piece = (p, id) => p.evaluate(i => window.floorplan3d.items.find(r => r.id === i), id);
    const p = await replay(take);
    try {
      assert.ok((await labels(p)) > 0, 'the labels the wide view showed while recording');
      await p.evaluate(() => window.floorplan3d.replay.frame(0.5));
      assert.ok(await piece(p, 'island'), 'the scenario was switched by the event that also moved the camera');
      assert.ok(!(await piece(p, 'dw')).open, 'still shut: the take opens it later');
      await p.evaluate(() => window.floorplan3d.replay.frame(1));
      assert.equal((await piece(p, 'dw')).open, true);
      assert.deepEqual(p.errors, []);
    } finally {
      await p.close();
    }
    // recorded on a phone, where only the picked room has its label
    const q = await replay({ ...take, start: { ...take.start, narrow: true } });
    try {
      assert.equal(await labels(q), 0);
    } finally {
      await q.close();
      await h.close();
    }
  },
);

test(
  'a take that does not reach the server is kept: sent again, saved as a file, or let go',
  { timeout: 240000 },
  async t => {
    if (skip || noWebgl) return t.skip(skip || noWebgl);
    const { listVideos } = await import('../src/videos.js');
    // a layer written with a capital in the address is still that layer in the take (the server takes keys only)
    const h = await ownHouse('take-kept'),
      // a smaller view: a runner without a GPU draws every pixel on its processor
      p = await pageOf(h.base + '3d.html?lang=en&hide=Furniture,nonsense!', { width: 1000, height: 640 });
    try {
      let fails = 2;
      await p.route('**/api/videos', route =>
        route.request().method() === 'POST' && fails-- > 0 ? route.abort() : route.continue(),
      );
      const record = async () => {
        await p.locator('#b-rec').click();
        // the camera moves on every frame: the take keeps at most 30 positions a second
        await p.evaluate(
          () =>
            new Promise(ok => {
              let i = 0;
              const step = () => {
                window.floorplan3d.pos([10 + i * 0.02, 12, 22], [5, 0, 7]);
                if (++i < 20) window.requestAnimationFrame(step);
                else ok();
              };
              step();
            }),
        );
        await p.locator('#b-rec').click();
      };
      await record();
      const box = p.locator('#recfail');
      await box.waitFor({ state: 'visible' });
      assert.equal(listVideos(h.dir).length, 0);
      const link = box.locator('a[download="take.json"]');
      assert.match(await link.getAttribute('href'), /^blob:/, 'the take can be saved as a file');
      const [file] = await Promise.all([p.waitForEvent('download'), link.click()]);
      const saved = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
      assert.equal(file.suggestedFilename(), 'take.json');
      assert.ok(saved.duration > 0 && saved.events.some(e => e.cam), 'the file is the take');
      assert.deepEqual(saved.start.layers.hide, ['furniture']);
      assert.ok(
        saved.events.filter(e => e.cam).length <= Math.ceil(saved.duration * 31) + 2,
        `${saved.events.filter(e => e.cam).length} camera positions in ${saved.duration} s`,
      );
      // sent again: fails once more, then gets through
      await box.locator('button[value="again"]').click();
      await p.waitForFunction(() => document.querySelector('#recfail').open);
      assert.equal(listVideos(h.dir).length, 0);
      await box.locator('button[value="again"]').click();
      assert.ok(await until(() => listVideos(h.dir).length === 1), 'the take reached the server');
      assert.equal(await p.evaluate(() => document.querySelector('#recfail').open), false);
      // let go: nothing is sent, and the page records again
      fails = 1;
      await record();
      await box.waitFor({ state: 'visible' });
      await box.locator('button[value="drop"]').click();
      await new Promise(r => setTimeout(r, 500));
      assert.equal(listVideos(h.dir).length, 1);
      assert.equal(await p.locator('#b-rec').isDisabled(), false);
      assert.deepEqual(p.errors, []);
    } finally {
      await p.close();
      await h.close();
    }
  },
);

test('the list of videos on the 3D page shows only ids as the server makes them', { timeout: 120000 }, async t => {
  if (skip || noWebgl) return t.skip(skip || noWebgl);
  const h = await ownHouse('video-ids'),
    p = await pageOf(h.base + '3d.html?lang=en', { width: 1000, height: 640 });
  try {
    // a server that is not this one (a proxy, an older version) names a video with markup in its id
    const now = new Date().toISOString();
    await p.route('**/api/videos', route =>
      route.request().method() !== 'GET'
        ? route.continue()
        : route.fulfill({
            contentType: 'application/json',
            body: JSON.stringify({
              videos: [
                { id: 'x"><h1 id="in">in</h1>', created: now, state: 'done', duration: 1, progress: 1 },
                { id: 'v20260101-000000-good', created: now, state: 'done', duration: 1, progress: 1 },
              ],
            }),
          }),
    );
    await p.reload();
    await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
    await p.waitForSelector('[data-play]', { state: 'attached' });
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('[data-play]')].map(b => b.dataset.play)), [
      'v20260101-000000-good',
    ]);
    assert.equal(await p.evaluate(() => !!document.querySelector('#in')), false);
  } finally {
    await p.close();
    await h.close();
  }
});

test('in an overlay, a new item never takes the id of one the overlay took away', { timeout: 60000 }, async t => {
  if (skip) return t.skip(skip);
  const h = await ownHouse('overlay-ids', async (d, run) => {
    await run('add', 'door', 'door-1', 'x=6.2', 'y=10.5', 'w=0.7', 'rot=0');
    await run('copy', 'reno', 'Renovation', '--overlay');
  });
  const p = await pageOf(h.base + 'plan.html?lang=en&scenario=reno');
  try {
    const entries = () =>
      JSON.parse(fs.readFileSync(path.join(h.dir, 'scenarios', 'reno.json'), 'utf8')).items.map(i =>
        i.removed ? `${i.id} removed` : i.change ? `${i.id} changed` : `${i.id} added`,
      );
    await p.evaluate(() => window.floorplan3d.select('door-1'));
    await p.click('#b-del');
    await p.click('#b-del');
    assert.ok(await until(() => entries().includes('door-1 removed')), 'the overlay takes the door away');
    await p.click('#b-door');
    assert.ok(await until(() => entries().includes('door-2 added')), 'the new door has an id of its own');
    assert.deepEqual(entries().sort(), ['door-1 removed', 'door-2 added']);
    assert.ok(h.item('door-1'), 'the house as it is keeps its door');
    assert.deepEqual(p.errors, []);
  } finally {
    await p.close();
    await h.close();
  }
});

test(
  'where nothing can be recorded the Record button stays and says why: a page that only looks, a static copy',
  { timeout: 240000 },
  async t => {
    if (skip || noWebgl) return t.skip(skip || noWebgl);
    const h = await ownHouse('rec-off'),
      small = { width: 1000, height: 640 };
    // the static copy, served as plain files by a server that knows nothing of houses
    const site = path.join(tmp, 'rec-off-site');
    await main(['export', '--folder', h.dir, '--static', site], () => {});
    const TYPES = { html: 'text/html', js: 'text/javascript', json: 'application/json', jpg: 'image/jpeg' };
    const files = http.createServer((req, res) => {
      const f = path.join(site, decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if (!f.startsWith(site) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' });
      res.end(fs.readFileSync(f));
    });
    await new Promise(ok => files.listen(0, '127.0.0.1', ok));
    own.add(files);
    const off = async (p, why) => {
      try {
        const btn = p.locator('#b-rec');
        assert.equal(await btn.textContent(), 'Record');
        assert.equal(await btn.getAttribute('class'), 'rec off');
        assert.match(await btn.getAttribute('title'), why);
        assert.equal(await p.locator('#rec-format').count(), 0, 'no format to pick');
        assert.equal(await p.locator('#pn .vids').count(), 0, 'no list of videos');
        await btn.click();
        assert.equal(await p.evaluate(() => document.querySelector('#recoff').open), true);
        assert.match(await p.locator('#recoff p').textContent(), why);
        await p.locator('#recoff button').click();
        assert.equal(await p.evaluate(() => document.querySelector('#recoff').open), false);
        assert.deepEqual(p.errors, []);
      } finally {
        await p.close();
      }
    };
    try {
      await off(
        await pageOf(h.base + '3d.html?lang=en', small, { extraHTTPHeaders: { 'x-floorplan-readonly': '1' } }),
        /only look at the house/,
      );
      await off(await pageOf(`http://127.0.0.1:${files.address().port}/3d.html?lang=en`, small), /without the server/);
      // the plan of a page that only looks has nothing that draws; the copy of one's own (?edit=1) has all of it
      const adds = async url => {
        const p = await pageOf(url, small);
        try {
          const shown = {};
          for (const b of ['room', 'door', 'window', 'wall']) shown[b] = await p.locator('#b-' + b).isVisible();
          return shown;
        } finally {
          await p.close();
        }
      };
      const plan = `http://127.0.0.1:${files.address().port}/plan.html?lang=en`;
      assert.deepEqual(await adds(plan), { room: false, door: false, window: false, wall: false });
      assert.deepEqual(await adds(plan + '&edit=1'), { room: true, door: true, window: true, wall: true });
      // where it can be recorded, the button is the one that records
      const p = await pageOf(h.base + '3d.html?lang=en', small);
      try {
        assert.equal(await p.locator('#b-rec').getAttribute('class'), 'rec');
        assert.equal(await p.locator('#rec-format').count(), 1);
      } finally {
        await p.close();
      }
    } finally {
      await h.close();
    }
  },
);

test(
  'the 3D opens as the house asks (view3d): scenario, view, camera, lights and names; the address and a choice made here win',
  { timeout: 240000 },
  async t => {
    if (skip || noWebgl) return t.skip(skip || noWebgl);
    const h = await ownHouse('opens', async (d, cli) => {
      await cli('copy', 'renovation', 'Renovation');
      await cli(
        'house-set',
        'view3d.scenario=renovation',
        'view3d.view=low',
        'view3d.night=true',
        'view3d.labels=false',
        'view3d.camera={"from":[20,-6,14],"to":[5,6,1]}',
      );
    });
    const small = { width: 1000, height: 640 },
      asked = { from: [20, 14, -6], to: [5, 1, 6], view: 'low', toPlan: 'renovation', night: true, names: false };
    const state = p =>
      p.evaluate(() => ({
        // the page counts x, height, y
        from: window.floorplan3d.camera.p.map(v => +v.toFixed(2)),
        to: window.floorplan3d.camera.t.map(v => +v.toFixed(2)),
        view: document.querySelector('#view').value,
        toPlan: new URL(document.querySelector('#toPlan').href).searchParams.get('scenario'),
        night: document.querySelector('#b-night').getAttribute('aria-pressed') === 'true',
        names: !document.body.classList.contains('nolabels'),
      }));
    const pages = [];
    const at = async (url, more) => {
      const p = await pageOf(h.base + url, small, more);
      pages.push(p);
      return p;
    };
    try {
      let p = await at('3d.html?lang=en');
      assert.deepEqual(await state(p), asked);
      // the page says how it shows the house now, in the words house.json takes
      assert.deepEqual(await p.evaluate(() => window.floorplan3d.view3d), h.house().view3d);
      // a choice made here is kept, a piece at a time: the lights go off and stay off, the names still follow the house
      await p.locator('#b-night').click();
      await p.reload();
      await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
      assert.deepEqual(await state(p), { ...asked, night: false });
      assert.deepEqual(p.errors, []);
      // the address wins: a view named there has its usual camera
      p = await at('3d.html?lang=en&view=top&scenario=current&night=0&labels=1');
      const named = await state(p);
      assert.deepEqual(
        { ...named, from: null, to: null },
        { from: null, to: null, view: 'top', toPlan: 'current', night: false, names: true },
      );
      assert.notDeepEqual(named.from, asked.from);
      // what an older page kept (all three, chosen or not) gives way to the house
      const key = 'floorplan3d-layers-' + JSON.parse(fs.readFileSync(path.join(h.dir, 'house.json'), 'utf8')).id;
      p = await b.newPage({ viewport: small });
      pages.push(p);
      await p.goto(h.base + 'api/house');
      await p.evaluate(
        k => window.localStorage.setItem(k, JSON.stringify({ hide: [], night: false, labels: true })),
        key,
      );
      await p.goto(h.base + '3d.html?lang=en');
      await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
      assert.deepEqual(await state(p), asked);
      // the plan keeps its own start: the default scenario, with the names
      p = await at('plan.html?lang=en');
      assert.equal(await p.locator('#scenario').inputValue(), 'current');
      assert.equal(await p.evaluate(() => document.body.classList.contains('nolabels')), false);
      // the scenario is gone: the 3D opens on the default one, the rest as asked
      await main(['scenario-remove', 'renovation', '--folder', h.dir], () => {});
      p = await at('3d.html?lang=en');
      assert.deepEqual(await state(p), { ...asked, toPlan: 'current' });
      assert.deepEqual(p.errors, []);
    } finally {
      for (const p of pages) await p.close();
      await h.close();
    }
  },
);

test(
  'the 3D draws a frame only when something in the picture changed, and skips the lamps out of reach',
  { timeout: 120000 },
  async t => {
    if (skip || noWebgl) return t.skip(skip || noWebgl);
    const p = await pageOf(base + '3d.html?lang=en&night=1', { width: 1000, height: 640 });
    try {
      const frames = () => p.evaluate(() => window.floorplan3d.frames);
      await p.waitForTimeout(1200);
      const still = await frames();
      await p.waitForTimeout(1500);
      assert.ok((await frames()) - still <= 2, 'a page left alone draws next to nothing');
      // the camera, or what is picked: frames again
      const before = await frames();
      await p.evaluate(() => window.floorplan3d.pos([12, 9, -6], [5, 0, 8]));
      assert.ok(await until(async () => (await frames()) > before, 3000), 'a camera that moved is drawn');
      const picked = await frames();
      await p.evaluate(() => window.floorplan3d.select('bedroom'));
      assert.ok(await until(async () => (await frames()) > picked, 3000), 'an item picked is drawn');
      // the vendored three.js still has the line this page changes (app/3d.js, at the top)
      assert.match(
        await p.evaluate(() => window.THREE.ShaderChunk.lights_fragment_begin),
        /if \( directLight\.visible \) RE_Direct\(/,
      );
      assert.deepEqual(p.errors, []);
    } finally {
      await p.close();
    }
  },
);

test(
  'the picture quality is chosen on the page and kept in the browser: high unless chosen, medium has fewer points',
  { timeout: 120000 },
  async t => {
    if (skip || noWebgl) return t.skip(skip || noWebgl);
    const p = await pageOf(base + '3d.html?lang=en', { width: 1000, height: 640 });
    try {
      const now = () =>
        p.evaluate(() => ({
          q: window.floorplan3d.quality,
          shown: document.querySelector('#quality').value,
          w: document.querySelector('#stage canvas').width,
        }));
      await p.waitForTimeout(600);
      const high = await now();
      assert.deepEqual([high.q, high.shown], ['high', 'high'], 'high when nothing was chosen');
      // high never draws fewer points, however the camera moves
      for (let i = 0; i < 5; i++) {
        await p.evaluate(i => window.floorplan3d.pos([12 + i, 9, -6], [5, 0, 8]), i);
        await p.waitForTimeout(80);
      }
      assert.equal((await now()).w, high.w);
      await p.selectOption('#quality', 'medium');
      assert.ok(await until(async () => (await now()).w < high.w, 5000), 'medium draws fewer points');
      assert.ok(Math.abs((await now()).w / high.w - 0.7) < 0.01);
      // the choice belongs to the browser: it is there on the next visit
      await p.reload();
      await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0);
      assert.ok(await until(async () => (await now()).w < high.w, 5000));
      assert.deepEqual([(await now()).q, (await now()).shown], ['medium', 'medium']);
      // auto: the whole picture while nothing moves
      await p.selectOption('#quality', 'auto');
      assert.ok(await until(async () => (await now()).w === high.w, 5000), 'auto is whole while still');
      assert.equal((await now()).q, 'auto');
      assert.match(await p.getAttribute('#quality', 'title'), /Auto draws fewer only while the camera moves/);
      assert.deepEqual(p.errors, []);
    } finally {
      await p.close();
    }
  },
);
