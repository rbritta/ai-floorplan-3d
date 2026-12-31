// A house that came from Sweet Home 3D in a real browser: its walls, corners and curves dragged on the plan, and its
// models, pictures and openings in 3D. Skips when playwright-core or Chrome is missing (and 3D without WebGL).
/* global window, document, THREE -- the checks run in the page */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser } from '../src/render.js';
import { createServer } from '../src/server.js';
import { open } from '../src/house.js';
import { main } from '../bin/cli.js';
import { noBrowser, noWebglIn } from './webgl.js';
import { centreOf } from './page.js';
import { zip, png, objOf } from './make.js';

let tmp,
  b,
  srv,
  dir,
  base,
  skip = '',
  noWebgl = '';
const oldEnv = {};
const box = (name, material, min, max) => ({ name, material, min, max });
before(async () => {
  try {
    b = await browser();
  } catch (e) {
    skip = noBrowser(e);
    return;
  }
  noWebgl = await noWebglIn(b);
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-drawn-'));
  dir = path.join(tmp, 'flat');
  const src = path.join(tmp, 'flat.sh3d'),
    wall = (id, x0, y0, x1, y1, more = '') =>
      `<wall id='${id}' xStart='${x0}' yStart='${y0}' xEnd='${x1}' yEnd='${y1}' thickness='10' height='250' ${more}/>`,
    points = pts => pts.map(([x, y]) => `<point x='${x}' y='${y}'/>`).join('');
  fs.writeFileSync(
    src,
    zip({
      'Home.xml': `<home version='7000' wallHeight='250'>
        ${wall('n', 0, 0, 600, 0)}${wall('e', 600, 0, 600, 400)}${wall('s', 600, 400, 0, 400)}${wall('w', 0, 400, 0, 0)}
        <room name='Living room' floorColor='FF806040'>${points([
          [5, 5],
          [595, 5],
          [595, 250],
          [450, 395],
          [5, 395],
        ])}</room>
        <doorOrWindow name='Door' x='300' y='400' width='90' depth='10' height='210'/>
        <doorOrWindow name='Window' x='150' y='0' width='120' depth='10' height='120' elevation='90' model='win.obj'/>
        <pieceOfFurniture name='Cabinet' x='300' y='200' width='100' depth='100' height='100' model='box.obj'>
          <texture name='Red' width='20' height='20' image='red'/></pieceOfFurniture></home>`,
      'box.obj': objOf([box('body', 'white', [0, 0, 0], [1, 1, 1])]),
      'win.obj': objOf([box('frame', 'white', [0, 0, 0], [1, 1, 1])]),
      red: png([220, 20, 20]),
    }),
  );
  for (const k of Object.keys(process.env).filter(
    k => k.startsWith('FLOORPLAN3D_') && k !== 'FLOORPLAN3D_PLAYWRIGHT',
  )) {
    oldEnv[k] = process.env[k];
    delete process.env[k];
  }
  process.env.FLOORPLAN3D_CONFIG = path.join(tmp, 'config.json');
  await main(['import-sh3d', src, 'flat', dir], () => {});
  srv = createServer({ config: { houses: [{ id: 'flat', folder: dir }] } });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${srv.address().port}/h/flat/`;
});
after(async () => {
  delete process.env.FLOORPLAN3D_CONFIG;
  Object.assign(process.env, oldEnv);
  if (b) await b.close();
  if (srv)
    await new Promise(ok => {
      srv.close(ok);
      srv.closeAllConnections();
    });
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});
const item = id =>
  open(dir)
    .scenario('current')
    .items.find(i => i.id === id);
const until = async ok => {
  for (const t0 = Date.now(); Date.now() - t0 < 15000;) {
    if (await ok()) return true;
    await new Promise(r => setTimeout(r, 100));
  }
  return false;
};
const near = (a, b, tol = 0.06) => a.flat().every((v, i) => Math.abs(v - b.flat()[i]) <= tol);
async function pageOf(address) {
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  p.setDefaultTimeout(10000);
  p.errors = [];
  p.on('pageerror', e => p.errors.push(e.message));
  p.on('console', m => m.type() === 'error' && p.errors.push(m.text()));
  await p.goto(address);
  await p.waitForFunction(
    () => window.floorplan3d && window.floorplan3d.ready > 0 && !(window.floorplan3d.loading > 0),
  );
  return p;
}

test(
  'the plan: a wall, a corner, a curve and an outline are dragged; a door stands on the wall it is taken to',
  { timeout: 60000 },
  async t => {
    if (skip) return t.skip(skip);
    const p = await pageOf(base + 'plan.html?lang=en');
    try {
      const select = id => p.evaluate(i => window.floorplan3d.select(i), id),
        centre = css => centreOf(p.locator(css)),
        handle = (id, h) => centre(`g.room[data-id="${id}"] [data-h="${h}"]`);
      // metres to pixels, by the two ends of a wall whose place is known
      await select('wall');
      const [a, z] = [await handle('wall', 'from'), await handle('wall', 'to')],
        w0 = item('wall'),
        px = (z[0] - a[0]) / (w0.to[0] - w0.from[0]);
      const drag = async (from, dx, dy) => {
        await p.mouse.move(...from);
        await p.mouse.down();
        for (let i = 1; i <= 6; i++) await p.mouse.move(from[0] + (dx * px * i) / 6, from[1] + (dy * px * i) / 6);
        await p.mouse.up();
      };
      // the whole wall: the corners it makes and the window on it go along
      const win = item('window');
      await drag([a[0] + (z[0] - a[0]) * 0.8, a[1]], 0, -0.5);
      assert.ok(
        await until(() =>
          near(
            [item('wall').from, item('wall').to],
            [
              [w0.from[0], w0.from[1] - 0.5],
              [w0.to[0], w0.to[1] - 0.5],
            ],
          ),
        ),
      );
      assert.ok(
        await until(
          () => near(item('wall-2').from, item('wall').to, 1e-6) && near(item('wall-4').to, item('wall').from, 1e-6),
        ),
        'its corners',
      );
      assert.ok(await until(() => near([[item('window').x, item('window').y]], [[win.x, win.y - 0.5]])), 'its window');
      // a corner, with the two walls that make it
      await drag(await handle('wall', 'to'), 1, 0);
      assert.ok(await until(() => near(item('wall').to, [w0.to[0] + 1, w0.to[1] - 0.5])), 'the end');
      assert.ok(await until(() => near(item('wall-2').from, item('wall').to, 1e-6)), 'and the wall that starts there');
      // bent, and straight again
      await select('wall-4');
      await drag(await handle('wall-4', 'arc'), -0.8, 0);
      assert.ok(await until(() => Math.abs(item('wall-4').arc || 0) > 60), 'a curve');
      await drag(await handle('wall-4', 'arc'), 0.8, 0);
      assert.ok(await until(() => item('wall-4').arc === undefined), 'straight');
      // a corner of the room
      await select('living-room');
      const pts = item('living-room').points.length;
      const before = item('living-room');
      await drag(await handle('living-room', 'p3'), -0.5, 0);
      assert.ok(await until(() => JSON.stringify(item('living-room').points) !== JSON.stringify(before.points)));
      assert.equal(item('living-room').points.length, pts);
      // the door, taken near the wall on the right, turns with it
      const d = item('door'),
        at = [0, 1].map(i => (item('wall-2').from[i] + item('wall-2').to[i]) / 2);
      await select('door');
      const [l0, l1] = [await handle('door', '-1,0'), await handle('door', '1,0')];
      await drag([(l0[0] + l1[0]) / 2, (l0[1] + l1[1]) / 2], at[0] - 0.1 - d.x, at[1] - d.y);
      assert.ok(await until(() => (item('door').rot || 0) % 180 !== 0), 'it goes the way of the wall');
      const s = item('wall-2'),
        e = item('door'),
        l = Math.hypot(s.to[0] - s.from[0], s.to[1] - s.from[1]);
      assert.ok(
        Math.abs((e.x - s.from[0]) * (s.to[1] - s.from[1]) - (e.y - s.from[1]) * (s.to[0] - s.from[0])) / l < 0.005,
        'on its line',
      );
      // a new one, by the button
      const n = open(dir).scenario('current').items.length;
      await p.click('#b-wall');
      assert.ok(await until(() => open(dir).scenario('current').items.length === n + 1));
      assert.deepEqual(p.errors, []);
    } finally {
      await p.close();
    }
  },
);

test(
  'a change from elsewhere in the middle of a drag: the corner stays whole, and what was not dragged is up to date',
  { timeout: 60000 },
  async t => {
    if (skip) return t.skip(skip);
    const p = await pageOf(base + 'plan.html?lang=en');
    try {
      const centre = css => centreOf(p.locator(css)),
        // someone else writes something, and the page hears of it
        elsewhere = async change => {
          const seen = await p.evaluate(() => window.floorplan3d.ready);
          open(dir).change('current', c => change(id => c.items.find(i => i.id === id)));
          await p.waitForFunction(n => window.floorplan3d.ready > n, seen);
        };
      await p.evaluate(() => window.floorplan3d.select('wall-3'));
      // the wall at the bottom, by the corner it makes with another one
      const w = item('wall-3'),
        mate = open(dir)
          .scenario('current')
          .items.flatMap(i => (i.type === 'wall' && i.id !== w.id ? ['from', 'to'].map(e => [i.id, e, i[e]]) : []))
          .find(([, , at]) => near(at, w.to, 1e-6));
      const at = await centre('g.room[data-id="wall-3"] [data-h="to"]');
      await p.mouse.move(...at);
      await p.mouse.down();
      for (let i = 1; i <= 5; i++) await p.mouse.move(at[0], at[1] + i * 6);
      await elsewhere(it => (it('cabinet').notes = 'moved in on Monday'));
      await p.mouse.up();
      assert.ok(await until(() => !near(item('wall-3').to, w.to, 0.05)), 'the corner is where it was let go');
      assert.ok(await until(() => near(item(mate[0])[mate[1]], item('wall-3').to, 1e-6)), 'with both walls');
      // pressed and let go without moving: nothing to save, and what changed meanwhile is taken in
      const c = await centre('g.room[data-id="cabinet"]');
      await p.mouse.move(...c);
      await p.mouse.down();
      await elsewhere(it => (it('cabinet').name = 'Tall cabinet'));
      await p.mouse.up();
      await p.waitForFunction(() => window.floorplan3d.items.find(i => i.id === 'cabinet').name === 'Tall cabinet');
      assert.deepEqual(p.errors, []);
    } finally {
      await p.close();
    }
  },
);

test(
  '3D: the picture inside a model is shown, ceilings keep the sun out, low walls cut the windows too',
  { timeout: 60000 },
  async t => {
    if (skip || noWebgl) return t.skip(skip || noWebgl);
    const p = await pageOf(base + '3d.html?lang=en');
    try {
      // the scene, by whatever is added to it next
      const scene = (id, room = null) =>
        p.evaluate(
          ([id, room]) => {
            const add = THREE.Object3D.prototype.add;
            let last = null;
            THREE.Object3D.prototype.add = function (...a) {
              last = this;
              return add.apply(this, a);
            };
            if (room) window.floorplan3d.enter(room);
            else window.floorplan3d.setView('top');
            THREE.Object3D.prototype.add = add;
            while (last.parent) last = last.parent;
            const out = [];
            last.traverse(m => {
              let own = m;
              while (own && own.userData.id !== id) own = own.parent;
              if (!m.isMesh || !(own || m.name.includes(id))) return;
              const mat = [m.material].flat()[0],
                img = mat.map && mat.map.image;
              out.push({
                name: m.name,
                picture: !!img && img.width > 0,
                cut: mat.clippingPlanes ? mat.clippingPlanes[0].constant : null,
                shadow: m.castShadow,
                both: mat.shadowSide === THREE.DoubleSide,
              });
            });
            return out;
          },
          [id, room],
        );
      const inside = await scene('cabinet', 'living-room');
      assert.ok(inside.length && inside.some(m => m.picture), `the picture of the model: ${JSON.stringify(inside)}`);
      const lid = (await scene('ceiling', 'living-room')).filter(m => /ceiling$/.test(m.name));
      assert.ok(lid.length && lid.every(m => m.shadow && m.both), JSON.stringify(lid));
      // a window model is not picked, so it carries no id
      const above = (await scene('')).filter(m => m.name === 'model');
      assert.ok(
        above.some(m => m.cut > 0 && m.cut < 2),
        `the window model ends where the low walls do: ${JSON.stringify(above)}`,
      );
      // the guides of a picture cut it too. Facing the window from 2 m, the eye at 1.6 m: all that is in the upper
      // part of the picture stands higher than the eye, which is the window in its wall, or the sky over a low wall
      const over = view =>
        p.evaluate(async view => {
          const w = window.floorplan3d.items.find(i => i.type === 'window');
          window.floorplan3d.setView(view, true);
          window.floorplan3d.pos([w.x, 1.6, w.y + 2], [w.x, 1.6, w.y]);
          await new Promise(ok => window.requestAnimationFrame(() => window.requestAnimationFrame(ok)));
          const im = new window.Image();
          im.src = window.floorplan3d.guides(['depth']).depth;
          await im.decode();
          const c = document.createElement('canvas');
          c.width = im.width;
          c.height = Math.floor(im.height * 0.4);
          const g = c.getContext('2d');
          g.drawImage(im, 0, 0);
          const d = g.getImageData(0, 0, c.width, c.height).data;
          let seen = 0;
          for (let i = 0; i < d.length; i += 4) if (d[i]) seen++;
          return seen / (d.length / 4);
        }, view);
      const whole = await over('open'),
        low = await over('low');
      assert.ok(whole > 0.9, `the wall and its window, whole: ${whole}`);
      assert.equal(low, 0, 'over the low walls');
      assert.deepEqual(p.errors, [], 'nothing refused by the policy of the page');
    } finally {
      await p.close();
    }
  },
);
