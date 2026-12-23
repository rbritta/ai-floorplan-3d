// Wavefront OBJ (with its MTL materials) into the parts of mesh.js. The parts of a shape keep the name of their
// group (`g`) or object (`o`), and a material the file names without describing it falls to the set of names old
// 3D programs shared (`glass`, `darkwood`, `flwhite`...).
import { fail } from './house.js';
import { PartMaker, findFile, earCut } from './mesh.js';

// name, colour, how shiny (0 to 1, when it is), how solid (0 to 1, when it lets light through). These are the
// default materials of the Java 3D OBJ loader (Copyright Sun Microsystems, BSD licence), as numbers.
const KNOWN = `
  amber_trans 934400 0.14 0.16; charcoal 010101 0.14; lavendar 381758 0.14; navy_blue 00000e 0.13; pale_green
  12610c 0.13; pale_pink a7346a 0.13; pale_yellow b09e33 0.13; peach a22f04 0.13; periwinkle 000ad3 0.13; redwood
  420800 0.13; smoked_glass 010101 0.13 0.02; aqua_filter 5fab94 0.13 0.02; yellow_green 306800 0.13; bluetint
  0cb5f4 0.15 0.43; plasma ff1472 0.14 0.25; emerald 0cff00 0.09 0.25; ruby ff0000 0.09 0.25; sapphire 0600ff 0.09
  0.25; white ffffff 0.14; red c50000 0.89; blue_pure 0000ff 0.26; lime 00ff00 0.26; green 004000 0.13; yellow
  ffaa00 0.51; purple 8000ff 0.51; orange ff2b00 0.51; grey 2f2f2f 0.26; rubber 030303 0.05; flaqua 008080;
  flblack 010101; flblue_pure 0000b5; flgrey 808080; fllime 00ff00; florange ff2b00; flpurple 6000c0; flred
  ff0000; flyellow ffaa00; pink fc2bab 0.62; flbrown 1c0300; brown 160400 0.08; glass 7c7d87 0.9; flesh 866956
  0.14; aqua 008080 0.27; black 010101 0.52; silver 9d9d9d 0.14; dkblue_pure 000022 0.29; fldkblue_pure 000022;
  dkgreen 010600 0.02; dkgrey 0c0c0c 0.14; ltbrown 471d0e 0.14; fldkgreen 010600; flltbrown 471d0e; tan a98538
  0.24; fltan a97421; brzskin 614a36 0.06; lips ec434a 0.06; redorange c10500 0.47; blutan 144234 0.03; bluteal
  144234 0.03; pinktan af4237 0.03; brnhair 170803 0.06; blondhair 92540b 0.03; flblonde 92540b; yelloworng e23f00
  0.14; bone e6c26d 0.89; teeth fbcb78; brass 7a3200 0.58; dkred 3a0000 0.12; taupe 341f1b 0.2; dkteal 00110b
  0.13; dkdkgrey 030303 0.14; dkblue 00010f 0.14; gold ff7d00 0.69; redbrick 540a02; flmustard e35a02; flpinegreen
  1b3716; fldkred 3a0202; fldkgreen2 061201; flmintgreen 214a2b; olivegreen 060900 0.21; skin 1c0804 0.04;
  redbrown 480200 0.37; deepgreen 000501 0.27; flltolivegreen 0a0e03; jetflame f37e19 0.85; brownskn 050200 0.01;
  greenskn 001300 0.04; ltgrey 626262 0.26; bronze 110903 0.08; bone1 fbcb78; flwhite1 ffffff; flwhite fbedd6
  0.81; shadow 090605 0 0.25; fldkolivegreen 040501; fldkdkgrey 030303; lcdgreen 96ff81 0.14; brownlips 24110a
  0.06; muscle 6b1216 0.02; flltgrey d2d2d2; offwhite.warm d5b072 0.14; offwhite.cool d5ae91 0.14; yellowbrt
  ffc800 0.14; chappie 952e09 0.14; archwhite fefefe; archwhite2 d6d6d6; lighttan b36b38 0.83; lighttan2 503019
  0.83; lighttan3 2e1504 0.83; lightyellow fff356 1; lighttannew c99b52 0.83; default b5b3a7 0.3; ship2 ffffff
  0.05; dkpurple 06000c 0.13; dkorange b60900 0.37; mintgrn 067a15 0.25; fgreen 000b00 0.06; glassblutint 8eccc5
  0.46 0.67; bflesh 060201 0.01; meh 8eccc5 0.97 0.25; violet 070722 0.5; iris 000f51 0.8; blugrn 15a347 0.03;
  glasstransparent 787878 0.61 0.25; fleshtransparent b04b21 0.04 0.25; fldkgrey 181818; sky_blue 2097cc 0.01;
  fldkpurple 290055; dkbrown 020100 0.11; bone2 fbdca6; bluegrey 30474a 0.03; metal e6c26d 0.89; sand_stone 201d19
  0.11; hair 000000
`;
const known = new Map(
  KNOWN.split(';').map(l => {
    const [name, hex, shine = 0, opacity = 1] = l.trim().split(/\s+/);
    return [
      name,
      { color: [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), shine: +shine, opacity: +opacity },
    ];
  }),
);

const text = b => {
  const s = b.toString('utf8');
  return s.includes('�') ? b.toString('latin1') : s;
};
/** Lines without comments, with those that end in "\" joined to the next. */
const lines = s =>
  s
    .replace(/^\uFEFF/, '')
    .replace(/\\\r?\n/g, ' ')
    .split(/\r?\n|\r/);

/** The options of a map_Kd line: how the picture is scaled and moved, and the rest (its file). */
function mapLine(rest) {
  const takes = {
      o: 3,
      s: 3,
      t: 3,
      mm: 2,
      blendu: 1,
      blendv: 1,
      clamp: 1,
      cc: 1,
      bm: 1,
      imfchan: 1,
      texres: 1,
      boost: 1,
    },
    out = { o: [0, 0], s: [1, 1], file: '' };
  let words = rest.trim();
  for (let m; (m = /^-(\w+)\s+/.exec(words)) && takes[m[1].toLowerCase()];) {
    const k = m[1].toLowerCase();
    words = words.slice(m[0].length);
    const got = [];
    for (let v; got.length < takes[k] && (v = /^(\S+)\s+/.exec(words));) {
      if (['o', 's', 't', 'mm'].includes(k) && !Number.isFinite(Number(v[1]))) break;
      got.push(Number(v[1]));
      words = words.slice(v[0].length);
    }
    if (k === 'o' || k === 's') out[k] = [got[0] ?? out[k][0], got[1] ?? out[k][1]];
  }
  out.file = words;
  return out;
}

/** The materials of an .mtl. */
export function readMtl(bytes) {
  const out = {};
  let m = null;
  for (const line of lines(text(bytes))) {
    const [, word, rest] = /^\s*(\S+)\s*(.*?)\s*$/.exec(line) || [];
    if (!word || word[0] === '#') continue;
    const k = word.toLowerCase(),
      n = rest.split(/\s+/).map(Number);
    if (k === 'newmtl') out[rest] = m = { name: rest };
    else if (!m) continue;
    else if (k === 'kd' && n.length >= 3 && n.every(Number.isFinite)) m.color = n.slice(0, 3);
    else if (k === 'ks' && n.length >= 3 && n.every(Number.isFinite)) m.ks = Math.max(...n.slice(0, 3));
    else if (k === 'ns' && Number.isFinite(n[0])) m.ns = n[0];
    else if (k === 'illum' && Number.isFinite(n[0])) m.illum = n[0];
    else if (k === 'd') {
      const d = Number(rest.split(/\s+/).pop());
      if (Number.isFinite(d)) m.opacity = Math.min(1, Math.max(0, d));
    } else if (k === 'tr' && m.opacity == null && Number.isFinite(n[0])) m.opacity = 1 - Math.min(1, Math.max(0, n[0]));
    else if (k === 'map_kd' && rest) m.map = mapLine(rest);
  }
  for (const x of Object.values(out)) x.shine = (x.illum ?? 2) > 1 ? (x.ks ?? 0) * Math.min(1, (x.ns ?? 0) / 128) : 0;
  return out;
}

/** The model of an .obj. `load(name)` gives the bytes of a file next to it, or null. */
export async function readObj(bytes, load = () => null) {
  const v = [],
    vt = [],
    vn = [],
    parts = new Map(),
    libs = [];
  let group = 'model',
    material = 'default',
    smooth = null,
    said = false,
    part = null;
  const at = (list, size, word) => {
    const i = parseInt(word, 10);
    if (!i) return null;
    const n = i > 0 ? i - 1 : list.length / size + i;
    if (!(n >= 0 && n < list.length / size)) return null;
    return list.slice(n * size, n * size + size);
  };
  for (const line of lines(text(bytes))) {
    const [, word, rest] = /^\s*(\S+)\s*(.*?)\s*$/.exec(line) || [];
    if (!word || word[0] === '#') continue;
    if (word === 'v' || word === 'vn') {
      const n = rest.split(/\s+/).map(Number);
      (word === 'v' ? v : vn).push(n[0] || 0, n[1] || 0, n[2] || 0);
    } else if (word === 'vt') {
      const n = rest.split(/\s+/).map(Number);
      vt.push(n[0] || 0, n[1] || 0);
    } else if (word === 'g' || word === 'o') {
      group = rest || 'model';
      part = null;
    } else if (word === 'usemtl') {
      material = rest || 'default';
      part = null;
    } else if (word === 's') {
      said = true;
      smooth = /^(off|0)?$/i.test(rest) ? 0 : parseInt(rest, 10) || 1;
    } else if (word === 'mtllib') libs.push(rest);
    else if (word === 'f' || word === 'fo') {
      const corners = rest
        .split(/\s+/)
        .map(w => w.split('/'))
        .map(([p, t, n]) => ({ p: at(v, 3, p), t: at(vt, 2, t), n: at(vn, 3, n) }))
        .filter(c => c.p);
      if (corners.length < 3) continue;
      if (!part) {
        const k = `${group}\n${material}`;
        if (!parts.has(k)) parts.set(k, { withN: null, plain: null });
        part = parts.get(k);
      }
      const hasN = corners.every(c => c.n && (c.n[0] || c.n[1] || c.n[2])),
        // faces with normals of their own and faces without go apart: only the second get theirs worked out
        side = `${hasN ? 'n' : 'p'}${corners.every(c => c.t) ? 't' : ''}`,
        mk = (part[side] = part[side] || new PartMaker(group, material));
      for (const tri of earCut(corners.map(c => c.p))) {
        for (const i of tri) mk.corner(corners[i].p, hasN ? corners[i].n : null, corners[i].t);
        mk.group.push(smooth || 0);
      }
    }
  }
  const out = [];
  for (const sides of parts.values())
    for (const mk of Object.values(sides))
      if (mk) {
        const p = mk.done();
        // a file that never speaks of smoothing leaves it to the angle between faces
        out.push({ ...p, group: said ? p.group : null });
      }
  if (!out.length) throw fail('the .obj has no faces');

  const missing = [],
    found = {};
  for (const lib of libs) {
    // one name with spaces, or several names
    let b = await findFile(load, lib);
    if (b) Object.assign(found, readMtl(b));
    else
      for (const one of lib.split(/\s+/)) {
        b = await findFile(load, one);
        if (b) Object.assign(found, readMtl(b));
        else if (one) missing.push(one);
      }
  }
  const materials = {};
  for (const p of out) {
    if (materials[p.material]) continue;
    const own = found[p.material],
      m = (materials[p.material] = {
        name: p.material,
        ...(own || known.get(p.material.toLowerCase()) || known.get('default')),
      });
    if (own && own.map && own.map.file) {
      const words = own.map.file.split(/\s+/);
      m.image =
        (await findFile(load, own.map.file)) || (words.length > 1 && (await findFile(load, words.pop()))) || null;
      if (!m.image) missing.push(own.map.file);
      else if (own.map.o.some(Boolean) || own.map.s.some(x => x !== 1)) m.move = own.map;
    }
  }
  for (const p of out) {
    const { move } = materials[p.material];
    if (!move || !p.uv) continue;
    for (let i = 0; i < p.uv.length; i += 2) {
      p.uv[i] = p.uv[i] * move.s[0] + move.o[0];
      p.uv[i + 1] = p.uv[i + 1] * move.s[1] + move.o[1];
    }
  }
  return { parts: out, materials, missing: [...new Set(missing)] };
}
