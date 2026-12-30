// Core of ai-floorplan-3d: plan geometry and rules, with no DOM and no disk access.
// The same file runs in the browser (plan editor and 3D) and in Node (CLI, server, tests).
// Units are metres. x grows from the left side of the lot to the right; y grows from the front street to the back.
// FORMAT.md explains every field; DESIGN.md explains the wall model.

import { KINDS, heightOf, layerOf } from './furniture.js';
import { buildWalls, crossesItself, gapCells, goodWall, inPolygon, signedArea, wallPath } from './walls.js';
export { cellFaces, gapCells, wallPath } from './walls.js';

export const LAYER_KEY = /^[a-z0-9][a-z0-9-]{0,31}$/;

export const FORMAT = 1;

/** A lookup table without Object.prototype, so a key such as "constructor" or "__proto__" finds nothing. */
const table = o => Object.assign(Object.create(null), o);

// Item types. A room is anything with walls; the rest is drawn in other ways.
export const TYPES = table({
  living: { color: '#58a6ff', room: true },
  private: { color: '#bc8cff', room: true },
  bathroom: { color: '#39c5cf', room: true },
  service: { color: '#d29922', room: true },
  circulation: { color: '#f0883e', room: true },
  garage: { color: '#a0a8b3', outdoor: true },
  outdoor: { color: '#3fb950', outdoor: true },
  object: { color: '#e3b341', object: true },
  door: { color: '#f2cc60', opening: true },
  window: { color: '#79c0ff', opening: true },
  wall: { color: '#8b949e', wall: true },
});
export const AREA_TYPES = Object.keys(TYPES).filter(t => !TYPES[t].opening && !TYPES[t].wall);
export const DOOR_KINDS = ['swing', 'slide', 'pivot', 'fold', 'none'];
export const WALLS = ['x-', 'x+', 'y-', 'y+'];
export const ITEM_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** A house id: it names a folder in URLs and files, so lowercase ASCII letters, digits and hyphens only. */
export const HOUSE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export const isDoor = item => !!item && item.type === 'door';
export const isWindow = item => !!item && item.type === 'window';
export const isObject = item => !!item && item.type === 'object';
export const isOpening = item => isDoor(item) || isWindow(item);
/** A wall drawn as an item of its own, from one point to another. */
export const isWall = item => !!item && item.type === 'wall';
/** A window placed by its own x and y (on a drawn wall, or on any wall of the plan) instead of on a room's side. */
export const isFreeWindow = item => isWindow(item) && item.room == null;
export const onPlan = item => !!item && item.onPlan !== false;
/** A room with walls (living, private, bathroom, service, circulation) that is on the plan. */
export const isRoom = item => onPlan(item) && !!(TYPES[item.type] && TYPES[item.type].room);
/** An area without walls: yard, garage, pool, garden. */
export const isOutdoor = item => onPlan(item) && !!(TYPES[item.type] && TYPES[item.type].outdoor);
/** Anything that covers floor area on the plan (room, outdoor area, object). */
export const isArea = item => onPlan(item) && !!TYPES[item.type] && !isOpening(item) && !isWall(item);
/**
 * A room whose walls are drawn (`type: "wall"` items) instead of worked out from its rectangle: one that says
 * `walls: "drawn"`, or that has an outline of its own (`points`).
 */
export const isDrawn = item => isRoom(item) && (item.walls === 'drawn' || Array.isArray(item.points));

export const r3 = v => Math.round(v * 1000) / 1000;
const r6 = v => Math.round(v * 1e6) / 1e6;
export const fmt = (n, locale = 'en-US') =>
  (Math.round(n * 100) / 100).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const cm = v => Math.round(Math.abs(v) * 100);
/** Text safe inside HTML or SVG, attributes included. */
export const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

/** { id: item } of a list of items. */
export const index = items => {
  const byId = Object.create(null);
  for (const item of items) if (item && item.id != null) byId[item.id] = item;
  return byId;
};

// ---------- levels (storeys) ----------
// `level` is the floor elevation in metres (0 = ground). A window takes the level of its room, if it has one.

export function levelOf(item, byId = {}) {
  if (isWindow(item) && item.room != null) {
    const room = byId[item.room];
    return room ? Number(room.level) || 0 : 0;
  }
  return Number(item.level) || 0;
}
/** The levels in use, lowest first (always at least [0]). */
export function levels(items) {
  const byId = index(items),
    found = new Set([0]);
  for (const item of items) if (onPlan(item)) found.add(levelOf(item, byId));
  const list = [...found].sort((a, b) => a - b);
  // level 0 counts only when something is there or nothing is anywhere
  return list.length > 1 && !items.some(r => onPlan(r) && levelOf(r, byId) === 0) ? list.filter(l => l !== 0) : list;
}

// ---------- house settings ----------

/** The house with a scenario's own settings on top (scenario.house: materials, defaults, fences...). */
export function houseFor(house, scenario) {
  const over = scenario && scenario.house;
  return over && typeof over === 'object' ? merge(house || {}, over) : house;
}
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v);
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
const isNum = v => typeof v === 'number' && Number.isFinite(v);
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

// ---------- item fields ----------

const KIND = table({
  id: 'id',
  name: 'text',
  type: 'type',
  onPlan: 'bool',
  photos: 'list',
  notes: 'text',
  order: 'number',
  level: 'number',
  x: 'number',
  y: 'number',
  w: 'size',
  h: 'size',
  rot: 'number',
  floor: 'text',
  label: 'bool',
  ceilingHeight: 'positive',
  ceilingFinish: 'text',
  vaulted: 'bool',
  parapet: 'number',
  openTo: 'list',
  height: 'positive',
  color: 'color',
  kind: KINDS,
  facing: WALLS,
  z: 'number',
  accent: 'color',
  layer: 'key',
  group: 'key',
  model: 'key',
  target: 'point',
  fov: 'positive',
  range: 'positive',
  brightness: 'positive',
  opens: DOOR_KINDS,
  corner: WALLS,
  basins: 'positive',
  side: [1, -1],
  flip: 'bool',
  leaves: 'positive',
  undercut: 'positive',
  glass: 'bool',
  depth: 'positive',
  cut: 'cut',
  stretch: 'bool',
  mirror: 'bool',
  points: 'points',
  walls: ['auto', 'drawn'],
  from: 'point',
  to: 'point',
  thickness: 'positive',
  heightTo: 'positive',
  arc: 'number',
  left: 'text',
  right: 'text',
  topFinish: 'text',
  skirtingLeft: 'skirting',
  skirtingRight: 'skirting',
  room: 'text',
  wall: WALLS,
  center: 'number',
  sill: 'number',
  top: 'number',
  full: 'bool',
  open: 'bool',
});
const COMMON = ['id', 'name', 'type', 'onPlan', 'photos', 'notes', 'order'];
const PLACED = ['level', 'x', 'y', 'w', 'h', 'rot', 'floor', 'label'];
/** Fields each kind of item may have. */
export const FIELDS = table({
  room: [...COMMON, ...PLACED, 'ceilingHeight', 'ceilingFinish', 'vaulted', 'parapet', 'openTo', 'points', 'walls'],
  outdoor: [...COMMON, ...PLACED, 'points'],
  object: [
    ...COMMON,
    ...PLACED,
    'height',
    'color',
    'kind',
    'facing',
    'z',
    'accent',
    'layer',
    'target',
    'fov',
    'range',
    'brightness',
    'group',
    'model',
    'opens',
    'leaves',
    'undercut',
    'corner',
    'basins',
    'open',
    'stretch',
    'mirror',
  ],
  door: [
    ...COMMON,
    'level',
    'x',
    'y',
    'w',
    'rot',
    'opens',
    'side',
    'flip',
    'leaves',
    'glass',
    'height',
    'color',
    'depth',
    'cut',
    'model',
    'mirror',
  ],
  window: [
    ...COMMON,
    'room',
    'wall',
    'w',
    'center',
    'sill',
    'top',
    'full',
    'open',
    'glass',
    'x',
    'y',
    'rot',
    'level',
    'color',
    'depth',
    'cut',
    'model',
    'mirror',
  ],
  wall: [
    ...COMMON,
    'level',
    'from',
    'to',
    'thickness',
    'height',
    'heightTo',
    'arc',
    'left',
    'right',
    'topFinish',
    'skirtingLeft',
    'skirtingRight',
  ],
});
const REQUIRED = table({
  room: ['x', 'y', 'w', 'h'],
  outdoor: ['x', 'y', 'w', 'h'],
  object: ['x', 'y', 'w', 'h'],
  door: ['x', 'y', 'w'],
  window: [],
  wall: ['from', 'to'],
});
// fields older versions wrote and that mean nothing now: stored items lose them
const OBSOLETE = table({ door: ['h'] });

/** room, outdoor, object, door, window, wall (or null for an unknown type). */
export const groupOf = type => {
  const t = TYPES[type];
  return !t ? null : t.room ? 'room' : t.outdoor ? 'outdoor' : t.object ? 'object' : type;
};
export const fieldsOf = type => FIELDS[groupOf(type)] || [];
/** Largest width or length of an item, in metres: a bigger number is almost always millimetres or centimetres. */
export const MAX_SIZE = 500;
// words people use for a field that has another name here
const ALIASES = table({
  width: 'w',
  length: 'h',
  depth: 'h',
  height: 'ceilingHeight',
  colour: 'color',
  rotation: 'rot',
  elevation: 'z',
  front: 'facing',
  faces: 'facing',
  furniture: 'kind',
});
/**
 * [lowest, highest] of a field, per kind of item ("*" for all). Values a little out of range are usually centimetres
 * typed as metres: the message says so.
 */
const ITEM_RANGES = table({
  ceilingHeight: { '*': [1.5, 20] },
  parapet: { '*': [0, 10] },
  level: { '*': [-10, 100] },
  height: { door: [0.5, 10], object: [0.01, 50], wall: [0.01, 50] },
  heightTo: { '*': [0.01, 50] },
  thickness: { '*': [0.005, 5] },
  depth: { '*': [0.01, 5] },
  arc: { '*': [-350, 350] },
  sill: { '*': [0, 20] },
  z: { '*': [0, 50] },
  fov: { '*': [1, 360] },
  range: { '*': [0.1, 200] },
  brightness: { '*': [0.05, 5] },
  top: { '*': [-20, 20] },
  w: { door: [0.1, 10], window: [0.1, 30] },
  x: { '*': [-2000, 2000] },
  y: { '*': [-2000, 2000] },
});
/** Text that is a number: 2, -1.5, 2,5 (comma), .5, 2e-1. Not hex, not "Infinity". */
const NUMBER_TEXT = /^[-+]?(\d+([.,]\d*)?|[.,]\d+)(e[-+]?\d+)?$/i;
export const toNumber = text => {
  const t = String(text ?? '').trim();
  return NUMBER_TEXT.test(t) ? Number(t.replace(',', '.')) : NaN;
};

/** Closest word within a small edit distance, for "did you mean". */
export function suggest(word, options) {
  const w = String(word).toLowerCase();
  let best = null,
    bestD = Math.max(1, Math.floor(w.length / 3)) + 1;
  for (const o of options) {
    const d = distance(w, String(o).toLowerCase());
    if (d < bestD) {
      best = o;
      bestD = d;
    }
  }
  return best;
}
/** Edit distance where swapping two neighbouring letters counts as one edit ("shwo" is one away from "show"). */
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** Turns text (from the CLI) into the field's type. An empty text means "remove the field" (undefined). */
export function parseValue(field, text) {
  if (text === '' || text == null) return undefined;
  const kind = KIND[field],
    t = String(text).trim();
  if (
    kind === 'number' ||
    kind === 'positive' ||
    kind === 'size' ||
    (Array.isArray(kind) && typeof kind[0] === 'number')
  ) {
    const v = toNumber(t);
    return Number.isFinite(v) ? v : t;
  }
  if (kind === 'bool') {
    if (/^(true|yes|1)$/i.test(t)) return true;
    if (/^(false|no|0)$/i.test(t)) return false;
    return t;
  }
  if (kind === 'point') {
    const p = t
      .replace(/^\[|\]$/g, '')
      .split(/[;,\s]+/)
      .filter(Boolean)
      .map(toNumber);
    return p.length === 2 && p.every(Number.isFinite) ? p : t;
  }
  if (kind === 'points' || kind === 'cut') return pointsText(t) || t;
  if (kind === 'skirting') {
    // 7 cm of white: 0.07, 0.07x0.01 or 0.07x0.01:white
    const m = t.match(/^([\d.,]+)(?:x([\d.,]+))?(?::(.+))?$/i);
    if (m && Number.isFinite(toNumber(m[1])))
      return {
        height: toNumber(m[1]),
        ...(m[2] ? { thickness: toNumber(m[2]) } : {}),
        ...(m[3] ? { material: m[3] } : {}),
      };
    try {
      return JSON.parse(t);
    } catch {
      return t;
    }
  }
  if (kind === 'list')
    return t
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
  return String(text);
}

/** A list of points as people type it: "0,0 4,0 4,3" or [[0,0],[4,0],[4,3]]; null when it is not one. */
export function pointsText(text) {
  const t = String(text).trim();
  if (t.startsWith('['))
    try {
      return JSON.parse(t);
    } catch {
      return null;
    }
  const out = t.split(/[\s;]+/).map(p => p.split(',').map(toNumber));
  return out.length && out.every(p => p.length === 2 && p.every(Number.isFinite)) ? out : null;
}
const MAX_POINTS = 500;
const isPoints = v =>
  Array.isArray(v) &&
  v.length >= 3 &&
  v.length <= MAX_POINTS &&
  v.every(p => Array.isArray(p) && p.length === 2 && p.every(isNum));

/** Problem with one value, or null. */
export function checkValue(field, value) {
  const kind = KIND[field];
  if (value === undefined) return null;
  if (Array.isArray(kind))
    return kind.includes(value) ? null : `${field} must be one of ${kind.join(', ')} (got ${JSON.stringify(value)})`;
  switch (kind) {
    case 'id':
      return typeof value === 'string' && ITEM_ID.test(value)
        ? null
        : 'id: letters, digits, "-" and "_", starting with a letter or digit';
    case 'type':
      return TYPES[value]
        ? null
        : `unknown type ${JSON.stringify(value)}${hint(value, Object.keys(TYPES))}; types: ${Object.keys(TYPES).join(', ')}`;
    case 'text':
      return typeof value === 'string' ? null : `${field} must be text`;
    case 'bool':
      return typeof value === 'boolean' ? null : `${field} is true or false (got ${JSON.stringify(value)})`;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
        ? null
        : `${field} must be a number (got ${JSON.stringify(value)})`;
    case 'positive':
      return typeof value === 'number' && Number.isFinite(value) && value > 0
        ? null
        : `${field} must be a number above 0 (got ${JSON.stringify(value)})`;
    case 'size':
      if (!(typeof value === 'number' && Number.isFinite(value) && value > 0))
        return `${field} must be a number above 0 (got ${JSON.stringify(value)})`;
      return value <= MAX_SIZE ? null : `${field} is in metres (got ${value}): at most ${MAX_SIZE}`;
    case 'list':
      return Array.isArray(value) && value.every(v => typeof v === 'string' && v)
        ? null
        : `${field} must be a list of ids`;
    case 'color':
      return typeof value === 'string' && COLOR.test(value) ? null : `${field} must be a colour like #8a5a35`;
    case 'key':
      return typeof value === 'string' && LAYER_KEY.test(value)
        ? null
        : `${field}: lowercase letters, digits and hyphens, like ${field === 'group' ? 'gourmet-bar' : field === 'model' ? 'car-sedan' : 'cameras or lights'} (got ${JSON.stringify(value)})`;
    case 'point':
      return Array.isArray(value) && value.length === 2 && value.every(v => typeof v === 'number' && Number.isFinite(v))
        ? null
        : `${field} is a point x,y in metres (got ${JSON.stringify(value)})`;
    case 'points':
      if (!isPoints(value))
        return `${field} is a list of 3 to ${MAX_POINTS} points [x, y] in metres (got ${String(JSON.stringify(value)).slice(0, 80)})`;
      return Math.abs(signedArea(value)) > 1e-4 ? null : `${field}: those points have no area`;
    case 'cut':
      return isPoints(value) && value.every(p => p.every(n => n >= 0 && n <= 1)) && Math.abs(signedArea(value)) > 1e-4
        ? null
        : `${field} is the shape of the opening as points [across, up], from 0 to 1 each (0,0 is its bottom corner)`;
    case 'skirting': {
      const ok =
        isPlain(value) &&
        Object.keys(value).every(k => ['height', 'thickness', 'material'].includes(k)) &&
        isNum(value.height) &&
        value.height > 0 &&
        value.height <= 5 &&
        (value.thickness === undefined || (isNum(value.thickness) && value.thickness > 0 && value.thickness <= 0.5)) &&
        (value.material === undefined || typeof value.material === 'string');
      return ok ? null : `${field} is { height, thickness, material }, in metres, or 0.07x0.01:white`;
    }
    default:
      return null;
  }
}
const hint = (word, options) => {
  const alias = ALIASES[String(word).toLowerCase()],
    s = alias && options.includes(alias) ? alias : suggest(word, options);
  return s ? ` (did you mean "${s}"?)` : '';
};
/** " (did you mean ...)" for a field name, aliases included ("width" → "w"). */
export const fieldHint = hint;

/** Problems of an item, as [{ field, msg }]. Unknown fields, wrong values, missing required ones. */
export function checkItem(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return [{ field: null, msg: 'an item is an object' }];
  const out = [],
    group = groupOf(item.type);
  const idProblem = checkValue('id', item.id);
  if (idProblem) out.push({ field: 'id', msg: idProblem });
  if (!group) {
    out.push({ field: 'type', msg: checkValue('type', item.type) });
    return out;
  }
  const allowed = FIELDS[group];
  for (const [k, v] of Object.entries(item)) {
    if (k === 'id' || k === 'type' || v === undefined) continue;
    if (!allowed.includes(k)) {
      if ((OBSOLETE[group] || []).includes(k)) continue;
      out.push({
        field: k,
        unknown: true,
        msg: `a ${item.type} has no field "${k}"${hint(k, allowed)}; fields: ${allowed.join(', ')}`,
      });
      continue;
    }
    const p = checkValue(k, v);
    if (p) out.push({ field: k, msg: p });
    else if (typeof v === 'number' && ITEM_RANGES[k]) {
      const r = ITEM_RANGES[k][group] || ITEM_RANGES[k][item.type] || ITEM_RANGES[k]['*'];
      if (r && !(v >= r[0] && v <= r[1])) {
        // an angle or a factor is not centimetres typed as metres: only a length gets that guess
        const unit = k === 'fov' ? 'in degrees' : k === 'brightness' ? 'a factor of the usual light' : 'in metres',
          cmHint = unit === 'in metres' && Math.abs(v) > r[1] && Math.abs(v / 100) >= r[0] && Math.abs(v / 100) <= r[1];
        out.push({
          field: k,
          msg: `${k} is ${unit}, from ${r[0]} to ${r[1]} (got ${v})${cmHint ? `: ${r3(v / 100)}?` : ''}`,
        });
      }
    }
  }
  // a count is a whole number: 2.5 doors would be drawn past the piece
  for (const k of ['leaves', 'basins'])
    if (typeof item[k] === 'number' && item[k] > 0 && !Number.isInteger(item[k]))
      out.push({ field: k, msg: `${k} is a whole number (got ${item[k]})` });
  for (const k of REQUIRED[group]) if (item[k] === undefined) out.push({ field: k, msg: `a ${item.type} needs ${k}` });
  if (group === 'window') {
    if (item.room === undefined && (item.x === undefined || item.y === undefined))
      out.push({ field: 'room', msg: 'a window needs room (and wall), or x and y on a drawn wall' });
    else if (item.room !== undefined && (item.x !== undefined || item.y !== undefined || item.rot !== undefined))
      out.push({
        field: item.x !== undefined ? 'x' : item.y !== undefined ? 'y' : 'rot',
        msg: 'a window of a room is placed by wall and center; x, y and rot are for one without a room',
      });
  }
  if (group === 'wall' && isPoint(item.from) && isPoint(item.to) && !goodWall(item))
    out.push({ field: 'to', msg: 'from and to are the same point: the wall has no length' });
  if (group !== 'wall' && (item.name === undefined || item.name === ''))
    out.push({ field: 'name', msg: `a ${item.type} needs a name (what the plan and the 3D view show)` });
  if (group === 'window' && typeof item.sill === 'number' && typeof item.top === 'number' && item.top >= 0) {
    if (item.sill >= item.top) out.push({ field: 'sill', msg: `sill (${item.sill}) must be below top (${item.top})` });
  }
  if (group === 'window' && typeof item.sill === 'number' && item.sill < 0)
    out.push({ field: 'sill', msg: 'sill cannot be below the floor' });
  return out;
}

/** Item ready to store: no id, no empty or obsolete field, coordinates rounded to the millimetre. */
export function cleanItem(item) {
  const out = {},
    drop = OBSOLETE[groupOf(item.type)] || [];
  for (const [k, v] of Object.entries(item)) {
    if (k === 'id' || v === undefined || drop.includes(k)) continue;
    // sizes to the mm; a centre to half a mm, which an odd size in mm needs to keep both edges on whole mm
    out[k] =
      typeof v !== 'number'
        ? v
        : ['w', 'h', 'center'].includes(k)
          ? r3(v)
          : ['x', 'y'].includes(k)
            ? Math.round(v * 2000) / 2000
            : v;
  }
  if (isPoint(out.from)) out.from = out.from.map(r3);
  if (isPoint(out.to)) out.to = out.to.map(r3);
  // an outline is kept around the item's centre and as big as w × h say
  if (isPoints(out.points) && out.w > 0 && out.h > 0) out.points = fitted(out).map(p => p.map(r3));
  return out;
}
const isPoint = v => Array.isArray(v) && v.length === 2 && v.every(isNum);

/** The outline of an item (`points`) moved and stretched to be w × h around 0, 0. */
function fitted(item) {
  const xs = item.points.map(p => p[0]),
    ys = item.points.map(p => p[1]),
    x0 = Math.min(...xs),
    y0 = Math.min(...ys),
    dx = Math.max(...xs) - x0 || 1,
    dy = Math.max(...ys) - y0 || 1;
  return item.points.map(([x, y]) => [((x - x0) / dx - 0.5) * item.w, ((y - y0) / dy - 0.5) * item.h]);
}
/** The outline of a room, an area or an object on the plan, turned as it is: [[x, y]], clockwise. */
export function outlineOf(item) {
  const t = ((item.rot || 0) * Math.PI) / 180,
    c = Math.cos(t),
    s = Math.sin(t),
    w = item.w / 2,
    h = item.h / 2,
    own = isPoints(item.points)
      ? fitted(item)
      : [
          [-w, -h],
          [w, -h],
          [w, h],
          [-w, h],
        ],
    pts = own.map(([x, y]) => [r6(item.x + x * c - y * s), r6(item.y + x * s + y * c)]);
  return signedArea(pts) < 0 ? pts.reverse() : pts;
}
/** x, y, w, h and points of an item with this outline on the plan ([[x, y]] in metres), not turned. */
export function fromOutline(pts) {
  const xs = pts.map(p => p[0]),
    ys = pts.map(p => p[1]),
    [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    half = v => Math.round(v * 2000) / 2000,
    x = half((x0 + x1) / 2),
    y = half((y0 + y1) / 2);
  return { x, y, w: r3(x1 - x0), h: r3(y1 - y0), points: pts.map(p => [r3(p[0] - x), r3(p[1] - y)]) };
}

// ---------- boxes and areas ----------

/** Rotation normalised to 0..179, to know whether width and length swap axes. */
export const rot180 = item => (((item.rot || 0) % 180) + 180) % 180;
const straight = item => {
  const q = rot180(item);
  return q === 0 || q === 90;
};

/** Axis-aligned box [x0, y0, x1, y1]. A 90° rotation swaps w and h; other angles use the bounding box. */
export function box(item) {
  const q = rot180(item);
  if (q === 0 || q === 90) {
    const bw = q === 90 ? item.h : item.w,
      bh = q === 90 ? item.w : item.h;
    return [item.x - bw / 2, item.y - bh / 2, item.x + bw / 2, item.y + bh / 2];
  }
  const t = ((item.rot || 0) * Math.PI) / 180,
    c = Math.abs(Math.cos(t)),
    s = Math.abs(Math.sin(t));
  const ex = (c * item.w + s * item.h) / 2,
    ey = (s * item.w + c * item.h) / 2;
  return [item.x - ex, item.y - ey, item.x + ex, item.y + ey];
}

/** Fields that put an item in the box [x0,y0,x1,y1], keeping its rotation (0 or 90). */
export function fromBox(item, [x0, y0, x1, y1]) {
  // edges in mm put the centre on a half mm: keep it, or the fixed edge would move by one
  const half = v => Math.round(v * 1e4) / 1e4,
    out = { x: half((x0 + x1) / 2), y: half((y0 + y1) / 2) };
  if (rot180(item) === 90) {
    out.h = r3(x1 - x0);
    out.w = r3(y1 - y0);
  } else {
    out.w = r3(x1 - x0);
    out.h = r3(y1 - y0);
  }
  return out;
}

/**
 * The biggest upright rectangle inside an item, to a few cm: its box, or the part of a turned one or of one with an
 * outline where a name, or someone looking, is inside it for sure.
 */
export function innerBox(item) {
  const [x0, y0, x1, y1] = box(item);
  if (straight(item) && !shaped(item)) return [x0, y0, x1, y1];
  const pts = outlineOf(item),
    s = Math.max(x1 - x0, y1 - y0) / 48,
    nx = Math.max(1, Math.round((x1 - x0) / s)),
    ny = Math.max(1, Math.round((y1 - y0) / s)),
    up = new Array(nx).fill(0); // how many rows each column has been inside for
  let best = null,
    most = 0;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) up[i] = inPolygon(pts, x0 + (i + 0.5) * s, y0 + (j + 0.5) * s) ? up[i] + 1 : 0;
    for (let i = 0; i < nx; i++) {
      let h = up[i];
      for (let k = i; k < nx && up[k] > 0; k++) {
        h = Math.min(h, up[k]);
        if ((k - i + 1) * h <= most) continue;
        most = (k - i + 1) * h;
        best = [x0 + i * s, y0 + (j - h + 1) * s, x0 + (k + 1) * s, y0 + (j + 1) * s];
      }
    }
  }
  return best || [x0, y0, x1, y1];
}
/** Area of an item by itself, in m²: its rectangle, or its outline. */
const sizeOf = item =>
  item.w * item.h * (isPoints(item.points) ? Math.abs(signedArea(fitted({ ...item, w: 1, h: 1 }))) : 1);
const shaped = item => isPoints(item.points);
/** L-shaped rooms: the smaller item cuts the larger one (on a tie, the larger id cuts). */
export const cuts = (cutter, item) => {
  const a = sizeOf(cutter),
    b = sizeOf(item);
  return a < b - 1e-9 || (Math.abs(a - b) < 1e-9 && String(cutter.id) > String(item.id));
};
const sameLevel = (a, b, byId) => levelOf(a, byId) === levelOf(b, byId);
const inBox = ([x0, y0, x1, y1], x, y, m = 0) => x >= x0 - m && x <= x1 + m && y >= y0 - m && y <= y1 + m;
/**
 * Two rooms side by side: a stretch of side in common, touching or with up to two walls' thickness between them
 * (one wall fills that gap). Opening the wall between them makes sense only then.
 */
export function beside(a, b, T = 0.15) {
  const p = box(a),
    q = box(b),
    gx = Math.max(p[0], q[0]) - Math.min(p[2], q[2]),
    gy = Math.max(p[1], q[1]) - Math.min(p[3], q[3]);
  return (gx <= 2 * T + 0.03 && gy < -0.05) || (gy <= 2 * T + 0.03 && gx < -0.05);
}

/**
 * Whether `o` takes a piece of `item` where they overlap on the same level. A room is cut only by a smaller room
 * (an L-shaped room); an outdoor area is cut by any room built over it and by a smaller outdoor area.
 * Objects and openings never cut.
 */
const takes = (o, item) =>
  isRoom(item) ? isRoom(o) && cuts(o, item) : isOutdoor(item) && (isRoom(o) || (isOutdoor(o) && cuts(o, item)));

/**
 * Pieces of an area taken by overlapping areas on its level (see takes): [{ id, box }], with `points` too (the outline
 * of what cuts) when that one is not a rectangle.
 */
export function holes(item, items) {
  if (!isArea(item) || isObject(item) || !straight(item)) return [];
  const A = box(item),
    byId = index(items),
    out = [];
  for (const o of items) {
    if (o === item || o.id === item.id || !isArea(o) || isObject(o) || !takes(o, item) || !straight(o)) continue;
    if (!sameLevel(o, item, byId)) continue;
    const B = box(o);
    const x0 = Math.max(A[0], B[0]),
      y0 = Math.max(A[1], B[1]),
      x1 = Math.min(A[2], B[2]),
      y1 = Math.min(A[3], B[3]);
    if (!(x1 - x0 > 0.01 && y1 - y0 > 0.01)) continue;
    if (shaped(o) || shaped(item)) {
      const pts = outlineOf(o);
      // two outlines side by side may have boxes that overlap: only what they really share counts
      if (sampled([x0, y0, x1, y1], (x, y) => inPolygon(pts, x, y) && insideOf(item, x, y)) > 0.005)
        out.push({ id: o.id, box: [x0, y0, x1, y1], ...(shaped(o) ? { points: pts } : {}) });
    } else out.push({ id: o.id, box: [x0, y0, x1, y1] });
  }
  return out;
}
/** Area where fn(x, y) holds inside a box, by points every 2 cm (further apart in a big box). */
function sampled([x0, y0, x1, y1], fn) {
  const nx = Math.max(1, Math.min(400, Math.round((x1 - x0) / 0.02))),
    ny = Math.max(1, Math.min(400, Math.round((y1 - y0) / 0.02))),
    sx = (x1 - x0) / nx,
    sy = (y1 - y0) / ny;
  let n = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (fn(x0 + (i + 0.5) * sx, y0 + (j + 0.5) * sy)) n++;
  return n * sx * sy;
}
/** Area of an item minus what smaller items cut from it (the union of the cuts, so overlapping cuts count once). */
export function netArea(item, items) {
  const hs = holes(item, items);
  if (!shaped(item) && !hs.some(h => h.points)) return r6(sizeOf(item) - rectUnion(hs.map(h => h.box)));
  if (!hs.length) return r6(sizeOf(item));
  const inHole = (x, y) => hs.some(h => (h.points ? inPolygon(h.points, x, y) : inBox(h.box, x, y)));
  return r6(sizeOf(item) - sampled(box(item), (x, y) => insideOf(item, x, y) && inHole(x, y)));
}

/** Exact area of a union of axis-aligned boxes. */
function rectUnion(boxes) {
  if (!boxes.length) return 0;
  const xs = [...new Set(boxes.flatMap(b => [b[0], b[2]]))].sort((a, b) => a - b);
  let total = 0;
  for (let i = 0; i < xs.length - 1; i++) {
    const xa = xs[i],
      xb = xs[i + 1],
      mid = (xa + xb) / 2;
    const spans = boxes
      .filter(b => b[0] < mid && b[2] > mid)
      .map(b => [b[1], b[3]])
      .sort((p, q) => p[0] - q[0]);
    let covered = 0,
      start = -Infinity,
      end = -Infinity;
    for (const [a, b] of spans) {
      if (a > end) {
        if (end > start) covered += end - start;
        start = a;
        end = b;
      } else if (b > end) end = b;
    }
    if (end > start) covered += end - start;
    total += covered * (xb - xa);
  }
  return total;
}
/** Whether a point of the plan is inside an item, turned or with an outline of its own. */
export const insideOf = (item, x, y) => {
  if (shaped(item)) return inPolygon(outlineOf(item), x, y);
  const t = ((item.rot || 0) * Math.PI) / 180,
    dx = x - item.x,
    dy = y - item.y;
  return (
    Math.abs(dx * Math.cos(t) + dy * Math.sin(t)) < item.w / 2 &&
    Math.abs(-dx * Math.sin(t) + dy * Math.cos(t)) < item.h / 2
  );
};

/** A mezzanine: an object of kind `mezzanine`, a floor part-way up a room, from its `z` (its underside) up. */
export const isMezzanine = item => isObject(item) && item.kind === 'mezzanine';
/**
 * What goes with the mezzanines of a house, by where it stands and not by a mark on each piece. An object is `on` a
 * mezzanine when its middle is over the slab and its base is at the slab's underside or higher: the furniture and the
 * railing on it, the lamp and the air conditioner above it. It is `under` one when its middle is under the slab and it
 * ends below it. What starts on the floor and comes up past the slab (the stairs, a curtain two storeys high) is
 * neither, and neither is anything beside the slab. Returns { on, under }, each a Map from the object's id to its
 * mezzanine's; a slab is `on` itself.
 */
export function mezzanineTiers(items) {
  const on = new Map(),
    under = new Map(),
    objects = items.filter(
      r => isObject(r) && onPlan(r) && [r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 0 && r.h > 0,
    ),
    slabs = objects.filter(isMezzanine);
  if (!slabs.length) return { on, under };
  const byId = index(items),
    base = r => Number(r.z) || 0,
    // a railing along the very edge of the slab is on it: 2 cm of slack
    over = (s, r) => insideOf({ ...s, w: s.w + 0.04, h: s.h + 0.04 }, r.x, r.y);
  for (const s of slabs) on.set(s.id, s.id);
  for (const r of objects) {
    if (on.has(r.id)) continue;
    for (const s of slabs) {
      if (levelOf(r, byId) !== levelOf(s, byId) || !over(s, r)) continue;
      if (base(r) >= base(s) - 0.01) on.set(r.id, s.id);
      else if (base(r) + heightOf(r) <= base(s) + 0.01 && !under.has(r.id)) under.set(r.id, s.id);
    }
    if (on.has(r.id)) under.delete(r.id);
  }
  return { on, under };
}

/**
 * Area of the union of the items that pass the filter (m²). Exact for items at 0° or 90° and for turned items or
 * outlines that touch no other; what these share with the others is taken off once, sampled every 2 cm (coarser when
 * it is huge, so that no more than about 250 000 points are tried).
 */
export function unionArea(items, filter = () => true) {
  const boxes = [],
    rotated = [];
  for (const item of items) {
    if (!isArea(item) || !filter(item) || !(item.w > 0 && item.h > 0)) continue;
    if (straight(item) && !shaped(item)) boxes.push(box(item));
    else rotated.push(item);
  }
  let total = rectUnion(boxes);
  if (rotated.length) {
    const env = rotated.map(box),
      meets = (p, q) => p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3];
    for (const r of rotated) total += sizeOf(r);
    if (!env.some((p, i) => boxes.some(b => meets(p, b)) || env.some((q, k) => k > i && meets(p, q)))) return r6(total);
    const shapes = rotated.map((r, i) => ({ b: env[i], pts: outlineOf(r) }));
    const x0 = Math.min(...env.map(b => b[0])),
      y0 = Math.min(...env.map(b => b[1])),
      x1 = Math.max(...env.map(b => b[2])),
      y1 = Math.max(...env.map(b => b[3])),
      step = Math.max(0.02, Math.sqrt(((x1 - x0) * (y1 - y0)) / 250000));
    let twice = 0;
    for (let y = y0 + step / 2; y < y1; y += step)
      for (let x = x0 + step / 2; x < x1; x += step) {
        let n = 0;
        for (const s of shapes) if (inBox(s.b, x, y) && inPolygon(s.pts, x, y)) n++;
        if (n && boxes.some(b => x > b[0] && x < b[2] && y > b[1] && y < b[3])) n++;
        if (n > 1) twice += n - 1;
      }
    total -= twice * step * step;
  }
  return r6(total);
}

/**
 * Areas in m², summed over the levels:
 * rooms = the room rectangles (overlaps once); usable = their floor without the walls; built = floor and walls;
 * roomsAndGarage = the room rectangles and the garages. `builds` (from buildLevels) saves building again.
 */
export function areas(items, house, builds) {
  const byId = index(items);
  let rooms = 0,
    roomsAndGarage = 0,
    usable = 0,
    built = 0;
  const list = builds || buildLevels(house, items);
  for (const b of list) {
    const here = items.filter(r => levelOf(r, byId) === b.level);
    const mine = unionArea(here, isRoom);
    rooms += mine;
    roomsAndGarage += unionArea(here, r => isRoom(r) || r.type === 'garage');
    // the grid counts whole cells: never more floor than the rooms have
    usable += Math.min(b.cells.floor * b.g.S * b.g.S, mine);
    built += (b.cells.floor + b.cells.wall) * b.g.S * b.g.S;
  }
  return { rooms: r6(rooms), usable: r6(usable), built: r6(built), roomsAndGarage: r6(roomsAndGarage) };
}

// ---------- finish defaults ----------

const FLOORS = {
  living: 'tile',
  private: 'wood',
  bathroom: 'bathroom',
  service: 'tile',
  circulation: 'wood',
  garage: 'concrete',
  outdoor: 'concrete',
  object: 'wood',
};
/** Floor material key of an item: its `floor` field, or the house default for its type. */
export function floorOf(item, house) {
  if (item.floor) return item.floor;
  const d = (house && house.defaults && house.defaults.floors) || {};
  return d[item.type] || FLOORS[item.type] || 'tile';
}
/** Ceiling height of a room: its `ceilingHeight` field, or the house default (wet rooms have their own). */
export function ceilingOf(item, house) {
  if (item.ceilingHeight) return item.ceilingHeight;
  const d = (house && house.defaults) || {};
  if (item.type === 'bathroom' || item.type === 'service') return d.wetCeilingHeight || 2.6;
  return d.ceilingHeight || 2.8;
}
/** Height of a door opening. */
export const doorHeight = door => door.height || (door.opens === 'pivot' ? 2.4 : 2.1);

// ---------- doors and windows as lines ----------

/** Line of a door: { o, c, a, b } (orientation, fixed coordinate, span). 'v' runs along y; 'h' along x. */
export function doorLine(door) {
  const v = rot180(door) === 90,
    c = v ? door.x : door.y,
    m = v ? door.y : door.x;
  return { o: v ? 'v' : 'h', c, a: m - door.w / 2, b: m + door.w / 2 };
}

/** The side of a room as a line: { o, c, a, b }. */
export function sideLine(room, side) {
  const [x0, y0, x1, y1] = box(room),
    v = side[0] === 'x';
  return {
    o: v ? 'v' : 'h',
    c: side === 'x-' ? x0 : side === 'x+' ? x1 : side === 'y-' ? y0 : y1,
    a: v ? y0 : x0,
    b: v ? y1 : x1,
  };
}

/**
 * Line of a window on its room's side: { o, c, a, b } or null. No `center` = middle of the side; `full` = all of it.
 * One placed by its own x and y has a line when it is at 0° or 90° (see openingPlace for any other).
 */
export function windowLine(win, room) {
  if (isFreeWindow(win)) return straight(win) ? doorLine({ ...win, w: win.w || 1.2 }) : null;
  if (!room) return null;
  const side = sideLine(room, WALLS.includes(win.wall) ? win.wall : 'x+');
  if (win.full) return side;
  const w = Math.min(win.w || 1.2, side.b - side.a),
    mid = win.center != null ? win.center : (side.a + side.b) / 2;
  return { ...side, a: r3(mid - w / 2), b: r3(mid + w / 2) };
}

/** Where a door or a window stands: { x, y, rot, w }, the middle of its opening and the way it runs; or null. */
export function openingPlace(item, room) {
  if (isDoor(item) || isFreeWindow(item))
    return [item.x, item.y].every(Number.isFinite)
      ? { x: item.x, y: item.y, rot: Number(item.rot) || 0, w: item.w || 1.2 }
      : null;
  const l = windowLine(item, room),
    m = l && (l.a + l.b) / 2;
  return l && (l.o === 'v' ? { x: l.c, y: m, rot: 90, w: l.b - l.a } : { x: m, y: l.c, rot: 0, w: l.b - l.a });
}

// ---------- walls ----------
// Each level becomes a grid of 2.5 cm cells (DESIGN.md, "Walls"):
//  - a room owns the cells inside its rectangle (the smaller one wins where two overlap: L shapes);
//  - where two rooms touch, the wall is centred on the shared line, half in each (none if they are open to each other);
//    a side that touches another room anywhere is a shared side: its wall is centred on the edge all along it, so a
//    straight wall stays straight where it goes on past the neighbour;
//  - free cells within one wall thickness of a room are wall: the other (outer) walls stand outside the rectangle,
//    and a gap of one wall thickness between two rooms is the wall between them;
//  - doors and windows cut their opening through the wall cells next to their line.
// So a room's inside measure is its rectangle less half a wall on each shared side.

export const STEP = 0.025;
const MAX_CELLS = 3e6;
const EMPTY = 0,
  FLOOR = 1,
  WALL = 2;
/** In `op` of a level's grid: a cell only a drawn wall stands on. */
export const DRAWN = -2;
const DOOR_REACH = 0.2,
  WINDOW_REACH = 0.1;

/**
 * Cell grid around the rooms, aligned to multiples of the step. The step is about 2.5 cm and divides half a wall
 * exactly, so a shared wall comes out as thick as asked. When the rooms spread over a very large area, the step grows
 * (still dividing half a wall while it can); `half` is half a wall in cells and `coarse` says the step grew. `more`
 * are other boxes the grid has to reach (drawn walls).
 */
export function grid(rooms, thickness = 0.15, more = []) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const b of [...rooms.map(box), ...more]) {
    x0 = Math.min(x0, b[0]);
    y0 = Math.min(y0, b[1]);
    x1 = Math.max(x1, b[2]);
    y1 = Math.max(y1, b[3]);
  }
  if (!(x1 > x0)) [x0, y0, x1, y1] = [0, 0, 1, 1];
  const pad = thickness + 0.3,
    cells = S => ((x1 - x0 + 2 * pad) / S) * ((y1 - y0 + 2 * pad) / S);
  const part = k => Math.round((thickness / 2 / k) * 1e9) / 1e9;
  let k = Math.max(1, Math.round(thickness / 2 / STEP)),
    S = part(k);
  const S0 = S;
  while (k > 1 && cells(S) > MAX_CELLS) S = part(--k);
  while (cells(S) > MAX_CELLS) S *= 2;
  const half = Math.max(1, Math.round(thickness / 2 / S));
  const X0 = Math.floor((x0 - pad) / S) * S,
    Y0 = Math.floor((y0 - pad) / S) * S;
  const NX = Math.ceil((x1 + pad - X0) / S),
    NY = Math.ceil((y1 + pad - Y0) / S);
  return {
    X0,
    Y0,
    NX,
    NY,
    S,
    half,
    coarse: S > S0 + 1e-9,
    gx: x => Math.round((x - X0) / S),
    gy: y => Math.round((y - Y0) / S),
    wx: i => r3(X0 + i * S),
    wy: j => r3(Y0 + j * S),
  };
}

/**
 * Calls fn(cell) for each cell whose centre lies inside the item grown by `pad` (in the item's own frame). For a
 * room at 0° or 90°, `pad` may be [x-, y-, x+, y+]: how far it grows on each side.
 */
function forCells(g, item, pad, fn) {
  const [a, b, c, e] = box(item),
    flat = straight(item);
  const [pl, pb, pr, pt] = Array.isArray(pad) ? (flat ? pad : Array(4).fill(Math.max(...pad))) : [pad, pad, pad, pad];
  const i0 = Math.max(0, Math.floor((a - pl - g.X0) / g.S)),
    i1 = Math.min(g.NX, Math.ceil((c + pr - g.X0) / g.S));
  const j0 = Math.max(0, Math.floor((b - pb - g.Y0) / g.S)),
    j1 = Math.min(g.NY, Math.ceil((e + pt - g.Y0) / g.S));
  const t = ((item.rot || 0) * Math.PI) / 180,
    cos = Math.cos(t),
    sin = Math.sin(t),
    hw = item.w / 2 + pl,
    hh = item.h / 2 + pl,
    eps = 1e-9;
  for (let j = j0; j < j1; j++) {
    const y = g.Y0 + (j + 0.5) * g.S;
    for (let i = i0; i < i1; i++) {
      const x = g.X0 + (i + 0.5) * g.S;
      if (flat) {
        if (x > a - pl + eps && x < c + pr - eps && y > b - pb + eps && y < e + pt - eps) fn(j * g.NX + i);
      } else {
        const dx = x - item.x,
          dy = y - item.y;
        if (Math.abs(dx * cos + dy * sin) < hw - eps && Math.abs(-dx * sin + dy * cos) < hh - eps) fn(j * g.NX + i);
      }
    }
  }
}

/** Calls fn(cell) for each cell whose centre lies inside an outline. */
function forOutline(g, pts, fn) {
  const ys = pts.map(p => p[1]),
    j0 = Math.max(0, Math.floor((Math.min(...ys) - g.Y0) / g.S)),
    j1 = Math.min(g.NY, Math.ceil((Math.max(...ys) - g.Y0) / g.S));
  for (let j = j0; j < j1; j++) {
    const y = g.Y0 + (j + 0.5) * g.S,
      at = [];
    pts.forEach(([ax, ay], k) => {
      const [bx, by] = pts[(k + 1) % pts.length];
      if (ay > y !== by > y) at.push(((bx - ax) * (y - ay)) / (by - ay) + ax);
    });
    at.sort((a, b) => a - b);
    for (let k = 0; k + 1 < at.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((at[k] - g.X0) / g.S - 0.5)),
        i1 = Math.min(g.NX, Math.ceil((at[k + 1] - g.X0) / g.S - 0.5));
      for (let i = i0; i < i1; i++) fn(j * g.NX + i);
    }
  }
}

/** Rectangles of equal cells: [{ p (first cell), i0, i1, j0, j1 }]. */
function merge2d(g, keep, same) {
  const { NX, NY } = g,
    out = [];
  let active = new Map();
  for (let j = 0; j <= NY; j++) {
    const next = new Map();
    if (j < NY) {
      let i = 0;
      while (i < NX) {
        const p = j * NX + i;
        if (!keep(p)) {
          i++;
          continue;
        }
        let k = i + 1;
        while (k < NX && keep(j * NX + k) && same(p, j * NX + k)) k++;
        const key = i + ':' + k,
          prev = active.get(key);
        if (prev && same(prev.p, p)) {
          prev.j1 = j + 1;
          active.delete(key);
          next.set(key, prev);
        } else next.set(key, { p, i0: i, i1: k, j0: j, j1: j + 1 });
        i = k;
      }
    }
    for (const r of active.values()) out.push(r);
    active = next;
  }
  return out;
}

/**
 * Builds one level: cell owners, floors and walls with their openings.
 * Returns { level, g, rooms, own, kind, op, ops, floors: [{ o, x0, x1, y0, y1 }], walls: [{ x0, x1, y0, y1, h, op }],
 * doors: { id: { ok, cover, rooms } }, windows: { id: { ok, cover } }, cells: { floor, wall },
 * usable: { roomId: m² of floor without walls }, sides: { roomId: { 'x-': 'shared'|'open'|'outer', ... } },
 * inside: { roomId: [along x, along y] between the inner faces }, occupied(x, y) }. `cover` is the share of the opening
 * that has a wall.
 * A wall's `op` is null or { kind: 'door'|'window', bot, top, glass, clere }; a cell's is its place in `ops`, -1 for
 * none and DRAWN where only a drawn wall stands.
 * Rooms whose walls are drawn (isDrawn) come last in `rooms` and are not in `floors` and `walls`: `shapes` has their
 * floors, [{ o, points }], and the ones under the doors of drawn walls; `drawn` is what buildWalls made of the walls
 * of the level, with the openings cut (null when there are none); `openings` are the doors and windows in the order
 * gapCells counts them; `passages` are the pairs of places with no wall
 * between them where at least one is such a room, [[roomId, roomId or null for outside]].
 * With `roofless` (the house drawn with its roof off, to look into the rooms) a room's own parapet counts only up to
 * the house's: the taller volumes above the ceilings come off with the roof.
 */
export function build(house, items, level = 0, { roofless = false } = {}) {
  const T = wallThickness(house),
    byId = index(items);
  const here = item => onPlan(item) && levelOf(item, byId) === level;
  const all = items.filter(
      r => isRoom(r) && here(r) && [r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 0 && r.h > 0,
    ),
    drawnRooms = all.filter(isDrawn),
    drawnWalls = items.filter(w => isWall(w) && here(w) && goodWall(w)),
    rooms = all.filter(r => !isDrawn(r)),
    everyRoom = [...rooms, ...drawnRooms];
  const g = grid(
      everyRoom,
      T,
      drawnWalls.map(w => wallBox(w, T)),
    ),
    { NX, NY, S } = g,
    N = NX * NY;
  const cellAt = (x, y) => {
    const i = Math.floor((x - g.X0) / S),
      j = Math.floor((y - g.Y0) / S);
    return i >= 0 && j >= 0 && i < NX && j < NY ? j * NX + i : -1;
  };
  const own = new Int16Array(N).fill(-1),
    kind = new Uint8Array(N),
    height = new Float32Array(N),
    op = new Int16Array(N).fill(-1);
  const ceilings = rooms.map(r => ceilingOf(r, house)),
    // where each room's outer walls end: its ceiling plus its parapet
    tops = rooms.map(
      (r, i) =>
        ceilings[i] + (roofless ? Math.min(parapetOfRoom(r, house), parapetOf(house)) : parapetOfRoom(r, house)),
    ),
    own1 = rooms.map(r => typeof r.parapet === 'number');
  // the wall between two rooms goes up to the higher ceiling; when one of them says its own parapet and they end at
  // different heights, up to the higher of the two, since it shows above the lower roof
  const between2 = (A, B) =>
    (own1[A] || own1[B]) && Math.abs(tops[A] - tops[B]) > 1e-6
      ? Math.max(tops[A], tops[B])
      : Math.max(ceilings[A], ceilings[B]);
  const wallAt = (p, h) => {
    kind[p] = WALL;
    if (h > height[p]) height[p] = h;
  };

  // 1. floors: larger rooms first, so the smaller one keeps the overlap
  const order = rooms
    .map((_, i) => i)
    .sort((a, b) => {
      const d = sizeOf(rooms[b]) - sizeOf(rooms[a]);
      return Math.abs(d) > 1e-9 ? d : String(rooms[a].id).localeCompare(String(rooms[b].id));
    });
  // the cells of each room's whole rectangle, before the L cuts: [i0, j0, i1, j1], inclusive
  const ext = rooms.map(() => [Infinity, Infinity, -Infinity, -Infinity]);
  for (const i of order)
    forCells(g, rooms[i], 0, p => {
      own[p] = i;
      kind[p] = FLOOR;
      const x = p % NX,
        y = (p - x) / NX,
        e = ext[i];
      if (x < e[0]) e[0] = x;
      if (y < e[1]) e[1] = y;
      if (x > e[2]) e[2] = x;
      if (y > e[3]) e[3] = y;
    });

  // 2. a wall centred on every line where two rooms touch
  const open = new Set();
  rooms.forEach((r, i) =>
    (r.openTo || []).forEach(id => {
      const k = rooms.findIndex(o => o.id === id);
      if (k >= 0) open.add(i * 65536 + k).add(k * 65536 + i);
    }),
  );
  const isOpen = (a, b) => open.has(a * 65536 + b);
  const half = g.half;
  const shared = (p, q, stride, steps) => {
    const A = own[p],
      B = own[q];
    if (A === B || A < 0 || B < 0 || isOpen(A, B)) return;
    const h = between2(A, B);
    for (let d = 0, k = p; d < half && d <= steps.back && own[k] === A; d++, k -= stride) wallAt(k, h);
    for (let d = 0, k = q; d < half && d <= steps.ahead && own[k] === B; d++, k += stride) wallAt(k, h);
  };
  for (let j = 0; j < NY; j++)
    for (let i = 0; i < NX - 1; i++) {
      const p = j * NX + i;
      if (own[p] !== own[p + 1]) shared(p, p + 1, 1, { back: i, ahead: NX - 2 - i });
    }
  for (let j = 0; j < NY - 1; j++)
    for (let i = 0; i < NX; i++) {
      const p = j * NX + i;
      if (own[p] !== own[p + NX]) shared(p, p + NX, NX, { back: j, ahead: NY - 2 - j });
    }

  // 2b. each side of a room at 0° or 90°: shared (it touches another room somewhere, with a wall), open (it touches
  // only rooms it is open to) or outer. Along the free stretches of a shared side the wall stays centred on the edge:
  // half of it inside the room here, the other half outside in step 3.
  const SIDES = ['x-', 'y-', 'x+', 'y+'];
  // side n of room i in cells: where it is, which way is out, and the cells it runs along
  const span = (i, n) => {
    const [i0, j0, i1, j1] = ext[i],
      v = n % 2 === 0,
      at = ext[i][n],
      step = n < 2 ? -1 : 1;
    return { v, at, step, from: v ? j0 : i0, to: v ? j1 : i1, off: at + step < 0 || at + step >= (v ? NX : NY) };
  };
  const flat = i => straight(rooms[i]) && ext[i][2] >= ext[i][0];
  const sides = rooms.map((r, i) => {
    const out = { 'x-': 'outer', 'y-': 'outer', 'x+': 'outer', 'y+': 'outer' };
    if (!flat(i)) return out;
    SIDES.forEach((side, n) => {
      const { v, at, step, from, to, off } = span(i, n);
      if (off) return;
      let wall = 0,
        opened = 0;
      for (let t = from; t <= to; t++) {
        const p = v ? t * NX + at : at * NX + t,
          q = v ? p + step : p + step * NX;
        if (own[p] !== i || own[q] < 0 || own[q] === i) continue;
        if (isOpen(i, own[q])) opened++;
        else wall++;
      }
      if (wall >= 2) out[side] = 'shared';
      else if (opened >= 2) out[side] = 'open';
    });
    return out;
  });
  // 2c. a wall goes on straight past the corner: an outer side on the line of a shared side of the room beside it
  // (the same side at the same coordinate, the two rooms next to each other along it) keeps its wall centred on that
  // line too, instead of stepping out by half a wall where the neighbour's wall ends
  const beside = Math.round((2 * T) / S) + 1;
  for (let again = true; again;) {
    again = false;
    rooms.forEach((r, i) => {
      if (!flat(i)) return;
      SIDES.forEach((side, n) => {
        if (sides[i][side] !== 'outer') return;
        const a = span(i, n);
        if (a.off) return;
        const on = rooms.some((o, k) => {
          if (k === i || !flat(k) || sides[k][side] !== 'shared' || ext[k][n] !== a.at) return false;
          const b = span(k, n);
          return Math.max(a.from, b.from) - Math.min(a.to, b.to) - 1 <= beside;
        });
        if (on) {
          sides[i][side] = 'shared';
          again = true;
        }
      });
    });
  }
  rooms.forEach((r, i) => {
    if (!flat(i)) return;
    SIDES.forEach((side, n) => {
      if (sides[i][side] !== 'shared') return;
      const { v, at, step, from, to } = span(i, n),
        h = tops[i];
      for (let t = from; t <= to; t++) {
        const p = v ? t * NX + at : at * NX + t,
          q = v ? p + step : p + step * NX;
        if (own[p] !== i || own[q] >= 0) continue;
        for (let d = 0, k = p; d < half && own[k] === i; d++, k -= v ? step : step * NX) wallAt(k, h);
      }
    });
  });

  // 3. free cells within a wall thickness of a room: between two rooms, an inner wall; otherwise an outer one
  // (half a wall beyond a shared side, whose other half is inside the room)
  const near = new Float32Array(N);
  rooms.forEach((r, i) =>
    forCells(
      g,
      r,
      SIDES.map(side => (sides[i][side] === 'shared' ? half * S : T)),
      p => {
        if (own[p] < 0 && tops[i] > near[p]) near[p] = tops[i];
      },
    ),
  );
  const pairA = new Int16Array(N).fill(-1),
    pairB = new Int16Array(N).fill(-1);
  const maxGap = Math.round((2 * T) / S) + 1;
  const between = (start, stride, count) => {
    const left = new Int32Array(count),
      leftAt = new Int32Array(count);
    let last = -1,
      lastAt = -1e9;
    for (let t = 0; t < count; t++) {
      const p = start + t * stride;
      if (own[p] >= 0) {
        last = own[p];
        lastAt = t;
      }
      left[t] = last;
      leftAt[t] = lastAt;
    }
    let next = -1,
      nextAt = 1e9;
    for (let t = count - 1; t >= 0; t--) {
      const p = start + t * stride;
      if (own[p] >= 0) {
        next = own[p];
        nextAt = t;
        continue;
      }
      if (!near[p] || pairA[p] >= 0 || left[t] < 0 || next < 0) continue;
      if (nextAt - leftAt[t] - 1 <= maxGap) {
        pairA[p] = left[t];
        pairB[p] = next;
      }
    }
  };
  for (let j = 0; j < NY; j++) between(j * NX, 1, NX);
  for (let i = 0; i < NX; i++) between(i, NX, NY);
  for (let p = 0; p < N; p++) {
    if (own[p] >= 0 || !near[p]) continue;
    const A = pairA[p],
      B = pairB[p];
    if (A < 0) wallAt(p, near[p]);
    else if (A !== B && isOpen(A, B)) {
      own[p] = A;
      kind[p] = FLOOR;
    } else wallAt(p, between2(A, B));
  }

  // 4. openings: each column across the line takes the run of wall cells nearest to it
  const ops = [];
  const carve = (line, reach, index, door) => {
    // at any other angle it can only be on a drawn wall
    if (!line) return { ok: false, cover: 0, rooms: [] };
    const v = line.o === 'v',
      along0 = v ? g.gy(line.a) : g.gx(line.a),
      along1 = v ? g.gy(line.b) : g.gx(line.b),
      across = v ? g.gx(line.c) : g.gy(line.c),
      size = v ? NX : NY,
      stride = v ? 1 : NX,
      lineStride = v ? NX : 1,
      reachCells = Math.round(reach / S),
      maxRun = Math.round((2 * T) / S) + 2;
    let done = 0,
      total = 0,
      sides = null;
    for (let t = Math.max(0, along0); t < Math.min(v ? NY : NX, along1); t++) {
      total++;
      const base = t * lineStride;
      let hit = -1;
      for (let d = 0; d <= reachCells && hit < 0; d++)
        for (const s of [across - 1 - d, across + d])
          if (s >= 0 && s < size && kind[base + s * stride] === WALL) {
            hit = s;
            break;
          }
      if (hit < 0) continue;
      let lo = hit,
        hi = hit;
      while (lo > 0 && kind[base + (lo - 1) * stride] === WALL && hi - lo + 1 < maxRun) lo--;
      while (hi < size - 1 && kind[base + (hi + 1) * stride] === WALL && hi - lo + 1 < maxRun) hi++;
      const before = lo > 0 ? own[base + (lo - 1) * stride] : -1,
        after = hi < size - 1 ? own[base + (hi + 1) * stride] : -1;
      for (let s = lo; s <= hi; s++) {
        const p = base + s * stride;
        if (op[p] >= 0 && !door) continue;
        op[p] = index;
        if (door && own[p] < 0) own[p] = before >= 0 ? before : after;
      }
      done++;
      if (!sides || t === Math.floor((along0 + along1) / 2)) sides = [before, after];
    }
    return {
      ok: total > 0 && done / total >= 0.5,
      cover: total ? done / total : 0,
      rooms: sides ? sides.map(i => (i >= 0 ? rooms[i].id : null)) : [],
    };
  };
  const windows = {},
    doors = {},
    openings = []; // the same ones for the drawn walls
  const cutsDrawn = (item, room, op, reach) => {
    const at = openingPlace(item, room);
    if (at)
      openings.push({
        id: item.id,
        kind: op.kind,
        ...at,
        reach: item.depth ? item.depth / 2 : reach,
        bot: op.bot,
        top: op.top,
        cut: item.cut,
        glass: op.glass,
      });
  };
  for (const win of items) {
    if (!isWindow(win) || !onPlan(win) || !here(win)) continue;
    const free = isFreeWindow(win),
      room = free ? null : everyRoom.find(r => r.id === win.room);
    if (free ? !openingPlace(win) : !room || !straight(room)) {
      windows[win.id] = { ok: false, rooms: [] };
      continue;
    }
    const top = win.top ?? 2.2;
    ops.push({
      kind: 'window',
      id: win.id,
      bot: win.sill ?? 0.9,
      top: top < 0 ? (room ? ceilingOf(room, house) : ceilingHeight(house)) + top : top,
      // an open side has no glass below its beam, unless glass closes it
      glass: !win.open || !!win.glass,
      clere: !!win.open,
    });
    cutsDrawn(win, room, ops[ops.length - 1], WINDOW_REACH + (free ? 0 : T / 2));
    windows[win.id] =
      room && isDrawn(room)
        ? { ok: false, cover: 0, rooms: [] }
        : carve(windowLine(win, room), WINDOW_REACH, ops.length - 1, false);
  }
  for (const door of items) {
    if (!isDoor(door) || !onPlan(door) || !here(door) || !(door.w > 0)) continue;
    ops.push({ kind: 'door', id: door.id, bot: 0, top: doorHeight(door), glass: false, clere: false });
    cutsDrawn(door, null, ops[ops.length - 1], DOOR_REACH);
    doors[door.id] = carve(straight(door) ? doorLine(door) : null, DOOR_REACH, ops.length - 1, true);
  }

  // 5. rectangles (of the walls worked out here)
  const isThreshold = p => kind[p] === WALL && op[p] >= 0 && ops[op[p]].kind === 'door' && own[p] >= 0;
  const floors = merge2d(
    g,
    p => (kind[p] === FLOOR && own[p] >= 0) || isThreshold(p),
    (p, q) => own[p] === own[q],
  ).map(r => ({ o: own[r.p], x0: g.wx(r.i0), x1: g.wx(r.i1), y0: g.wy(r.j0), y1: g.wy(r.j1) }));
  const walls = merge2d(
    g,
    p => kind[p] === WALL,
    (p, q) => op[p] === op[q] && height[p] === height[q],
  ).map(r => ({
    x0: g.wx(r.i0),
    x1: g.wx(r.i1),
    y0: g.wy(r.j0),
    y1: g.wy(r.j1),
    h: r3(height[r.p]),
    op: op[r.p] >= 0 ? ops[op[r.p]] : null,
  }));

  // 6. what is drawn, over the rest
  const isDrawnLevel = drawnRooms.length > 0 || drawnWalls.length > 0,
    drawn = drawnWalls.length ? buildWalls(drawnWalls, openings, { thickness: T, height: ceilingHeight(house) }) : null,
    shapes = [];
  let passages = [];
  if (isDrawnLevel) {
    const bySize = drawnRooms
      .map((r, k) => ({ r, i: rooms.length + k, size: sizeOf(r) }))
      .sort((p, q) => q.size - p.size || String(p.r.id).localeCompare(String(q.r.id)));
    for (const { r, i, size } of bySize) {
      const points = outlineOf(r);
      shapes.push({ o: i, points });
      forOutline(g, points, p => {
        if (kind[p] === WALL || (own[p] >= 0 && own[p] < rooms.length && sizeOf(rooms[own[p]]) < size)) return;
        own[p] = i;
        kind[p] = FLOOR;
      });
    }
    if (drawn)
      for (const w of drawn.walls)
        forOutline(g, w.outline, p => {
          if (kind[p] !== WALL) op[p] = DRAWN;
          kind[p] = WALL;
        });
    if (drawn) openDrawn();
    passages = openSides();
  }
  // doors and windows of the drawn walls: how much of each has a wall, and what is on its two sides
  function openDrawn() {
    for (const o of openings) {
      const got = drawn.openings[o.id],
        list = doors[o.id] ? doors : windows,
        was = list[o.id];
      if (!got || !got.walls.length || got.cover < was.cover) continue;
      const a = (o.rot * Math.PI) / 180,
        n = [-Math.sin(a), Math.cos(a)],
        up = n[0] > 1e-6 || (Math.abs(n[0]) <= 1e-6 && n[1] > 0) ? 1 : -1,
        most = Math.max(...got.walls.map(id => drawn.walls.find(w => w.id === id).thickness));
      const side = s => {
        for (let d = 0.05; d <= most + 0.5; d += 0.05)
          for (const t of [0, -0.25, 0.25]) {
            const p = cellAt(o.x + s * n[0] * d + t * o.w * Math.cos(a), o.y + s * n[1] * d + t * o.w * Math.sin(a));
            if (p >= 0 && kind[p] === FLOOR && own[p] >= 0) return own[p];
          }
        return -1;
      };
      const at = [side(-up), side(up)];
      list[o.id] = {
        ok: got.cover >= 0.5,
        cover: got.cover,
        rooms: at.map(i => (i >= 0 ? everyRoom[i].id : null)),
        drawn: got.walls,
      };
      if (!doors[o.id] || !(got.cover >= 0.5) || o.bot > 0.01) continue;
      // the floor goes on under the door, as it is in the room it is of
      const floor = at[0] >= 0 ? at[0] : at[1];
      if (floor < 0) continue;
      const k = openings.indexOf(o);
      for (const w of drawn.walls)
        if (got.walls.includes(w.id))
          for (const c of gapCells(w.cells, k))
            if (c.spans[0].lo[0] <= 0.01) shapes.push({ o: floor, points: c.pts, under: o.id });
    }
  }
  // places with no wall between them, over at least 60 cm
  function openSides() {
    const run = new Map();
    const pair = (p, q) => {
      if (kind[p] !== FLOOR && kind[q] !== FLOOR) return;
      const A = kind[p] === FLOOR ? own[p] : kind[p] === EMPTY ? -1 : -2,
        B = kind[q] === FLOOR ? own[q] : kind[q] === EMPTY ? -1 : -2;
      if (A === B || A === -2 || B === -2 || Math.max(A, B) < rooms.length) return;
      const k = Math.min(A, B) + ':' + Math.max(A, B);
      run.set(k, (run.get(k) || 0) + 1);
    };
    for (let j = 0; j < NY; j++)
      for (let i = 0; i < NX; i++) {
        const p = j * NX + i;
        if (i < NX - 1) pair(p, p + 1);
        if (j < NY - 1) pair(p, p + NX);
      }
    return [...run]
      .filter(([, n]) => n * S >= 0.6)
      .map(([k]) =>
        k
          .split(':')
          .map(i => (Number(i) >= 0 ? everyRoom[i].id : null))
          .reverse(),
      );
  }

  let floorCells = 0,
    wallCells = 0;
  const mine = new Float64Array(everyRoom.length);
  for (let p = 0; p < N; p++)
    if (kind[p] === FLOOR) {
      floorCells++;
      if (own[p] >= 0) mine[own[p]]++;
    } else if (kind[p] === WALL) wallCells++;
  // the measure a tape gives between the inner faces of the walls, along x and along y (rooms at 0° or 90°)
  const inside = Object.fromEntries(
    everyRoom.map((r, i) => {
      // none for a turned room, or one another room cuts (an L): its inside is not one rectangle
      if (!straight(r) || shaped(r) || holes(r, items).length) return [r.id, null];
      // one with drawn walls measures what it says when none of them comes into it
      if (i >= rooms.length) return [r.id, mine[i] * S * S >= sizeOf(r) * 0.985 ? size2(r) : null];
      const [a, b, c, e] = box(r),
        cut = s2 => (sides[i][s2] === 'shared' ? T / 2 : 0);
      return [r.id, [r3(c - a - cut('x-') - cut('x+')), r3(e - b - cut('y-') - cut('y+'))]];
    }),
  );
  // the grid counts whole cells: a room a few mm off the grid can count a little more than it has
  const usable = Object.fromEntries(
    everyRoom.map((r, i) => {
      const most = inside[r.id] ? inside[r.id][0] * inside[r.id][1] : sizeOf(r);
      return [r.id, r6(Math.min(mine[i] * S * S, most))];
    }),
  );
  return {
    level,
    g,
    rooms: everyRoom,
    shapes,
    drawn,
    openings,
    passages,
    own,
    kind,
    op,
    ops,
    floors,
    walls,
    doors,
    windows,
    cells: { floor: floorCells, wall: wallCells },
    usable,
    sides: Object.fromEntries(rooms.map((r, i) => [r.id, sides[i]])),
    inside,
    occupied: (x, y) => {
      const p = cellAt(x, y);
      return p >= 0 && kind[p] !== EMPTY;
    },
  };
}

/**
 * The drawn wall of a level nearest to a point: { d (how far its centre line is), x, y (the point of it), rot (the way
 * it goes there, 0 to 180°), wall (its id) }; null when the level has none.
 */
export function nearestDrawnWall(items, { x, y, level = 0 }) {
  const byId = index(items);
  let best = null;
  for (const w of items) {
    if (!isWall(w) || !onPlan(w) || !goodWall(w) || levelOf(w, byId) !== (level || 0)) continue;
    const { pts } = wallPath(w);
    for (let i = 1; i < pts.length; i++) {
      const [[ax, ay], [bx, by]] = [pts[i - 1], pts[i]],
        l = Math.hypot(bx - ax, by - ay),
        t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (l * l))),
        [px, py] = [ax + t * (bx - ax), ay + t * (by - ay)],
        d = Math.hypot(x - px, y - py);
      if (best && d >= best.d) continue;
      const turn = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
      best = { d, x: r3(px), y: r3(py), rot: r3(((turn % 180) + 180) % 180) % 180, wall: w.id };
    }
  }
  return best;
}
/** Length along x and along y of an item at 0° or 90°. */
const size2 = r => {
  const [a, b, c, e] = box(r);
  return [r3(c - a), r3(e - b)];
};
/** The height a drawn wall has when it does not say: the house's ceiling. */
const ceilingHeight = house => ((house && house.defaults) || {}).ceilingHeight || 2.8;
/** The box around a drawn wall, curve and thickness included. */
export function wallBox(w, thickness = 0.15) {
  const pts = wallPath(w).pts,
    half = (w.thickness || thickness) / 2,
    xs = pts.map(p => p[0]),
    ys = pts.map(p => p[1]);
  return [Math.min(...xs) - half, Math.min(...ys) - half, Math.max(...xs) + half, Math.max(...ys) + half];
}

// ---------- roofs ----------

/**
 * The pitches of a roof of house.json (`roofs`): each a rectangle of the plan whose underside is z0 high at the low
 * end of its `axis` (0: x, 1: y) and z1 high at the other end. A roof with no slope is one level pitch; one that
 * falls to a side is one pitch, `height` at that side; one that falls along an axis ("x", "y") is two, from a ridge in
 * the middle down to `height` on both sides.
 */
export function roofPitches(roof) {
  const { x0, x1, y0, y1 } = roof,
    h = Number(roof.height) || 0,
    falls = ROOF_FALLS.includes(roof.falls) ? roof.falls : null,
    k = falls ? Math.max(0, Number(roof.slope) || 0) / 100 : 0,
    axis = falls && falls[0] === 'y' ? 1 : 0,
    [a, b] = axis ? [y0, y1] : [x0, x1];
  const pitch = (a0, a1, z0, z1) => ({
    x0: axis ? x0 : a0,
    x1: axis ? x1 : a1,
    y0: axis ? a0 : y0,
    y1: axis ? a1 : y1,
    axis,
    z0: r6(z0),
    z1: r6(z1),
  });
  if (!k) return [pitch(a, b, h, h)];
  if (falls.length === 1) {
    const m = (a + b) / 2,
      top = h + k * (m - a);
    return [pitch(a, m, h, top), pitch(m, b, top, h)];
  }
  const rise = k * (b - a);
  return [falls[1] === '-' ? pitch(a, b, h, h + rise) : pitch(a, b, h + rise, h)];
}
/** The height of the underside of a pitch over a point of the plan. */
export const pitchAt = (p, x, y) => {
  const [a, b, t] = p.axis ? [p.y0, p.y1, y] : [p.x0, p.x1, x];
  return p.z0 + ((p.z1 - p.z0) * (t - a)) / (b - a);
};
/**
 * A wall under a roof goes up to it. For a wall seen from above ({ x0, x1, y0, y1 }) that ends `top` high: the
 * stretches of it under a pitch that is higher, each with the height of the pitch at its two ends (as roofPitches).
 * Where the pitch comes down through the top of the wall, only the stretch where it is above; where two roofs are
 * one over the other, the wall stops at the first.
 */
export function wallsUnderRoof(pitches, w, top) {
  const out = [],
    eps = 0.005,
    over = pitches.filter(
      p => Math.min(w.x1, p.x1) - Math.max(w.x0, p.x0) >= eps && Math.min(w.y1, p.y1) - Math.max(w.y0, p.y0) >= eps,
    );
  // the wall cut where a pitch begins or ends, so each cell is under the same pitches from end to end
  const cuts = (a, b, at) =>
    [a, ...at.filter(v => v > a + eps && v < b - eps), b].sort((p, q) => p - q).filter((v, i, l) => !i || v > l[i - 1]);
  const xs = cuts(
      w.x0,
      w.x1,
      over.flatMap(p => [p.x0, p.x1]),
    ),
    ys = cuts(
      w.y0,
      w.y1,
      over.flatMap(p => [p.y0, p.y1]),
    );
  const cell = (x0, x1, y0, y1) => {
    const cx = (x0 + x1) / 2,
      cy = (y0 + y1) / 2,
      on = over.filter(p => cx > p.x0 && cx < p.x1 && cy > p.y0 && cy < p.y1);
    if (on.length < 2) return on.forEach(p => piece(p, x0, x1, y0, y1));
    // under two roofs or more: cut again along the wall where one crosses another or the top of the wall, and each
    // stretch goes up to the lowest of those above it
    const alongY = y1 - y0 > x1 - x0,
      [a, b] = alongY ? [y0, y1] : [x0, x1],
      at = (p, t) => (alongY ? pitchAt(p, cx, t) : pitchAt(p, t, cy)),
      lines = [() => top, ...on.map(p => t => at(p, t))],
      cross = lines.flatMap((f, i) =>
        lines.slice(i + 1).flatMap(g => {
          const da = f(a) - g(a),
            db = f(b) - g(b);
          return da * db < 0 ? [a + ((b - a) * da) / (da - db)] : [];
        }),
      ),
      ts = cuts(a, b, cross);
    for (let i = 1; i < ts.length; i++) {
      const m = (ts[i - 1] + ts[i]) / 2,
        first = on.filter(p => at(p, m) > top + eps).sort((p, q) => at(p, m) - at(q, m))[0];
      if (first && alongY) piece(first, x0, x1, ts[i - 1], ts[i]);
      else if (first) piece(first, ts[i - 1], ts[i], y0, y1);
    }
  };
  const piece = (p, x0, x1, y0, y1) => {
    let [a, b] = p.axis ? [y0, y1] : [x0, x1],
      za = pitchAt(p, a, a),
      zb = pitchAt(p, b, b);
    if (za <= top + eps && zb <= top + eps) return;
    if (za < top) {
      a += ((top - za) / (zb - za)) * (b - a);
      za = top;
    } else if (zb < top) {
      b -= ((top - zb) / (za - zb)) * (b - a);
      zb = top;
    }
    out.push({
      x0: p.axis ? x0 : r6(a),
      x1: p.axis ? x1 : r6(b),
      y0: p.axis ? r6(a) : y0,
      y1: p.axis ? r6(b) : y1,
      axis: p.axis,
      z0: r6(za),
      z1: r6(zb),
    });
  };
  for (let i = 1; i < xs.length; i++) for (let j = 1; j < ys.length; j++) cell(xs[i - 1], xs[i], ys[j - 1], ys[j]);
  return out;
}

/** One build per level, lowest first. */
export const buildLevels = (house, items) => levels(items).map(l => build(house, items, l));

// ---------- edges ----------

function edges(item) {
  const [x0, y0, x1, y1] = box(item);
  return [
    { o: 'v', c: x0, a: y0, b: y1, side: 'x-' },
    { o: 'v', c: x1, a: y0, b: y1, side: 'x+' },
    { o: 'h', c: y0, a: x0, b: x1, side: 'y-' },
    { o: 'h', c: y1, a: x0, b: x1, side: 'y+' },
  ];
}

/**
 * Pairs of room edges that are probably the same wall line drawn twice:
 *  - kind 'step': edges facing the same way, less than `tol` apart (a 10 cm step in a facade);
 *  - kind 'gap': facing edges closer than a wall's thickness, or overlapping by less than that.
 * Facing edges a wall's thickness apart are a wall, and are left alone.
 * With `same`, edges already on one line come too (kind 'same'), so that moving one line moves them all.
 */
export function edgePairs(items, { tol = 0.25, thickness = 0.15, same = false } = {}) {
  const byId = index(items),
    rooms = items.filter(r => isRoom(r) && !isDrawn(r) && straight(r)),
    out = [];
  for (let i = 0; i < rooms.length; i++)
    for (let k = i + 1; k < rooms.length; k++) {
      const A = rooms[i],
        B = rooms[k];
      if (!sameLevel(A, B, byId)) continue;
      for (const p of edges(A))
        for (const q of edges(B)) {
          if (p.o !== q.o) continue;
          const d = q.c - p.c,
            overlap = Math.min(p.b, q.b) - Math.max(p.a, q.a);
          const pair = kind => ({
            kind,
            a: A.id,
            sideA: p.side,
            ca: r3(p.c),
            b: B.id,
            sideB: q.side,
            cb: r3(q.c),
            dist: 0,
            o: p.o,
          });
          if (Math.abs(d) <= 0.001) {
            if (same && overlap > (p.side === q.side ? -(thickness + 0.05) : 0.05)) out.push(pair('same'));
            continue;
          }
          if (p.side === q.side) {
            if (Math.abs(d) <= tol && overlap > -(thickness + 0.05))
              out.push({
                kind: 'step',
                a: A.id,
                sideA: p.side,
                ca: r3(p.c),
                b: B.id,
                sideB: q.side,
                cb: r3(q.c),
                dist: r3(Math.abs(d)),
                o: p.o,
              });
            continue;
          }
          // facing: p is the + side of A and B lies beyond it, or the other way round
          const gap = p.side[1] === '+' ? d : -d;
          if (overlap > 0.05 && Math.abs(gap) > 0.001 && Math.abs(gap) < thickness - 0.03 && Math.abs(gap) <= tol)
            out.push({
              kind: 'gap',
              a: A.id,
              sideA: p.side,
              ca: r3(p.c),
              b: B.id,
              sideB: q.side,
              cb: r3(q.c),
              dist: r3(gap),
              o: p.o,
            });
        }
    }
  return out;
}

/**
 * Where a door or window should go when a room changes from `before` to `after`.
 * A door on one of the room's sides follows that side, and slides along when the whole room moves;
 * a window with `center` slides along with the room. Returns { id: fields }.
 */
export function carryOpenings(before, after, openings, thickness = 0.15) {
  const changes = {};
  // the walls of a drawn room are items of their own: they stay, and so do their doors
  if (!isRoom(before) || isDrawn(before) || !straight(before) || !straight(after) || rot180(before) !== rot180(after))
    return changes;
  const B = box(before),
    A = box(after),
    moved = A.map((v, i) => v - B[i]);
  if (moved.every(v => Math.abs(v) < 1e-9)) return changes;
  const slideX = Math.abs(moved[0] - moved[2]) < 1e-9 ? moved[0] : 0,
    slideY = Math.abs(moved[1] - moved[3]) < 1e-9 ? moved[1] : 0;
  const reach = thickness + 0.05;
  for (const item of openings) {
    if (isDoor(item) ? straight(item) : isFreeWindow(item) && straight(item)) {
      // a door on another storey stands on another wall, even right above this one
      if ((Number(item.level) || 0) !== (Number(before.level) || 0)) continue;
      const l = doorLine({ ...item, w: item.w || 1.2 }),
        v = l.o === 'v';
      if (!(l.b > (v ? B[1] : B[0]) && l.a < (v ? B[3] : B[2]))) continue;
      const lo = v ? 0 : 1,
        hi = v ? 2 : 3,
        dLo = Math.abs(l.c - B[lo]),
        dHi = Math.abs(l.c - B[hi]);
      if (Math.min(dLo, dHi) > reach) continue;
      const shift = moved[dLo <= dHi ? lo : hi],
        slide = v ? slideY : slideX,
        ch = {};
      if (Math.abs(shift) > 1e-9) ch[v ? 'x' : 'y'] = r3(item[v ? 'x' : 'y'] + shift);
      if (Math.abs(slide) > 1e-9) ch[v ? 'y' : 'x'] = r3(item[v ? 'y' : 'x'] + slide);
      if (Object.keys(ch).length) changes[item.id] = ch;
    } else if (isWindow(item) && item.room === before.id && item.center != null && !item.full) {
      const slide = (WALLS.includes(item.wall) ? item.wall : 'x+')[0] === 'x' ? slideY : slideX;
      if (Math.abs(slide) > 1e-9) changes[item.id] = { center: r3(item.center + slide) };
    }
  }
  return changes;
}

/**
 * Alignment proposal. Edges that edgePairs links (and edges already on one line with them) form groups; each group
 * moves to one coordinate: the edge of the `keep` room if it is in the group, otherwise the longest edge (the most
 * "certain" wall). A group spread over more than `tol` (a chain of small steps) is left alone, and so is one that
 * would push a room off the lot or make it thinner than 30 cm. Doors on a moved line go to the new line; a window
 * with `center` slides with its room. Returns { changes: { id: fields }, groups, skipped: [{ ..., why }] }.
 */
export function proposeAlignment(items, { tol = 0.25, house = null, keep = null } = {}) {
  const thickness = wallThickness(house),
    lot = (house && house.lot) || null;
  const pairs = edgePairs(items, { tol, thickness, same: true }),
    key = (id, side) => id + '|' + side,
    parent = new Map();
  const find = k => {
    while (parent.get(k) !== k) k = parent.get(k);
    return k;
  };
  const join = (a, b) => {
    for (const k of [a, b]) if (!parent.has(k)) parent.set(k, k);
    const ra = find(a),
      rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  for (const p of pairs) join(key(p.a, p.sideA), key(p.b, p.sideB));
  const byId = index(items),
    groups = new Map();
  for (const k of parent.keys()) {
    const root = find(k);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(k);
  }
  const boxes = {},
    result = [],
    skipped = [],
    lines = [];
  const idx = { 'x-': 0, 'y-': 1, 'x+': 2, 'y+': 3 };
  const [LX0, LY0, LX1, LY1] = lotBox(house);
  const outside = b => lot && (b[0] < LX0 - 0.01 || b[1] < LY0 - 0.01 || b[2] > LX1 + 0.01 || b[3] > LY1 + 0.01);
  for (const ks of groups.values()) {
    const es = ks.map(k => {
      const [id, side] = k.split('|'),
        e = edges(byId[id]).find(x => x.side === side);
      return { id, side, ...e, len: e.b - e.a };
    });
    const cs = es.map(e => e.c),
      spread = Math.max(...cs) - Math.min(...cs);
    if (spread < 0.001) continue; // already one line
    const kept = keep != null ? es.find(e => e.id === keep) : null,
      target = kept ? kept.c : es.slice().sort((p, q) => q.len - p.len || p.c - q.c)[0].c;
    const group = {
      target: r3(target),
      edges: es.map(e => ({ id: e.id, side: e.side, from: r3(e.c) })),
    };
    if (spread > tol + 1e-9) {
      skipped.push({ ...group, why: `its edges spread over ${cm(spread)} cm, more than --tol` });
      continue;
    }
    const trial = {};
    for (const e of es) {
      const b = (trial[e.id] = trial[e.id] || (boxes[e.id] || box(byId[e.id])).slice());
      b[idx[e.side]] = target;
    }
    const off = ([id, b]) => outside(b) && !outside(box(byId[id])),
      thin = ([, b]) => b[2] - b[0] < 0.3 || b[3] - b[1] < 0.3;
    const bad = Object.entries(trial).find(x => off(x) || thin(x));
    if (bad) {
      skipped.push({
        ...group,
        why: off(bad) ? `${bad[0]} would leave the lot` : `${bad[0]} would be thinner than 30 cm`,
      });
      continue;
    }
    Object.assign(boxes, trial);
    result.push(group);
    lines.push({ o: es[0].o, target, es });
  }
  const changes = {},
    windows = items.filter(isWindow);
  for (const [id, b] of Object.entries(boxes)) {
    const r = byId[id],
      n = fromBox(r, b),
      d = {};
    for (const k of Object.keys(n)) if (Math.abs(n[k] - r[k]) > 1e-6) d[k] = n[k];
    if (!Object.keys(d).length) continue;
    changes[id] = d;
    Object.assign(changes, carryOpenings(r, { ...r, ...d }, windows, thickness));
  }
  // a door on a line that moved goes to the new line (or keeps its distance to it, when it was off the line),
  // once, whichever room it belongs to
  const reach = thickness + 0.05;
  for (const door of items.filter(r => isDoor(r) && onPlan(r) && Number.isFinite(r.x) && Number.isFinite(r.y))) {
    const l = doorLine(door);
    let best = null;
    for (const line of lines) {
      if (line.o !== l.o) continue;
      for (const e of line.es) {
        const dist = Math.abs(l.c - e.c);
        if (dist > reach || !(l.b > e.a && l.a < e.b) || !sameLevel(door, byId[e.id], byId)) continue;
        if (!best || dist < best.dist) best = { dist, c: e.c, target: line.target };
      }
    }
    const to = best && (best.dist <= 0.03 ? best.target : l.c + best.target - best.c);
    if (best && Math.abs(to - l.c) > 1e-6) changes[door.id] = { [l.o === 'v' ? 'x' : 'y']: r3(to) };
  }
  return { changes, groups: result, skipped };
}

// ---------- checks ----------

/**
 * Plan problems: [{ level: 'error'|'warning', id, code, msg, ...numbers }]. `code` names the kind of problem (stable,
 * for scripts); the numbers, where there are some, are in metres. Each pair of rooms gets one warning per kind.
 */
export function validate(house, items) {
  const out = [],
    seen = new Set(),
    byId = Object.create(null);
  const add = (level, id, msg, code = 'other', data = {}) => out.push({ level, id, code, msg, ...data });
  const T = wallThickness(house),
    lot = (house && house.lot) || {},
    [LX0, LY0, LX1, LY1] = lotBox(house),
    materials = (house && house.materials) || null;
  for (const p of checkHouse(house || {})) add(p.level, null, 'house.json: ' + p.msg, 'house', { path: p.path });
  for (const k of ['wall', 'ceiling', 'beam'])
    if (materials && house.defaults && house.defaults[k] && !Object.hasOwn(materials, house.defaults[k]))
      add(
        'warning',
        null,
        `house.json: defaults.${k} is "${house.defaults[k]}", which is not in materials`,
        'material',
      );

  for (const r of items) {
    if (!r || typeof r !== 'object') {
      add('error', null, 'an item is not an object', 'item');
      continue;
    }
    if (r.id == null || r.id === '') {
      add('error', null, 'item without id', 'item');
      continue;
    }
    if (seen.has(r.id)) add('error', r.id, 'duplicate id', 'duplicate-id');
    seen.add(r.id);
    byId[r.id] = r;
    for (const p of checkItem(r))
      add(p.unknown ? 'warning' : 'error', r.id, p.msg, p.unknown ? 'unknown-field' : 'field', { field: p.field });
  }
  const good = items.filter(r => r && byId[r.id] === r && TYPES[r.type]);
  const numeric = r => ['x', 'y', 'w'].every(k => Number.isFinite(r[k])) && (isOpening(r) || Number.isFinite(r.h));
  const placed = good.filter(r => (isWall(r) ? goodWall(r) : isWindow(r) || numeric(r)));
  const known = key => !materials || Object.hasOwn(materials, key);

  // drawn walls
  for (const w of placed) {
    if (!onPlan(w) || !isWall(w)) continue;
    for (const [field, key] of [
      ['left', w.left],
      ['right', w.right],
      ['topFinish', w.topFinish],
      ['skirtingLeft', w.skirtingLeft && w.skirtingLeft.material],
      ['skirtingRight', w.skirtingRight && w.skirtingRight.material],
    ])
      if (key && !known(key)) add('warning', w.id, `${field} "${key}" is not in the house materials`, 'material');
    if (lot.width > 0 && lot.depth > 0) {
      const [a, b, c, e] = wallBox(w, T);
      if (c - a > lot.width * 1.5 + 1 || e - b > lot.depth * 1.5 + 1)
        add(
          'error',
          w.id,
          `${r3(c - a)} × ${r3(e - b)} m: bigger than the lot (${lot.width} × ${lot.depth} m). Points are in metres`,
          'bigger-than-lot',
        );
      else if (a < LX0 - 0.01 || b < LY0 - 0.01 || c > LX1 + 0.01 || e > LY1 + 0.01)
        add('warning', w.id, 'the wall goes past the lot line', 'past-lot');
    }
  }

  for (const r of placed) {
    if (!onPlan(r) || isOpening(r) || isWall(r)) continue;
    const [a, b, c, e] = box(r);
    if (Array.isArray(r.points) && crossesItself(r.points))
      add('warning', r.id, 'its outline crosses itself: the points go round it in order', 'outline-crosses');
    if (lot.width > 0 && lot.depth > 0 && (c - a > lot.width + 0.01 || e - b > lot.depth + 0.01))
      add(
        'error',
        r.id,
        `${r3(c - a)} × ${r3(e - b)} m: bigger than the lot (${lot.width} × ${lot.depth} m). Sizes are in metres`,
        'bigger-than-lot',
      );
    else if (isRoom(r) && lot.width > 0 && (a < LX0 - 0.01 || b < LY0 - 0.01 || c > LX1 + 0.01 || e > LY1 + 0.01))
      add('warning', r.id, 'room goes outside the lot', 'outside-lot');
    if (materials && (isRoom(r) || isOutdoor(r) || r.floor) && !Object.hasOwn(materials, floorOf(r, house)))
      add('warning', r.id, `floor "${floorOf(r, house)}" is not in the house materials`, 'material');
    if (materials && r.ceilingFinish && !Object.hasOwn(materials, r.ceilingFinish))
      add('warning', r.id, `ceilingFinish "${r.ceilingFinish}" is not in the house materials`, 'material');
    for (const o of Array.isArray(r.openTo) ? r.openTo : []) {
      if (!byId[o]) add('warning', r.id, `open to ${o}, which does not exist`, 'open-to', { other: o });
      else if (!isRoom(byId[o]))
        add('warning', r.id, `open to ${o}, which is not a room (only rooms have walls)`, 'open-to', { other: o });
      else if (!sameLevel(r, byId[o], byId))
        add('warning', r.id, `open to ${o}, which is on another level`, 'open-to', { other: o });
      else if (isDrawn(r) || isDrawn(byId[o]))
        add(
          'warning',
          r.id,
          `open to ${o}: the walls of ${isDrawn(r) ? r.id : o} are drawn, so what is open is where there is no wall`,
          'open-to',
          { other: o },
        );
      else if (!beside(r, byId[o], T))
        add('warning', r.id, `open to ${o}, which it does not touch: no wall between them to open`, 'open-to', {
          other: o,
        });
    }
    if (isRoom(r) && !straight(r) && !isDrawn(r))
      add(
        'warning',
        r.id,
        `turned ${r.rot}°: its walls come out in steps, and the checks between rooms leave it out`,
        'rotated',
      );
  }

  // rooms against each other
  const rooms = placed.filter(r => isRoom(r) && !isDrawn(r) && straight(r) && r.w > 0 && r.h > 0),
    drawnRooms = placed.filter(r => isDrawn(r) && r.w > 0 && r.h > 0),
    everyRoom = [...rooms, ...drawnRooms];
  const pairWarn = new Map();
  const warnPair = (a, b, kind, text, dist = null) => {
    const k = [a, b].sort().join('|') + '|' + kind;
    if (!pairWarn.has(k)) pairWarn.set(k, { id: a, other: b, texts: [], dist });
    pairWarn.get(k).texts.push(text);
  };
  for (const p of edgePairs(rooms, { thickness: T })) {
    if (p.kind === 'step')
      warnPair(
        p.a,
        p.b,
        'step',
        `edge ${p.sideA} (${p.ca}) is ${cm(p.dist)} cm from edge ${p.sideB} of ${p.b} (${p.cb})`,
        r3(p.dist),
      );
    else if (p.dist > 0)
      warnPair(
        p.a,
        p.b,
        'gap',
        `${cm(p.dist)} cm between its ${p.sideA} (${p.ca}) and the ${p.sideB} of ${p.b} (${p.cb})`,
        r3(p.dist),
      );
  }
  for (let i = 0; i < rooms.length; i++)
    for (let k = i + 1; k < rooms.length; k++) {
      const A = rooms[i],
        B = rooms[k];
      if (!sameLevel(A, B, byId)) continue;
      const a = box(A),
        b = box(B);
      const ox = Math.min(a[2], b[2]) - Math.max(a[0], b[0]),
        oy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
      if (ox > 0.01 && oy > 0.01 && Math.min(ox, oy) < T + 0.05)
        warnPair(
          A.id,
          B.id,
          'overlap',
          `overlaps ${B.id} by ${cm(Math.min(ox, oy))} cm along ${ox < oy ? 'x' : 'y'}`,
          r3(Math.min(ox, oy)),
        );
      // a strip with no floor: facing edges further apart than a thick wall, but close
      for (const [p, q, axis] of [
        [a[2], b[0], 'x'],
        [b[2], a[0], 'x'],
        [a[3], b[1], 'y'],
        [b[3], a[1], 'y'],
      ]) {
        const gap = q - p,
          span = axis === 'x' ? oy : ox;
        if (!(gap > 2 * T + 0.03 && gap < 0.6 && span > 0.3)) continue;
        // the strip between them, unless other rooms fill it
        const strip =
          axis === 'x'
            ? [p, Math.max(a[1], b[1]), q, Math.min(a[3], b[3])]
            : [Math.max(a[0], b[0]), p, Math.min(a[2], b[2]), q];
        const filled = rectUnion(
          rooms
            .filter(r => r !== A && r !== B && sameLevel(r, A, byId))
            .map(r => {
              const c = box(r);
              return [
                Math.max(c[0], strip[0]),
                Math.max(c[1], strip[1]),
                Math.min(c[2], strip[2]),
                Math.min(c[3], strip[3]),
              ];
            })
            .filter(c => c[2] > c[0] && c[3] > c[1]),
        );
        if (filled < 0.5 * (strip[2] - strip[0]) * (strip[3] - strip[1]))
          warnPair(
            A.id,
            B.id,
            'strip',
            `${cm(gap)} cm between it and ${B.id} along ${axis}: thicker than two walls`,
            r3(gap),
          );
      }
    }
  const advice = {
    step: 'on site this is probably one wall line (align fixes it)',
    gap: `touch them (one shared wall) or leave a wall's thickness (${cm(T)} cm) between them (align fixes it)`,
    overlap: 'if they share a wall, make the edges touch (align fixes small ones)',
    strip: 'there is a strip with no floor and no wall between them',
  };
  for (const [k, w] of pairWarn) {
    const kind = k.split('|')[2];
    add('warning', w.id, `${w.texts.join('; ')}: ${advice[kind]}`, kind, {
      other: w.other,
      ...(w.dist != null ? { dist: w.dist } : {}),
    });
  }

  // doors and windows, with the same walls the 3D view uses
  const builds = buildLevels(house, placed);
  const result = (id, what) => {
    for (const b of builds) if (b[what][id]) return b[what][id];
    return null;
  };
  // where a door's line may be: a room edge, the middle of an outer wall, or the middle of a wall between two rooms
  const wallLines = (o, level, a0, b0) => {
    const es = rooms
      .filter(r => levelOf(r, byId) === level)
      .flatMap(edges)
      .filter(e => e.o === o && b0 > e.a && a0 < e.b);
    const out = [];
    for (const e of es) out.push(e.c, e.c + (e.side[1] === '+' ? T / 2 : -T / 2));
    for (const e of es)
      for (const f of es)
        if (e.side[1] === '+' && f.side[1] === '-' && f.c > e.c && f.c - e.c <= 2 * T + 0.03) out.push((e.c + f.c) / 2);
    return out;
  };
  const doors = placed.filter(r => isDoor(r) && onPlan(r));
  const buildOf = item => builds.find(b => b.level === levelOf(item, byId));
  const wallAt = (b, x, y) => {
    const i = Math.floor((x - b.g.X0) / b.g.S),
      j = Math.floor((y - b.g.Y0) / b.g.S);
    return i >= 0 && j >= 0 && i < b.g.NX && j < b.g.NY && b.kind[j * b.g.NX + i] === WALL;
  };
  const floorLevel = Math.min(...(everyRoom.length ? everyRoom : [{ level: 0 }]).map(r => levelOf(r, byId)));
  const outdoors = placed.filter(r => isOutdoor(r) && straight(r));
  const toNothing = new Set();
  for (const d of doors) {
    const r = result(d.id, 'doors');
    if (!r || !r.ok) {
      const on = placed.find(
        o => isOutdoor(o) && straight(o) && sameLevel(o, d, byId) && inBox(box(o), d.x, d.y, 0.05),
      );
      add(
        'error',
        d.id,
        'door is not on any wall' +
          (!straight(d) ? `: turned ${r3(rot180(d))}°, it needs a drawn wall (type wall) that goes that way` : '') +
          (on
            ? `: ${on.id} has no walls; a gate on its line is a fence (fence-add <name> --from .. --to .. --type gate)`
            : ''),
        'door-not-on-wall',
      );
      continue;
    }
    // a door to the outside above the ground floor needs something to step out on (a balcony, a terrace)
    const dl = levelOf(d, byId);
    if (dl > floorLevel + 0.3 && r.rooms.includes(null)) {
      const onto = outdoors.some(o => levelOf(o, byId) === dl && inBox(box(o), d.x, d.y, T + 0.3));
      if (!onto) {
        toNothing.add(d.id);
        add(
          'warning',
          d.id,
          `it leads outside at level ${dl}, where there is nothing to step on: add the balcony or terrace (an outdoor area on that level)`,
          'door-to-nothing',
        );
      }
    }
    if (r.cover < 0.95)
      add(
        'warning',
        d.id,
        `only ${Math.round(r.cover * 100)}% of its ${fmt(d.w)} m has a wall: it is wider than its wall`,
        'door-wider',
        { cover: r3(r.cover) },
      );
    // on a drawn wall the door stands where it was put: there are no room sides to compare it with
    if (r.drawn) continue;
    const l = doorLine(d),
      off = Math.min(...wallLines(l.o, levelOf(d, byId), l.a, l.b).map(c => Math.abs(c - l.c)));
    if (off > 0.02 && off < Infinity) {
      add(
        'warning',
        d.id,
        `${cm(off)} cm off the wall line (${l.o === 'v' ? 'x' : 'y'}=${r3(l.c)}): put it on the line`,
        'door-off-line',
        { dist: r3(off) },
      );
      continue; // the checks below would only repeat this one in other words
    }
    // the frame needs wall on both ends: a door that runs past the end of the rooms' sides is in a corner
    const runs = rooms
      .filter(x => levelOf(x, byId) === dl)
      .flatMap(edges)
      .filter(e => e.o === l.o && Math.abs(e.c - l.c) <= T / 2 + 0.03 && e.b > l.a && e.a < l.b)
      .map(e => [e.a, e.b])
      .sort((p, q) => p[0] - q[0]);
    const merged = [];
    for (const [a0, b0] of runs)
      if (merged.length && a0 <= merged.at(-1)[1] + 0.01) merged.at(-1)[1] = Math.max(merged.at(-1)[1], b0);
      else merged.push([a0, b0]);
    const run = merged.find(([a0, b0]) => b0 > l.a && a0 < l.b);
    if (run && (l.a < run[0] + 0.05 - 0.001 || l.b > run[1] - 0.05 + 0.001)) {
      const end = l.a < run[0] + 0.05 ? run[0] : run[1];
      add(
        'warning',
        d.id,
        `it runs into the corner at ${l.o === 'v' ? 'y' : 'x'}=${r3(end)}: keep it at least 5 cm from the end of the wall (the frame needs it)`,
        'door-corner',
        { at: r3(end) },
      );
    }
    // a wall that runs into the opening from either side: the door would cut a piece out of it
    // (the wall the door stands in may be two walls thick on one side of the line, where two rooms a little apart
    // have the gap between them filled: a wall that runs into the door goes on past that)
    const b = buildOf(d);
    if (b) {
      const reach = T + 2 * b.g.S,
        far = 2 * T + 4 * b.g.S,
        v = l.o === 'v',
        hits = [];
      const runs = (t, side) => {
        for (let s = reach; s <= far + 1e-9; s += b.g.S)
          if (!(v ? wallAt(b, l.c + side * s, t) : wallAt(b, t, l.c + side * s))) return false;
        return true;
      };
      for (let t = l.a + T / 2 + 0.05; t <= l.b - T / 2 - 0.05; t += b.g.S)
        if (runs(t, 1) || runs(t, -1)) hits.push(r3(t));
      if (hits.length)
        add(
          'warning',
          d.id,
          `a wall runs into it at ${v ? 'y' : 'x'}=${hits[Math.floor(hits.length / 2)]}: the opening would cut it; move the door or make it narrower`,
          'door-across-wall',
          { at: hits[Math.floor(hits.length / 2)] },
        );
    }
  }
  for (const j of good.filter(r => isWindow(r) && onPlan(r))) {
    if (isFreeWindow(j)) {
      const r = result(j.id, 'windows');
      if (!r || !r.ok)
        add('error', j.id, 'the window is not on any wall: its x, y and rot say where it stands', 'window-not-on-wall');
      else if (r.cover < 0.95)
        add('warning', j.id, `only ${Math.round(r.cover * 100)}% of it has a wall`, 'window-wider', {
          cover: r3(r.cover),
        });
      continue;
    }
    const room = byId[j.room];
    if (!room) {
      add('warning', j.id, `window of a room that does not exist: ${j.room}`, 'window-room');
      continue;
    }
    if (!isRoom(room)) {
      add('warning', j.id, `window of ${j.room}, which is not a room on the plan`, 'window-room');
      continue;
    }
    if (j.wall != null && !WALLS.includes(j.wall)) continue; // checkItem already said it
    const side = sideLine(room, j.wall || 'x+');
    let placedOk = true;
    if (j.center != null && (j.center < side.a - 0.001 || j.center > side.b + 0.001)) {
      placedOk = false;
      // not on its wall at all: as broken as a door on no wall
      add(
        'error',
        j.id,
        `center ${j.center} is outside its wall (${r3(side.a)} to ${r3(side.b)}): the window is not on the wall`,
        'window-not-on-wall',
      );
    } else if (!j.full && (j.w || 1.2) > side.b - side.a + 0.001)
      add('warning', j.id, `${j.w || 1.2} m wide on a wall of ${fmt(side.b - side.a)} m`, 'window-wider');
    else if (!j.full && j.center != null) {
      const half = (j.w || 1.2) / 2,
        past = Math.max(side.a - (j.center - half), j.center + half - side.b);
      if (past > 0.005) {
        placedOk = false;
        add(
          'warning',
          j.id,
          `it runs ${cm(past)} cm past the end of its wall (${r3(side.a)} to ${r3(side.b)}): move its center or make it narrower`,
          'window-off-wall',
          { dist: r3(past) },
        );
      }
    }
    const r = result(j.id, 'windows');
    if (r && !r.ok && isDrawn(room) && placedOk) {
      add(
        'warning',
        j.id,
        `no wall there: the walls of ${room.id} are drawn, and none is on that side`,
        'window-no-wall',
      );
      continue;
    }
    if (r && r.ok && r.cover < 0.95 && placedOk)
      add(
        'warning',
        j.id,
        `only ${Math.round(r.cover * 100)}% of it has a wall: the rest is open to another room or covered by one`,
        'window-wider',
        { cover: r3(r.cover) },
      );
    if (r && !r.ok && placedOk) {
      const b = buildOf(room),
        open = b && b.sides[room.id] && b.sides[room.id][j.wall || 'x+'] === 'open';
      add(
        'warning',
        j.id,
        open
          ? 'no wall there: the window is on a side open to another room'
          : 'no wall there: another room covers that stretch of the side',
        'window-no-wall',
      );
    }
    const ceiling = ceilingOf(room, house),
      top = j.top ?? 2.2,
      topAt = top < 0 ? ceiling + top : top;
    if (topAt > ceiling + 0.001)
      add('warning', j.id, `top ${r3(topAt)} m is above the ceiling of ${room.id} (${ceiling} m)`, 'window-top');
  }

  // doors and windows drawn over each other on one wall
  const openings = [
    ...doors.map(d => ({ id: d.id, level: levelOf(d, byId), at: openingPlace(d), bot: 0, top: doorHeight(d) })),
    ...good
      .filter(j => isWindow(j) && onPlan(j) && (isFreeWindow(j) || isRoom(byId[j.room])))
      .map(j => {
        const room = byId[j.room],
          ceiling = room ? ceilingOf(room, house) : ceilingHeight(house),
          top = j.top ?? 2.2;
        return {
          id: j.id,
          level: levelOf(j, byId),
          at: openingPlace(j, room),
          bot: j.sill ?? 0.9,
          top: top < 0 ? ceiling + top : top,
        };
      }),
  ].filter(o => o.at);
  for (let i = 0; i < openings.length; i++)
    for (let k = i + 1; k < openings.length; k++) {
      const p = openings[i],
        q = openings[k];
      if (p.level !== q.level) continue;
      // q as seen from p: how far along its line and how far off it
      const a = (p.at.rot * Math.PI) / 180,
        dx = q.at.x - p.at.x,
        dy = q.at.y - p.at.y,
        turned = Math.abs(Math.sin(((q.at.rot - p.at.rot) * Math.PI) / 180));
      if (turned > 0.26 || Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) > T) continue;
      const lx = dx * Math.cos(a) + dy * Math.sin(a),
        along = Math.min(p.at.w / 2, lx + q.at.w / 2) - Math.max(-p.at.w / 2, lx - q.at.w / 2),
        up = Math.min(p.top, q.top) - Math.max(p.bot, q.bot);
      if (along > 0.01 && up > 0.01)
        add('warning', q.id, `overlaps ${p.id} on the same wall`, 'openings-overlap', { other: p.id });
    }

  // every room has a way in: doors and open walls from outside (on the lowest level), or at least one door elsewhere
  const OUT = '\u0000outside',
    links = new Map();
  const link = (a, b) => {
    for (const [x, y] of [
      [a, b],
      [b, a],
    ]) {
      if (!links.has(x)) links.set(x, new Set());
      links.get(x).add(y);
    }
  };
  for (const b of builds)
    for (const [id, r] of Object.entries(b.doors))
      if (r.ok && r.rooms.length && !toNothing.has(id)) link(r.rooms[0] ?? OUT, r.rooms[1] ?? OUT);
  for (const r of rooms)
    for (const o of r.openTo || []) if (byId[o] && isRoom(byId[o]) && beside(r, byId[o], T)) link(r.id, o);
  for (const b of builds) for (const [p, q] of b.passages) link(p ?? OUT, q ?? OUT);
  const reached = new Set([OUT]),
    todo = [OUT];
  while (todo.length) for (const y of links.get(todo.pop()) || []) if (!reached.has(y) && reached.add(y)) todo.push(y);
  const ground = Math.min(...everyRoom.map(r => levelOf(r, byId)));
  for (const r of everyRoom) {
    if (levelOf(r, byId) === ground) {
      if (!reached.has(r.id))
        add('warning', r.id, 'no way in: no chain of doors or open walls reaches it from outside', 'no-way-in');
    } else if (!links.has(r.id)) add('warning', r.id, 'no door and no open wall: nothing leads into it', 'no-way-in');
  }

  // storeys: a floor inside the height of the room below it, a step inside one storey, a room with nothing under it
  const areaItems = placed.filter(r => isArea(r) && !isObject(r) && straight(r) && r.w > 0 && r.h > 0);
  for (const B of everyRoom) {
    const lb = levelOf(B, byId);
    if (lb <= ground || !straight(B)) continue;
    const bb = box(B),
      below = areaItems.filter(r => levelOf(r, byId) < lb);
    for (const A of below.filter(isRoom)) {
      const la = levelOf(A, byId),
        top = la + ceilingOf(A, house),
        ab = box(A);
      if (lb >= top - 0.001) continue;
      const ox = Math.min(ab[2], bb[2]) - Math.max(ab[0], bb[0]),
        oy = Math.min(ab[3], bb[3]) - Math.max(ab[1], bb[1]);
      if (ox > 0.01 && oy > 0.01)
        add(
          'warning',
          B.id,
          `its floor (level ${lb}) is inside the height of ${A.id} below it, whose ceiling is at ${r3(top)}: raise ${B.id} or lower that ceiling (a mezzanine is not a level: it is an object of kind mezzanine in the room, with z)`,
          'level-cut',
          { other: A.id },
        );
      else if ((ox > -T - 0.01 && oy > 0.3) || (oy > -T - 0.01 && ox > 0.3))
        add(
          'warning',
          B.id,
          `it is ${cm(lb - la)} cm above ${A.id} next to it, inside one storey: each level builds its own walls, so the wall between them comes out twice and the areas count it twice. A step inside a storey is not modelled yet: put both on one level`,
          'level-step',
          { other: A.id },
        );
    }
    const clip = r => {
      const c = box(r);
      return [Math.max(c[0], bb[0]), Math.max(c[1], bb[1]), Math.min(c[2], bb[2]), Math.min(c[3], bb[3])];
    };
    const share = [B, ...below].some(shaped)
      ? sampled(bb, (x, y) => insideOf(B, x, y) && below.some(r => insideOf(r, x, y))) / sizeOf(B)
      : rectUnion(below.map(clip).filter(c => c[2] > c[0] && c[3] > c[1])) / ((bb[2] - bb[0]) * (bb[3] - bb[1]));
    if (share < 0.5)
      add(
        'warning',
        B.id,
        `nothing under ${Math.round((1 - share) * 100)}% of it: a balcony or an overhang is fine; otherwise check its level and place`,
        'floating',
        { share: r3(share) },
      );
  }

  // outer walls stand outside the room: one at the lot line goes past it
  if (lot.width > 0 && lot.depth > 0)
    for (const b of builds) {
      const kindAt = (x, y) => {
        const i = Math.floor((x - b.g.X0) / b.g.S),
          j = Math.floor((y - b.g.Y0) / b.g.S);
        return i >= 0 && j >= 0 && i < b.g.NX && j < b.g.NY ? b.kind[j * b.g.NX + i] : EMPTY;
      };
      for (const r of b.rooms) {
        if (isDrawn(r)) continue; // its walls say it themselves
        const [x0, y0, x1, y1] = box(r);
        if (x0 < LX0 - 0.01 || y0 < LY0 - 0.01 || x1 > LX1 + 0.01 || y1 > LY1 + 0.01) continue; // already said
        const past = [];
        const look = (side, beyond, pts) => {
          if (beyond > 0.01 && pts.some(([x, y]) => kindAt(x, y) === WALL)) past.push(`${side} ${cm(beyond)} cm`);
        };
        const ys = [0.25, 0.5, 0.75].map(t => y0 + t * (y1 - y0)),
          xs = [0.25, 0.5, 0.75].map(t => x0 + t * (x1 - x0));
        look(
          'x-',
          LX0 + T - x0,
          ys.map(y => [(LX0 + x0 - T) / 2, y]),
        );
        look(
          'x+',
          x1 + T - LX1,
          ys.map(y => [(LX1 + x1 + T) / 2, y]),
        );
        look(
          'y-',
          LY0 + T - y0,
          xs.map(x => [x, (LY0 + y0 - T) / 2]),
        );
        look(
          'y+',
          y1 + T - LY1,
          xs.map(x => [x, (LY1 + y1 + T) / 2]),
        );
        if (past.length)
          add(
            'warning',
            r.id,
            `its outer wall goes past the lot line (${past.join(', ')}): walls stand outside the room's rectangle`,
            'past-lot',
          );
      }
    }

  // a plan spread far apart is worked out on a coarser grid
  for (const b of builds) if (b.g.coarse) add('warning', null, coarseNote(b, builds.length > 1), 'coarse-grid');
  // the areas against the reference (the deed, the listing): more than 10% apart is worth a look
  const ref = house && house.references && house.references.areas;
  if (ref && builds.length) {
    const got = areas(placed, house, builds);
    for (const k of ['usable', 'built'])
      if (ref[k] > 0 && Math.abs(got[k] - ref[k]) > ref[k] * 0.1)
        add(
          'warning',
          null,
          `${k} area ${fmt(got[k])} m² is ${Math.round((Math.abs(got[k] - ref[k]) / ref[k]) * 100)}% ${got[k] > ref[k] ? 'above' : 'below'} the reference (${fmt(ref[k])} m²${ref.source ? `, ${ref.source}` : ''}): a room missing, one drawn twice, or the outer walls traced on the wrong side`,
          'reference-area',
          { area: k, value: r6(got[k]), reference: ref[k] },
        );
  }
  return out;
}

/** The warning for a level whose rooms spread so far that the grid got coarser, naming the room furthest out. */
function coarseNote(b, multi) {
  const c = b.rooms.map(r => box(r)),
    mid = [0, 1].map(k => c.reduce((s, x) => s + (x[k] + x[k + 2]) / 2, 0) / Math.max(1, c.length));
  const far = b.rooms
    .map((r, i) => ({ id: r.id, d: Math.hypot((c[i][0] + c[i][2]) / 2 - mid[0], (c[i][1] + c[i][3]) / 2 - mid[1]) }))
    .sort((p, q) => q.d - p.d)[0];
  return (
    `the rooms${multi ? ` of level ${b.level}` : ''} spread so far that walls are worked out every ${r3(b.g.S * 100)} cm instead of about ${STEP * 100}: areas are less exact` +
    (far ? ` (${far.id} is the furthest out)` : '')
  );
}

/**
 * The plan as data: house, scenario (with its version), lot, levels, areas, and each room, outdoor area, object, door
 * and window with its position, area and where it stands. `summary` writes it as text; `summary --json` prints it.
 */
/**
 * Where a door's leaf goes: `side` 1 opens towards -y at rot 0 (+x at rot 90), -1 the other way; the hinge is at the
 * low end of the door's line, or the high end with `flip`. { opensInto: room id or 'outside', hinge } for a swing or
 * pivot door; nothing for a sliding door or an opening.
 */
function swing(d, rooms) {
  const kind = d.opens || 'swing';
  if (kind !== 'swing' && kind !== 'pivot') return {};
  const l = d.side === -1 ? -1 : 1,
    a = ((Number(d.rot) || 0) * Math.PI) / 180,
    px = d.x + 0.35 * l * Math.sin(a),
    py = d.y - 0.35 * l * Math.cos(a),
    // a pivot door turns on an axis halfway between its middle and its end
    hx = ((d.flip ? 1 : -1) * (d.w || 0.8)) / (kind === 'pivot' ? 4 : 2);
  const has = r => (shaped(r) ? insideOf(r, px, py) : inBox(box(r), px, py)),
    into = rooms.find(r => isRoom(r) && has(r)) || rooms.find(r => isOutdoor(r) && has(r));
  const hinge = Math.abs(Math.cos(a)) > 0.5 ? d.x + hx * Math.cos(a) : d.y + hx * Math.sin(a);
  return { opensInto: into ? into.id : 'outside', hinge: r3(hinge) };
}

const TURN = ['y+', 'x-', 'y-', 'x+']; // a quarter turn clockwise on the plan (y down) takes each to the next
/**
 * Objects turned by quarter turns clockwise on the plan (y grows down the screen), together, about the centre of
 * the box around them all: a group keeps its shape. Each one's centre turns about that point, its front (`facing`)
 * and its `target` turn with it, and an object at 0°/90°/180°/270° stays at 0° with w and h as its new box (so a
 * piece drawn by kind keeps its front). The end an L sofa turns at (`corner`) turns too. An object off the grid
 * (rot 30) turns by its rot alone: its front and corner are told in its own box, before the turn.
 * Returns new copies; `items` is not changed.
 */
export function turnObjects(items, quarters = 1) {
  const q = ((Math.round(quarters) % 4) + 4) % 4;
  if (!q || !items.length) return items.map(r => ({ ...r }));
  const bs = items.map(box),
    cx = (Math.min(...bs.map(b => b[0])) + Math.max(...bs.map(b => b[2]))) / 2,
    cy = (Math.min(...bs.map(b => b[1])) + Math.max(...bs.map(b => b[3]))) / 2;
  const turn = (x, y) => {
    let dx = x - cx,
      dy = y - cy;
    for (let i = 0; i < q; i++) [dx, dy] = [-dy, dx];
    return [r3(cx + dx), r3(cy + dy)];
  };
  return items.map((r, i) => {
    const o = { ...r };
    [o.x, o.y] = turn(r.x, r.y);
    const rot = (((r.rot || 0) % 360) + 360) % 360,
      grid = rot % 90 === 0;
    if (grid) {
      const [a, b, c, e] = bs[i],
        w = c - a,
        h = e - b;
      [o.w, o.h] = q % 2 ? [r3(h), r3(w)] : [r3(w), r3(h)];
      delete o.rot;
      if (r.rot !== undefined) o.rot = 0;
    } else o.rot = (rot + 90 * q) % 360;
    if (grid && (r.facing || r.kind)) {
      const front = TURN.includes(r.facing) ? r.facing : 'y+';
      o.facing = TURN[(TURN.indexOf(front) + q) % 4];
      if (o.facing === 'y+' && !r.facing) delete o.facing;
      // the end an L sofa turns at is a side of the plan: said or not (then the x+ or y+ end), it turns with it
      if (r.corner || r.kind === 'corner-sofa') {
        const end = TURN.includes(r.corner) && r.corner[0] !== front[0] ? r.corner : front[0] === 'y' ? 'x+' : 'y+';
        o.corner = TURN[(TURN.indexOf(end) + q) % 4];
        // not said before and still the end it would be drawn at anyway: left unsaid
        if (!r.corner && o.corner === ((o.facing || 'y+')[0] === 'y' ? 'x+' : 'y+')) delete o.corner;
      }
    }
    if (Array.isArray(r.target)) o.target = turn(r.target[0], r.target[1]);
    return o;
  });
}

export function summaryData(house, items, scenario = null) {
  const lot = (house && house.lot) || {},
    builds = buildLevels(house, items),
    byId = index(items);
  const result = (id, what) => {
    for (const b of builds) if (b[what][id]) return b[what][id];
    return null;
  };
  const usable = Object.assign({}, ...builds.map(b => b.usable)),
    inside = Object.assign({}, ...builds.map(b => b.inside)),
    tiers = mezzanineTiers(items);
  // the rooms and areas on a door's level, the smaller first (in an L, the smaller room takes the overlap)
  const placedHere = d =>
    items
      .filter(r => (isRoom(r) || isOutdoor(r)) && onPlan(r) && levelOf(r, byId) === levelOf(d, byId))
      .sort((a, b) => a.w * a.h - b.w * b.h);
  const placed = r => {
    const [a, b, c, e] = box(r),
      cut = holes(r, items);
    return {
      id: r.id,
      name: r.name ?? null,
      type: r.type,
      level: levelOf(r, byId),
      x: [r3(a), r3(c)],
      y: [r3(b), r3(e)],
      size: [r3(c - a), r3(e - b)],
      ...(r.rot && !straight(r) ? { rot: r.rot } : {}),
      area: r3(netArea(r, items)),
      ...(shaped(r) ? { outline: outlineOf(r).map(p => p.map(r3)) } : {}),
      ...(cut.length ? { cutBy: cut.map(h => h.id) } : {}),
    };
  };
  return {
    house: { id: house.id ?? null, name: house.name || house.id || null },
    scenario: scenario
      ? { id: scenario.id ?? null, name: scenario.name || scenario.id || null, version: scenario.version || 0 }
      : null,
    lot: {
      width: lot.width ?? null,
      depth: lot.depth ?? null,
      ...(lot.x || lot.y ? { x: lot.x || 0, y: lot.y || 0 } : {}),
    },
    wallThickness: wallThickness(house),
    levels: builds.map(b => b.level),
    notes: builds.filter(b => b.g.coarse).map(b => coarseNote(b, builds.length > 1)),
    areas: areas(items, house, builds),
    reference: (house.references && house.references.areas) || null,
    rooms: items.filter(isRoom).map(r => ({
      ...placed(r),
      usable: usable[r.id] ?? null,
      inside: inside[r.id] ?? null,
      openTo: r.openTo || [],
      ...(isDrawn(r) ? { walls: 'drawn' } : {}),
      floor: floorOf(r, house),
      ceiling: ceilingOf(r, house),
    })),
    walls: items
      .filter(w => isWall(w) && onPlan(w) && goodWall(w))
      .map(w => ({
        id: w.id,
        name: w.name ?? null,
        level: levelOf(w, byId),
        from: w.from,
        to: w.to,
        length: r3(wallPath(w).length),
        thickness: w.thickness || wallThickness(house),
        height: w.height || ceilingHeight(house),
        ...(w.heightTo ? { heightTo: w.heightTo } : {}),
        ...(w.arc ? { arc: w.arc } : {}),
        ...(w.left ? { left: w.left } : {}),
        ...(w.right ? { right: w.right } : {}),
      })),
    outdoor: items.filter(isOutdoor).map(r => ({ ...placed(r), floor: floorOf(r, house) })),
    objects: items
      .filter(r => isObject(r) && onPlan(r))
      .map(r => ({
        ...placed(r),
        height: heightOf(r),
        ...(r.kind ? { kind: r.kind, facing: r.facing || 'y+' } : {}),
        ...(r.z ? { z: r.z } : {}),
        // the mezzanine it stands on, or over: it goes with that one when the pages hide the mezzanine
        ...(tiers.on.has(r.id) && tiers.on.get(r.id) !== r.id ? { on: tiers.on.get(r.id) } : {}),
        ...(r.layer || r.kind ? { layer: layerOf(r) } : {}),
        ...(r.target ? { target: r.target } : {}),
        ...(r.group ? { group: r.group } : {}),
        ...(r.model ? { model: r.model } : {}),
      })),
    doors: items
      .filter(r => isDoor(r) && onPlan(r))
      .map(d => {
        const l = doorLine(d),
          res = result(d.id, 'doors');
        return {
          id: d.id,
          name: d.name ?? null,
          opens: d.opens || 'swing',
          w: d.w,
          level: levelOf(d, byId),
          ...(straight(d)
            ? { line: { axis: l.o === 'v' ? 'x' : 'y', at: r3(l.c), from: r3(l.a), to: r3(l.b) } }
            : { line: null, x: d.x, y: d.y, rot: d.rot }),
          ...(d.glass ? { glass: true } : {}),
          between: res && res.ok ? res.rooms.map(x => x || 'outside') : null,
          ...swing(d, placedHere(d)),
        };
      }),
    windows: items
      .filter(r => isWindow(r) && onPlan(r))
      .map(j => {
        const l = windowLine(j, byId[j.room]),
          free = isFreeWindow(j);
        return {
          id: j.id,
          name: j.name ?? null,
          ...(free
            ? { x: j.x, y: j.y, rot: j.rot || 0, level: levelOf(j, byId) }
            : { room: j.room, wall: j.wall || 'x+' }),
          w: j.full ? null : j.w || 1.2,
          full: !!j.full,
          ...(free
            ? {}
            : {
                axis: (j.wall || 'x+')[0] === 'x' ? 'y' : 'x',
                center: l && !j.full ? r3((l.a + l.b) / 2) : null,
              }),
          sill: j.sill ?? 0.9,
          top: j.top ?? 2.2,
          open: !!j.open,
          glass: !!j.open && !!j.glass,
        };
      }),
    offPlan: items.filter(r => r.onPlan === false).map(r => ({ id: r.id, name: r.name ?? null, type: r.type })),
  };
}

/** Short text of the plan, to paste into a prompt. */
export function summary(house, items, scenario) {
  const d = summaryData(house, items, scenario),
    multi = d.levels.length > 1,
    ar = d.areas,
    lines = [];
  lines.push(
    `${d.house.name} · scenario ${d.scenario ? `${d.scenario.name} v${d.scenario.version}` : '?'} · lot ${d.lot.width} × ${d.lot.depth} m · walls ${cm(d.wallThickness)} cm` +
      (multi ? ` · levels ${d.levels.join(', ')} m` : ''),
  );
  for (const n of d.notes) lines.push(`note: ${n}`);
  const ref = d.reference;
  lines.push(
    `areas: rooms ${fmt(ar.rooms)} m², usable ${fmt(ar.usable)}, built ${fmt(ar.built)}, rooms + garage ${fmt(ar.roomsAndGarage)}` +
      (ref
        ? ` (reference: ${Object.entries(ref)
            .filter(([k]) => k !== 'source')
            .map(([k, v]) => `${k} ${fmt(v)}`)
            .join(', ')})`
        : ''),
  );
  const at = r => (multi ? ` level ${r.level}` : '');
  const line = r =>
    `${r.id} "${r.name}" ${r.type}: x ${r.x[0]}–${r.x[1]}, y ${r.y[0]}–${r.y[1]} (${fmt(r.size[0])} × ${fmt(r.size[1])} m${r.rot ? `, rotated ${r.rot}°` : ''})` +
    (r.outline ? `, outline of ${r.outline.length} points` : '') +
    (r.cutBy ? `, L-shaped: cut by ${r.cutBy.join(', ')}, net ${fmt(r.area)} m²` : `, ${fmt(r.area)} m²`) +
    (r.usable != null
      ? ` (usable ${fmt(r.usable)}${r.inside ? `, inside ${fmt(r.inside[0])} × ${fmt(r.inside[1])}` : ''})`
      : '') +
    at(r);
  const sec = (title, list, fn) => {
    if (!list.length) return;
    lines.push(`${title}:`);
    for (const r of list) lines.push('  ' + fn(r));
  };
  sec(
    'rooms',
    d.rooms,
    r =>
      line(r) + (r.openTo.length ? ` open to ${r.openTo.join(', ')}` : '') + ` floor ${r.floor} ceiling ${r.ceiling}`,
  );
  sec('outdoor', d.outdoor, r => line(r) + ` floor ${r.floor}`);
  sec(
    'objects',
    d.objects,
    r =>
      line(r) +
      ` height ${r.height}` +
      (r.kind ? ` ${r.kind} facing ${r.facing}` : '') +
      (r.z ? ` z ${r.z}` : '') +
      (r.on ? ` on ${r.on}` : '') +
      (r.layer && r.layer !== 'furniture' ? ` layer ${r.layer}` : '') +
      (r.target ? ` looks at ${r.target.join(',')}` : '') +
      (r.group ? ` group ${r.group}` : '') +
      (r.model ? ` model ${r.model}` : ''),
  );
  sec(
    'drawn walls',
    d.walls,
    w =>
      `${w.id}${w.name ? ` "${w.name}"` : ''}: ${w.from.join(',')} to ${w.to.join(',')} (${fmt(w.length)} m, ${cm(w.thickness)} cm thick, ${fmt(w.height)}${w.heightTo ? ` to ${fmt(w.heightTo)}` : ''} m high${w.arc ? `, curved ${w.arc}°` : ''})` +
      (w.left || w.right ? ` left ${w.left || '-'} right ${w.right || '-'}` : '') +
      at(w),
  );
  sec(
    'doors',
    d.doors,
    x =>
      `${x.id} "${x.name}" ${x.opens} ${fmt(x.w)} m ` +
      (x.line
        ? `on line ${x.line.axis}=${x.line.at} from ${x.line.from} to ${x.line.to}`
        : `at ${x.x},${x.y} turned ${x.rot}°`) +
      (x.between ? ` between ${x.between.join(' and ')}` : ' NOT ON A WALL') +
      (x.opensInto
        ? `, opens into ${x.opensInto}` +
          (x.line
            ? ` (${x.opens === 'pivot' ? 'pivot' : 'hinge'} at ${x.line.axis === 'x' ? 'y' : 'x'}=${x.hinge})`
            : '')
        : '') +
      at(x),
  );
  sec(
    'windows',
    d.windows,
    j =>
      `${j.id} "${j.name}" ${j.room ? `in ${j.room} wall ${j.wall}` : `at ${j.x},${j.y}${j.rot ? ` turned ${j.rot}°` : ''}`}` +
      (j.full ? ' full' : ` ${fmt(j.w)} m`) +
      (j.center != null ? ` center ${j.axis}=${j.center}` : '') +
      ` sill ${j.sill} top ${j.top}${j.open ? (j.glass ? ' (beam, glass below it)' : ' (no glass below)') : ''}`,
  );
  sec('off the plan', d.offPlan, r => `${r.id} "${r.name}" ${r.type}`);
  return lines.join('\n');
}

// ---------- the plan on the Earth ----------
// house.json geo { lat, lon, x, y } says where one point of the plan is (x, y: 0, 0 by default); the north arrow
// (north.angle) turns the plan. That is enough to put any point of the plan on a map, and to open Google Maps or
// Street View there: links only, nothing is downloaded (Google's terms do not let Street View images be kept).
const M_PER_DEGREE = 111320;
/** The way along the plan, in metres east and north: dx to the right of the plan, up towards its top (y-). */
function onEarth(h, dx, up) {
  const t = (-((h.north && Number(h.north.angle)) || 0) * Math.PI) / 180; // bearing of the plan's top
  return { east: dx * Math.cos(t) + up * Math.sin(t), north: -dx * Math.sin(t) + up * Math.cos(t) };
}
/** A point of the plan as { lat, lon }, or null when house.json has no geo. */
export function toGeo(h, x, y) {
  const g = h && h.geo;
  if (!g || !isNum(g.lat) || !isNum(g.lon)) return null;
  const { east, north } = onEarth(h, x - (g.x || 0), (g.y || 0) - y);
  return {
    lat: r6(g.lat + north / M_PER_DEGREE),
    lon: r6(g.lon + east / (M_PER_DEGREE * Math.cos((g.lat * Math.PI) / 180))),
  };
}
/** Compass heading (0 = north, clockwise) from one plan point to another. */
export function headingOnPlan(h, [x0, y0], [x1, y1]) {
  const { east, north } = onEarth(h, x1 - x0, y0 - y1);
  return Math.round(((Math.atan2(east, north) * 180) / Math.PI + 360) % 360);
}
/**
 * Links for a plan point: Google Maps and OpenStreetMap there, and Street View from there looking towards `toward`
 * (the middle of the lot by default). Null when house.json has no geo.
 */
export function mapLinks(h, x, y, toward = null) {
  const p = toGeo(h, x, y);
  if (!p) return null;
  const [lx0, ly0, lx1, ly1] = lotBox(h),
    heading = headingOnPlan(h, [x, y], toward || [(lx0 + lx1) / 2, (ly0 + ly1) / 2]),
    at = `${p.lat},${p.lon}`;
  return {
    ...p,
    heading,
    map: `https://www.google.com/maps/search/?api=1&query=${at}`,
    streetView: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${at}&heading=${heading}&pitch=0&fov=80`,
    osm: `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=20/${p.lat}/${p.lon}`,
  };
}
