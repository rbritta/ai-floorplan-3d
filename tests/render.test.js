// Pictures and the glTF of the example house in a real browser.
// Skips when playwright-core or Chrome is missing; the 3D tests also skip when that Chrome has no WebGL.
/* global document -- the WebGL check runs in the page */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, render, exportGltf } from '../src/render.js';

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
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-test-'));
  fs.cpSync(new URL('../examples/example-house', import.meta.url), path.join(tmp, 'example'), { recursive: true });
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
  await assert.rejects(render({ house: 'example', config, inside: 'nope', out: path.join(tmp, 'x.jpg') }), /nope/);
});

test('the glTF export is a binary glTF', { timeout: 120000 }, async t => {
  if (noBrowser || noWebgl) return t.skip(noBrowser || noWebgl);
  const f = await exportGltf({ house: 'example', config, out: path.join(tmp, 'house.glb') });
  const b = fs.readFileSync(f);
  assert.equal(b.subarray(0, 4).toString('latin1'), 'glTF');
  assert.ok(b.length > 10000);
});
