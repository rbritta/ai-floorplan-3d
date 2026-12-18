// 3D models from elsewhere (glTF): a house keeps them in models/<key>.glb, listed in models/models.json with where
// each came from and its licence. On the way in a model is normalised: metres, y up, its front towards +z and the
// middle of its base at the origin, so the 3D page only has to scale it into the object's box and turn it to the
// object's `facing`. Node only (disk and network); the pages read the .glb files.
import fs from 'node:fs';
import path from 'node:path';
import { fail, writeJson, withLock, insideFolder } from './house.js';
import { r3, LAYER_KEY } from './core.js';

export const MODEL_KEY = LAYER_KEY;
const MAGIC = 0x46546c67, // glTF
  JSON_CHUNK = 0x4e4f534a,
  BIN_CHUNK = 0x004e4942;
/** Extensions the 3D page cannot decode (it has no Draco, meshopt or KTX2 decoder). */
const UNSUPPORTED = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu'];
export const MAX_BYTES = 60 * 1024 * 1024;

const catalogFile = folder => path.join(folder, 'models', 'models.json');
/** models/models.json: { format: 1, models: { key: { name, kind, size, file, bytes, source, license, author, url } } } */
export function readModels(folder) {
  try {
    const c = JSON.parse(fs.readFileSync(catalogFile(folder), 'utf8'));
    return { format: 1, models: c.models || {} };
  } catch (e) {
    if (e.code === 'ENOENT') return { format: 1, models: {} };
    throw fail(`models/models.json: ${e.message}`);
  }
}
/** Changes the catalog under its lock. */
function changeModels(folder, fn) {
  fs.mkdirSync(path.join(folder, 'models'), { recursive: true });
  return withLock(catalogFile(folder), () => {
    const cat = readModels(folder),
      out = fn(cat);
    writeJson(catalogFile(folder), cat);
    return out;
  });
}
/** A file written whole or not at all (tmp + rename). */
function writeBytes(file, data) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

// ---------- GLB ----------
/** { json, bin } of a .glb. */
export function readGlb(buf) {
  if (buf.length < 20 || buf.readUInt32LE(0) !== MAGIC) throw fail('not a binary glTF (.glb)');
  if (buf.readUInt32LE(4) !== 2) throw fail(`glTF version ${buf.readUInt32LE(4)}: only version 2`);
  let at = 12,
    json = null,
    bin = null;
  while (at + 8 <= buf.length) {
    const len = buf.readUInt32LE(at),
      type = buf.readUInt32LE(at + 4),
      data = buf.subarray(at + 8, at + 8 + len);
    if (type === JSON_CHUNK) json = JSON.parse(data.toString('utf8'));
    else if (type === BIN_CHUNK && !bin) bin = Buffer.from(data);
    at += 8 + len;
  }
  if (!json) throw fail('a .glb without its JSON part');
  return { json, bin };
}
const pad4 = (b, fill) => {
  const n = (4 - (b.length % 4)) % 4;
  return n ? Buffer.concat([b, Buffer.alloc(n, fill)]) : b;
};
/** A .glb from its JSON and binary part. */
export function writeGlb(json, bin) {
  const j = pad4(Buffer.from(JSON.stringify(json), 'utf8'), 0x20),
    b = bin && bin.length ? pad4(bin, 0) : null,
    total = 12 + 8 + j.length + (b ? 8 + b.length : 0),
    head = Buffer.alloc(12);
  head.writeUInt32LE(MAGIC, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(total, 8);
  const ch = (len, type) => {
    const c = Buffer.alloc(8);
    c.writeUInt32LE(len, 0);
    c.writeUInt32LE(type, 4);
    return c;
  };
  return Buffer.concat([head, ch(j.length, JSON_CHUNK), j, ...(b ? [ch(b.length, BIN_CHUNK), b] : [])]);
}

/**
 * A .gltf with its .bin and images (files next to it, data: URIs, or addresses next to a URL) packed into one .glb:
 * every buffer and image goes into the binary part.
 */
export async function packGltf(json, load) {
  const parts = [],
    starts = [];
  let size = 0;
  const add = b => {
    const p = pad4(b, 0);
    parts.push(p);
    const at = size;
    size += p.length;
    return at;
  };
  for (const b of json.buffers || []) {
    const data = b.uri ? await load(b.uri) : Buffer.alloc(0);
    starts.push(add(data.subarray(0, b.byteLength)));
  }
  for (const v of json.bufferViews || []) {
    v.byteOffset = (v.byteOffset || 0) + starts[v.buffer];
    v.buffer = 0;
  }
  for (const im of json.images || []) {
    if (!im.uri) continue;
    const data = await load(im.uri),
      mime = im.mimeType || (/\.png$/i.test(im.uri) || /^data:image\/png/.test(im.uri) ? 'image/png' : 'image/jpeg');
    const at = add(data);
    json.bufferViews = json.bufferViews || [];
    json.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: data.length });
    im.bufferView = json.bufferViews.length - 1;
    im.mimeType = mime;
    delete im.uri;
  }
  const bin = Buffer.concat(parts);
  json.buffers = bin.length ? [{ byteLength: bin.length }] : [];
  return { json, bin };
}
const dataUri = u => {
  const m = /^data:[^;,]*(;base64)?,(.*)$/s.exec(u);
  return m ? (m[1] ? Buffer.from(m[2], 'base64') : Buffer.from(decodeURIComponent(m[2]))) : null;
};

// ---------- bounds ----------
// 4×4 matrices as glTF keeps them: column-major arrays of 16
const I = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
function trs(n) {
  if (n.matrix) return n.matrix.slice();
  const [tx, ty, tz] = n.translation || [0, 0, 0],
    [x, y, z, w] = n.rotation || [0, 0, 0, 1],
    [sx, sy, sz] = n.scale || [1, 1, 1];
  return [
    (1 - 2 * (y * y + z * z)) * sx,
    2 * (x * y + z * w) * sx,
    2 * (x * z - y * w) * sx,
    0,
    2 * (x * y - z * w) * sy,
    (1 - 2 * (x * x + z * z)) * sy,
    2 * (y * z + x * w) * sy,
    0,
    2 * (x * z + y * w) * sz,
    2 * (y * z - x * w) * sz,
    (1 - 2 * (x * x + y * y)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ];
}
const apply = (m, [x, y, z]) => [
  m[0] * x + m[4] * y + m[8] * z + m[12],
  m[1] * x + m[5] * y + m[9] * z + m[13],
  m[2] * x + m[6] * y + m[10] * z + m[14],
];
/** The box around the default scene, through the node transforms, after `root`: [[minx,miny,minz],[maxx,maxy,maxz]]. */
export function bounds(json, root = I()) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity],
    nodes = json.nodes || [],
    scene = (json.scenes || [])[json.scene ?? 0] || { nodes: nodes.map((_, i) => i) };
  const visit = (i, m, seen) => {
    const n = nodes[i];
    if (!n || seen.has(i)) return;
    seen.add(i);
    const w = mul(m, trs(n));
    if (n.mesh != null)
      for (const p of (json.meshes[n.mesh] || {}).primitives || []) {
        const a = json.accessors[(p.attributes || {}).POSITION];
        if (!a || !a.min || !a.max) continue;
        for (let k = 0; k < 8; k++) {
          const v = apply(w, [k & 1 ? a.max[0] : a.min[0], k & 2 ? a.max[1] : a.min[1], k & 4 ? a.max[2] : a.min[2]]);
          for (let d = 0; d < 3; d++) {
            lo[d] = Math.min(lo[d], v[d]);
            hi[d] = Math.max(hi[d], v[d]);
          }
        }
      }
    for (const c of n.children || []) visit(c, w, seen);
  };
  for (const i of scene.nodes || []) visit(i, root, new Set());
  if (!Number.isFinite(lo[0])) throw fail('the model has no mesh with a POSITION box');
  return [lo, hi];
}

const FRONTS = { '+z': 0, '+x': -Math.PI / 2, '-z': Math.PI, '-x': Math.PI / 2 };
const rotY = t => {
  const c = Math.cos(t),
    s = Math.sin(t);
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1].map(v => (Math.abs(v) < 1e-12 ? 0 : v));
};
// z up to y up: (x, y, z) -> (x, z, -y)
const Z_UP = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1];

/**
 * The model normalised: a new root node turns it (front to +z, up to +y), scales it (to metres) and moves the middle
 * of its base to the origin. `scale` multiplies; `length` (longest side across the floor) or `height` set the size.
 * Returns { json, size: [across, deep, height], scale }.
 */
export function normalise(json, { front = '+z', up = '+y', scale = null, length = null, height = null } = {}) {
  if (!(front in FRONTS))
    throw fail(`--front: ${Object.keys(FRONTS).join(', ')} (the side the model's front looks to)`);
  if (!['+y', '+z'].includes(up)) throw fail('--up: +y (glTF) or +z');
  const turn = mul(rotY(FRONTS[front]), up === '+z' ? Z_UP : I()),
    [lo, hi] = bounds(json, turn),
    ex = hi[0] - lo[0],
    ey = hi[1] - lo[1],
    ez = hi[2] - lo[2];
  let s = scale ?? 1;
  if (length != null) s = length / Math.max(ex, ez);
  else if (height != null) s = height / ey;
  if (!(s > 0 && Number.isFinite(s))) throw fail('the scale must be a number above 0');
  const S = [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1],
    T = I();
  T[12] = (-(lo[0] + hi[0]) / 2) * s;
  T[13] = -lo[1] * s;
  T[14] = (-(lo[2] + hi[2]) / 2) * s;
  const root = mul(T, mul(S, turn)).map(v => (Math.abs(v) < 1e-12 ? 0 : v));
  const nodes = (json.nodes = json.nodes || []),
    si = json.scene ?? 0;
  json.scenes = json.scenes || [{ nodes: nodes.map((_, i) => i) }];
  const sc = json.scenes[si];
  nodes.push({ name: 'ai-floorplan-3d fit', matrix: root, children: sc.nodes || [] });
  sc.nodes = [nodes.length - 1];
  json.scene = si;
  return { json, size: [r3(ex * s), r3(ez * s), r3(ey * s)], scale: s };
}

/**
 * The bytes of an http(s) address, at most MAX_BYTES, and the address they came from in the end (`url`: after the
 * redirects). `redirect: 'manual'` refuses an answer that sends elsewhere.
 */
async function fetchRemote(src, redirect = 'follow') {
  // a plain name for the tool and nothing about who runs it (Poly Haven asks for a User-Agent)
  const r = await fetch(src, { redirect, headers: { 'user-agent': 'ai-floorplan-3d' } });
  if (redirect === 'manual' && r.status >= 300 && r.status < 400)
    throw fail(`${src}: it sends to another address, which a file of a .gltf may not do`);
  if (!r.ok) throw fail(`${src}: HTTP ${r.status}`);
  const n = Number(r.headers.get('content-length') || 0);
  if (n > MAX_BYTES) throw fail(`${src}: ${Math.round(n / 1048576)} MB, more than ${MAX_BYTES / 1048576} MB`);
  const bytes = Buffer.from(await r.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw fail(`${src}: more than ${MAX_BYTES / 1048576} MB`);
  return { bytes, url: r.url || src };
}
/** The bytes of a file of this machine, at most MAX_BYTES. */
function readBytes(src) {
  const st = fs.statSync(src, { throwIfNoEntry: false });
  if (!st || !st.isFile()) throw fail(`${src}: no such file`, 404);
  if (st.size > MAX_BYTES) throw fail(`${src}: more than ${MAX_BYTES / 1048576} MB`);
  return fs.readFileSync(src);
}

/** A model from a .glb or .gltf (file or address): { json, bin } with everything inside. */
export async function loadModel(src) {
  const remote = /^https?:\/\//i.test(src),
    got = remote ? await fetchRemote(src) : null,
    buf = got ? got.bytes : readBytes(src);
  if (buf.length >= 4 && buf.readUInt32LE(0) === MAGIC) return readGlb(buf);
  let json;
  try {
    json = JSON.parse(buf.toString('utf8'));
  } catch {
    throw fail(`${src}: neither a .glb nor a .gltf`);
  }
  if (!json.asset || String(json.asset.version).split('.')[0] !== '2') throw fail(`${src}: only glTF 2.0`);
  const home = path.resolve(path.dirname(src)),
    site = got ? new URL(got.url) : null;
  // the files a .gltf points to stay where it is: next to it (or below) on disk, and on its own site for an
  // address. A model brought from elsewhere cannot pull in another file of this machine, nor make this machine
  // fetch an address only it can reach (a service on localhost, a router) and pack the answer into the model.
  const load = async uri => {
    const d = dataUri(uri);
    if (d) return d;
    if (site) {
      const u = new URL(uri, site);
      if (!/^https?:$/.test(u.protocol)) throw fail(`${src}: "${uri}" is not an http(s) address`);
      if (u.origin !== site.origin)
        throw fail(`${src}: "${uri}" is on another site (${u.host}): a .gltf brings only files of its own site`);
      return (await fetchRemote(u.href, 'manual')).bytes;
    }
    const f = path.resolve(home, decodeURIComponent(uri));
    if (!f.startsWith(home + path.sep)) throw fail(`${src}: "${uri}" is not in the folder of the .gltf`);
    return readBytes(f);
  };
  return packGltf(json, load);
}

/**
 * Adds (or replaces) a model in the house: normalised into models/<key>.glb and listed in models/models.json.
 * Returns the catalog entry.
 */
export async function addModel(folder, src, key, opts = {}) {
  if (!MODEL_KEY.test(key)) throw fail(`model "${key}": lowercase letters, digits and hyphens (e.g. car-generic)`);
  const { json, bin } = await loadModel(src);
  const need = (json.extensionsRequired || []).filter(e => UNSUPPORTED.includes(e));
  if (need.length)
    throw fail(
      `${src} needs ${need.join(', ')}, which the 3D page cannot decode: take an uncompressed copy of the model`,
    );
  const n = normalise(json, opts);
  const out = writeGlb(n.json, bin),
    file = `models/${key}.glb`;
  fs.mkdirSync(path.join(folder, 'models'), { recursive: true });
  writeBytes(path.join(folder, file), out);
  const entry = {
    name: opts.name || key,
    ...(opts.kind ? { kind: opts.kind } : {}),
    size: n.size,
    file,
    bytes: out.length,
    ...(opts.source ? { source: opts.source } : /^https?:/i.test(src) ? { source: src } : {}),
    ...(opts.license ? { license: opts.license } : {}),
    ...(opts.author ? { author: opts.author } : {}),
    ...(opts.url ? { url: opts.url } : {}),
    added: new Date().toISOString().slice(0, 10),
  };
  changeModels(folder, cat => void (cat.models[key] = entry));
  return entry;
}

/** Takes a model out of the catalog and deletes its .glb. */
export function removeModel(folder, key) {
  const e = changeModels(folder, cat => {
    const x = cat.models[key];
    if (!x) throw fail(`no model "${key}"`, 404);
    delete cat.models[key];
    return x;
  });
  // the catalog is a file anyone can edit: only a model inside models/ of this house is deleted
  const rel = String(e.file || `models/${key}.glb`).replace(/\\/g, '/'),
    f = /^models\/[^/]+\.glb$/i.test(rel) ? insideFolder(folder, rel) : null;
  if (f && fs.existsSync(f)) fs.rmSync(f);
  return e;
}
