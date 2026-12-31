// Pictures and the glTF of the example house in a real browser.
// Skips when playwright-core or Chrome is missing; the 3D tests also skip when that Chrome has no WebGL.
/* global document -- the WebGL check runs in the page */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, render, exportGltf, sheet, sweepProfiles } from '../src/render.js';
import { pixelSize } from '../src/image.js';
import { main } from '../bin/cli.js';

let tmp,
  config,
  noBrowser = '',
  noWebgl = '';
before(async () => {
  let b;
  try {
    b = await browser();
  } catch (e) {
    noBrowser = e.message.split('\n')[0];
    if (process.env.FLOORPLAN3D_REQUIRE_WEBGL === '1') throw new Error(`FLOORPLAN3D_REQUIRE_WEBGL: ${noBrowser}`);
    return;
  }
  try {
    const p = await b.newPage();
    const gl = await p.evaluate(() => {
      const c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl'));
    });
    if (!gl) noWebgl = 'this Chrome has no WebGL';
  } finally {
    await b.close();
  }
  // in CI, a runner that should render 3D fails instead of skipping without a word
  if (process.env.FLOORPLAN3D_REQUIRE_WEBGL === '1' && noWebgl)
    throw new Error(`FLOORPLAN3D_REQUIRE_WEBGL: ${noWebgl}`);
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-test-'));
  fs.cpSync(new URL('./fixtures/small-house', import.meta.url), path.join(tmp, 'example'), { recursive: true });
  config = { houses: [{ id: 'example', folder: path.join(tmp, 'example') }] };
});
after(() => tmp && fs.rmSync(tmp, { recursive: true, force: true }));

const jpeg = f => {
  const b = fs.readFileSync(f);
  assert.ok(b[0] === 0xff && b[1] === 0xd8 && b.length > 20000, `${f} is a JPEG`);
};

test('the plan renders without page errors', { timeout: 120000 }, async t => {
  if (noBrowser) return t.skip(noBrowser);
  jpeg(await render({ house: 'example', config, page: 'plan', out: path.join(tmp, 'plan.jpg') }));
  await assert.rejects(render({ house: 'example', config, page: 'plan', scenario: 'nope' }), /nope/);
});

test('the 3D view renders from outside and from inside', { timeout: 120000 }, async t => {
  if (noBrowser || noWebgl) return t.skip(noBrowser || noWebgl);
  for (const view of ['open', 'top'])
    jpeg(await render({ house: 'example', config, view, out: path.join(tmp, `${view}.jpg`) }));
  jpeg(await render({ house: 'example', config, inside: 'living', out: path.join(tmp, 'inside.jpg') }));
  const back = await render({
    house: 'example',
    config,
    inside: 'living',
    from: 'x+y+',
    out: path.join(tmp, 'back.jpg'),
  });
  jpeg(back);
  assert.ok(
    !fs.readFileSync(back).equals(fs.readFileSync(path.join(tmp, 'inside.jpg'))),
    'another corner, another view',
  );
  await assert.rejects(render({ house: 'example', config, inside: 'nope', out: path.join(tmp, 'x.jpg') }), /nope/);
  await assert.rejects(render({ house: 'example', config, inside: 'living', from: 'x+' }), /--from/);
});

test('render with guides: depth and lines beside the picture, each of its size', { timeout: 120000 }, async t => {
  if (noBrowser || noWebgl) return t.skip(noBrowser || noWebgl);
  const out = path.join(tmp, 'guided.jpg'),
    made = await render({ house: 'example', config, inside: 'kitchen', guides: ['lines', 'depth'], out });
  assert.deepEqual(made, {
    file: out,
    guides: { depth: path.join(tmp, 'guided-depth.png'), lines: path.join(tmp, 'guided-lines.png') },
  });
  // the picture is of the scene alone, without the header and the panel of the page (1400 × 900), and it is the
  // drawing itself, of the size of the guides: where the page lays the scene out half a point taller than it is drawn
  // (Chrome on Linux), a screenshot of it has one row more
  jpeg(out);
  const size = pixelSize(fs.readFileSync(out));
  assert.ok(size.width < 1400 && size.height < 900, JSON.stringify(size));
  for (const f of Object.values(made.guides)) {
    const b = fs.readFileSync(f);
    assert.equal(b.toString('latin1', 1, 4), 'PNG', f);
    assert.deepEqual(pixelSize(b), size, f);
  }
  // by the command, the guides listed with a comma and a space: each file on its line, depth first
  const folder = path.join(tmp, 'example'),
    two = path.join(tmp, 'two.jpg'),
    said = [];
  await main(['render', '--view', 'low', '--guides', 'lines, depth', '--folder', folder, '--out', two], l =>
    said.push(l),
  );
  assert.deepEqual(said, [
    `${two}\ndepth: ${path.join(tmp, 'two-depth.png')}\nlines: ${path.join(tmp, 'two-lines.png')}`,
  ]);
  // asked without guides, the answer is the file alone, as it always was; and that picture has the names of the
  // rooms over it, which the one with guides leaves out
  const named = path.join(tmp, 'named.jpg'),
    plain = [];
  await main(['render', '--view', 'low', '--scene-only', '--folder', folder, '--out', named], l => plain.push(l));
  assert.deepEqual(plain, [named]);
  assert.ok(!fs.readFileSync(named).equals(fs.readFileSync(two)));
  // as JSON, with one guide asked for and one written; a picture asked as PNG is one
  const one = path.join(tmp, 'one.png'),
    json = [];
  await main(['render', '--view', 'low', '--guides', 'depth', '--json', '--folder', folder, '--out', one], l =>
    json.push(l),
  );
  assert.deepEqual(JSON.parse(json.join('\n')), { file: one, guides: { depth: path.join(tmp, 'one-depth.png') } });
  assert.ok(!fs.existsSync(path.join(tmp, 'one-lines.png')));
  assert.equal(fs.readFileSync(one).toString('latin1', 1, 4), 'PNG');
  assert.deepEqual(pixelSize(fs.readFileSync(one)), pixelSize(fs.readFileSync(two)));
  // what cannot be: said before the browser starts
  const no = more => render({ house: 'example', config, out: path.join(tmp, 'no.jpg'), ...more });
  await assert.rejects(no({ guides: ['depth', 'colour'] }), /--guides: depth, lines \(not colour\)/);
  await assert.rejects(no({ guides: [] }), /--guides: depth, lines$/);
  await assert.rejects(no({ guides: ['depth'], page: 'plan' }), /--guides goes with the 3D page/);
  await assert.rejects(no({ guides: ['depth'], phone: true }), /not with --phone/);
  await assert.rejects(
    main(['render', '--guides', ' ', '--folder', folder, '--out', path.join(tmp, 'no.jpg')], () => {}),
    /--guides: depth, lines$/,
  );
  assert.ok(!fs.existsSync(path.join(tmp, 'no.jpg')));
});

test(
  'sheet puts images in one JPEG; compare shows a room from two corners and from above',
  { timeout: 180000 },
  async t => {
    if (noBrowser) return t.skip(noBrowser);
    const plan = path.join(tmp, 'plan.jpg');
    if (!fs.existsSync(plan)) await render({ house: 'example', config, page: 'plan', out: plan });
    jpeg(
      await sheet({
        items: [
          { file: plan, label: 'a' },
          { file: plan, label: 'b', note: 'the same' },
        ],
        columns: 2,
        out: path.join(tmp, 'sheet.jpg'),
      }),
    );
    await assert.rejects(sheet({ items: [], out: path.join(tmp, 'none.jpg') }), /no image/);
    // more photos than a page holds: one image per page, and the answer says which
    const ex = path.join(tmp, 'example');
    for (const f of ['f-01', 'f-02', 'f-03']) fs.copyFileSync(plan, path.join(ex, 'photos', f + '.jpg'));
    fs.writeFileSync(
      path.join(ex, 'photos', 'photos.json'),
      JSON.stringify({
        format: 1,
        photos: Object.fromEntries(['f-01', 'f-02', 'f-03'].map(f => [f, { file: f + '.jpg' }])),
      }),
    );
    const said = [];
    const second = path.join(tmp, 'sheet-2.jpg');
    await main(['sheet', '--all', '--per-page', '2', '--page', '2', '--folder', ex, '--out', second], l =>
      said.push(l),
    );
    assert.match(said.join('\n'), /^1 photo\(s\) in .*\(page 2 of 2, 3 in all/);
    assert.equal(fs.readFileSync(second).readUInt16BE(0), 0xffd8, 'a JPEG');
    if (noWebgl) return;
    const out = path.join(tmp, 'compare.jpg');
    await main(['compare', 'living', '--folder', path.join(tmp, 'example'), '--out', out], () => {});
    jpeg(out);
  },
);

test('the glTF export is a binary glTF', { timeout: 120000 }, async t => {
  if (noBrowser || noWebgl) return t.skip(noBrowser || noWebgl);
  const f = await exportGltf({ house: 'example', config, out: path.join(tmp, 'house.glb') });
  const b = fs.readFileSync(f);
  assert.equal(b.subarray(0, 4).toString('latin1'), 'glTF');
  assert.ok(b.length > 10000);
  // the JSON chunk: named nodes, and nothing of the page's own state in extras
  const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
  assert.ok(
    json.nodes.every(n => n.name),
    'every node has a name',
  );
  assert.ok(json.nodes.some(n => n.name === 'living floor'));
  assert.ok(json.nodes.every(n => !n.extras || Object.keys(n.extras).every(k => k === 'id')));
});

test(
  'roofs, a vaulted room, a parapet, a fence on a diagonal and a lot away from 0, 0 are drawn; --camera looks from a point',
  { timeout: 180000 },
  async t => {
    if (noBrowser || noWebgl) return t.skip(noBrowser || noWebgl);
    const folder = path.join(tmp, 'roofed');
    fs.cpSync(new URL('./fixtures/small-house', import.meta.url), folder, { recursive: true });
    const hf = path.join(folder, 'house.json'),
      h = JSON.parse(fs.readFileSync(hf, 'utf8'));
    h.lot = { ...h.lot, y: -1 };
    h.roofs = [
      { name: 'Main roof', x0: 0, x1: 10, y0: 2.8, y1: 12.2, height: 2.8, slope: 30, falls: 'x' },
      { name: 'Porch slab', x0: 6.8, x1: 10, y0: 0, y1: 2.8, height: 2.5, open: true, lining: 'beam' },
    ];
    h.fences[0] = { name: 'Front railing', from: [0, -1], to: [6, -1], type: 'railing', height: 2.2 };
    h.fences.push({ name: 'Corner', from: [6, -1], to: [7, 0], type: 'railing' });
    h.surroundings = [
      ...(h.surroundings || []),
      {
        id: 'corner',
        name: 'Corner sidewalk',
        points: [
          [6, -1],
          [7, -1],
          [7, 0],
        ],
        level: 0.05,
      },
    ];
    fs.writeFileSync(hf, JSON.stringify(h));
    const sf = path.join(folder, 'scenarios', 'current.json'),
      sc = JSON.parse(fs.readFileSync(sf, 'utf8'));
    sc.items.find(i => i.id === 'living').vaulted = true;
    sc.items.find(i => i.id === 'bathroom').parapet = 0.6;
    fs.writeFileSync(sf, JSON.stringify(sc));
    const cfg = { houses: [{ id: 'roofed', folder }] };
    const front = await render({ house: 'roofed', config: cfg, view: 'front', out: path.join(tmp, 'roofed.jpg') });
    jpeg(front);
    const shot = await render({
      house: 'roofed',
      config: cfg,
      camera: { from: [14, -6, 1.6], to: [5, 6, 2] },
      out: path.join(tmp, 'roofed-camera.jpg'),
    });
    jpeg(shot);
    assert.ok(!fs.readFileSync(shot).equals(fs.readFileSync(front)), 'the camera is where it was put');
    jpeg(await render({ house: 'roofed', config: cfg, page: 'plan', out: path.join(tmp, 'roofed-plan.jpg') }));
    await assert.rejects(
      render({ house: 'roofed', config: cfg, inside: 'living', camera: { from: [1, 1, 1], to: [2, 2, 1] } }),
      /--camera looks at the 3D view from outside/,
    );
    await assert.rejects(
      render({ house: 'roofed', config: cfg, camera: { from: [1, 1, 1], to: [1, 1, 1] } }),
      /--camera is "x,y,height x,y,height"/,
    );
    const said = [];
    await assert.rejects(
      main(['render', '--camera', '1,2,3', '--folder', folder], l => said.push(l)),
      /--camera is "x,y,height x,y,height"/,
    );
    // the roof is in the scene: two pitches of the main roof, and the slab with its lining
    const glb = fs.readFileSync(await exportGltf({ house: 'roofed', config: cfg, out: path.join(tmp, 'roofed.glb') }));
    const names = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8')).nodes.map(n => n.name);
    assert.equal(names.filter(n => n === 'roof Main roof').length, 2);
    assert.equal(names.filter(n => n === 'roof Porch slab').length, 2);
    assert.ok(!names.includes('living ceiling'), 'a vaulted room has the roof for a ceiling');
    assert.ok(names.includes('kitchen ceiling'));
    assert.ok(names.includes('fence') && names.includes('fence bars'));
    assert.ok(names.includes('ground corner'), 'ground of another shape than a rectangle');
  },
);

test('a layer nobody knows is refused, instead of a picture with everything hidden', { timeout: 120000 }, async t => {
  if (noBrowser || noWebgl) return t.skip(noBrowser || noWebgl);
  const out = path.join(tmp, 'layers.jpg');
  await assert.rejects(render({ house: 'example', config, only: 'furnitur', out }), e => {
    assert.match(e.message, /--only furnitur: no such layer; the layers of current: furniture/);
    assert.equal(e.status, 404);
    return true;
  });
  await assert.rejects(render({ house: 'example', config, hide: 'furniture,nope', out }), /--hide nope: no such layer/);
  // and so is leaving out a mezzanine the house does not have
  await assert.rejects(render({ house: 'example', config, mezzanine: false, out }), e => {
    assert.match(e.message, /--no-mezzanine: current has no mezzanine \(an object of kind mezzanine/);
    assert.equal(e.status, 404);
    return true;
  });
  // the fences are left out in 3D only: the plan draws none
  await assert.rejects(
    render({ house: 'example', config, fences: false, page: 'plan', out }),
    /--no-fences goes with the 3D page/,
  );
  assert.equal(fs.existsSync(out), false);
  // the layers there are, in any case
  jpeg(await render({ house: 'example', config, hide: 'Furniture, lights', out }));
  // only a room or an outdoor area is walked into, and only on the 3D page
  await assert.rejects(render({ house: 'example', config, inside: 'd-entry', out }), /it is a door; walk into a room/);
  await assert.rejects(render({ house: 'example', config, inside: 'table', out }), /it is an object/);
  await assert.rejects(
    render({ house: 'example', config, page: 'plan', inside: 'living', out }),
    /--inside goes with the 3D page/,
  );
});

test(
  'on Windows the browser starts on a profile that asks Windows nothing, removed when it closes',
  { timeout: 60000 },
  async t => {
    if (process.platform !== 'win32') return t.skip('only Windows counts the question as a failed logon');
    if (noBrowser) return t.skip(noBrowser);
    const b = await browser();
    let dir;
    try {
      const p = await b.newPage();
      await p.goto('chrome://version');
      // the page gives <profile>\Default
      dir = path.dirname((await p.locator('#profile_path').textContent()).trim());
      assert.match(path.basename(dir), /^floorplan3d-chrome-/);
      const state = JSON.parse(fs.readFileSync(path.join(dir, 'Local State'), 'utf8'));
      assert.equal(state.password_manager.os_password_blank, false, 'the profile says the password is not blank');
      assert.equal(fs.readFileSync(path.join(dir, 'floorplan3d.pid'), 'utf8'), String(process.pid), 'and whose it is');
    } finally {
      await b.close();
    }
    for (let i = 0; fs.existsSync(dir) && i < 100; i++) await new Promise(ok => setTimeout(ok, 100));
    assert.equal(fs.existsSync(dir), false, `${dir} is removed`);
  },
);

test('a profile whose process is gone is removed at the next start; one in use, or just made, stays', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'f3d-profiles-'));
  try {
    const make = (name, pid) => {
      const p = path.join(dir, `floorplan3d-chrome-${name}`);
      fs.mkdirSync(path.join(p, 'Default'), { recursive: true });
      fs.writeFileSync(path.join(p, 'Local State'), '{}');
      if (pid !== undefined) fs.writeFileSync(path.join(p, 'floorplan3d.pid'), String(pid));
      return p;
    };
    // a process that has ended: its number is nobody's now
    const ended = spawnSync(process.execPath, ['-e', ''], { windowsHide: true }).pid;
    const killed = make('killed', ended),
      mine = make('mine', process.pid),
      unnamed = make('unnamed'),
      halfWritten = make('half', ''),
      other = path.join(dir, 'something-else');
    fs.mkdirSync(other);
    assert.deepEqual(await sweepProfiles(dir), [killed]);
    assert.equal(fs.existsSync(killed), false, 'the one of the process that ended is gone');
    for (const p of [mine, unnamed, halfWritten, other])
      assert.equal(fs.existsSync(p), true, `${path.basename(p)} stays`);
    // two days later the ones that name no process are left over too
    assert.deepEqual((await sweepProfiles(dir, Date.now() + 2 * 86400000)).sort(), [halfWritten, unnamed].sort());
    assert.deepEqual(fs.readdirSync(dir).sort(), ['floorplan3d-chrome-mine', 'something-else']);
    assert.deepEqual(await sweepProfiles(path.join(dir, 'not-there')), [], 'no folder, nothing to remove');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
