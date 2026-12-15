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
  assert.deepEqual(done, { imported: [{ id: 'f-01', from: path.join(dir, 'a.png') }], skipped: [], version: 1 });
  assert.ok(fs.existsSync(path.join(dir, 'photos', 'f-01.jpg')) && fs.existsSync(thumbnail(dir, 'f-01')));
  assert.equal(readCatalog(dir).photos['f-01'].source, 'test · a.png');
  // the temporary folder (next to photos/, in the house folder) is gone
  assert.deepEqual(
    fs.readdirSync(dir).filter(f => f.startsWith('photos-import-')),
    [],
  );
});

test('import leaves out a file it cannot read and one already in, and says which', async t => {
  if (!hasFfmpeg) return t.skip('no ffmpeg');
  fs.writeFileSync(path.join(dir, 'broken.jpg'), 'not an image');
  const r = await importPhotos(dir, [path.join(dir, 'a.png'), path.join(dir, 'broken.jpg')]);
  assert.deepEqual(r.imported, []);
  // each file with its own reason
  assert.equal(r.skipped.length, 2);
  assert.match(r.skipped.find(x => path.basename(x.from) === 'a.png').why, /^already f-01$/);
  assert.match(r.skipped.find(x => path.basename(x.from) === 'broken.jpg').why, /ffmpeg|image|invalid/i);
  assert.equal(Object.keys(readCatalog(dir).photos).length, 1);
  // a folder: a video and a text file in it are listed, not imported
  const box = path.join(dir, 'box');
  fs.mkdirSync(box);
  fs.copyFileSync(path.join(dir, 'v.mp4'), path.join(box, 'clip.mp4'));
  fs.writeFileSync(path.join(box, 'notes.txt'), 'x');
  const f = await importPhotos(dir, [box]);
  assert.deepEqual(f.skipped.map(x => [path.basename(x.from), x.why]).sort(), [
    ['clip.mp4', 'a video: frames pulls photos from it'],
    ['notes.txt', 'not an image'],
  ]);
});

test('frames every second, with the time in the source', async t => {
  if (!hasFfmpeg) return t.skip('no ffmpeg');
  const ids = (await frames(dir, path.join(dir, 'v.mp4'), { every: 1, prefix: 'v' })).imported.map(f => f.id);
  assert.ok(ids.length >= 3, ids.join());
  assert.match(readCatalog(dir).photos[ids[1]].source, /^video v\.mp4 00:0\d$/);
  await assert.rejects(frames(dir, path.join(dir, 'v.mp4'), { every: 0 }), /every/);
  // --max cut the video short: the answer says where it stopped
  const cut = await frames(dir, path.join(dir, 'v.mp4'), { every: 1, prefix: 'w', max: 2 });
  assert.equal(cut.imported.length + cut.skipped.length, 2, 'the same frames as before: already in');
  assert.deepEqual(cut.stopped && [cut.stopped.of, cut.stopped.max], ['00:04', 2]);
});
