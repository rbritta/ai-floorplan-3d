// How the furniture fits: pieces inside each other or inside a wall, doors that do not open all the way, passages with
// no room left, windows behind a wardrobe. Pure functions, no disk and no DOM, for `validate` and `place`.
//
// A piece is tested by the parts it is drawn with (furnitureParts), not by its box: a chair under a table top, a
// coffee table in the corner of an L sofa and an armchair turned 45° beside a curtain do not touch.
import {
  TYPES,
  box,
  buildLevels,
  ceilingOf,
  doorHeight,
  doorLine,
  index,
  isDoor,
  isObject,
  isRoom,
  isWindow,
  levelOf,
  onPlan,
  r3,
  wallThickness,
  windowLine,
  fmt,
} from './core.js';
import { FURNITURE, furnitureParts, heightOf, kindOf, partsBox, turnOf } from './furniture.js';

/** What lies flat or gives way: walked over, or pushed aside. */
const SOFT = new Set(['rug', 'shag-rug', 'curtain', 'steps', 'strip']);
/** What is built into another piece: a sink in its counter, an oven under it. */
const BUILT_IN = new Set(['sink', 'cooktop', 'oven', 'microwave', 'dishwasher']);
/** The layers (of the kind, not of the item) whose pieces take room. Lamps, cameras and switches do not. */
const SOLID = new Set(['furniture', 'structure', 'climate']);

const FLAT = 0.05; // lower than this it is a floor finish: a path, a rug
const TOUCH = 0.03; // pieces this far into each other are only drawn a little tight
const LEAF = 0.04; // a door leaf's thickness
const OPENS = 75; // degrees: a door that opens less is in someone's way
const STEP_OUT = 0.45; // metres of floor in front of a passage that have to be free
const PASSAGE = 0.5; // metres of width a person still gets through

const layerOfKind = o => FURNITURE[kindOf(o)].layer || 'furniture';
const cm = v => Math.round(v * 100);

/** A rectangle turned `deg` around (cx, cy), as its centre, its two unit axes and its half sizes. */
function rect(x0, y0, x1, y1, deg = 0, cx = 0, cy = 0) {
  const a = (deg * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    mx = (x0 + x1) / 2 - cx,
    my = (y0 + y1) / 2 - cy;
  return {
    x: deg ? cx + mx * c - my * s : (x0 + x1) / 2,
    y: deg ? cy + mx * s + my * c : (y0 + y1) / 2,
    u: [c, s],
    v: [-s, c],
    hu: (x1 - x0) / 2,
    hv: (y1 - y0) / 2,
  };
}
const corners = r =>
  [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ].map(([a, b]) => [r.x + a * r.hu * r.u[0] + b * r.hv * r.v[0], r.y + a * r.hu * r.u[1] + b * r.hv * r.v[1]]);

/** How far two rectangles are into each other: the shortest way to pull them apart, 0 when they do not touch. */
export function into(p, q) {
  let least = Infinity;
  const dx = q.x - p.x,
    dy = q.y - p.y;
  for (const [ax, ay] of [p.u, p.v, q.u, q.v]) {
    const half = r => r.hu * Math.abs(r.u[0] * ax + r.u[1] * ay) + r.hv * Math.abs(r.v[0] * ax + r.v[1] * ay),
      d = half(p) + half(q) - Math.abs(dx * ax + dy * ay);
    if (d <= 0) return 0;
    least = Math.min(least, d);
  }
  return least;
}

/** A piece ready to be tested: its box and its parts, each with the heights it goes from and to. */
function solidOf(o, idx) {
  const t = turnOf(o),
    b = partsBox(o, box(o)),
    r = p => rect(p[0], p[1], p[2], p[3], t, o.x, o.y),
    z0 = Number(o.z) || 0;
  return {
    id: o.id,
    group: o.group,
    kind: kindOf(o),
    level: levelOf(o, idx),
    bounds: box(o),
    whole: r(b),
    z0,
    z1: z0 + heightOf(o),
    parts: furnitureParts(o, b).map(p => ({ r: r([p.x0, p.y0, p.x1, p.y1]), z0: p.z0, z1: p.z1 })),
  };
}

const usableItem = o => isObject(o) && onPlan(o) && [o.x, o.y, o.w, o.h].every(Number.isFinite) && o.w > 0 && o.h > 0;
const takesRoom = o => SOLID.has(layerOfKind(o)) && !SOFT.has(o.kind) && heightOf(o) > FLAT;

/** How far a piece is into another, in metres: 0 when no part of one meets a part of the other. */
function meet(p, q) {
  const [a0, b0, a1, b1] = p.bounds,
    [c0, d0, c1, d1] = q.bounds;
  if (p.level !== q.level || a0 >= c1 || c0 >= a1 || b0 >= d1 || d0 >= b1) return 0;
  if (Math.min(p.z1, q.z1) - Math.max(p.z0, q.z0) <= 0.01) return 0;
  const touch = p.parts.some(a =>
    q.parts.some(b => Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 0.01 && into(a.r, b.r) > 0.01),
  );
  return touch ? into(p.whole, q.whole) : 0;
}
const builtIn = (p, q) => BUILT_IN.has(p.kind) !== BUILT_IN.has(q.kind);

/** The objects a piece is into, each with how far in cm (the shortest way out). A rug or a curtain is into nothing. */
export function overlapsOf(items, me) {
  const idx = index(items);
  if (!usableItem(me) || SOFT.has(me.kind)) return [];
  const p = solidOf(me, idx);
  return items
    .filter(o => usableItem(o) && o.id !== me.id && !SOFT.has(o.kind))
    .map(o => ({ id: o.id, cm: cm(meet(p, solidOf(o, idx))) }))
    .filter(o => o.cm >= 1);
}

/** A door's own directions: `along` its line and `out`, the side its leaf opens to; and where its leaf turns. */
function leafOf(d) {
  const kind = d.opens || 'swing';
  if (kind !== 'swing' && kind !== 'pivot') return null;
  const a = ((Number(d.rot) || 0) * Math.PI) / 180,
    side = d.side === -1 ? -1 : 1,
    end = d.flip ? 1 : -1,
    pivot = kind === 'pivot',
    at = (end * d.w) / (pivot ? 4 : 2),
    along = [Math.cos(a), Math.sin(a)];
  return {
    x: d.x + at * along[0],
    y: d.y + at * along[1],
    shut: [-end * along[0], -end * along[1]],
    out: [side * Math.sin(a), -side * Math.cos(a)],
    front: pivot ? d.w * 0.75 : d.w,
    back: pivot ? d.w * 0.25 : 0, // a pivot door's short end comes in on the other side
  };
}
/** The leaf open by `deg`, a little short of its full length: a piece it only brushes does not stop it. */
function leafAt(l, deg) {
  const t = (deg * Math.PI) / 180,
    dir = [0, 1].map(k => l.shut[k] * Math.cos(t) + l.out[k] * Math.sin(t)),
    from = l.back ? -(l.back - TOUCH) : 0,
    to = l.front - TOUCH,
    mid = (from + to) / 2;
  return {
    x: l.x + dir[0] * mid,
    y: l.y + dir[1] * mid,
    u: dir,
    v: [-dir[1], dir[0]],
    hu: (to - from) / 2,
    hv: LEAF / 2,
  };
}

/** The stretch of a door's line a part stands in front of, between `near` and `far` from the line; null for none. */
function shadow(r, line, near, far) {
  const v = line.o === 'v';
  // the part's outline cut to the band in front of the wall
  let pts = corners(r).map(([x, y]) => (v ? [y, x - line.c] : [x, y - line.c]));
  for (const inside of [p => p[1] - near, p => far - p[1]]) {
    const cut = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i],
        q = pts[(i + 1) % pts.length],
        a = inside(p),
        b = inside(q);
      if (a >= 0) cut.push(p);
      if (a * b < 0) cut.push([0, 1].map(k => p[k] + ((q[k] - p[k]) * a) / (a - b)));
    }
    pts = cut;
  }
  if (!pts.length) return null;
  const at = pts.map(p => p[0]),
    lo = Math.max(line.a, Math.min(...at)),
    hi = Math.min(line.b, Math.max(...at));
  return hi - lo > 0.01 ? [lo, hi] : null;
}
/** The widest free stretch of a line, with the taken ones out of it. */
function widest(line, taken) {
  let free = 0,
    at = line.a;
  for (const [lo, hi] of [...taken].sort((p, q) => p[0] - q[0])) {
    free = Math.max(free, lo - at);
    at = Math.max(at, hi);
  }
  return Math.max(free, line.b - at);
}

/**
 * What is wrong with where the furniture stands: [{ level: 'warning', id, code, msg, ...numbers }], in the shape of
 * core's `validate`, which reports the items this leaves out (no id, no position). Pieces of one group are not tested
 * against each other: they were put together on purpose.
 */
export function fitProblems(house, items) {
  const out = [],
    list = items.filter(
      r => r && r.id != null && TYPES[r.type] && (isWindow(r) || [r.x, r.y, r.w].every(Number.isFinite)),
    ),
    idx = index(list),
    builds = buildLevels(house, list),
    T = wallThickness(house),
    objects = list.filter(usableItem),
    solids = objects.filter(takesRoom).map(o => solidOf(o, idx)),
    // a pot in front of a door stops it as well as a chair does
    standing = [
      ...solids,
      ...objects.filter(o => ['plant', 'bush', 'hedge'].includes(o.kind)).map(o => solidOf(o, idx)),
    ];
  const add = (id, code, msg, data) => out.push({ level: 'warning', id, code, msg, ...data });

  for (let i = 0; i < solids.length; i++)
    for (let k = i + 1; k < solids.length; k++) {
      const p = solids[i],
        q = solids[k];
      if ((p.group && p.group === q.group) || builtIn(p, q)) continue;
      const d = meet(p, q);
      if (d <= TOUCH) continue;
      // told once, on the piece that is easier to move: the smaller one, never a piece of wall
      const size = r => (r.kind === 'wall' ? Infinity : r.whole.hu * r.whole.hv),
        [a, b] = size(p) <= size(q) ? [p, q] : [q, p];
      add(a.id, 'object-overlap', `${cm(d)} cm into ${b.id}: move one of them`, { other: b.id, dist: r3(d) });
    }

  for (const p of solids) {
    if (p.kind === 'wall') continue; // a piece of wall joins the walls
    const b = builds.find(w => w.level === p.level);
    let most = 0;
    for (const w of b ? b.walls : []) {
      if ((w.op && w.op.kind === 'door') || p.z0 >= w.h) continue;
      const [x0, y0, x1, y1] = p.bounds;
      if (w.x0 >= x1 || w.x1 <= x0 || w.y0 >= y1 || w.y1 <= y0) continue;
      most = Math.max(most, into(p.whole, rect(w.x0, w.y0, w.x1, w.y1)));
    }
    if (most > TOUCH)
      add(p.id, 'object-in-wall', `${cm(most)} cm into a wall: place puts it against the wall's face`, {
        dist: r3(most),
      });
  }

  for (const d of list) {
    if (!isDoor(d) || !onPlan(d) || !(d.w > 0)) continue;
    const level = levelOf(d, idx),
      top = doorHeight(d) - 0.05,
      line = doorLine(d),
      reach = d.w + T + STEP_OUT,
      near = standing.filter(
        p =>
          p.level === level &&
          p.z0 < top &&
          p.bounds[0] < d.x + reach &&
          p.bounds[2] > d.x - reach &&
          p.bounds[1] < d.y + reach &&
          p.bounds[3] > d.y - reach,
      );
    const low = p => p.parts.filter(a => a.z0 < top && a.z1 > FLAT);
    const leaf = leafOf(d);
    if (leaf) {
      let stop = null;
      for (let deg = 5; deg <= 90 && !stop; deg += 2.5) {
        const l = leafAt(leaf, deg),
          hit = near.find(p => low(p).some(a => into(a.r, l) > 0.01));
        if (hit) stop = { id: hit.id, deg: Math.floor(deg - 2.5) };
      }
      if (stop && stop.deg < OPENS)
        add(d.id, 'door-hits-object', `it opens only ${stop.deg}°: ${stop.id} is in the way of its leaf`, {
          other: stop.id,
          angle: stop.deg,
        });
    }
    const need = Math.min(PASSAGE, d.w * 0.8);
    let worst = null;
    for (const side of [-1, 1]) {
      const [from, to] = side < 0 ? [-T / 2 - STEP_OUT, -T / 2] : [T / 2, T / 2 + STEP_OUT],
        by = near
          .map(p => ({ id: p.id, at: low(p).flatMap(a => [shadow(a.r, line, from, to)].filter(Boolean)) }))
          .filter(p => p.at.length),
        free = widest(
          line,
          by.flatMap(p => p.at),
        );
      if (free < need - 0.005 && (!worst || free < worst.free)) worst = { free, by: by.map(p => p.id) };
    }
    if (worst)
      add(
        d.id,
        'door-blocked',
        `${worst.by.join(', ')} ${worst.by.length > 1 ? 'leave' : 'leaves'} ${cm(worst.free)} cm of its ${fmt(d.w)} m to walk through`,
        { others: worst.by, free: r3(worst.free) },
      );
  }

  for (const j of list) {
    const room = isWindow(j) && onPlan(j) ? idx[j.room] : null;
    if (!room || !isRoom(room)) continue;
    const line = windowLine(j, room),
      ceiling = ceilingOf(room, house),
      sill = j.sill ?? 0.9,
      t = j.top ?? 2.2,
      top = t < 0 ? ceiling + t : t,
      far = (j.wall || 'x+')[1] === '+';
    if (!line || !(top > sill) || !(line.b > line.a)) continue;
    for (const p of solids) {
      // glass lets the light in, and a shower is a tray and a pipe
      if (p.level !== levelOf(room, idx) || ['glass', 'shower'].includes(p.kind)) continue;
      const s = shadow(p.whole, line, far ? -0.3 : -0.01, far ? 0.01 : 0.3),
        up = Math.min(p.z1, top) - Math.max(p.z0, sill);
      if (!s || up <= 0) continue;
      const share = ((s[1] - s[0]) * up) / ((line.b - line.a) * (top - sill));
      if (share >= 0.5)
        add(p.id, 'window-covered', `it stands in front of ${Math.round(share * 100)}% of window ${j.id}`, {
          other: j.id,
          share: r3(share),
        });
    }
  }
  return out;
}
