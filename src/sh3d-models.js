// The models of a Sweet Home 3D file as .glb files of this project. There a piece of furniture is a model plus what the
// person changed on it: a colour, a picture, other materials, parts hidden, the model turned round. Here all of that
// is worked into the model, once for each different look, and the piece only says which model it is and its size.
import crypto from 'node:crypto';
import { fail } from './house.js';
import { LAYER_KEY } from './core.js';
import { asciiName } from './image.js';
import { meanColour } from './pixels.js';
import { readMesh, kindOf, unpack } from './model-files.js';
import { boxOf, moved, times, move, scale, turn, identity, toGlb } from './mesh.js';

/** Names of the parts of a model that mean something to Sweet Home 3D. */
const PANE = /^sweethome3d_window_pane/,
  LAMP = /^sweethome3d_light/;
const THIN = 1e-5;

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
const hex = c =>
  `#${c
    .map(v =>
      Math.round(Math.min(1, Math.max(0, v)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
const slug = (text, most = 32) =>
  asciiName(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, most)
    .replace(/^-+|-+$/g, '');

/** The three rows of a model's own turn as a matrix, or null when it is not turned. */
function ownTurn(rows) {
  if (rows.length !== 9 || !rows.every(Number.isFinite)) return null;
  const m = [...rows.slice(0, 3), 0, ...rows.slice(3, 6), 0, ...rows.slice(6, 9), 0, 0, 0, 0, 1];
  return m.every((v, i) => Math.abs(v - identity()[i]) < 1e-9) ? null : m;
}
const RAD = Math.PI / 180;
/** What takes a point of a surface, in metres, to the place of the picture there, in pictures. */
function onPicture(t, own) {
  // a model that says itself where its picture goes keeps that, and the size of the picture means nothing
  const [w, h] = own ? [t.scale, t.scale] : [t.width, t.height],
    [c, s] = [Math.cos(t.angle * RAD), Math.sin(t.angle * RAD)],
    [x, y] = [t.shift[0] * w, t.shift[1] * h];
  return (u, v) => [((u - x) * c - (v - y) * s) / w, ((u - x) * s + (v - y) * c) / h];
}
const mapped = (uv, f) => {
  const out = new Float32Array(uv.length);
  for (let i = 0; i < uv.length; i += 2) [out[i], out[i + 1]] = f(uv[i], uv[i + 1]);
  return out;
};
/** Where a picture wrapped over a whole piece falls: across it, and up its front and back over its top. */
function wrapped(pos, [lo, hi], leftToRight) {
  const uv = new Float32Array((pos.length / 3) * 2),
    [x0, y0, z1] = leftToRight ? [lo[0], lo[1], hi[2]] : [0, 0, 0];
  for (let i = 0, o = 0; i < pos.length; i += 3, o += 2) {
    uv[o] = pos[i] - x0;
    uv[o + 1] = pos[i + 1] - y0 + z1 - pos[i + 2];
  }
  return uv;
}
const areaOf = pos => {
  let sum = 0;
  for (let i = 0; i < pos.length; i += 9) {
    const [a, b, c] = [pos[i + 3] - pos[i], pos[i + 4] - pos[i + 1], pos[i + 5] - pos[i + 2]],
      [d, e, f] = [pos[i + 6] - pos[i], pos[i + 7] - pos[i + 1], pos[i + 8] - pos[i + 2]];
    sum += Math.hypot(b * f - c * e, c * d - a * f, a * e - b * d) / 2;
  }
  return sum;
};

/**
 * Collects the models of the pieces of a file: `await use(piece)` gives { key, color, mirror } for a piece, making its
 * model the first time that look is asked for, or { problem } with why it has none. `models` then has every one as
 * { key: { bytes, entry } }, and `missing` the pictures the models ask for that the file does not have.
 */
export function pieceModels(home, { taken = [] } = {}) {
  const meshes = new Map(),
    looks = new Map(),
    pictures = new Map(),
    keys = new Set(taken),
    models = {},
    missing = new Set();

  const picture = image => {
    if (!pictures.has(image)) {
      const bytes = home.file(image);
      pictures.set(image, bytes);
      if (!bytes) missing.add(image);
    }
    return pictures.get(image);
  };
  const tint = memo(bytes => {
    const c = meanColour(bytes);
    return c && rgb(c);
  });

  async function meshOf(file) {
    let bytes = home.file(file),
      look = home.around(file);
    if (!bytes) throw fail(`the file has no model ${file}`);
    if (kindOf(bytes) === 'zip') ({ bytes, look } = unpack(bytes, file));
    const mesh = await readMesh(bytes, look);
    if (!mesh) throw fail(`${file} is of a kind that is not read here`);
    for (const m of mesh.missing || []) missing.add(m);
    return mesh;
  }

  /** The model of a piece with everything done to it: { parts, materials }, in metres, the middle of its foot at 0. */
  function dressed(mesh, p) {
    const tipped = p.pitch || p.roll,
      own = ownTurn(p.turned),
      turned = own ? mesh.parts.map(q => moved(q, own)) : mesh.parts,
      [lo, hi] = boxOf(turned),
      grow = p.size.map((s, k) => {
        const l = [hi[0] - lo[0], hi[2] - lo[2], hi[1] - lo[1]][k];
        return l > THIN && s > 0 ? s / l : 1;
      }),
      fit = times(
        scale(grow[0] * (tipped && p.mirror ? -1 : 1), grow[2], grow[1]),
        move(-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -(lo[2] + hi[2]) / 2),
      ),
      tip = tipped ? times(turn([1, 0, 0], -p.pitch), turn([0, 0, 1], -p.roll)) : null,
      // the box of the piece as it was before being mirrored and tipped: pictures wrap that one
      real = [
        lo.map((v, k) => v * [grow[0], grow[2], grow[1]][k]),
        hi.map((v, k) => v * [grow[0], grow[2], grow[1]][k]),
      ],
      materials = {},
      parts = [];
    turned.forEach((part, n) => {
      const base = mesh.materials[part.material] || {},
        name = String(base.name ?? part.material ?? ''),
        pane = PANE.test(part.name || ''),
        change = p.color || p.texture ? null : p.materials.find(m => (m.key ?? m.name) === name);
      if (LAMP.test(part.name || '') && p.sort === 'light') return;
      if (p.flags & 2 && name.startsWith('edge_color')) return;
      if (change && change.clear) return;
      const material = { ...base, twoSided: base.twoSided || !!(p.flags & 1) };
      let { uv } = part;
      if (p.shine != null) material.shine = p.shine;
      const paint = c => Object.assign(material, { color: rgb(c), image: null });
      const paper = t => {
        const bytes = picture(t.image);
        if (!bytes) return;
        const own = change && part.uv;
        Object.assign(material, { color: [1, 1, 1], image: bytes });
        if (own) uv = mapped(part.uv, onPicture(t, true));
        else {
          const at = moved({ ...part, nor: null, uv: null }, scale(grow[0], grow[2], grow[1]));
          uv = mapped(wrapped(at.pos, real, t.leftToRight), onPicture(t, false));
        }
      };
      if (!pane && p.color) paint(p.color);
      else if (!pane && p.texture) paper(p.texture);
      else if (change) {
        if (change.shine != null) material.shine = change.shine;
        if (change.color) paint(change.color);
        else if (change.texture) paper(change.texture);
      }
      // glass nobody made see-through lets half of the light by
      if (pane && (material.opacity ?? 1) > 0.999) material.opacity = 0.5;
      const key = `${part.material}|${pane}|${change ? 1 : 0}|${p.color || p.texture ? n : 0}`;
      materials[key] = material;
      parts.push({ ...moved({ ...part, uv }, tip ? times(tip, fit) : fit), material: key });
    });
    if (!parts.length) throw fail('every part of it is hidden');
    // the foot at 0; and a model with parts hidden is as big as with them, or it would be stretched to fill its place
    const all = turned.map(q => moved({ ...q, nor: null, uv: null }, tip ? times(tip, fit) : fit)),
      whole = boxOf(all),
      seen = boxOf(parts);
    if ([0, 1, 2].some(d => seen[0][d] - whole[0][d] > 1e-4 || whole[1][d] - seen[1][d] > 1e-4))
      parts.push(corners(whole, parts[0].material, !!parts[0].uv));
    const foot = move(-(whole[0][0] + whole[1][0]) / 2, -whole[0][1], -(whole[0][2] + whole[1][2]) / 2);
    return {
      parts: parts.map(q => moved(q, foot)),
      materials,
      size: [whole[1][0] - whole[0][0], whole[1][2] - whole[0][2], whole[1][1] - whole[0][1]],
    };
  }

  /** The colour a model has from afar: each material by how much of the surface it covers. */
  function overall({ parts, materials }) {
    const sum = [0, 0, 0, 0];
    for (const q of parts) {
      const m = materials[q.material] || {},
        a = areaOf(q.pos) * (m.opacity ?? 1),
        c = (m.image && q.uv && tint(m.image)) || m.color || [0.8, 0.8, 0.8];
      for (let k = 0; k < 3; k++) sum[k] += c[k] * a;
      sum[3] += a;
    }
    return sum[3] > 0 ? hex(sum.slice(0, 3).map(v => v / sum[3])) : null;
  }

  /** What tells one look from another: two pieces with the same one share a model. */
  function lookOf(p) {
    const wraps = p.texture || p.materials.some(m => m.texture),
      tipped = p.pitch || p.roll,
      pic = t => t && [t.image, t.width, t.height, t.scale, t.angle, t.shift, t.leftToRight];
    return JSON.stringify([
      home.spelled(p.model),
      ownTurn(p.turned),
      p.flags,
      p.sort === 'light',
      p.color,
      pic(p.texture),
      p.shine,
      p.color || p.texture ? null : p.materials.map(m => [m.key ?? m.name, m.color, m.clear, m.shine, pic(m.texture)]),
      // where a picture falls depends on the size of the piece, and so does what a tipped one looks like
      wraps || tipped ? p.size : null,
      tipped ? [p.pitch, p.roll, p.mirror] : null,
    ]);
  }

  const keyFor = p => {
    const base = slug(p.name || p.catalog.split('#').pop() || 'model', 28) || 'model';
    let key = LAYER_KEY.test(base) ? base : 'model',
      n = 1;
    while (keys.has(key)) key = `${base}-${++n}`;
    keys.add(key);
    return key;
  };

  async function make(p) {
    if (!meshes.has(p.model))
      meshes.set(
        p.model,
        meshOf(p.model).catch(e => ({ problem: e.message })),
      );
    const mesh = await meshes.get(p.model);
    if (mesh.problem) return mesh;
    let model = null;
    try {
      model = dressed(mesh, p);
    } catch (e) {
      return { problem: e.message };
    }
    const bytes = toGlb(model),
      sum = crypto.createHash('sha1').update(bytes).digest('hex');
    // two looks written differently may come out the same
    const same = Object.keys(models).find(k => models[k].sum === sum);
    if (same) return { key: same, color: models[same].color };
    const key = keyFor(p),
      color = overall(model);
    models[key] = { sum, color, bytes, size: model.size, piece: p };
    return { key, color };
  }
  return {
    models,
    missing,
    async use(p) {
      if (!p.model) return { problem: 'it has no model' };
      const look = lookOf(p);
      if (!looks.has(look)) looks.set(look, make(p));
      const got = await looks.get(look);
      return got.problem ? got : { ...got, mirror: p.mirror && !(p.pitch || p.roll) };
    },
  };
}
/** Two triangles with no surface at opposite corners of a box: nothing to see, and the box is that one. */
const corners = ([lo, hi], material, uv) => ({
  name: 'box',
  material,
  pos: Float32Array.from([...lo, ...lo, ...lo, ...hi, ...hi, ...hi]),
  nor: null,
  uv: uv ? new Float32Array(12) : null,
  group: null,
});
function memo(f) {
  const seen = new Map();
  return x => {
    if (!seen.has(x)) seen.set(x, f(x));
    return seen.get(x);
  };
}
