// The files the program reads and writes with nothing but node: archives, XML, pictures, 3D models of other programs,
// the paths of an SVG. Everything is made here, in memory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { zip, png, pixels, objOf, threeDs, dae } from './make.js';
import { openZip, isZip } from '../src/zip.js';
import { parseXml } from '../src/xml.js';
import { decodeImage, encodePng, meanColour, webImage } from '../src/pixels.js';
import { encodeJpeg } from '../src/jpeg.js';
import { pixelSize } from '../src/image.js';
import { pathPolygons } from '../src/svg-path.js';
import { kindOf, readModel, unpack } from '../src/model-files.js';
import { boxOf, earCut, inverse, times, turn, move, sound } from '../src/mesh.js';
import { readObj, readMtl } from '../src/mesh-obj.js';
import { read3ds } from '../src/mesh-3ds.js';
import { readDae } from '../src/mesh-dae.js';
import { bounds, writeGlb } from '../src/models.js';
import { keepTexture, textureFile } from '../src/textures.js';
import { signedArea } from '../src/walls.js';

const near = (a, b, tol = 1e-4, msg = '') =>
  a
    .flat()
    .forEach((x, i) =>
      assert.ok(Math.abs(x - b.flat()[i]) <= tol, `${msg} ${JSON.stringify(a)} ≈ ${JSON.stringify(b)}`),
    );
const rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

test('zip: stored and compressed files, their names, and what cannot be read', () => {
  const b = zip({ 'a.txt': 'first', 'folder/': '', 'folder/ö.txt': 'x'.repeat(5000), 'b\\c.txt': 'second' });
  assert.ok(isZip(b));
  assert.ok(!isZip(Buffer.from('PK')));
  const files = openZip(b);
  assert.deepEqual([...files.keys()], ['a.txt', 'folder/ö.txt', 'b/c.txt'], 'no folders, "/" in every name');
  assert.equal(files.get('a.txt').read().toString(), 'first');
  assert.equal(files.get('folder/ö.txt').read().length, 5000);
  assert.throws(() => openZip(b.subarray(0, b.length - 40), 'x.zip'), /x\.zip is not a ZIP .*cut short/);
  assert.throws(
    () =>
      openZip(zip({ a: 'secret' }, { flags: 1 }))
        .get('a')
        .read(),
    /password/,
  );
  // a file that unpacks to more than its list says stops there
  const lying = zip({ a: Buffer.alloc(100000) }),
    entry = lying.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  lying.writeUInt32LE(10, entry + 24);
  assert.throws(() => openZip(lying).get('a').read(), /not a ZIP archive that can be read: a/);
});

test('xml: attributes, text, namespaces, entities and what is not XML', () => {
  const x = parseXml(
    `\ufeff<?xml version='1.0'?><!DOCTYPE a [<!ENTITY z "no">]><n:a n:one="1 &gt; 0" two='"'><!-- <b/> --><b>x &#246;&#x41; &amp;</b><b/><c><b k="v>w"><![CDATA[<raw>]]></b></c></n:a>`.replace(
      '\ufeff',
      '',
    ),
  );
  assert.equal(x.name, 'a');
  assert.deepEqual(x.attrs, { one: '1 > 0', two: '"' });
  assert.deepEqual(
    x.all('b').map(b => b.text),
    ['x öA &', ''],
  );
  assert.equal(x.get('c', 'b').attrs.k, 'v>w');
  assert.equal(x.get('c', 'b').text, '<raw>');
  assert.equal(x.get('c', 'none', 'b'), null);
  assert.equal(x.deep('b').length, 3);
  for (const bad of ['<a><b></a>', '<a>', '', '<a', '</a>', '<!-- x'])
    assert.throws(() => parseXml(bad), /not XML/, bad);
  // only the five named entities are names: one that is a name of every object stays as it was written
  assert.equal(parseXml('<a>&constructor; &toString; &lt;</a>').text, '&constructor; &toString; <');
  // names and values as they come, whatever stands between them
  assert.deepEqual(parseXml(`<a  x  y = "1"z='2' w=3 n:k="4" =  q="5"/>`).attrs, { y: '1', z: '2', k: '4', q: '5' });
  // a very long tag is read in the time it takes to go through it once
  const t0 = Date.now();
  assert.deepEqual(parseXml(`<a ${'x'.repeat(300000)} k="v"/>`).attrs, { k: 'v' });
  assert.ok(Date.now() - t0 < 3000, `a long tag took ${Date.now() - t0} ms`);
  // and so are a great many declarations, with their own [ ... ] or not
  assert.equal(parseXml('<!DOCTYPE a [ <!ELEMENT a ANY> <not-a-tag> ]><!x><a>t</a>').text, 't');
  const t1 = Date.now();
  assert.equal(parseXml(`${'<!x>'.repeat(500000)}<a k="v"/>`).attrs.k, 'v');
  assert.ok(Date.now() - t1 < 3000, `many declarations took ${Date.now() - t1} ms`);
});

test('pictures: PNG, BMP, TGA and GIF decoded; colours, transparency and size of what the pages get', () => {
  const two = pixels(5, 3, (x, y) => (x < 3 ? [200, 10, 30] : [0, 90, 255, y ? 255 : 0])),
    back = decodeImage(encodePng(two));
  assert.deepEqual([back.width, back.height], [5, 3]);
  assert.deepEqual([...back.data], [...two.data]);

  // bottom row first, blue first, rows of whole 4 bytes
  const bmp = Buffer.alloc(54 + 16);
  bmp.write('BM', 0, 'latin1');
  bmp.writeUInt32LE(54, 10);
  bmp.writeUInt32LE(40, 14);
  bmp.writeInt32LE(2, 18);
  bmp.writeInt32LE(2, 22);
  bmp.writeUInt16LE(1, 26);
  bmp.writeUInt16LE(24, 28);
  bmp.set([0, 0, 255, 0, 255, 0, 0, 0, 255, 0, 0, 1, 2, 3, 0, 0], 54);
  assert.deepEqual([...decodeImage(bmp).data], [0, 0, 255, 255, 3, 2, 1, 255, 255, 0, 0, 255, 0, 255, 0, 255]);

  // a run of 3 equal pixels and one by itself
  const tga = Buffer.concat([
    Buffer.from([0, 0, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0, 1, 0, 24, 0x20]),
    Buffer.from([0x82, 10, 20, 30, 0x00, 1, 2, 3]),
  ]);
  assert.deepEqual([...decodeImage(tga).data], [30, 20, 10, 255, 30, 20, 10, 255, 30, 20, 10, 255, 3, 2, 1, 255]);

  // 1 × 1, its only pixel the second colour of the table
  const gif = Buffer.from(
    '4749463839610100010080000000000011223321f90400000000002c00000000010001000002024c01003b',
    'hex',
  );
  assert.deepEqual([...decodeImage(gif).data], [0x11, 0x22, 0x33, 255]);

  for (const junk of ['nothing', encodePng(two).subarray(0, 40), Buffer.alloc(60)])
    assert.equal(decodeImage(Buffer.from(junk)), null);

  // what the pages get
  assert.deepEqual([webImage(png([10, 20, 30])).see, webImage(encodePng(two)).see], ['none', 'cut']);
  const glass = webImage(encodePng(pixels(8, 8, () => [10, 20, 30, 128])));
  assert.deepEqual([glass.see, glass.ext], ['soft', '.png']);
  const big = webImage(encodePng(pixels(300, 100, x => [x % 256, (x * 7) % 256, 90])), { most: 60 });
  assert.deepEqual(pixelSize(big.bytes), { width: 60, height: 20 }, 'made smaller, same shape');
  assert.equal(webImage(Buffer.from('not a picture')), null);
});

test('jpeg: what it writes has the size and the mean colour of the pixels', () => {
  for (const [w, h, rgb] of [
    [16, 16, [200, 40, 40]],
    [17, 9, [12, 160, 90]],
    [640, 8, [250, 250, 245]],
  ]) {
    const b = encodeJpeg(pixels(w, h, () => rgb));
    assert.deepEqual(pixelSize(b), { width: w, height: h });
    near(rgbOf(meanColour(b)), rgb, 4, `${w} × ${h}`);
  }
  // half and half, in blocks of their own
  near(rgbOf(meanColour(encodeJpeg(pixels(32, 16, x => (x < 16 ? [255, 0, 0] : [0, 0, 255]))))), [128, 0, 128], 5);
  assert.equal(meanColour(png([1, 2, 3])), '#010203');
  assert.equal(meanColour(encodeJpeg(pixels(16, 16, () => [9, 9, 9])).subarray(0, 60)), null, 'cut short');
});

test('svg paths: lines, curves and arcs as polygons', () => {
  assert.deepEqual(pathPolygons('M0,0 v1 h1 v-1 z'), [
    [
      [0, 0],
      [0, 1],
      [1, 1],
      [1, 0],
    ],
  ]);
  assert.deepEqual(pathPolygons('m1 1 2 0 0 2z')[0], [
    [1, 1],
    [3, 1],
    [3, 3],
  ]);
  const round = pathPolygons('M0,.5 A.5 .5 0 0 1 1,.5 A.5,.5 0 0 1 0,.5 Z')[0];
  assert.ok(Math.abs(Math.abs(signedArea(round)) - Math.PI / 4) < 0.005, 'a circle');
  assert.ok(round.every(([x, y]) => Math.abs(Math.hypot(x - 0.5, y - 0.5) - 0.5) < 1e-9));
  const hill = pathPolygons('M0 0 Q.5 1 1 0 T2 0 L2 -1 C2 -2 0 -2 0 -1 S0 0 0 0Z')[0];
  assert.ok(Math.max(...hill.map(p => p[1])) > 0.49 && Math.min(...hill.map(p => p[1])) < -1.7);
  assert.equal(pathPolygons('M0 0h1v1zM2 2h1v1z').length, 2);
  for (const bad of ['L1 1', 'M0', 'M0 0 X3', 'M0 0 h1 v1 z 3']) assert.equal(pathPolygons(bad), null, bad);
});

test('meshes: polygons cut into triangles, matrices undone', () => {
  const L = [
      [0, 0, 0],
      [2, 0, 0],
      [2, 1, 0],
      [1, 1, 0],
      [1, 2, 0],
      [0, 2, 0],
    ],
    tris = earCut(L);
  assert.equal(tris.length, 4);
  assert.ok(Math.abs(tris.reduce((s, t) => s + signedArea(t.map(i => L[i].slice(0, 2))), 0) - 3) < 1e-9);
  const m = times(move(1, 2, 3), turn([0, 1, 1], 0.7));
  near(times(m, inverse(m)), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 1e-9);
});

test('obj: groups, materials of an .mtl and the ones programs share, pictures next to it', async () => {
  const files = {
    'things.mtl': 'newmtl wood\nKd 0.5 0.25 0\nKs 1 1 1\nNs 64\nmap_Kd -s 2 2 1 Oak board.png\nnewmtl clear\nTr 0.7',
    'oak board.png': png([120, 80, 40]),
  };
  const load = n => files[n] || files[n.toLowerCase()] || null,
    m = await readObj(
      Buffer.from(
        objOf(
          [
            { name: 'top', material: 'wood', min: [0, 0, 0], max: [2, 1, 1] },
            { name: 'pane', material: 'clear', min: [0, 1, 0], max: [1, 2, 1] },
            { name: 'rim', material: 'flred', min: [0, 2, 0], max: [1, 3, 1] },
          ],
          { mtl: 'things.mtl' },
        ),
      ),
      load,
    );
  assert.deepEqual(
    m.parts.map(p => [p.name, p.material, p.pos.length / 9]),
    [
      ['top', 'wood', 12],
      ['pane', 'clear', 12],
      ['rim', 'flred', 12],
    ],
  );
  near(boxOf(m.parts), [
    [0, 0, 0],
    [2, 3, 1],
  ]);
  near(m.materials.wood.color, [0.5, 0.25, 0]);
  assert.ok(m.materials.wood.image && m.materials.wood.shine > 0.4);
  near([m.materials.clear.opacity], [0.3]);
  near(m.materials.flred.color, [1, 0, 0], 1e-3);
  assert.deepEqual(readMtl(Buffer.from('Kd 1 1 1\nnewmtl a b\nKd 0 0 1\nd 0.5'))['a b'].opacity, 0.5);
  const bare = await readObj(Buffer.from('mtllib none.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf -3 -2 -1'));
  assert.equal(bare.parts.length, 1);
  await assert.rejects(readObj(Buffer.from('v 0 0 0\n')), /no faces/);
});

test('3ds and dae: turned y up, in metres, with their colours', async () => {
  // 2 across, 3 deep and 1 tall, made z up
  const s = await read3ds(threeDs([0, 0, 0], [20, 30, 10], { size: 0.1, picture: 'GONE.JPG' }));
  near(boxOf(s.parts), [
    [0, 0, -3],
    [2, 1, 0],
  ]);
  near(s.materials.paint.color, [1, 0, 0]);
  near([s.materials.paint.opacity], [0.75]);
  assert.deepEqual(s.missing, ['GONE.JPG']);
  await assert.rejects(read3ds(threeDs([0, 0, 0], [1, 1, 1]).subarray(0, 90)), /cut short|no faces/);

  const d = await readDae(Buffer.from(dae([0, 0, 0], [200, 300, 100], [100, 0, 0])));
  near(boxOf(d.parts), [
    [1, 0, -3],
    [3, 1, 0],
  ]);
  const [m] = Object.values(d.materials);
  assert.equal(m.name, 'Blue & bright');
  near(m.color, [0, 0.5, 1]);
  await assert.rejects(readDae(Buffer.from('<COLLADA/>')), /no faces/);
});

test('models are told by what is in them, and each becomes a glTF of the same size', async () => {
  const obj = Buffer.from(objOf([{ name: 'a', material: 'b', min: [0, 0, 0], max: [1, 2, 3] }])),
    inZip = zip({ 'readme.txt': 'v 1', 'm/Chair.OBJ': obj, 'm/small.obj': 'v 0 0 0', '__MACOSX/m/x.glb': 'no' });
  assert.deepEqual(
    [
      obj,
      threeDs([0, 0, 0], [1, 1, 1]),
      Buffer.from(dae([0, 0, 0], [1, 1, 1])),
      inZip,
      Buffer.from(' {"asset":{}}'),
      Buffer.from('<svg/>'),
      Buffer.from('hello'),
    ].map(b => kindOf(b)),
    ['obj', '3ds', 'dae', 'zip', 'gltf', null, null],
  );
  assert.equal(unpack(inZip, 'x.zip').model, 'm/Chair.OBJ', 'the biggest of the best kind');
  assert.throws(() => unpack(zip({ 'a.txt': 'x' }), 'x.zip'), /x\.zip: no \.glb/);
  const look = () => null;
  for (const [b, size] of [
    [obj, [1, 2, 3]],
    [inZip, [1, 2, 3]],
    [threeDs([0, 0, 0], [1, 2, 3]), [1, 3, 2]],
  ]) {
    const { json } = await readModel(b, { name: 'x', look }),
      [lo, hi] = bounds(json);
    near(
      hi.map((v, i) => v - lo[i]),
      size,
    );
  }
  await assert.rejects(
    readModel(Buffer.from('hello'), { name: 'x.txt', look }),
    /x\.txt: not a model that can be read/,
  );
  await assert.rejects(readModel(Buffer.from('{"asset":{"version":"1.0"}}'), { name: 'x', look }), /only glTF 2\.0/);
});

test('textures: the same picture once, named by what is in it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-textures-'));
  try {
    const a = keepTexture(dir, png([1, 2, 3]), 'Ljus björk.PNG'),
      b = keepTexture(dir, png([1, 2, 3]), 'Ljus björk.PNG'),
      c = keepTexture(dir, png([3, 2, 1]), 'Ljus björk.PNG');
    assert.match(a.image, /^textures\/ljus-bjork-[0-9a-f]{8}\.(png|jpg)$/i);
    assert.equal(a.image, b.image);
    assert.notEqual(a.image, c.image);
    assert.equal(fs.readdirSync(path.join(dir, 'textures')).length, 2, 'and nothing half written');
    assert.deepEqual([a.width, a.height], [8, 8]);
    assert.equal(textureFile(zlib.deflateSync('x'), 'x.png'), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('damaged models: refused with a reason, and a corner that is no number takes only its triangle', async () => {
  const read = (bytes, name) => readModel(bytes, { name, load: () => null, look: () => null }),
    main = Buffer.alloc(16);
  main.writeUInt16LE(0x4d4d, 0); // the first chunk of a .3ds, longer than the file
  main.writeUInt32LE(999, 2);
  await assert.rejects(read(main, 'x.3ds'), /cut short|not a|no /);
  const glb = writeGlb({ asset: { version: '2.0' } }, Buffer.alloc(4));
  glb[20] = 0;
  await assert.rejects(read(glb, 'x.glb'), /JSON part cannot be read/);
  const obj = 'v 0 0 0\nv 1 0 0\nv 0 1 0\nv 1e999 1 0\nf 1 2 3\nf 2 4 3\n',
    m = await read(Buffer.from(obj), 'x.obj'),
    at = m.json.accessors[m.json.meshes[0].primitives[0].attributes.POSITION];
  assert.deepEqual(
    [at.min, at.max],
    [
      [0, 0, 0],
      [1, 1, 0],
    ],
  );
  const whole = {
    pos: new Float32Array(18),
    nor: new Float32Array(18),
    uv: new Float32Array(12),
    group: new Uint32Array([4, 5]),
  };
  whole.pos[0] = NaN;
  whole.uv[7] = Infinity;
  const kept = sound(whole);
  assert.deepEqual([kept.pos.length, kept.nor.length, [...kept.uv], [...kept.group]], [9, 9, [0, 0, 0, 0, 0, 0], [5]]);
});
