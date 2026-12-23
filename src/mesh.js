// The form models of other kinds (OBJ, 3DS, COLLADA) take on their way to a .glb: y up, triangles one after another.
//   { parts: [{ name, material, pos, nor, uv, group }], materials: { key: material }, missing: [file] }
// A part has 9 numbers a triangle in `pos` and `nor` (its normals, or null) and 6 in `uv` (or null; v grows upwards),
// and may have the smoothing `group` of each triangle. A material is
//   { name, color: [r, g, b], opacity, shine, image, twoSided }
// with the colour as seen (sRGB, 0 to 1), `shine` from 0 (matt) to 1 and `image` the bytes of its picture.
import crypto from 'node:crypto';
import { fail } from './house.js';
import { writeGlb } from './glb.js';
import { webImage } from './pixels.js';

/** A list of numbers that grows. */
export class Numbers {
  constructor(Kind = Float32Array) {
    this.data = new Kind(1024);
    this.length = 0;
  }
  push(...v) {
    if (this.length + v.length > this.data.length) {
      const more = new this.data.constructor(Math.max(this.data.length * 2, this.length + v.length));
      more.set(this.data);
      this.data = more;
    }
    for (const x of v) this.data[this.length++] = x;
  }
  done() {
    return this.data.slice(0, this.length);
  }
}

/** A part being read: corners go in one at a time, three a triangle. */
export class PartMaker {
  constructor(name, material) {
    Object.assign(this, { name, material });
    this.pos = new Numbers();
    this.nor = new Numbers();
    this.uv = new Numbers();
    this.group = new Numbers(Uint32Array);
    this.hasNor = this.hasUv = true;
  }
  corner(p, n, t) {
    this.pos.push(p[0], p[1], p[2]);
    if (!n) this.hasNor = false;
    if (!t) this.hasUv = false;
    this.nor.push(...(n || [0, 0, 0]));
    this.uv.push(...(t || [0, 0]));
  }
  done() {
    return {
      name: this.name,
      material: this.material,
      pos: this.pos.done(),
      nor: this.hasNor ? this.nor.done() : null,
      uv: this.hasUv ? this.uv.done() : null,
      group: this.group.length ? this.group.done() : null,
    };
  }
}

/** A part without the triangles whose corners are not places (a damaged file), and its normals only when they all are. */
export function sound(part) {
  const { pos, nor, uv, group } = part,
    good = [],
    ok = v => Math.abs(v) < 1e12;
  for (let i = 0; i + 8 < pos.length; i += 9) {
    let all = true;
    for (let k = i; k < i + 9; k++) all = all && ok(pos[k]);
    if (all) good.push(i / 9);
  }
  const some = good.length * 9 !== pos.length,
    // the numbers of the triangles kept, `n` of them for each
    keep = (list, n) => {
      if (!some || !list) return list;
      const out = new list.constructor(good.length * n);
      good.forEach((t, k) => out.set(list.subarray(t * n, t * n + n), k * n));
      return out;
    };
  return {
    ...part,
    pos: keep(pos, 9),
    nor: nor && nor.every(ok) ? keep(nor, 9) : null,
    uv: uv && keep(uv, 6).map(v => (ok(v) ? v : 0)),
    group: keep(group, 1),
  };
}

// ---------- 4×4 matrices, written row by row ----------
export const identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export function times(a, b) {
  const o = new Array(16).fill(0);
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[r * 4 + c] += a[r * 4 + k] * b[k * 4 + c];
  return o;
}
export const move = (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
export const scale = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
/** A turn of `a` radians about an axis, anticlockwise when it points at the viewer. */
export function turn([x, y, z], a) {
  const l = Math.hypot(x, y, z);
  if (!l || !a) return identity();
  [x, y, z] = [x / l, y / l, z / l];
  const c = Math.cos(a),
    s = Math.sin(a),
    k = 1 - c;
  return [
    c + x * x * k,
    x * y * k - z * s,
    x * z * k + y * s,
    0,
    y * x * k + z * s,
    c + y * y * k,
    y * z * k - x * s,
    0,
    z * x * k - y * s,
    z * y * k + x * s,
    c + z * z * k,
    0,
    0,
    0,
    0,
    1,
  ];
}
/** The determinant of the turning part: below 0 for a matrix that mirrors. */
export const mirrors = m =>
  m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]) < 0;
/** The inverse of a matrix whose last row is 0 0 0 1, or null when it flattens. */
export function inverse(m) {
  const [a, b, c, x, d, e, f, y, g, h, i, z] = m,
    k = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(k) < 1e-30) return null;
  const r = [
    (e * i - f * h) / k,
    (c * h - b * i) / k,
    (b * f - c * e) / k,
    (f * g - d * i) / k,
    (a * i - c * g) / k,
    (c * d - a * f) / k,
    (d * h - e * g) / k,
    (b * g - a * h) / k,
    (a * e - b * d) / k,
  ];
  const t = n => -(r[n] * x + r[n + 1] * y + r[n + 2] * z);
  return [r[0], r[1], r[2], t(0), r[3], r[4], r[5], t(3), r[6], r[7], r[8], t(6), 0, 0, 0, 1];
}
/** z up to y up. */
export const Z_UP = [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1];

/** A part moved by a matrix; one that mirrors keeps its triangles facing out. */
export function moved(part, m) {
  const pos = new Float32Array(part.pos.length),
    nor = part.nor && new Float32Array(part.nor.length),
    back = mirrors(m),
    // normals go by the inverse, turned over
    inv = nor && (inverse(m) || identity());
  let { uv } = part;
  if (back && uv) uv = uv.slice();
  for (let i = 0; i < pos.length; i += 3) {
    // the second and third corners of a triangle change places when it is mirrored
    const c = (i / 3) % 3,
      o = back && c ? i + (c === 1 ? 3 : -3) : i,
      [x, y, z] = [part.pos[i], part.pos[i + 1], part.pos[i + 2]];
    pos[o] = m[0] * x + m[1] * y + m[2] * z + m[3];
    pos[o + 1] = m[4] * x + m[5] * y + m[6] * z + m[7];
    pos[o + 2] = m[8] * x + m[9] * y + m[10] * z + m[11];
    if (nor) {
      const [p, q, r] = [part.nor[i], part.nor[i + 1], part.nor[i + 2]],
        v = [
          inv[0] * p + inv[4] * q + inv[8] * r,
          inv[1] * p + inv[5] * q + inv[9] * r,
          inv[2] * p + inv[6] * q + inv[10] * r,
        ],
        l = Math.hypot(...v) || 1;
      nor[o] = v[0] / l;
      nor[o + 1] = v[1] / l;
      nor[o + 2] = v[2] / l;
    }
    if (back && uv) {
      uv[(o / 3) * 2] = part.uv[(i / 3) * 2];
      uv[(o / 3) * 2 + 1] = part.uv[(i / 3) * 2 + 1];
    }
  }
  return { ...part, pos, nor, uv };
}

/** The box around parts: [[least x, y, z], [greatest x, y, z]]. */
export function boxOf(parts, m = null) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const { pos } of parts)
    for (let i = 0; i < pos.length; i += 3) {
      const [x, y, z] = [pos[i], pos[i + 1], pos[i + 2]];
      for (let d = 0; d < 3; d++) {
        const v = m ? m[d * 4] * x + m[d * 4 + 1] * y + m[d * 4 + 2] * z + m[d * 4 + 3] : pos[i + d];
        if (v < lo[d]) lo[d] = v;
        if (v > hi[d]) hi[d] = v;
      }
    }
  if (!Number.isFinite(lo[0])) throw fail('the model has no surface');
  return [lo, hi];
}

/**
 * The normals of a part that came without them: a corner is smoothed over the triangles that share its point and a
 * smoothing group (`group`: 0 for none; with `bits`, any bit in common), or, when the file says nothing about it, over
 * those less than about 40 degrees from its own.
 */
export function normalsOf({ pos, group, bits }) {
  const tris = pos.length / 9,
    flat = new Float64Array(tris * 3),
    out = new Float32Array(pos.length),
    at = new Map(),
    next = new Int32Array(tris * 3).fill(-1);
  const [lo, hi] = boxOf([{ pos }]),
    fine = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 1e5 || 1;
  for (let t = 0; t < tris; t++) {
    const i = t * 9,
      [ax, ay, az] = [pos[i + 3] - pos[i], pos[i + 4] - pos[i + 1], pos[i + 5] - pos[i + 2]],
      [bx, by, bz] = [pos[i + 6] - pos[i], pos[i + 7] - pos[i + 1], pos[i + 8] - pos[i + 2]];
    // as long as twice the area: a big triangle counts for more
    flat[t * 3] = ay * bz - az * by;
    flat[t * 3 + 1] = az * bx - ax * bz;
    flat[t * 3 + 2] = ax * by - ay * bx;
    for (let c = 0; c < 3; c++) {
      const k = [0, 1, 2].map(d => Math.round((pos[i + c * 3 + d] - lo[d]) / fine)).join();
      next[t * 3 + c] = at.get(k) ?? -1;
      at.set(k, t * 3 + c);
    }
  }
  const long = t => Math.hypot(flat[t * 3], flat[t * 3 + 1], flat[t * 3 + 2]);
  for (const first of at.values()) {
    const here = [];
    for (let c = first; c >= 0; c = next[c]) here.push(c);
    for (const c of here) {
      const t = Math.floor(c / 3),
        lt = long(t),
        sum = [0, 0, 0];
      for (const o of here) {
        const u = Math.floor(o / 3);
        if (u !== t) {
          if (group && !(bits ? group[t] & group[u] : group[t] && group[t] === group[u])) continue;
          const lu = long(u),
            dot = flat[t * 3] * flat[u * 3] + flat[t * 3 + 1] * flat[u * 3 + 1] + flat[t * 3 + 2] * flat[u * 3 + 2];
          if (!group && !(dot > 0.766 * lt * lu)) continue;
        }
        for (let d = 0; d < 3; d++) sum[d] += flat[u * 3 + d];
      }
      let l = Math.hypot(...sum);
      if (!(l > lt * 1e-6)) {
        for (let d = 0; d < 3; d++) sum[d] = flat[t * 3 + d];
        l = lt;
      }
      for (let d = 0; d < 3; d++) out[c * 3 + d] = l ? sum[d] / l : d === 1 ? 1 : 0;
    }
  }
  return out;
}

/**
 * A flat polygon in space (its corners) cut into triangles: [[i, j, k]], turning the same way it does. One that
 * bends inwards is cut ear by ear.
 */
export function earCut(pts) {
  const n = pts.length;
  if (n === 3) return [[0, 1, 2]];
  // its normal, and the two axes it is seen best on
  const N = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const a = pts[i],
      b = pts[(i + 1) % n];
    N[0] += (a[1] - b[1]) * (a[2] + b[2]);
    N[1] += (a[2] - b[2]) * (a[0] + b[0]);
    N[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const big = Math.max(0, N.map(Math.abs).indexOf(Math.max(...N.map(Math.abs)))), // 0 when they are no numbers
    [u, v] = [
      [1, 2],
      [2, 0],
      [0, 1],
    ][big],
    way = Math.sign(N[big]) || 1,
    cross = (a, b, c) =>
      way * ((pts[b][u] - pts[a][u]) * (pts[c][v] - pts[a][v]) - (pts[b][v] - pts[a][v]) * (pts[c][u] - pts[a][u])),
    left = pts.map((_, i) => i),
    out = [];
  while (left.length > 3) {
    let cut = -1;
    for (let i = 0; i < left.length && cut < 0; i++) {
      const a = left[(i + left.length - 1) % left.length],
        b = left[i],
        c = left[(i + 1) % left.length];
      if (!(cross(a, b, c) > 0)) continue;
      if (
        left.some(
          p =>
            p !== a &&
            p !== b &&
            p !== c &&
            cross(a, b, p) >= 0 &&
            cross(b, c, p) >= 0 &&
            cross(c, a, p) >= 0 &&
            !same(pts, p, [a, b, c]),
        )
      )
        continue;
      cut = i;
    }
    // nothing sticks out (it crosses itself, or lies on a line): take the next as it comes
    if (cut < 0) cut = 1;
    out.push([left[(cut + left.length - 1) % left.length], left[cut], left[(cut + 1) % left.length]]);
    left.splice(cut, 1);
  }
  out.push(left);
  return out;
}
const same = (pts, p, list) => list.some(q => pts[p].every((x, d) => x === pts[q][d]));

const linear = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const r4 = v => Math.round(v * 1e4) / 1e4;

/** The model as { json, bin } of a .glb: a mesh with one piece a material, its pictures inside. */
export function toGltf({ parts, materials }) {
  const chunks = [],
    views = [],
    json = {
      asset: { version: '2.0', generator: 'ai-floorplan-3d' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ name: 'model', mesh: 0 }],
      meshes: [{ primitives: [] }],
      materials: [],
      accessors: [],
      bufferViews: views,
      buffers: [],
    };
  let size = 0;
  const add = (data, target) => {
    const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength),
      pad = (4 - (b.length % 4)) % 4;
    views.push({ buffer: 0, byteOffset: size, byteLength: b.length, ...(target ? { target } : {}) });
    chunks.push(b, Buffer.alloc(pad));
    size += b.length + pad;
    return views.length - 1;
  };
  const by = new Map();
  for (const p of parts) {
    if (!p.pos.length) continue;
    const textured = !!(materials[p.material] || {}).image && !!p.uv,
      k = `${p.material}|${textured}`;
    if (!by.has(k)) by.set(k, { material: p.material, textured, parts: [] });
    by.get(k).parts.push(p);
  }
  const pictures = new Map();
  const picture = bytes => {
    const k = crypto.createHash('sha1').update(bytes).digest('hex');
    if (!pictures.has(k)) {
      const w = webImage(bytes);
      if (w) {
        json.images = json.images || [];
        json.samplers = json.samplers || [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
        json.textures = json.textures || [];
        json.images.push({ bufferView: add(w.bytes), mimeType: w.mime });
        json.textures.push({ sampler: 0, source: json.images.length - 1 });
      }
      pictures.set(k, w && { index: json.textures.length - 1, see: w.see });
    }
    return pictures.get(k);
  };
  for (const { material, textured, parts: list } of by.values()) {
    const m = materials[material] || {},
      tex = textured ? picture(m.image) : null,
      opacity = m.opacity ?? 1,
      clear = opacity < 0.999 || (tex && tex.see === 'soft'),
      color = tex ? [1, 1, 1] : m.color || [0.8, 0.8, 0.8];
    json.materials.push({
      name: String(m.name || material || 'material'),
      pbrMetallicRoughness: {
        baseColorFactor: [...color.map(v => r4(linear(Math.min(1, Math.max(0, v))))), r4(opacity)],
        ...(tex ? { baseColorTexture: { index: tex.index } } : {}),
        metallicFactor: 0,
        roughnessFactor: r4(0.95 - 0.75 * Math.min(1, Math.max(0, m.shine || 0))),
      },
      ...(clear ? { alphaMode: 'BLEND' } : tex && tex.see === 'cut' ? { alphaMode: 'MASK' } : {}),
      ...(m.twoSided ? { doubleSided: true } : {}),
    });
    // the same corner is kept once
    const pos = new Numbers(),
      nor = new Numbers(),
      uv = new Numbers(),
      index = new Numbers(Uint32Array),
      seen = new Map(),
      lo = [Infinity, Infinity, Infinity],
      hi = [-Infinity, -Infinity, -Infinity];
    for (const p of list) {
      const n = p.nor || normalsOf(p);
      for (let i = 0; i < p.pos.length; i += 3) {
        const t = (i / 3) * 2,
          v = [p.pos[i], p.pos[i + 1], p.pos[i + 2], r4(n[i]), r4(n[i + 1]), r4(n[i + 2])];
        if (tex) v.push(p.uv[t], 1 - p.uv[t + 1]);
        const k = v.join();
        let at = seen.get(k);
        if (at === undefined) {
          seen.set(k, (at = seen.size));
          pos.push(v[0], v[1], v[2]);
          nor.push(v[3], v[4], v[5]);
          if (tex) uv.push(v[6], v[7]);
          for (let d = 0; d < 3; d++) {
            const x = p.pos[i + d];
            if (x < lo[d]) lo[d] = x;
            if (x > hi[d]) hi[d] = x;
          }
        }
        index.push(at);
      }
    }
    const count = seen.size,
      accessor = (data, type, componentType, more = {}, target = 34962) => {
        json.accessors.push({
          bufferView: add(data, target),
          componentType,
          count: type === 'SCALAR' ? data.length : count,
          type,
          ...more,
        });
        return json.accessors.length - 1;
      };
    json.meshes[0].primitives.push({
      attributes: {
        POSITION: accessor(pos.done(), 'VEC3', 5126, { min: lo, max: hi }),
        NORMAL: accessor(nor.done(), 'VEC3', 5126),
        ...(tex ? { TEXCOORD_0: accessor(uv.done(), 'VEC2', 5126) } : {}),
      },
      indices:
        count < 65536
          ? accessor(Uint16Array.from(index.done()), 'SCALAR', 5123, {}, 34963)
          : accessor(index.done(), 'SCALAR', 5125, {}, 34963),
      material: json.materials.length - 1,
    });
  }
  if (!json.meshes[0].primitives.length) throw fail('the model has no surface');
  json.buffers = [{ byteLength: size }];
  return { json, bin: Buffer.concat(chunks) };
}
export const toGlb = model => {
  const { json, bin } = toGltf(model);
  return writeGlb(json, bin);
};

/**
 * Finds the file a model names, which may be written with the folders of the machine it was made on, other case, or
 * %20 for a space: tries the name, then its last piece. `load(name)` gives the bytes, or null when it is not there.
 */
export async function findFile(load, name) {
  const clean = String(name)
      .trim()
      .replace(/^"|"$/g, '')
      .replace(/\\/g, '/')
      .replace(/^file:\/+/, ''),
    tries = [clean];
  try {
    tries.push(decodeURIComponent(clean));
  } catch {
    // a "%" of its own
  }
  tries.push(...tries.map(t => t.split('/').pop()));
  for (const t of new Set(tries)) {
    const b = t && !t.split('/').includes('..') ? await load(t.replace(/^(\.?\/)+/, '')) : null;
    if (b) return b;
  }
  return null;
}
