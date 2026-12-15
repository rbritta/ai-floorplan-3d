// Pictures and the glTF of the example house in a real browser. Skips when playwright-core or Chrome is missing.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, render, exportGltf } from '../src/render.js';

let tmp,
  config,
  why = '';
before(async () => {
  try {
    await (await browser()).close();
  } catch (e) {
    why = e.message.split('\n')[0];
    return;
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

test('the 3D view and the plan render without page errors', { timeout: 120000 }, async t => {
  if (why) return t.skip(why);
  for (const [page, view] of [
    ['3d', 'open'],
    ['3d', 'top'],
    ['plan', 'open'],
  ]) {
    const f = await render({ house: 'example', config, page, view, out: path.join(tmp, `${page}-${view}.jpg`) });
    jpeg(f);
  }
  jpeg(await render({ house: 'example', config, inside: 'living', out: path.join(tmp, 'inside.jpg') }));
  await assert.rejects(render({ house: 'example', config, inside: 'nope', out: path.join(tmp, 'x.jpg') }), /nope/);
});

test('the glTF export is a binary glTF', { timeout: 120000 }, async t => {
  if (why) return t.skip(why);
  const f = await exportGltf({ house: 'example', config, out: path.join(tmp, 'house.glb') });
  const b = fs.readFileSync(f);
  assert.equal(b.subarray(0, 4).toString('latin1'), 'glTF');
  assert.ok(b.length > 10000);
});
