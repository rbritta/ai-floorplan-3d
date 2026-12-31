// 3D models from elsewhere: a house keeps them in models/<key>.glb, listed in models/models.json with where
// each came from and its licence. On the way in a model is normalised: metres, y up, its front towards +z and the
// middle of its base at the origin, so the 3D page only has to scale it into the object's box and turn it to the
// object's `facing`. Node only (disk and network); the pages read the .glb files.
import fs from 'node:fs';
import path from 'node:path';
import { fail, parseJson, writeJson, writeAtomic, withLock, insideFolder } from './house.js';
import { r3, LAYER_KEY } from './core.js';
import { writeGlb } from './glb.js';
import { readModel } from './model-files.js';

export { readGlb, writeGlb, packGltf } from './glb.js';

export const MODEL_KEY = LAYER_KEY;
/** Extensions the 3D page cannot decode (it has no Draco, meshopt or KTX2 decoder). */
const UNSUPPORTED = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu'];
export const MAX_BYTES = 60 * 1024 * 1024;

const catalogFile = folder => path.join(folder, 'models', 'models.json');
/** models/models.json: { format: 1, models: { key: { name, kind, size, file, bytes, source, license, author, url } } } */
export function readModels(folder) {
  try {
    const c = parseJson(fs.readFileSync(catalogFile(folder), 'utf8'));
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
// the largest value of each whole-number component type of glTF: byte, unsigned byte, short, unsigned short
const WHOLE = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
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
      for (const p of ((json.meshes || [])[n.mesh] || {}).primitives || []) {
        const a = (json.accessors || [])[(p.attributes || {}).POSITION];
        if (!a || !a.min || !a.max) continue;
        // whole numbers that stand for -1 to 1 (a model made smaller by quantization): its box is in those numbers
        const top = a.normalized ? WHOLE[a.componentType] : 0,
          real = v => (top ? Math.max(v / top, -1) : v),
          lo3 = a.min.map(real),
          hi3 = a.max.map(real);
        for (let k = 0; k < 8; k++) {
          const v = apply(w, [k & 1 ? hi3[0] : lo3[0], k & 2 ? hi3[1] : lo3[1], k & 4 ? hi3[2] : lo3[2]]);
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
  // a site that stops answering is not waited for: 30 seconds with nothing coming (FLOORPLAN3D_FETCH_WAIT) end it
  const wait =
      (Number(process.env.FLOORPLAN3D_FETCH_WAIT) > 0 ? Number(process.env.FLOORPLAN3D_FETCH_WAIT) : 30) * 1000,
    ctl = new AbortController();
  let timer;
  const heard = () => {
    clearTimeout(timer);
    timer = setTimeout(() => ctl.abort(), wait);
  };
  heard();
  try {
    // a plain name for the tool and nothing about who runs it (Poly Haven asks for a User-Agent)
    const r = await fetch(src, { redirect, headers: { 'user-agent': 'ai-floorplan-3d' }, signal: ctl.signal });
    if (redirect === 'manual' && r.status >= 300 && r.status < 400)
      throw fail(`${src}: it sends to another address, which a file of a .gltf may not do`);
    if (!r.ok) throw fail(`${src}: HTTP ${r.status}`);
    const n = Number(r.headers.get('content-length') || 0);
    if (n > MAX_BYTES) throw fail(`${src}: ${Math.round(n / 1048576)} MB, more than ${MAX_BYTES / 1048576} MB`);
    // counted as it comes: an answer that does not say its size cannot fill the memory before it is refused
    const parts = [];
    let size = 0;
    for await (const part of r.body || []) {
      heard();
      size += part.length;
      if (size > MAX_BYTES) throw fail(`${src}: more than ${MAX_BYTES / 1048576} MB`);
      parts.push(part);
    }
    return { bytes: Buffer.concat(parts), url: r.url || src };
  } catch (e) {
    if (ctl.signal.aborted) throw fail(`${src}: nothing came for ${wait / 1000} s`, 504);
    throw e;
  } finally {
    clearTimeout(timer);
    ctl.abort();
  }
}
/** The bytes of a file of this machine, at most MAX_BYTES. */
function readBytes(src) {
  const st = fs.statSync(src, { throwIfNoEntry: false });
  if (!st || !st.isFile()) throw fail(`${src}: no such file`, 404);
  if (st.size > MAX_BYTES) throw fail(`${src}: more than ${MAX_BYTES / 1048576} MB`);
  return fs.readFileSync(src);
}

/**
 * A model from a file or an address (.glb, .gltf, .obj, .3ds, .dae, or a .zip with one of them): { json, bin,
 * missing } with everything inside; `missing` names the pictures an .obj, .3ds or .dae asks for and are not there.
 */
export async function loadModel(src) {
  const remote = /^https?:\/\//i.test(src),
    got = remote ? await fetchRemote(src) : null,
    buf = got ? got.bytes : readBytes(src),
    home = path.resolve(path.dirname(src)),
    site = got ? new URL(got.url) : null;
  // the files a model points to stay where it is: next to it (or below) on disk, and on its own site for an
  // address. A model brought from elsewhere cannot pull in another file of this machine, nor make this machine
  // fetch an address only it can reach (a service on localhost, a router) and pack the answer into the model.
  const load = async uri => {
    if (site) {
      const u = new URL(uri, site);
      if (!/^https?:$/.test(u.protocol)) throw fail(`${src}: "${uri}" is not an http(s) address`);
      if (u.origin !== site.origin)
        throw fail(`${src}: "${uri}" is on another site (${u.host}): a model brings only files of its own site`);
      return (await fetchRemote(u.href, 'manual')).bytes;
    }
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(uri))
      throw fail(`${src}: "${uri}" is an address: a model on disk brings only files of its own folder`);
    const f = path.resolve(home, decodeURIComponent(uri));
    if (!f.startsWith(home + path.sep)) throw fail(`${src}: "${uri}" is not in the folder of the model`);
    return readBytes(f);
  };
  // whether a file is there is a question here, not an error: a name written on another machine is tried in parts
  const look = async uri => {
    if (site)
      try {
        return await load(encodeURI(uri));
      } catch {
        return null;
      }
    const f = insensitive(home, uri);
    return f ? readBytes(path.join(home, f)) : null;
  };
  return readModel(buf, { name: src, load, look });
}
/** The path below `home` that spells `rel` in any case, or null. */
function insensitive(home, rel) {
  let at = home;
  const out = [];
  for (const piece of rel.split('/').filter(Boolean)) {
    if (piece === '..') return null;
    let names;
    try {
      names = fs.readdirSync(at);
    } catch {
      return null;
    }
    const hit = names.includes(piece) ? piece : names.find(n => n.toLowerCase() === piece.toLowerCase());
    if (!hit) return null;
    out.push(hit);
    at = path.join(at, hit);
  }
  return out.length && fs.statSync(at).isFile() ? out.join('/') : null;
}

/**
 * Adds (or replaces) a model in the house: normalised into models/<key>.glb and listed in models/models.json.
 * Returns the catalog entry, and the pictures the model asked for that were not found.
 */
export async function addModel(folder, src, key, opts = {}) {
  if (!MODEL_KEY.test(key)) throw fail(`model "${key}": lowercase letters, digits and hyphens (e.g. car-generic)`);
  const { json, bin, missing = [] } = await loadModel(src);
  const need = (json.extensionsRequired || []).filter(e => UNSUPPORTED.includes(e));
  if (need.length)
    throw fail(
      `${src} needs ${need.join(', ')}, which the 3D page cannot decode: take an uncompressed copy of the model`,
    );
  const n = normalise(json, opts);
  const out = writeGlb(n.json, bin),
    file = `models/${key}.glb`;
  fs.mkdirSync(path.join(folder, 'models'), { recursive: true });
  writeAtomic(path.join(folder, file), out);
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
  return { entry, missing };
}

/**
 * Where the .glb of a model is: { rel, file }, `file` null when it leads out of the house. The catalog is a file
 * anyone can edit, so only `models/<name>.glb` counts as a model, whatever it names: null for anything else.
 */
export function modelFile(folder, key, entry) {
  const rel = String((entry && entry.file) || `models/${key}.glb`).replace(/\\/g, '/');
  return /^models\/[^/]+\.glb$/i.test(rel) ? { rel, file: insideFolder(folder, rel) } : null;
}

/** Takes a model out of the catalog and deletes its .glb. */
export function removeModel(folder, key) {
  const e = changeModels(folder, cat => {
    const x = cat.models[key];
    if (!x) throw fail(`no model "${key}"`, 404);
    delete cat.models[key];
    return x;
  });
  // only a model inside models/ of this house is deleted
  const f = (modelFile(folder, key, e) || {}).file;
  if (f && fs.existsSync(f)) fs.rmSync(f);
  return e;
}
