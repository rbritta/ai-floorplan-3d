// Pictures and the glTF of the example house in a real browser.
// Skips when playwright-core or Chrome is missing; the 3D tests also skip when that Chrome has no WebGL.
/* global document -- the WebGL check runs in the page */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, render, exportGltf, sheet } from '../src/render.js';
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

test('a layer nobody knows is refused, instead of a picture with everything hidden', { timeout: 120000 }, async t => {
  if (noBrowser || noWebgl) return t.skip(noBrowser || noWebgl);
  const out = path.join(tmp, 'layers.jpg');
  await assert.rejects(render({ house: 'example', config, only: 'furnitur', out }), e => {
    assert.match(e.message, /--only furnitur: no such layer; the layers of current: furniture/);
    assert.equal(e.status, 404);
    return true;
  });
  await assert.rejects(render({ house: 'example', config, hide: 'furniture,nope', out }), /--hide nope: no such layer/);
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
