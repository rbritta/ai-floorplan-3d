// 3D Studio (.3ds) into the parts of mesh.js. A .3ds is chunks inside chunks: the meshes and materials, and then
// the "keyframer", a tree of nodes that says where each mesh goes. Only its first frame is read.
import { fail } from './house.js';
import { PartMaker, Z_UP, findFile, identity, inverse, move, moved, scale, times, turn } from './mesh.js';

const M = {
  main: 0x4d4d,
  editor: 0x3d3d,
  masterScale: 0x0100,
  object: 0x4000,
  mesh: 0x4100,
  points: 0x4110,
  faces: 0x4120,
  faceMaterial: 0x4130,
  uvs: 0x4140,
  smoothing: 0x4150,
  matrix: 0x4160,
  material: 0xafff,
  name: 0xa000,
  diffuse: 0xa020,
  specular: 0xa030,
  shininess: 0xa040,
  transparency: 0xa050,
  twoSided: 0xa081,
  picture: 0xa200,
  pictureFile: 0xa300,
  vScale: 0xa354,
  uScale: 0xa356,
  uOffset: 0xa358,
  vOffset: 0xa35a,
  keyframer: 0xb000,
  node: 0xb002,
  nodeHead: 0xb010,
  instanceName: 0xb011,
  pivot: 0xb013,
  position: 0xb020,
  rotation: 0xb021,
  scale: 0xb022,
  nodeId: 0xb030,
};

/** Reads the values of a chunk one after another. */
class Reader {
  constructor(b, at, end) {
    Object.assign(this, { b, at, end });
  }
  take(n) {
    if (this.at + n > this.end) throw fail('the .3ds file is cut short');
    const at = this.at;
    this.at += n;
    return at;
  }
  u8 = () => this.b[this.take(1)];
  u16 = () => this.b.readUInt16LE(this.take(2));
  i16 = () => this.b.readInt16LE(this.take(2));
  u32 = () => this.b.readUInt32LE(this.take(4));
  f32 = () => {
    const v = this.b.readFloatLE(this.take(4));
    return Number.isFinite(v) ? v : 0;
  };
  vector = () => [this.f32(), this.f32(), this.f32()];
  text() {
    let e = this.at;
    while (e < this.end && this.b[e]) e++;
    const s = this.b.toString('latin1', this.at, e);
    this.at = Math.min(this.end, e + 1);
    return s;
  }
  /** The chunks from here to the end: [id, a reader of what it holds]. */
  *chunks() {
    while (this.at + 6 <= this.end) {
      const id = this.b.readUInt16LE(this.at),
        size = this.b.readUInt32LE(this.at + 2),
        end = Math.min(this.end, this.at + size);
      if (size < 6) return;
      yield [id, new Reader(this.b, this.at + 6, end)];
      this.at = end;
    }
  }
  /** The first value of a track of keys, or null. */
  firstKey(values) {
    this.take(10);
    if (!this.u32()) return null;
    this.u32();
    const flags = this.u16();
    // tension, continuity, bias, ease to and ease from, those that are there
    for (let i = 0; i < 5; i++) if (flags & (1 << i)) this.f32();
    return Array.from({ length: values }, this.f32);
  }
}

function colour(r) {
  let gamma = null,
    linear = null;
  for (const [id, c] of r.chunks()) {
    if (id === 0x0010) gamma = c.vector();
    else if (id === 0x0011) gamma = [c.u8() / 255, c.u8() / 255, c.u8() / 255];
    else if (id === 0x0012) linear = [c.u8() / 255, c.u8() / 255, c.u8() / 255];
    else if (id === 0x0013) linear = c.vector();
  }
  return gamma || linear;
}
function percent(r) {
  for (const [id, c] of r.chunks()) {
    if (id === 0x0030) return c.i16() / 100;
    if (id === 0x0031) return c.f32();
  }
  return null;
}
function material(r) {
  const m = { name: 'default', color: [0.8, 0.8, 0.8], opacity: 1 };
  let spec = null,
    shine = null;
  for (const [id, c] of r.chunks()) {
    if (id === M.name) m.name = c.text();
    else if (id === M.diffuse) m.color = colour(c) || m.color;
    else if (id === M.specular) spec = colour(c);
    else if (id === M.shininess) shine = percent(c);
    else if (id === M.transparency) m.opacity = 1 - Math.min(1, Math.max(0, percent(c) || 0));
    else if (id === M.twoSided) m.twoSided = true;
    else if (id === M.picture) {
      const t = { s: [1, 1], o: [0, 0], file: '' };
      for (const [k, x] of c.chunks()) {
        if (k === M.pictureFile) t.file = x.text();
        else if (k === M.uScale) t.s[0] = x.f32() || 1;
        else if (k === M.vScale) t.s[1] = x.f32() || 1;
        else if (k === M.uOffset) t.o[0] = x.f32();
        else if (k === M.vOffset) t.o[1] = x.f32();
      }
      if (t.file) m.map = t;
    }
  }
  m.shine = Math.min(1, Math.max(0, shine || 0)) * (spec ? Math.max(...spec) : 0);
  return m;
}
function meshOf(name, r) {
  const m = { name, points: [], uvs: null, faces: [], materials: [], groups: null, matrix: null };
  for (const [id, c] of r.chunks()) {
    if (id === M.points) for (let n = c.u16(); n > 0; n--) m.points.push(c.vector());
    else if (id === M.uvs) {
      m.uvs = [];
      for (let n = c.u16(); n > 0; n--) m.uvs.push([c.f32(), c.f32()]);
    } else if (id === M.matrix) {
      const [x, y, z, o] = [c.vector(), c.vector(), c.vector(), c.vector()];
      m.matrix = [x[0], y[0], z[0], o[0], x[1], y[1], z[1], o[1], x[2], y[2], z[2], o[2], 0, 0, 0, 1];
    } else if (id === M.faces) {
      for (let n = c.u16(); n > 0; n--) {
        m.faces.push([c.u16(), c.u16(), c.u16()]);
        c.u16();
      }
      for (const [k, x] of c.chunks()) {
        if (k === M.faceMaterial) {
          const mat = x.text();
          for (let n = x.u16(); n > 0; n--) m.materials[x.u16()] = mat;
        } else if (k === M.smoothing) m.groups = m.faces.map(() => (x.at + 4 <= x.end ? x.u32() : 0));
      }
    }
  }
  return m;
}
function nodeOf(r, index) {
  const n = { id: index, name: '', parent: -1, pivot: [0, 0, 0], position: null, rotation: null, scale: null };
  for (const [id, c] of r.chunks()) {
    if (id === M.nodeId) n.id = c.u16();
    else if (id === M.nodeHead) {
      n.name = c.text();
      c.u32();
      n.parent = c.i16();
    } else if (id === M.instanceName) n.instance = c.text();
    else if (id === M.pivot) n.pivot = c.vector();
    else if (id === M.position) n.position = c.firstKey(3);
    else if (id === M.rotation) n.rotation = c.firstKey(4);
    else if (id === M.scale) n.scale = c.firstKey(3);
  }
  return n;
}

/** The model of a .3ds, turned y up. `load(name)` gives the bytes of a file next to it, or null. */
export async function read3ds(bytes, load = () => null) {
  if (bytes.length < 16 || bytes.readUInt16LE(0) !== M.main) throw fail('not a .3ds file');
  const meshes = new Map(),
    materials = {},
    nodes = [];
  let size = 1;
  const [first] = new Reader(bytes, 0, bytes.length).chunks();
  if (!first) throw fail('the .3ds file is cut short');
  for (const [id, r] of first[1].chunks()) {
    if (id === M.editor)
      for (const [k, c] of r.chunks()) {
        if (k === M.masterScale) size = c.f32() || 1;
        else if (k === M.material) {
          const m = material(c);
          materials[m.name] = m;
        } else if (k === M.object) {
          const name = c.text();
          for (const [t, x] of c.chunks()) if (t === M.mesh) meshes.set(name, meshOf(name, x));
        }
      }
    else if (id === M.keyframer) for (const [k, c] of r.chunks()) if (k === M.node) nodes.push(nodeOf(c, nodes.length));
  }

  // where each mesh goes: in every node that shows it, or where its points say when no node does
  const byId = new Map(nodes.map(n => [n.id, n])),
    placed = [];
  const own = n => {
    let t = n.position ? move(...n.position) : identity();
    if (n.rotation) t = times(t, turn(n.rotation.slice(1), -n.rotation[0]));
    return n.scale ? times(t, scale(...n.scale)) : t;
  };
  const whole = (n, seen = new Set()) => {
    if (n.whole) return n.whole;
    seen.add(n);
    const up = byId.get(n.parent);
    return (n.whole = up && !seen.has(up) ? times(whole(up, seen), own(n)) : own(n));
  };
  const shown = new Set();
  for (const n of nodes) {
    const m = meshes.get(n.name);
    if (!m) continue;
    shown.add(m);
    const back = (m.matrix && inverse(m.matrix)) || identity();
    placed.push([m, times(times(whole(n), move(...n.pivot.map(v => -v))), back), n.instance]);
  }
  for (const m of meshes.values()) if (!shown.has(m)) placed.push([m, identity()]);

  const parts = [],
    root = times(Z_UP, scale(size, size, size));
  for (const [m, at, instance] of placed) {
    const makers = new Map();
    m.faces.forEach((f, i) => {
      if (!f.every(k => k < m.points.length)) return;
      const mat = m.materials[i] || 'default';
      if (!makers.has(mat)) makers.set(mat, new PartMaker(instance || m.name, mat));
      const mk = makers.get(mat);
      for (const k of f) mk.corner(m.points[k], null, m.uvs && (m.uvs[k] || [0, 0]));
      if (m.groups) mk.group.push(m.groups[i]);
    });
    for (const mk of makers.values()) parts.push({ ...moved(mk.done(), times(root, at)), bits: true });
  }
  if (!parts.length) throw fail('the .3ds has no faces');

  const missing = [];
  for (const p of parts) if (!materials[p.material]) materials[p.material] = { name: p.material };
  for (const m of Object.values(materials)) {
    if (!m.map || !parts.some(p => p.material === m.name && p.uv)) continue;
    m.image = await findFile(load, m.map.file);
    if (!m.image) missing.push(m.map.file);
  }
  for (const p of parts) {
    const { map } = materials[p.material];
    if (!p.uv || !map) continue;
    for (let i = 0; i < p.uv.length; i += 2) {
      p.uv[i] = p.uv[i] * map.s[0] + map.o[0];
      p.uv[i + 1] = p.uv[i + 1] * map.s[1] + map.o[1];
    }
  }
  return { parts, materials, missing: [...new Set(missing)] };
}
