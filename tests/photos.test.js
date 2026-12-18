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
  fs.cpSync(new URL('./fixtures/small-house', import.meta.url), dir, { recursive: true });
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

test('a "%" in the name of a photo or of the house folder is part of the name, not a numbered sequence', async t => {
  if (!hasFfmpeg) return t.skip('no ffmpeg');
  // ffmpeg reads photo%d.jpg as photo1.jpg, photo2.jpg...: each file is the one named, whatever sits next to it
  const src = path.join(dir, 'percent');
  fs.mkdirSync(src);
  const shot = async (name, colour) => {
    await ffmpeg(['-f', 'lavfi', '-i', `color=c=${colour}:s=64x48`, '-frames:v', '1', path.join(src, 'tmp.jpg')]);
    fs.renameSync(path.join(src, 'tmp.jpg'), path.join(src, name));
    return path.join(src, name);
  };
  const files = [
    await shot('my%20dog.jpg', 'green'),
    await shot('photo%d.jpg', 'blue'),
    await shot('photo1.jpg', 'yellow'),
  ];
  // a house folder with a "%" in its name: the pictures are written into it
  const house = path.join(dir, 'house 100%d');
  fs.cpSync(new URL('./fixtures/small-house', import.meta.url), house, { recursive: true });
  const r = await importPhotos(house, files, { prefix: 'p' });
  assert.deepEqual(r.skipped, []);
  assert.deepEqual(
    r.imported.map(x => [x.id, path.basename(x.from)]),
    [
      ['p-01', 'my%20dog.jpg'],
      ['p-02', 'photo%d.jpg'],
      ['p-03', 'photo1.jpg'],
    ],
  );
  const [dog, blue, yellow] = ['p-01', 'p-02', 'p-03'].map(id =>
    fs.readFileSync(path.join(house, 'photos', id + '.jpg')),
  );
  assert.ok(dog[0] === 0xff && dog[1] === 0xd8 && dog.length > 100, 'a JPEG');
  assert.ok(!blue.equals(yellow), 'photo%d.jpg is itself, not photo1.jpg');
  for (const id of ['p-01', 'p-02', 'p-03']) assert.ok(fs.existsSync(thumbnail(house, id)), id);
});

test('a thumbnail is asked for by the id of a photo, never by a path', () => {
  assert.throws(() => thumbnail(dir, '../house'), /not a name inside photos/);
  assert.throws(() => thumbnail(dir, 'thumbs\\..\\..\\x'), /not a name inside photos/);
  assert.throws(() => thumbnail(dir, null), /not a name inside photos/);
  assert.ok(thumbnail(dir, 'IMG_2031').endsWith(path.join('photos', 'thumbs', 'IMG_2031.jpg')), 'an old id stays good');
});

test('a picture given twice goes in once; an import that fails leaves no picture behind', async t => {
  if (!hasFfmpeg) return t.skip('no ffmpeg');
  const house = path.join(dir, 'twice');
  fs.cpSync(new URL('./fixtures/small-house', import.meta.url), house, { recursive: true });
  const shot = async (name, colour) => {
    const f = path.join(dir, name);
    await ffmpeg(['-f', 'lavfi', '-i', `color=c=${colour}:s=64x48`, '-frames:v', '1', f]);
    return f;
  };
  const one = await shot('one.png', 'purple'),
    copy = path.join(dir, 'one copy.png');
  fs.copyFileSync(one, copy);
  const r = await importPhotos(house, [one, copy], { prefix: 'q' });
  assert.deepEqual(
    r.imported.map(x => x.id),
    ['q-01'],
  );
  assert.deepEqual(
    r.skipped.map(x => [path.basename(x.from), x.why, x.id]),
    [['one copy.png', 'the same picture as one.png, given with it', undefined]],
  );
  // the second of two pictures cannot be put in place (something else holds its name): the first goes away again
  fs.mkdirSync(path.join(house, 'photos', 'thumbs', 'q-03.jpg'));
  const before = JSON.stringify(readCatalog(house));
  await assert.rejects(
    importPhotos(house, [await shot('two.png', 'orange'), await shot('three.png', 'white')], { prefix: 'q' }),
  );
  assert.equal(JSON.stringify(readCatalog(house)), before, 'the catalog is as it was');
  assert.deepEqual(
    fs.readdirSync(path.join(house, 'photos')).filter(f => f.endsWith('.jpg')),
    ['q-01.jpg'],
    'no picture the catalog does not know',
  );
  assert.deepEqual(
    fs.readdirSync(house).filter(f => f.startsWith('photos-import-')),
    [],
  );
});

test('an imported photo is the picture alone: where it was taken stays with the original', async t => {
  if (!hasFfmpeg) return t.skip('no ffmpeg');
  const house = path.join(dir, 'exif');
  fs.cpSync(new URL('./fixtures/small-house', import.meta.url), house, { recursive: true });
  const plain = path.join(dir, 'plain.jpg'),
    tagged = path.join(dir, 'tagged.jpg');
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc=size=320x240', '-frames:v', '1', plain]);
  // an EXIF block as a phone writes it: which way up (6: turned a quarter), and text a reader could find
  const tiff = Buffer.alloc(26);
  tiff.write('MM', 0, 'latin1');
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(1, 8);
  tiff.writeUInt16BE(0x0112, 10);
  tiff.writeUInt16BE(3, 12);
  tiff.writeUInt32BE(1, 14);
  tiff.writeUInt16BE(6, 18);
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff, Buffer.from('GPS 1.5 S 2.5 W')]),
    head = Buffer.alloc(4),
    jpg = fs.readFileSync(plain);
  head.writeUInt16BE(0xffe1, 0);
  head.writeUInt16BE(payload.length + 2, 2);
  fs.writeFileSync(tagged, Buffer.concat([jpg.subarray(0, 2), head, payload, jpg.subarray(2)]));
  const r = await importPhotos(house, [tagged], { prefix: 'e' });
  assert.deepEqual(r.skipped, []);
  for (const f of [path.join(house, 'photos', 'e-01.jpg'), thumbnail(house, 'e-01')]) {
    const b = fs.readFileSync(f);
    assert.deepEqual([b.includes('GPS'), b.includes('Exif')], [false, false], f);
  }
});
