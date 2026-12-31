// Item types and what an item is, rounding and text helpers, levels.
// Part of the core: no DOM and no disk access. It runs in the browser (plan editor and 3D) and in Node
// (CLI, server, tests); import it through core.js.

export const LAYER_KEY = /^[a-z0-9][a-z0-9-]{0,31}$/;

export const FORMAT = 1;

/** A lookup table without Object.prototype, so a key such as "constructor" or "__proto__" finds nothing. */
export const table = o => Object.assign(Object.create(null), o);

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

// stairs, a ladder, a lift or a ramp, by the word in its id or its name, in the languages a drawing comes in
// (accents are taken off before it is read). Whole words: a trampoline is not a ramp
const WAY_UP_WORDS =
  /(^|[^a-z])(stairs?|staircase|stairway|stairwell|steps|ladder|lift|elevator|escalator|ramp|escadas?|degraus|rampa|elevador|escaleras?|ascensor|treppe|leiter|aufzug|escaliers?|echelle|ascenseur|scala|ascensore)([^a-z]|$)/;
/** Whether an item is named for something that goes from one floor to another. */
export const namedWayUp = item =>
  !!item &&
  WAY_UP_WORDS.test(
    `${item.id || ''} ${item.name || ''}`
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase(),
  );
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
export const r6 = v => Math.round(v * 1e6) / 1e6;
export const fmt = (n, locale = 'en-US') =>
  (Math.round(n * 100) / 100).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 2 });
export const cm = v => Math.round(Math.abs(v) * 100);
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

export const isNum = v => typeof v === 'number' && Number.isFinite(v);
export const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v);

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
