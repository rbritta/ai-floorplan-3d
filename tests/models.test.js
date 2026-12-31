// 3D models: .glb in and out, the normalising root node, a .gltf packed into one .glb, and the commands on a copy of
// the small house. The models are boxes made here: nothing is downloaded.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { main } from '../bin/cli.js';
import { readGlb, writeGlb, bounds, normalise, loadModel, addModel, readModels, removeModel } from '../src/models.js';

const FIXTURE = fileURLToPath(new URL('./fixtures/small-house', import.meta.url));
let tmp;
before(() => (tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-models-'))));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** A glTF of one box from min to max: { json, bin }, its vertices in the binary part. */
function box(min, max, extra = {}) {
  const v = [];
  for (let k = 0; k < 8; k++) v.push(k & 1 ? max[0] : min[0], k & 2 ? max[1] : min[1], k & 4 ? max[2] : min[2]);
  const bin = Buffer.from(new Float32Array(v).buffer);
  return {
    json: {
      asset: { version: '2.0' },
      buffers: [{ byteLength: bin.length }],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bin.length }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min, max }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      nodes: [{ mesh: 0 }],
      scenes: [{ nodes: [0] }],
      scene: 0,
      ...extra,
    },
    bin,
  };
}
const near = (a, b, msg) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-4, `${msg}: ${a} ≈ ${b}`));
const clone = m => ({ json: structuredClone(m.json), bin: m.bin });

test('a .glb comes back as it went in', () => {
  const m = box([0, 0, 0], [1, 2, 3]),
    back = readGlb(writeGlb(m.json, m.bin));
  assert.deepEqual(back.json, m.json);
  assert.deepEqual(back.bin.subarray(0, m.bin.length), m.bin);
  assert.throws(() => readGlb(Buffer.from('not a model at all')), /not a binary glTF/);
});

test('normalise: metres, front to +z, the middle of the base at the origin', () => {
  // 2 wide, 1 tall, 4 deep, somewhere far from the origin
  const m = box([10, 5, -3], [12, 6, 1]);
  let n = normalise(clone(m).json);
  assert.deepEqual(n.size, [2, 4, 1], 'across × deep × height');
  near(bounds(n.json).flat(), [-1, 0, -2, 1, 1, 2], 'centred on its base');
  // its front looked to +x: turned so it looks to +z, it is 4 across and 2 deep
  n = normalise(clone(m).json, { front: '+x' });
  assert.deepEqual(n.size, [4, 2, 1]);
  // made z-up: 2 × 4 on the floor, 1 tall
  n = normalise(box([0, 0, 0], [2, 4, 1]).json, { up: '+z' });
  assert.deepEqual(n.size, [2, 4, 1]);
  near(bounds(n.json).flat(), [-1, 0, -2, 1, 1, 2], 'z-up stands on its base');
  // the size: the longest side across the floor, the height, or a scale
  assert.deepEqual(normalise(clone(m).json, { length: 8 }).size, [4, 8, 2]);
  assert.deepEqual(normalise(clone(m).json, { height: 0.5 }).size, [1, 2, 0.5]);
  assert.deepEqual(normalise(clone(m).json, { scale: 0.01 }).size, [0.02, 0.04, 0.01]);
  assert.throws(() => normalise(clone(m).json, { front: 'north' }), /--front/);
  // the transforms of the nodes count: a node moved and scaled
  const t = box([0, 0, 0], [1, 1, 1]);
  t.json.nodes[0] = { mesh: 0, translation: [5, 5, 5], scale: [2, 3, 4] };
  assert.deepEqual(normalise(t.json).size, [2, 4, 3]);
});

test('a .gltf with its .bin next to it is packed into one .glb', async () => {
  const m = box([0, 0, 0], [0.5, 0.8, 0.5]);
  const d = fs.mkdtempSync(path.join(tmp, 'gltf-'));
  fs.writeFileSync(path.join(d, 'chair data.bin'), m.bin);
  m.json.buffers[0].uri = 'chair%20data.bin';
  fs.writeFileSync(path.join(d, 'chair.gltf'), JSON.stringify(m.json));
  const got = await loadModel(path.join(d, 'chair.gltf'));
  assert.equal(got.json.buffers[0].uri, undefined, 'no file next to it any more');
  assert.deepEqual(got.bin.subarray(0, m.bin.length), m.bin);
  near(bounds(got.json).flat(), [0, 0, 0, 0.5, 0.8, 0.5], 'the same box');
  // a data: URI too
  const inline = box([0, 0, 0], [1, 1, 1]);
  inline.json.buffers[0].uri = `data:application/octet-stream;base64,${inline.bin.toString('base64')}`;
  fs.writeFileSync(path.join(d, 'inline.gltf'), JSON.stringify(inline.json));
  assert.deepEqual((await loadModel(path.join(d, 'inline.gltf'))).bin.subarray(0, inline.bin.length), inline.bin);
  // one saved with a byte order mark (an editor on Windows) is the same file
  fs.writeFileSync(path.join(d, 'marked.gltf'), '\uFEFF' + JSON.stringify(inline.json));
  near(bounds((await loadModel(path.join(d, 'marked.gltf'))).json).flat(), [0, 0, 0, 1, 1, 1]);
  await assert.rejects(loadModel(path.join(d, 'missing.glb')), /no such file/);
  // its files stay next to it: not another file of the machine
  const out = box([0, 0, 0], [1, 1, 1]);
  fs.writeFileSync(path.join(tmp, 'outside.bin'), out.bin);
  out.json.buffers[0].uri = '../outside.bin';
  fs.writeFileSync(path.join(d, 'out.gltf'), JSON.stringify(out.json));
  await assert.rejects(loadModel(path.join(d, 'out.gltf')), /not in the folder of the model/);
  out.json.buffers[0].uri = path.join(tmp, 'outside.bin').replace(/\\/g, '/');
  fs.writeFileSync(path.join(d, 'abs.gltf'), JSON.stringify(out.json));
  await assert.rejects(loadModel(path.join(d, 'abs.gltf')), /not in the folder of the model/);
});

test('addModel refuses what the 3D page cannot decode and a key that is not one', async () => {
  const d = fs.mkdtempSync(path.join(tmp, 'house-')),
    f = path.join(d, 'draco.glb'),
    m = box([0, 0, 0], [1, 1, 1], { extensionsUsed: ['KHR_draco_mesh_compression'] });
  m.json.extensionsRequired = ['KHR_draco_mesh_compression'];
  fs.writeFileSync(f, writeGlb(m.json, m.bin));
  await assert.rejects(addModel(d, f, 'packed'), /KHR_draco_mesh_compression.*uncompressed copy/);
  await assert.rejects(addModel(d, f, 'Not A Key'), /lowercase letters/);
  assert.deepEqual(readModels(d).models, {}, 'nothing listed');
});

test('model-add, models, place a model at its real size, validate, model-remove', async () => {
  const d = path.join(tmp, 'small-house');
  fs.cpSync(FIXTURE, d, { recursive: true });
  const run = async (...a) => {
    const lines = [];
    const code = await main([...a, '--folder', d], t => lines.push(t));
    return { out: lines.join('\n'), code };
  };
  const src = path.join(tmp, 'car.glb'),
    car = box([-200, 0, -90], [200, 140, 90]); // centimetres, front to +x
  fs.writeFileSync(src, writeGlb(car.json, car.bin));
  const added = await run('model-add', src, 'car-test', '--front', '+x', '--scale', '0.01', '--kind', 'car');
  assert.match(added.out, /model car-test saved: 1\.8 × 4\.0 × 1\.4 m .*no --license recorded/);
  assert.match((await run('model-add', src, 'huge')).out, /400\.0 m is a lot: centimetres\?/);
  await run('model-remove', 'huge');
  const glb = readGlb(fs.readFileSync(path.join(d, 'models', 'car-test.glb')));
  near(bounds(glb.json).flat(), [-0.9, 0, -2, 0.9, 1.4, 2], 'saved normalised');
  assert.match((await run('models')).out, /car-test\s+1\.8 × 4\.0 × 1\.4\s+car\s+licence\?/);
  // the catalog edited by hand and saved with a byte order mark reads like any other
  const cf = path.join(d, 'models', 'models.json');
  fs.writeFileSync(cf, '\uFEFF' + fs.readFileSync(cf, 'utf8'));
  assert.match((await run('models')).out, /car-test\s+1\.8 × 4\.0 × 1\.4/);
  // place takes the size of the model; the object keeps its kind for the plan
  const room = JSON.parse((await run('summary', '--json')).out).rooms.find(r => Math.max(...r.inside) >= 4.5);
  assert.ok(room, 'a room long enough for the car');
  const placed = await run('place', 'car', 'car-test', `room=${room.id}`);
  assert.equal(placed.code, 0, placed.out);
  const it = JSON.parse((await run('show', 'car')).out);
  assert.equal(it.model, 'car-test');
  assert.equal(it.kind, 'car');
  assert.deepEqual([it.w, it.h].sort(), [1.8, 4]);
  assert.equal(it.height, 1.4);
  // a model that is not in models/ is a warning, and refused while used
  await run('set', 'car', 'model=no-such-model');
  assert.match((await run('validate')).out, /model no-such-model is not in models/);
  await run('set', 'car', 'model=car-test');
  await assert.rejects(run('model-remove', 'car-test'), /in use by current:car/);
  await run('remove', 'car');
  assert.match((await run('model-remove', 'car-test')).out, /model car-test removed/);
  assert.equal(fs.existsSync(path.join(d, 'models', 'car-test.glb')), false);
  assert.deepEqual(readModels(d).models, {});
});

test('a .gltf from an address brings only files of its own site', async () => {
  // two sites on this machine: the one the model comes from, and one only this machine reaches
  const asked = [];
  const m = box([0, 0, 0], [0.5, 0.8, 0.5]);
  const gltf = uri => JSON.stringify({ ...m.json, buffers: [{ ...m.json.buffers[0], uri }] });
  let inner, outer;
  const listen = handler =>
    new Promise(ok => {
      const s = http.createServer(handler);
      s.listen(0, '127.0.0.1', () => ok(s));
    });
  inner = await listen((req, res) => {
    asked.push(req.url);
    res.end('a secret of the local network');
  });
  const secret = `http://127.0.0.1:${inner.address().port}/admin`;
  outer = await listen((req, res) => {
    const u = req.url;
    if (u === '/good/chair.gltf') return res.end(gltf('chair.bin'));
    if (u === '/good/chair.bin') return res.end(m.bin);
    if (u === '/moved/chair.gltf') return res.writeHead(302, { location: '/good/chair.gltf' }).end();
    if (u === '/other/chair.gltf') return res.end(gltf(secret));
    if (u === '/hop/chair.gltf') return res.end(gltf('hop.bin'));
    if (u === '/hop/hop.bin') return res.writeHead(302, { location: secret }).end();
    if (u === '/file/chair.gltf') return res.end(gltf('file:///etc/passwd'));
    res.writeHead(404).end();
  });
  const at = p => `http://127.0.0.1:${outer.address().port}${p}`;
  try {
    const got = await loadModel(at('/good/chair.gltf'));
    assert.deepEqual(got.bin.subarray(0, m.bin.length), m.bin);
    // the model itself may have moved: its files are then read from where it is now
    assert.deepEqual((await loadModel(at('/moved/chair.gltf'))).bin.subarray(0, m.bin.length), m.bin);
    await assert.rejects(loadModel(at('/other/chair.gltf')), /is on another site/);
    await assert.rejects(loadModel(at('/hop/chair.gltf')), /sends to another address/);
    await assert.rejects(loadModel(at('/file/chair.gltf')), /not an http\(s\) address/);
    assert.deepEqual(asked, [], 'the other site was never asked');
  } finally {
    await Promise.all([inner, outer].map(s => new Promise(ok => s.close(ok))));
  }
});

test('an address that stops answering is not waited for, and one that never ends is cut at the limit', async () => {
  const open = new Set();
  const s = http.createServer((req, res) => {
    open.add(res);
    if (req.url === '/silent.glb') return; // never answers
    if (req.url === '/starts.glb') return void res.write('glTF'); // begins, then says nothing more
    if (req.url === '/slow.glb') {
      // a model that comes a piece every 150 ms, for longer than the wait: slow, and alive all the time
      const m = box([0, 0, 0], [1, 2, 3]),
        bytes = writeGlb(m.json, m.bin),
        step = Math.ceil(bytes.length / 8);
      res.writeHead(200, { 'content-type': 'model/gltf-binary' });
      let k = 0;
      const next = () => {
        if (res.destroyed) return;
        res.write(bytes.subarray(k * step, (k + 1) * step));
        if (++k < 8) setTimeout(next, 150);
        else res.end();
      };
      return void next();
    }
    // no size said, and more bytes than a model may have
    res.writeHead(200, { 'content-type': 'model/gltf-binary' });
    const piece = Buffer.alloc(4 * 1024 * 1024);
    let sent = 0;
    const more = () => {
      while (sent < 80 && !res.destroyed) {
        sent++;
        if (!res.write(piece)) return void res.once('drain', more);
      }
      res.end();
    };
    more();
    req.on('close', () => res.destroy());
  });
  await new Promise(ok => s.listen(0, '127.0.0.1', ok));
  const at = p => `http://127.0.0.1:${s.address().port}${p}`,
    before = process.env.FLOORPLAN3D_FETCH_WAIT;
  process.env.FLOORPLAN3D_FETCH_WAIT = '0.4';
  try {
    const t0 = Date.now();
    await assert.rejects(loadModel(at('/silent.glb')), /nothing came for 0\.4 s/);
    await assert.rejects(loadModel(at('/starts.glb')), /nothing came for 0\.4 s/);
    assert.ok(Date.now() - t0 < 5000, 'neither was waited for');
    // the wait is for nothing coming, not for the whole model: each piece that comes starts it again
    const t1 = Date.now();
    near(bounds((await loadModel(at('/slow.glb'))).json)[1], [1, 2, 3], 'the slow model, whole');
    assert.ok(Date.now() - t1 > 800, 'it took longer than the wait');
    process.env.FLOORPLAN3D_FETCH_WAIT = '20';
    const heap = process.memoryUsage().arrayBuffers;
    await assert.rejects(loadModel(at('/endless.glb')), /more than 60 MB/);
    assert.ok(process.memoryUsage().arrayBuffers - heap < 200 * 1024 * 1024, 'it was not read to its end first');
  } finally {
    if (before === undefined) delete process.env.FLOORPLAN3D_FETCH_WAIT;
    else process.env.FLOORPLAN3D_FETCH_WAIT = before;
    for (const r of open) r.destroy();
    await new Promise(ok => s.close(ok));
  }
});

test('a model in whole numbers is measured in metres; a .glb with no mesh, or with a picture elsewhere', async () => {
  // positions as normalized shorts: 32767 stands for 1, so this box is 2 × 2 × 1 m
  const q = box([-32767, -32767, 0], [32767, 32767, 32767]);
  Object.assign(q.json.accessors[0], { componentType: 5122, normalized: true });
  const [lo, hi] = bounds(q.json);
  near(
    hi.map((v, i) => v - lo[i]),
    [2, 2, 1],
    'the size of a quantized box',
  );
  // each whole-number type has its own top: bytes 127, unsigned bytes 255, unsigned shorts 65535
  for (const [type, top] of [
    [5120, 127],
    [5121, 255],
    [5123, 65535],
  ]) {
    const b = box([0, 0, 0], [top, top, (top + 1) / 4]);
    Object.assign(b.json.accessors[0], { componentType: type, normalized: true });
    near(bounds(b.json)[1], [1, 1, (top + 1) / 4 / top], `type ${type}`);
  }
  // the lowest whole number of a signed type is one below minus its top: it stands for -1, not for less
  for (const [type, low] of [
    [5120, -128],
    [5122, -32768],
  ]) {
    const b = box([low, low, low], [0, 0, 0]);
    Object.assign(b.json.accessors[0], { componentType: type, normalized: true });
    assert.deepEqual(bounds(b.json)[0], [-1, -1, -1], `type ${type}`);
  }
  // whole numbers that are not said to stand for -1 to 1 are what they say, like any other
  const plain = box([0, 0, 0], [300, 200, 100]);
  plain.json.accessors[0].componentType = 5123;
  near(bounds(plain.json)[1], [300, 200, 100], 'whole numbers as they are');
  near(bounds(box([0, 0, 0], [3, 2, 1]).json)[1], [3, 2, 1], 'a box in metres');
  const d = path.join(tmp, 'odd');
  fs.mkdirSync(d);
  // a node that names a mesh, and no list of meshes
  const none = box([0, 0, 0], [1, 1, 1]);
  delete none.json.meshes;
  assert.throws(() => bounds(none.json), /no mesh with a POSITION box/);
  // a picture named by a file beside the .glb is brought into it; one on a site is refused
  const pic = Buffer.from('a picture, as far as the packing goes');
  fs.writeFileSync(path.join(d, 'wood.png'), pic);
  const withPicture = uri => {
    const m = box([0, 0, 0], [1, 1, 1], { images: [{ uri }], textures: [{ source: 0 }] });
    fs.writeFileSync(path.join(d, 'm.glb'), writeGlb(m.json, m.bin));
    return loadModel(path.join(d, 'm.glb'));
  };
  const got = await withPicture('wood.png'),
    im = got.json.images[0],
    view = got.json.bufferViews[im.bufferView];
  assert.deepEqual([im.uri, im.mimeType], [undefined, 'image/png']);
  assert.deepEqual(got.bin.subarray(view.byteOffset, view.byteOffset + view.byteLength), pic);
  assert.equal(got.json.buffers[0].byteLength, got.bin.length);
  await assert.rejects(
    withPicture('https://tracker.example/x.png'),
    /is an address: a model on disk brings only files/,
  );
  const apart = box([0, 0, 0], [1, 1, 1]);
  apart.json.buffers[0].uri = 'data.bin';
  fs.writeFileSync(path.join(d, 'apart.glb'), writeGlb(apart.json, apart.bin));
  await assert.rejects(loadModel(path.join(d, 'apart.glb')), /keeps its data in another file/);
});

test('model-remove takes away the model file of that key and nothing else', async () => {
  const d = fs.mkdtempSync(path.join(tmp, 'house-rm-')),
    m = box([0, 0, 0], [1, 1, 1]),
    f = path.join(d, 'chair.glb'),
    keep = path.join(d, 'house.json');
  fs.writeFileSync(f, writeGlb(m.json, m.bin));
  fs.writeFileSync(keep, '{}');
  await addModel(d, f, 'chair');
  // a models.json edited by hand that points its model at another file of the house
  const list = path.join(d, 'models', 'models.json'),
    raw = JSON.parse(fs.readFileSync(list, 'utf8'));
  raw.models.chair.file = '../house.json';
  fs.writeFileSync(list, JSON.stringify(raw));
  removeModel(d, 'chair');
  assert.ok(fs.existsSync(keep), 'house.json is still there');
  assert.deepEqual(readModels(d).models, {});
  // as the catalog has it, the file of the model goes with it
  await addModel(d, f, 'stool');
  assert.ok(fs.existsSync(path.join(d, 'models', 'stool.glb')));
  removeModel(d, 'stool');
  assert.equal(fs.existsSync(path.join(d, 'models', 'stool.glb')), false);
});
