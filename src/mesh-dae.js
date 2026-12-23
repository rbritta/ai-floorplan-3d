// COLLADA (.dae) into the parts of mesh.js: the shapes of its scene, where its nodes put them, with their materials.
import { fail } from './house.js';
import { PartMaker, Z_UP, earCut, findFile, identity, move, moved, scale, times, turn } from './mesh.js';
import { parseXml } from './xml.js';

const numbers = e => (e ? e.text.trim().split(/\s+/).filter(Boolean).map(Number) : []);
const ref = s => String(s || '').replace(/^#/, '');
const clamp = v => Math.min(1, Math.max(0, v));

/** The model of a .dae, in metres and y up. `load(name)` gives the bytes of a file next to it, or null. */
export async function readDae(bytes, load = () => null) {
  const doc = parseXml(bytes.toString('utf8'), 'the .dae');
  if (doc.name !== 'COLLADA') throw fail('not a COLLADA (.dae) file');
  const ids = new Map();
  for (const e of [doc, ...doc.deep()]) if (e.attrs.id != null && !ids.has(e.attrs.id)) ids.set(e.attrs.id, e);
  const find = url => ids.get(ref(url)) || null;

  // ---- materials
  const pictures = [];
  const effectOf = (name, effect) => {
    const m = { name, color: [0.8, 0.8, 0.8], opacity: 1, shine: 0 },
      profile = effect && effect.get('profile_COMMON'),
      technique = profile && profile.get('technique'),
      model = technique && ['phong', 'blinn', 'lambert', 'constant'].map(k => technique.get(k)).find(Boolean);
    if (!model) return m;
    const params = new Map([...profile.all('newparam'), ...technique.all('newparam')].map(p => [p.attrs.sid, p]));
    const pictureOf = t => {
      // texture -> sampler -> surface -> image, or straight to the image as old exporters write it
      let id = t.attrs.texture;
      const sampler = params.get(id) && params.get(id).get('sampler2D');
      if (sampler) {
        const image = sampler.get('instance_image');
        if (image) id = ref(image.attrs.url);
        else {
          const surface = params.get((sampler.get('source') || { text: '' }).text.trim());
          id = ((surface && surface.get('surface', 'init_from')) || { text: '' }).text.trim();
        }
      }
      const image = ids.get(id) || doc.deep('image').find(i => i.attrs.name === id),
        from = image && image.get('init_from');
      return from ? ((from.get('ref') || from).text || '').trim() : null;
    };
    const colourOf = (e, tag) => {
      const c = e.get(tag, 'color');
      return c ? numbers(c) : null;
    };
    const diffuse = model.get('diffuse') || (model.name === 'constant' ? model.get('emission') : null);
    if (diffuse) {
      const t = diffuse.get('texture'),
        c = numbers(diffuse.get('color'));
      if (t) {
        const file = pictureOf(t);
        if (file) pictures.push([m, (m.file = file)]);
      } else if (c.length >= 3) {
        m.color = c.slice(0, 3);
      }
    }
    const clear = model.get('transparent'),
      amount = numbers(model.get('transparency', 'float'))[0];
    if (clear || amount != null) {
      const c = clear ? colourOf(model, 'transparent') : null,
        a = amount ?? 1;
      if (clear && clear.attrs.opaque === 'RGB_ZERO')
        m.opacity = c ? clamp(1 - (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) * a) : 1;
      else m.opacity = clamp((c && c.length > 3 ? c[3] : 1) * a);
      // nobody makes a shape that cannot be seen: an exporter that wrote the opposite of what it meant
      if (m.opacity < 0.001) m.opacity = 1;
    }
    const shine = numbers(model.get('shininess', 'float'))[0],
      spec = colourOf(model, 'specular');
    if (shine > 0 && spec)
      m.shine = Math.min(1, shine <= 1 ? shine : shine / 128) * clamp(Math.max(...spec.slice(0, 3)));
    if (
      profile.deep('double_sided').some(e => e.text.trim() === '1') ||
      effect.deep('double_sided').some(e => e.text.trim() === '1')
    )
      m.twoSided = true;
    return m;
  };
  const materials = {};
  const materialOf = id => {
    const e = id && find(id),
      key = e ? ref(id) : 'default';
    if (!materials[key]) {
      const at = e && e.get('instance_effect');
      materials[key] = effectOf((e && (e.attrs.name || e.attrs.id)) || 'default', at && find(at.attrs.url));
    }
    return key;
  };

  // ---- shapes
  const read = source => {
    const accessor = source.get('technique_common', 'accessor'),
      data = numbers((accessor && find(accessor.attrs.source)) || source.get('float_array')),
      stride = Number((accessor && accessor.attrs.stride) || 3),
      offset = Number((accessor && accessor.attrs.offset) || 0);
    return i => {
      const at = offset + i * stride;
      return i >= 0 && at + stride <= data.length ? data.slice(at, at + stride) : null;
    };
  };
  const shapes = new Map();
  /** The faces of a <geometry>: [{ symbol, tris: [[{ p, n, t }] × 3] }]. */
  const shapeOf = geometry => {
    if (shapes.has(geometry)) return shapes.get(geometry);
    const out = [],
      mesh = geometry.get('mesh') || geometry.get('convex_hull') || geometry;
    for (const e of mesh.kids) {
      if (!['triangles', 'polylist', 'polygons', 'trifans', 'tristrips'].includes(e.name)) continue;
      const inputs = [];
      let step = 1;
      for (const i of e.all('input')) {
        const at = Number(i.attrs.offset || 0);
        step = Math.max(step, at + 1);
        const src = find(i.attrs.source);
        if (!src) continue;
        if (i.attrs.semantic === 'VERTEX')
          // the points, and what is kept point by point next to them
          for (const v of src.all('input')) {
            const s = find(v.attrs.source);
            if (s) inputs.push({ what: v.attrs.semantic, at, get: read(s), set: 0 });
          }
        else inputs.push({ what: i.attrs.semantic, at, get: read(src), set: Number(i.attrs.set || 0) });
      }
      const pick = what => inputs.filter(i => i.what === what).sort((a, b) => a.set - b.set)[0],
        [P, N, T] = [pick('POSITION'), pick('NORMAL'), pick('TEXCOORD')];
      if (!P) continue;
      const tris = [];
      const face = idx => {
        const c = [];
        for (let i = 0; i + step <= idx.length; i += step) {
          const p = P.get(idx[i + P.at]);
          if (p) c.push({ p, n: N ? N.get(idx[i + N.at]) : null, t: T ? T.get(idx[i + T.at]) : null });
        }
        return c;
      };
      const add = c => {
        if (c.length >= 3) for (const t of earCut(c.map(x => x.p))) tris.push(t.map(i => c[i]));
      };
      if (e.name === 'polylist') {
        const p = numbers(e.get('p'));
        let at = 0;
        for (const n of numbers(e.get('vcount'))) add(face(p.slice(at, (at += n * step))));
      } else if (e.name === 'polygons') {
        for (const p of [...e.all('p'), ...e.all('ph').map(h => h.get('p'))]) if (p) add(face(numbers(p)));
      } else
        for (const p of e.all('p')) {
          const c = face(numbers(p));
          if (e.name === 'triangles') for (let i = 0; i + 2 < c.length; i += 3) tris.push([c[i], c[i + 1], c[i + 2]]);
          else if (e.name === 'trifans') for (let i = 1; i + 1 < c.length; i++) tris.push([c[0], c[i], c[i + 1]]);
          else
            for (let i = 0; i + 2 < c.length; i++)
              tris.push(i % 2 ? [c[i + 1], c[i], c[i + 2]] : [c[i], c[i + 1], c[i + 2]]);
        }
      if (tris.length) out.push({ symbol: e.attrs.material, tris });
    }
    shapes.set(geometry, out);
    return out;
  };

  // ---- the scene
  const parts = [];
  const show = (instance, geometry, at, name) => {
    const bind = new Map();
    for (const i of instance.deep('instance_material')) bind.set(i.attrs.symbol, i.attrs.target);
    for (const { symbol, tris } of shapeOf(geometry)) {
      const mk = new PartMaker(name, materialOf(bind.get(symbol) || symbol));
      const hasN = tris.every(t => t.every(c => c.n && c.n.length >= 3));
      const hasT = tris.every(t => t.every(c => c.t && c.t.length >= 2));
      for (const t of tris) for (const c of t) mk.corner(c.p, hasN ? c.n : null, hasT ? c.t : null);
      parts.push(moved(mk.done(), at));
    }
  };
  const TURNS = {
    matrix: n => (n.length >= 16 ? n.slice(0, 16) : identity()),
    translate: n => move(n[0] || 0, n[1] || 0, n[2] || 0),
    scale: n => scale(n[0] ?? 1, n[1] ?? 1, n[2] ?? 1),
    rotate: n => turn(n.slice(0, 3), ((n[3] || 0) * Math.PI) / 180),
  };
  const walk = (node, up, depth) => {
    if (depth > 64) return;
    let at = up;
    for (const e of node.kids) if (TURNS[e.name]) at = times(at, TURNS[e.name](numbers(e)));
    const name = node.attrs.name || node.attrs.id || 'model';
    for (const e of node.kids) {
      if (e.name === 'node') walk(e, at, depth + 1);
      else if (e.name === 'instance_node') {
        const n = find(e.attrs.url);
        if (n) walk(n, at, depth + 1);
      } else if (e.name === 'instance_geometry') {
        const g = find(e.attrs.url);
        if (g) show(e, g, at, name);
      } else if (e.name === 'instance_controller') {
        // a shape with bones, as it stands
        let c = find(e.attrs.url),
          m = at;
        for (let i = 0; c && c.name === 'controller' && i < 8; i++) {
          const skin = c.get('skin') || c.get('morph'),
            bind = skin && numbers(skin.get('bind_shape_matrix'));
          if (bind && bind.length >= 16) m = times(m, bind.slice(0, 16));
          c = skin && find(skin.attrs.source);
        }
        if (c && c.name === 'geometry') show(e, c, m, name);
      }
    }
  };
  const up = ((doc.get('asset', 'up_axis') || { text: 'Y_UP' }).text || '').trim(),
    unit = Number((doc.get('asset', 'unit') || { attrs: {} }).attrs.meter) || 1,
    root = times(
      up === 'Z_UP' ? Z_UP : up === 'X_UP' ? [0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] : identity(),
      scale(unit, unit, unit),
    ),
    wanted = doc.get('scene', 'instance_visual_scene'),
    scene = (wanted && find(wanted.attrs.url)) || doc.deep('visual_scene')[0];
  if (scene) walk(scene, root, 0);
  // a file with shapes and no scene
  else for (const g of doc.deep('geometry')) show(g, g, root, g.attrs.name || g.attrs.id || 'model');
  if (!parts.length) throw fail('the .dae has no faces');

  const missing = [];
  for (const [m, file] of pictures) {
    m.image = await findFile(load, file);
    if (!m.image) missing.push(file);
  }
  return { parts, materials, missing: [...new Set(missing)], unit };
}
