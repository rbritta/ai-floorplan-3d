// Importing an image and pulling frames from a video, with media made by ffmpeg itself in a temporary folder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ffmpeg, importPhotos, frames, readCatalog, thumbnail } from '../src/photos.js';

let dir,
  hasFfmpeg = true;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-test-'));
  fs.cpSync(new URL('../examples/example-house', import.meta.url), dir, { recursive: true });
  try {
    await ffmpeg(['-f', 'lavfi', '-i', 'testsrc=duration=4:size=320x240:rate=10', path.join(dir, 'v.mp4')]);
    await ffmpeg(['-f', 'lavfi', '-i', 'color=c=red:s=64x48', '-frames:v', '1', path.join(dir, 'a.png')]);
  } catch {
    hasFfmpeg = false;
  }
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('import makes a JPEG with a thumbnail and adds it to the catalog', async t => {
  if (!hasFfmpeg) return t.skip('no ffmpeg');
  const done = await importPhotos(dir, [path.join(dir, 'a.png')], { prefix: 'f', source: 'test' });
  assert.deepEqual(done, [{ id: 'f-01', from: path.join(dir, 'a.png') }]);
  assert.ok(fs.existsSync(path.join(dir, 'photos', 'f-01.jpg')) && fs.existsSync(thumbnail(dir, 'f-01')));
  assert.equal(readCatalog(dir).photos['f-01'].source, 'test · a.png');
  // no leftover temporary folder
  assert.deepEqual(
    fs.readdirSync(path.join(dir, 'photos')).filter(f => f.startsWith('photos-import-')),
    [],
  );
});

test('frames every second, with the time in the source', async t => {
  if (!hasFfmpeg) return t.skip('no ffmpeg');
  const ids = (await frames(dir, path.join(dir, 'v.mp4'), { every: 1, prefix: 'v' })).map(f => f.id ?? f);
  assert.ok(ids.length >= 3, ids.join());
  assert.match(readCatalog(dir).photos[ids[1]].source, /^video v\.mp4 00:0\d$/);
  await assert.rejects(frames(dir, path.join(dir, 'v.mp4'), { every: 0 }), /every/);
});
