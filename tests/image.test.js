// What an image says besides its pixels stays out of the house folder and out of a static copy.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withoutMetadata, pixelSize } from '../src/image.js';
import { main } from '../bin/cli.js';

const FIXTURE = fileURLToPath(new URL('./fixtures/small-house', import.meta.url));
let tmp;
before(() => (tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-image-'))));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** A JPEG segment: its marker and its payload. */
const seg = (marker, payload) => {
  const b = Buffer.alloc(4 + payload.length);
  b.writeUInt16BE(0xff00 | marker, 0);
  b.writeUInt16BE(payload.length + 2, 2);
  Buffer.from(payload).copy(b, 4);
  return b;
};
/** An EXIF block that says which way up the picture is, and where it was taken. */
const exif = turn => {
  const t = Buffer.alloc(8 + 2 + 12 + 4);
  t.write('MM', 0, 'latin1');
  t.writeUInt16BE(42, 2);
  t.writeUInt32BE(8, 4);
  t.writeUInt16BE(1, 8);
  t.writeUInt16BE(0x0112, 10);
  t.writeUInt16BE(3, 12);
  t.writeUInt32BE(1, 14);
  t.writeUInt16BE(turn, 18);
  return Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), t, Buffer.from('GPS 1.5 S 2.5 W')]);
};
const SCAN = [1, 2, 0xff, 0x00, 3, 0xff, 0xd0, 4, 5]; // with a stuffed byte and a restart marker
const jpeg = ({ turn = 6, end = true } = {}) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    seg(0xe1, exif(turn)),
    seg(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>by someone</x:xmpmeta>', 'latin1')),
    seg(0xe2, Buffer.from('ICC_PROFILE\0\x01\x01profile', 'latin1')),
    seg(0xed, Buffer.from('Photoshop 3.0\0caption', 'latin1')),
    seg(0xfe, Buffer.from('a comment')),
    seg(0xdb, Buffer.alloc(65)),
    seg(0xc0, [8, 0, 10, 0, 20, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    seg(0xda, [3, 1, 0, 2, 0, 3, 0, 0, 63, 0]),
    Buffer.from(SCAN),
    ...(end ? [Buffer.from([0xff, 0xd9]), Buffer.from('a second picture the camera kept after the end')] : []),
  ]);
const chunk = (type, data = Buffer.alloc(0)) => {
  const c = Buffer.alloc(12 + data.length);
  c.writeUInt32BE(data.length, 0);
  c.write(type, 4, 'latin1');
  Buffer.from(data).copy(c, 8);
  return c;
};
const png = () => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(40, 0);
  ihdr.writeUInt32BE(20, 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('iCCP', Buffer.from('profile')),
    chunk('tEXt', Buffer.from('Comment\0taken at 1.5 S 2.5 W')),
    chunk('iTXt', Buffer.from('XML:com.adobe.xmp\0\0\0\0\0<x:xmpmeta/>')),
    chunk('eXIf', Buffer.from('MM\0*')),
    chunk('tIME', Buffer.alloc(7)),
    chunk('IDAT', Buffer.from([1, 2, 3])),
    chunk('IEND'),
    Buffer.from('after the end'),
  ]);
};
const riff = (type, data) => {
  const b = Buffer.alloc(8 + data.length + (data.length & 1));
  b.write(type, 0, 'latin1');
  b.writeUInt32LE(data.length, 4);
  Buffer.from(data).copy(b, 8);
  return b;
};
const webp = () => {
  const vp8x = Buffer.alloc(10);
  vp8x[0] = 0x2c; // a colour profile, EXIF and XMP follow
  const body = Buffer.concat([
    riff('VP8X', vp8x),
    riff('ICCP', Buffer.from('profile')),
    riff('VP8 ', Buffer.from([1, 2, 3])),
    riff('EXIF', Buffer.from('GPS 1.5 S 2.5 W')),
    riff('XMP ', Buffer.from('<x:xmpmeta/>')),
  ]);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, body]);
};

test('a JPEG keeps its picture, its colours and which way up it is; where and when it was taken go', () => {
  const out = withoutMetadata(jpeg());
  for (const gone of ['GPS', 'xmpmeta', 'Photoshop', 'a comment', 'a second picture'])
    assert.equal(out.includes(gone), false, gone);
  for (const kept of ['JFIF', 'ICC_PROFILE']) assert.equal(out.includes(kept), true, kept);
  assert.equal(out.includes(Buffer.from(SCAN)), true, 'the scan is as it was');
  assert.deepEqual([...out.subarray(-2)], [0xff, 0xd9]);
  // the way up is said again, alone, right after the JFIF header
  const at = out.indexOf(Buffer.from('Exif\0\0', 'latin1'));
  assert.equal(at, 2 + 4 + 14 + 4, 'after SOI and JFIF');
  assert.equal(out.readUInt16LE(at + 6 + 8 + 2 + 8), 6);
  // upright already: nothing to say
  assert.equal(withoutMetadata(jpeg({ turn: 1 })).includes('Exif'), false);
  // cut short in its scan (a download that stopped): kept as far as it goes, and closed
  const short = withoutMetadata(jpeg({ end: false }));
  assert.deepEqual([short.includes('GPS'), short.includes(Buffer.from(SCAN)), short.at(-1)], [false, true, 0xd9]);
  // stripping what is already stripped changes nothing
  assert.deepEqual(withoutMetadata(out), out);
  // its size is the one it is shown at: stored 20 × 10 and turned on its side, it is 10 wide, before and after
  assert.deepEqual(pixelSize(jpeg()), { width: 10, height: 20 });
  assert.deepEqual(pixelSize(out), { width: 10, height: 20 });
  assert.deepEqual(pixelSize(jpeg({ turn: 3 })), { width: 20, height: 10 }, 'upside down keeps its sides');
  // each of the eight ways up: the four that lie on a side (5 to 8) swap the sides, the other four keep them
  for (const turn of [1, 2, 3, 4, 5, 6, 7, 8])
    assert.deepEqual(
      pixelSize(jpeg({ turn })),
      turn >= 5 ? { width: 10, height: 20 } : { width: 20, height: 10 },
      `orientation ${turn}`,
    );
  assert.deepEqual(pixelSize(withoutMetadata(jpeg({ turn: 1 }))), { width: 20, height: 10 });
});

test('a PNG and a WebP lose their text and EXIF blocks; what is none of the three is refused', () => {
  const p = withoutMetadata(png());
  for (const gone of ['tEXt', 'iTXt', 'eXIf', 'tIME', 'taken at', 'after the end'])
    assert.equal(p.includes(gone), false, gone);
  for (const kept of ['IHDR', 'iCCP', 'IDAT', 'IEND']) assert.equal(p.includes(kept), true, kept);
  const w = withoutMetadata(webp());
  assert.deepEqual([w.includes('EXIF'), w.includes('XMP '), w.includes('GPS')], [false, false, false]);
  assert.deepEqual([w.includes('ICCP'), w.includes('VP8 ')], [true, true]);
  assert.equal(w.readUInt32LE(4), w.length - 8, 'the size in the header is the new one');
  assert.equal(w[20], 0x20, 'the header no longer announces EXIF and XMP');
  assert.equal(withoutMetadata(Buffer.from('GIF89a' + 'x'.repeat(40))), null);
  assert.equal(withoutMetadata(png().subarray(0, 60)), null, 'a PNG without its end');
  assert.equal(withoutMetadata(Buffer.from([0xff, 0xd8, 0x00, 0x01, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), null);
  assert.equal(withoutMetadata('not bytes'), null);
});

test('the static copy takes the aerial photo without its metadata, whoever put the file there', async () => {
  const d = path.join(tmp, 'house'),
    site = path.join(tmp, 'site');
  fs.cpSync(FIXTURE, d, { recursive: true });
  // an image put in base/ by hand, as a house made before the check has it
  fs.mkdirSync(path.join(d, 'base'), { recursive: true });
  fs.writeFileSync(path.join(d, 'base', 'aerial.jpg'), jpeg());
  fs.writeFileSync(path.join(d, 'base', 'drawing.gif'), 'GIF89a' + 'x'.repeat(40));
  const hf = path.join(d, 'house.json'),
    set = file => {
      const h = JSON.parse(fs.readFileSync(hf, 'utf8'));
      h.baseImage = { file, x: 0, y: 0, width: 10, height: 5 };
      fs.writeFileSync(hf, JSON.stringify(h));
    };
  set('base/aerial.jpg');
  const lines = [];
  await main(['export', '--static', site, '--folder', d], t => lines.push(t));
  const out = fs.readFileSync(path.join(site, 'base', 'aerial.jpg'));
  assert.deepEqual([out.includes('GPS'), out.includes('JFIF'), out.includes(Buffer.from(SCAN))], [false, true, true]);
  // with the notes too: they are text of the house, not what a camera wrote
  await main(['export', '--static', site + '-notes', '--with-notes', '--folder', d], () => {});
  assert.equal(fs.readFileSync(path.join(site + '-notes', 'base', 'aerial.jpg')).includes('GPS'), false);
  // an image whose metadata cannot be taken off stays out, and the answer says so
  set('base/drawing.gif');
  const said = [];
  await main(['export', '--static', path.join(tmp, 'site2'), '--folder', d], t => said.push(t));
  assert.match(said.join('\n'), /left out .*baseImage \(base\/drawing\.gif\)/);
  assert.equal(fs.existsSync(path.join(tmp, 'site2', 'base', 'drawing.gif')), false);
});

test('the static copy takes every photo without its metadata, also one put in photos/ by hand', async () => {
  const d = path.join(tmp, 'house-photos'),
    site = path.join(tmp, 'site-photos');
  fs.cpSync(FIXTURE, d, { recursive: true });
  // photos put in the folder by hand
  fs.mkdirSync(path.join(d, 'photos', 'thumbs'), { recursive: true });
  fs.writeFileSync(path.join(d, 'photos', 'front.jpg'), jpeg());
  fs.writeFileSync(path.join(d, 'photos', 'thumbs', 'front.jpg'), jpeg());
  fs.writeFileSync(path.join(d, 'photos', 'side.jpg'), Buffer.concat([jpeg().subarray(0, 2), Buffer.alloc(30)]));
  fs.writeFileSync(
    path.join(d, 'photos', 'photos.json'),
    JSON.stringify({ format: 1, photos: { front: { file: 'front.jpg' }, side: { file: 'side.jpg' } } }),
  );
  await main(['link', 'kitchen', 'front', 'side', '--folder', d], () => {});
  const said = [];
  await main(['export', '--static', site, '--folder', d], t => said.push(t));
  for (const f of ['photos/front.jpg', 'photos/thumbs/front.jpg']) {
    const out = fs.readFileSync(path.join(site, f));
    assert.deepEqual([out.includes('GPS'), out.includes(Buffer.from(SCAN))], [false, true], f);
  }
  // one whose metadata cannot be taken off stays out, of the folder and of the catalog, and the answer says so
  assert.equal(fs.existsSync(path.join(site, 'photos', 'side.jpg')), false);
  assert.match(said.join('\n'), /1 photo\(s\) in/);
  assert.match(said.join('\n'), /left out .*photo side \(side\.jpg\): not a JPEG, PNG or WebP/);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(site, 'photos', 'photos.json'), 'utf8')).photos), [
    'front',
  ]);
});
