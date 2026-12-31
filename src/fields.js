// The fields of an item: their types, ranges and checks (`checkItem`), text into values, outlines.
// Part of the core: no DOM and no disk access. It runs in the browser (plan editor and 3D) and in Node
// (CLI, server, tests); import it through core.js.

import { KINDS } from './furniture.js';
import { goodWall, signedArea } from './walls.js';
import {
  COLOR,
  DOOR_KINDS,
  ITEM_ID,
  LAYER_KEY,
  TYPES,
  WALLS,
  isNum,
  isPlain,
  r3,
  r6,
  suggest,
  table,
} from './items.js';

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
export const isPoints = v =>
  Array.isArray(v) &&
  v.length >= 3 &&
  v.length <= MAX_POINTS &&
  v.every(p => Array.isArray(p) && p.length === 2 && p.every(isNum));

/** Problem with one value, or null. */
export function checkValue(field, value) {
  const kind = KIND[field];
  if (value === undefined) return null;
  if (Array.isArray(kind))
    return kind.includes(value)
      ? null
      : `${field} must be one of ${kind.join(', ')} (got ${JSON.stringify(value)})` +
          // the two ways a door opens are numbers nobody guesses
          (field === 'side'
            ? ': 1 opens towards the street (-y) on a wall along x and towards +x on a wall along y, -1 the other way; summary says the room a door opens into'
            : '');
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
export const hint = (word, options) => {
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
export function fitted(item) {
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
