// House settings (house.json and a scenario's own): defaults, the lot, and their checks (`checkHouse`).
// Part of the core: no DOM and no disk access. It runs in the browser (plan editor and 3D) and in Node
// (CLI, server, tests); import it through core.js.

import { COLOR, HOUSE_ID, LAYER_KEY, isNum, isPlain, table } from './items.js';
import { hint } from './fields.js';

/** The house with a scenario's own settings on top (scenario.house: materials, defaults, fences...). */
export function houseFor(house, scenario) {
  const over = scenario && scenario.house;
  return over && typeof over === 'object' ? merge(house || {}, over) : house;
}
function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    if (v === null) delete out[k];
    // merged over nothing too: a null inside hides nothing there, and is not left in the result
    else out[k] = isPlain(v) ? merge(isPlain(base[k]) ? base[k] : {}, v) : v;
  }
  return out;
}
/** Wall thickness in metres (defaults.wallThickness, 0.15 if absent). */
export const wallThickness = house => {
  const t = Number(house && house.defaults && house.defaults.wallThickness);
  return t > 0 ? t : 0.15;
};
/** How far an outer wall rises above the ceiling (defaults.parapet, 0.5 if absent). */
export const parapetOf = house => {
  const p = Number(house && house.defaults && house.defaults.parapet);
  return p >= 0 && house.defaults.parapet != null ? p : 0.5;
};
/** How far the outer walls of one room rise above its ceiling: its own `parapet`, else the house's. */
export const parapetOfRoom = (room, house) => {
  const p = room && room.parapet;
  return typeof p === 'number' && p >= 0 ? p : parapetOf(house);
};

/**
 * The lot on the plan, as [x0, y0, x1, y1]. Its corner is the plan's 0, 0, unless lot.x and lot.y say where it is
 * (a plan drawn from the corner of the house, with the lot line a little before it).
 */
export const lotBox = house => {
  const l = (house && house.lot) || {},
    x = Number(l.x) || 0,
    y = Number(l.y) || 0;
  return [x, y, x + (Number(l.width) || 0), y + (Number(l.depth) || 0)];
};

/** A piece of ground of house.json (`surroundings`) as [x0, y0, x1, y1]: its rectangle, or the one around its points. */
export const groundBox = s => {
  if (!Array.isArray(s.points)) return [s.x0, s.y0, s.x1, s.y1];
  const xs = s.points.map(p => p[0]),
    ys = s.points.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

export const LOCALES = ['en', 'pt-BR'];
/** Keys of house.json, and the keys inside the ones this version checks one by one. */
export const HOUSE_KEYS = [
  'format',
  'version',
  'updated',
  'origin',
  'note',
  'id',
  'name',
  'locale',
  'defaultScenario',
  'lot',
  'defaults',
  'materials',
  'surroundings',
  'fences',
  'roofs',
  'baseImage',
  'references',
  'labels',
  'north',
  'layers',
  'view3d',
  'geo',
];
/** Keys the tool writes on every change of house.json: not set by hand. */
export const HOUSE_STAMP = ['format', 'version', 'updated', 'origin', 'note'];
export const HOUSE_FIELDS = table({
  lot: ['width', 'depth', 'x', 'y', 'notes'],
  defaults: ['ceilingHeight', 'wetCeilingHeight', 'wallThickness', 'parapet', 'wall', 'ceiling', 'beam', 'floors'],
  baseImage: ['file', 'x', 'y', 'width', 'height', 'opacity', 'angle', 'notes'],
  north: ['x', 'y', 'angle'],
  geo: ['lat', 'lon', 'x', 'y'],
});
// the entries of the lists in house.json: { key: kind }, with required keys marked by "!"
export const FENCE_TYPES = ['wall', 'railing', 'gate', 'feature'];
/** The side a roof falls to; "x" and "y" fall to both sides along that axis, from a ridge in the middle. */
export const ROOF_FALLS = ['x-', 'x+', 'y-', 'y+', 'x', 'y'];
const ENTRIES = table({
  fences: {
    name: 'text',
    'from!': 'point',
    'to!': 'point',
    type: FENCE_TYPES,
    height: 'size',
    wallHeight: 'size',
    thickness: 'size',
    curb: 'number',
    material: 'text',
    color: 'color',
    gateColor: 'color',
    notes: 'text',
  },
  roofs: {
    name: 'text',
    'x0!': 'number',
    'x1!': 'number',
    'y0!': 'number',
    'y1!': 'number',
    'height!': 'size',
    slope: 'number',
    falls: ROOF_FALLS,
    thickness: 'size',
    open: 'bool',
    material: 'text',
    color: 'color',
    lining: 'text',
    notes: 'text',
  },
  surroundings: {
    id: 'text',
    name: 'text',
    x0: 'number',
    x1: 'number',
    y0: 'number',
    y1: 'number',
    points: 'points',
    level: 'number',
    color: 'color',
    material: 'text',
    photos: 'list',
    notes: 'text',
  },
  labels: { 'text!': 'text', 'x!': 'number', 'y!': 'number', angle: 'number', style: ['street'] },
  outlines: { name: 'text', points: 'points', rect: 'rect', thin: 'bool' },
});
const MATERIAL = {
  color: 'color',
  name: 'text',
  source: 'text',
  glossy: 'bool',
  pattern: ['relief'],
  // a picture repeated over the surface: the file in the house folder, how big one is, its turn and where it starts
  image: 'image',
  size: 'size2',
  angle: 'number',
  offset: 'point',
};
const LAYER = { name: 'text', color: 'color', hidden: 'bool' };
// how the 3D page opens: a view of the house from outside (with the roof, without it, with low walls, from above)
// and the rest; the camera is checked on its own, below
const VIEW3D = {
  scenario: 'text',
  view: ['front', 'open', 'low', 'top'],
  night: 'bool',
  labels: 'bool',
  camera: 'camera',
};
const CAMERA = { 'from!': 'point3', 'to!': 'point3' };
// [lowest, highest]; a lowest of 0 here means "above 0", except where 0 itself makes sense
const RANGES = table({
  'lot.width': [0, 1000],
  'lot.depth': [0, 1000],
  'lot.x': [-1000, 1000, true],
  'lot.y': [-1000, 1000, true],
  'defaults.wallThickness': [0.05, 0.6],
  'defaults.ceilingHeight': [1.5, 20],
  'defaults.wetCeilingHeight': [1.5, 20],
  'defaults.parapet': [0, 5, true],
  'baseImage.width': [0, 5000],
  'baseImage.height': [0, 5000],
  'baseImage.opacity': [0, 1, true],
  'geo.lat': [-90, 90, true],
  'geo.lon': [-180, 180, true],
});
/** A path inside a folder: relative, with no ".." and no drive. */
export const isInnerPath = f =>
  typeof f === 'string' &&
  f !== '' &&
  !/^([A-Za-z]:|[\\/])/.test(f) &&
  !f.split(/[\\/]/).some(s => s === '..' || s === '.' || s === '');

/** Problems of one entry of a list in house.json (a fence, a surrounding, a label, an outline): [[path, msg]]. */
function checkEntry(at, o, spec) {
  if (!isPlain(o)) return [[at, `${at} is an object`]];
  const out = [],
    keys = Object.keys(spec).map(k => k.replace('!', ''));
  for (const k of Object.keys(o))
    if (!keys.includes(k)) out.push([`${at}.${k}`, `${at} has no "${k}"${hint(k, keys)}; it has ${keys.join(', ')}`]);
  for (const [k0, kind] of Object.entries(spec)) {
    const k = k0.replace('!', ''),
      v = o[k],
      p = `${at}.${k}`;
    if (v === undefined) {
      if (k0.endsWith('!')) out.push([p, `${at} needs ${k}`]);
      continue;
    }
    const bad = Array.isArray(kind)
      ? !kind.includes(v) && `one of ${kind.join(', ')}`
      : kind === 'text'
        ? typeof v !== 'string' && 'text'
        : kind === 'bool'
          ? typeof v !== 'boolean' && 'true or false'
          : kind === 'number'
            ? !isNum(v) && 'a number'
            : kind === 'size'
              ? !(isNum(v) && v > 0 && v <= 50) && 'metres, above 0 and at most 50'
              : kind === 'color'
                ? !(typeof v === 'string' && COLOR.test(v)) && 'a colour like #8a5a35'
                : kind === 'point'
                  ? !(Array.isArray(v) && v.length === 2 && v.every(isNum)) && '[x, y] in metres'
                  : kind === 'point3'
                    ? !(Array.isArray(v) && v.length === 3 && v.every(isNum)) && '[x, y, height] in metres'
                    : kind === 'rect'
                      ? !(Array.isArray(v) && v.length === 4 && v.every(isNum)) && '[x0, y0, x1, y1] in metres'
                      : kind === 'points'
                        ? !(
                            Array.isArray(v) &&
                            v.length >= 3 &&
                            v.every(q => Array.isArray(q) && q.length === 2 && q.every(isNum))
                          ) && 'a list of at least 3 [x, y]'
                        : kind === 'list'
                          ? !(Array.isArray(v) && v.every(q => typeof q === 'string')) && 'a list of texts'
                          : kind === 'image'
                            ? !(isInnerPath(v) && /^textures\/.+\.(jpe?g|png|webp)$/i.test(v)) &&
                              'a JPEG, PNG or WebP image in the textures folder of the house, such as textures/oak.jpg'
                            : kind === 'size2'
                              ? !(Array.isArray(v) && v.length === 2 && v.every(q => isNum(q) && q > 0 && q <= 100)) &&
                                '[width, height] of one image in metres'
                              : false;
    if (bad) out.push([p, `${p} must be ${bad} (got ${JSON.stringify(v)})`]);
  }
  return out;
}

/**
 * Problems of the house settings (house.json, or it with a scenario's own settings on top), as [{ level, path, msg }]:
 * the lot, the defaults and their ranges, the aerial photo, the materials, fences, surroundings, labels, reference
 * outlines and how the 3D opens, and keys this version does not know.
 */
export function checkHouse(h) {
  const out = [];
  const add = (level, at, msg) => out.push({ level, path: at, msg });
  if (!isPlain(h)) return [{ level: 'error', path: null, msg: 'the house settings are an object' }];
  for (const k of Object.keys(h))
    if (!HOUSE_KEYS.includes(k)) add('warning', k, `house.json has no "${k}"${hint(k, HOUSE_KEYS)}`);
  const lot = h.lot;
  if (!isPlain(lot) || lot.width === undefined || lot.depth === undefined)
    add('error', 'lot', 'lot needs a width and a depth in metres');
  for (const [k, fields] of Object.entries(HOUSE_FIELDS)) {
    const v = h[k];
    if (v == null) continue;
    if (!isPlain(v)) {
      add('error', k, `${k} is an object ({ ${fields.join(', ')} })`);
      continue;
    }
    for (const f of Object.keys(v))
      if (!fields.includes(f))
        add('error', `${k}.${f}`, `${k} has no "${f}"${hint(f, fields)}; it has ${fields.join(', ')}`);
    for (const f of fields) {
      const at = `${k}.${f}`,
        x = v[f];
      if (x === undefined || f === 'notes' || f === 'file' || f === 'floors' || ['wall', 'ceiling', 'beam'].includes(f))
        continue;
      if (!isNum(x)) {
        add('error', at, `${at} must be a number (got ${JSON.stringify(x)})`);
        continue;
      }
      const r = RANGES[at];
      if (!r) continue;
      const [lo, hi, zero] = r;
      if (lo === 0 && !zero ? !(x > 0 && x <= hi) : !(x >= lo && x <= hi))
        add(
          'error',
          at,
          lo === 0 && !zero
            ? `${at} is above 0, at most ${hi} (got ${x})`
            : `${at} goes from ${lo} to ${hi} (got ${x})`,
        );
    }
  }
  const d = isPlain(h.defaults) ? h.defaults : {};
  for (const k of ['wall', 'ceiling', 'beam'])
    if (d[k] != null && typeof d[k] !== 'string') add('error', `defaults.${k}`, `defaults.${k} is a material key`);
  if (d.floors != null && !(isPlain(d.floors) && Object.values(d.floors).every(v => typeof v === 'string')))
    add('error', 'defaults.floors', 'defaults.floors is { <type>: <material key> }');
  const img = isPlain(h.baseImage) ? h.baseImage : null;
  if (img) {
    if (!isInnerPath(img.file))
      add('error', 'baseImage.file', 'baseImage.file is a path inside the house folder, such as base/aerial.jpg');
    // only an image: a static copy takes this file along, and it must not be a way to take any other file out
    else if (!/\.(jpe?g|png|webp)$/i.test(img.file))
      add('error', 'baseImage.file', 'baseImage.file is a JPEG, PNG or WebP image');
    for (const k of ['x', 'y', 'width', 'height'])
      if (img[k] === undefined) add('error', `baseImage.${k}`, `baseImage needs ${k}`);
  }
  if (h.locale != null && !LOCALES.includes(h.locale)) add('error', 'locale', `locale: ${LOCALES.join(' or ')}`);
  for (const k of ['name', 'id', 'defaultScenario'])
    if (h[k] != null && typeof h[k] !== 'string') add('error', k, `${k} is text (got ${JSON.stringify(h[k])})`);
  if (typeof h.id === 'string' && !HOUSE_ID.test(h.id))
    add('error', 'id', `id ${JSON.stringify(h.id)}: lowercase letters, digits and hyphens (it names files)`);
  for (const k of ['fences', 'roofs', 'surroundings', 'labels']) {
    if (h[k] == null) continue;
    if (!Array.isArray(h[k])) {
      add('error', k, `${k} is a list`);
      continue;
    }
    h[k].forEach((o, i) => checkEntry(`${k}.${i}`, o, ENTRIES[k]).forEach(([at, msg]) => add('error', at, msg)));
  }
  (Array.isArray(h.roofs) ? h.roofs : []).forEach((o, i) => {
    if (!isPlain(o)) return;
    const at = `roofs.${i}`;
    if ([o.x0, o.x1, o.y0, o.y1].every(isNum) && !(o.x1 - o.x0 >= 0.1 && o.y1 - o.y0 >= 0.1))
      add('error', at, `${at} is a rectangle from x0, y0 to x1, y1, at least 10 cm each way`);
    if (isNum(o.slope) && !(o.slope >= 0 && o.slope <= 300))
      add('error', `${at}.slope`, `${at}.slope is in percent, from 0 to 300 (got ${o.slope})`);
    if (isNum(o.slope) && o.slope > 0 && o.falls === undefined)
      add('error', `${at}.falls`, `${at} has a slope: falls says to which side (${ROOF_FALLS.join(', ')})`);
  });
  (Array.isArray(h.surroundings) ? h.surroundings : []).forEach((o, i) => {
    if (!isPlain(o)) return;
    const at = `surroundings.${i}`,
      sides = ['x0', 'x1', 'y0', 'y1'],
      given = sides.filter(k => o[k] !== undefined);
    if (o.points === undefined)
      for (const k of sides.filter(k => !given.includes(k)))
        add('error', `${at}.${k}`, `${at} needs ${k} (a rectangle from x0, y0 to x1, y1), or points for another shape`);
    else if (given.length)
      add('error', `${at}.points`, `${at} has ${given.join(', ')} and points: a rectangle or a shape, not both`);
  });
  if (h.materials != null) {
    if (!isPlain(h.materials)) add('error', 'materials', 'materials is { key: { color, name, ... } }');
    else
      for (const [key, m] of Object.entries(h.materials))
        checkEntry(`materials.${key}`, m, MATERIAL).forEach(([at, msg]) => add('error', at, msg));
  }
  if (h.layers != null) {
    if (!isPlain(h.layers)) add('error', 'layers', 'layers is { key: { name, color, hidden } }');
    else
      for (const [key, l] of Object.entries(h.layers)) {
        if (!LAYER_KEY.test(key)) add('error', `layers.${key}`, 'a layer key is lowercase letters, digits and hyphens');
        checkEntry(`layers.${key}`, l, LAYER).forEach(([at, msg]) => add('error', at, msg));
      }
  }
  if (h.view3d != null) {
    checkEntry('view3d', h.view3d, VIEW3D).forEach(([at, msg]) =>
      // the layers have their own place
      add('error', at, at === 'view3d.hide' ? `${msg}; a layer starts hidden with layers.<key>.hidden=true` : msg),
    );
    const c = isPlain(h.view3d) ? h.view3d.camera : undefined;
    if (c !== undefined) {
      const bad = checkEntry('view3d.camera', c, CAMERA);
      bad.forEach(([at, msg]) => add('error', at, msg));
      if (!bad.length && c.from.every((v, i) => v === c.to[i]))
        add('error', 'view3d.camera', 'view3d.camera looks from one point at another: from and to are the same');
    }
  }
  const ref = h.references;
  if (ref != null) {
    if (!isPlain(ref)) add('error', 'references', 'references is { areas, outlines }');
    else {
      for (const k of Object.keys(ref))
        if (!['areas', 'outlines'].includes(k))
          add('error', `references.${k}`, `references has no "${k}"; it has areas, outlines`);
      if (ref.areas != null)
        checkEntry('references.areas', ref.areas, { source: 'text', usable: 'number', built: 'number' }).forEach(
          ([at, msg]) => add('error', at, msg),
        );
      if (ref.outlines != null) {
        if (!Array.isArray(ref.outlines)) add('error', 'references.outlines', 'references.outlines is a list');
        else
          ref.outlines.forEach((o, i) => {
            const at = `references.outlines.${i}`;
            checkEntry(at, o, ENTRIES.outlines).forEach(([p, msg]) => add('error', p, msg));
            if (isPlain(o) && !o.points && !o.rect) add('error', at, `${at} needs points or rect`);
          });
      }
    }
  }
  return out;
}
