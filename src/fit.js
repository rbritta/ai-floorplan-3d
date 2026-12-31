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
  index,
  insideOf,
  isDoor,
  isDrawn,
  isFreeWindow,
  isObject,
  isRoom,
  isWall,
  isWindow,
  levelOf,
  namedWayUp,
  onPlan,
  openingPlace,
  r3,
  wallThickness,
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

/**
 * The stretch of an opening a part stands in front of, between `near` and `far` from its line, measured along it from
 * its middle; null for none. Across, above 0 is the side to the right of someone going the way of its rot.
 */
function shadow(r, at, near, far) {
  const a = (at.rot * Math.PI) / 180,
    cos = Math.cos(a),
    sin = Math.sin(a);
  // the part's outline cut to the band in front of the wall
  let pts = corners(r).map(([x, y]) => [(x - at.x) * cos + (y - at.y) * sin, -(x - at.x) * sin + (y - at.y) * cos]);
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
  const along = pts.map(p => p[0]),
    lo = Math.max(-at.w / 2, Math.min(...along)),
    hi = Math.min(at.w / 2, Math.max(...along));
  return hi - lo > 0.01 ? [lo, hi] : null;
}
/** How much of an opening (openingPlace) the box of an item stands in front of, up to `reach` from its line, in metres. */
export function inFrontOf(item, at, reach) {
  const s = shadow(rect(...box(item)), at, -reach, reach);
  return s ? s[1] - s[0] : 0;
}
/** The widest free stretch of an opening `w` wide, with the taken ones out of it. */
function widest(w, taken) {
  let free = 0,
    at = -w / 2;
  for (const [lo, hi] of [...taken].sort((p, q) => p[0] - q[0])) {
    free = Math.max(free, lo - at);
    at = Math.max(at, hi);
  }
  return Math.max(free, w / 2 - at);
}
/** A cell of a drawn wall as a rectangle that goes the way of the wall there. */
function cellRect(c) {
  let way = [1, 0],
    long = 0;
  c.pts.forEach((p, i) => {
    const q = c.pts[(i + 1) % c.pts.length],
      l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if ((c.tags[i] === 'left' || c.tags[i] === 'right') && l > long) {
      long = l;
      way = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    }
  });
  const v = [-way[1], way[0]],
    a = c.pts.map(p => p[0] * way[0] + p[1] * way[1]),
    b = c.pts.map(p => p[0] * v[0] + p[1] * v[1]),
    mid = l => (Math.min(...l) + Math.max(...l)) / 2,
    half = l => (Math.max(...l) - Math.min(...l)) / 2;
  return {
    x: mid(a) * way[0] + mid(b) * v[0],
    y: mid(a) * way[1] + mid(b) * v[1],
    u: way,
    v,
    hu: half(a),
    hv: half(b),
  };
}

/** A plain box from the floor that passes the ceiling by this much is a chimney or a shaft, not a mistake. */
const THROUGH = 0.5;

/**
 * What is wrong with where the furniture stands: [{ level: 'warning', id, code, msg, ...numbers }], in the shape of
 * core's `validate`, which reports the items this leaves out (no id, no position). Pieces of one group are not tested
 * against each other: they were put together on purpose.
 */
export function fitProblems(house, items) {
  const out = [],
    list = items.filter(
      r => r && r.id != null && TYPES[r.type] && (isWindow(r) || isWall(r) || [r.x, r.y, r.w].every(Number.isFinite)),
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
    if (p.kind === 'wall' || p.kind === 'mezzanine') continue; // a piece of wall joins the walls, and so does a slab
    const b = builds.find(w => w.level === p.level);
    let most = 0;
    for (const w of b ? b.walls : []) {
      if ((w.op && w.op.kind === 'door') || p.z0 >= w.h) continue;
      const [x0, y0, x1, y1] = p.bounds;
      if (w.x0 >= x1 || w.x1 <= x0 || w.y0 >= y1 || w.y1 <= y0) continue;
      most = Math.max(most, into(p.whole, rect(w.x0, w.y0, w.x1, w.y1)));
    }
    for (const w of b && b.drawn ? b.drawn.walls : [])
      for (const c of w.cells)
        if (c.spans.some(s => Math.max(...s.hi) > p.z0 + 0.01 && Math.min(...s.lo) < p.z1 - 0.01))
          most = Math.max(most, into(p.whole, cellRect(c)));
    if (most > TOUCH)
      add(p.id, 'object-in-wall', `${cm(most)} cm into a wall: place puts it against the wall's face`, {
        dist: r3(most),
      });
  }

  // a piece that goes through the ceiling of the room it stands in: a wrong z or height (4.3 for a wardrobe at
  // z 2 under 3 m), which nothing shows until someone looks at the 3D. The smaller room wins, as in an L
  const rooms = list
    .filter(r => isRoom(r) && onPlan(r) && [r.x, r.y, r.w, r.h].every(Number.isFinite))
    .sort((a, b) => a.w * a.h - b.w * b.h);
  for (const p of solids) {
    const o = idx[p.id];
    // a piece of wall rises as far as it is told to (a parapet, a gable), and stairs go on to the floor above
    if (p.kind === 'wall' || p.kind === 'steps' || namedWayUp(o)) continue;
    const room = rooms.find(r => levelOf(r, idx) === p.level && insideOf(r, o.x, o.y));
    if (!room || room.vaulted) continue; // outdoors, or under the roof itself
    const ceiling = ceilingOf(room, house);
    // what stands on the slab or on the roof (a water tank) is over the room, not in it
    if (p.z0 >= ceiling - 0.02) continue;
    // a plain box that rises from the floor to well past the ceiling goes through it on purpose: a chimney, a shaft
    if ((!o.kind || o.kind === 'box') && p.z0 <= 0.02 && p.z1 >= ceiling + THROUGH) continue;
    if (p.z1 > ceiling + 0.02)
      add(
        p.id,
        'object-above-ceiling',
        `its top is at ${fmt(p.z1)} m, above the ceiling of ${room.id} (${fmt(ceiling)} m): check its z and its height`,
        { other: room.id, dist: r3(p.z1 - ceiling) },
      );
  }

  for (const d of list) {
    if (!isDoor(d) || !onPlan(d) || !(d.w > 0)) continue;
    const level = levelOf(d, idx),
      top = doorHeight(d) - 0.05,
      at = openingPlace(d),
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
          .map(p => ({ id: p.id, at: low(p).flatMap(a => [shadow(a.r, at, from, to)].filter(Boolean)) }))
          .filter(p => p.at.length),
        free = widest(
          d.w,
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
    if (!isWindow(j) || !onPlan(j)) continue;
    const free = isFreeWindow(j),
      room = free ? null : idx[j.room];
    if (!free && (!room || !isRoom(room))) continue;
    const at = openingPlace(j, room),
      ceiling = room ? ceilingOf(room, house) : (house.defaults || {}).ceilingHeight || 2.8,
      sill = j.sill ?? 0.9,
      t = j.top ?? 2.2,
      top = t < 0 ? ceiling + t : t;
    if (!at || !(top > sill) || !(at.w > 0)) continue;
    // the side the room is on; a window by itself may be covered from either
    const wall = j.wall || 'x+',
      sides = free ? [-1, 1] : [(wall[1] === '+') === (wall[0] === 'y') ? -1 : 1],
      half = free || isDrawn(room) ? T / 2 : 0;
    for (const p of solids) {
      // glass lets the light in, and a shower is a tray and a pipe
      if (p.level !== levelOf(j, idx) || ['glass', 'shower'].includes(p.kind)) continue;
      const up = Math.min(p.z1, top) - Math.max(p.z0, sill);
      if (up <= 0) continue;
      const wide = Math.max(
          ...sides.map(k => {
            const s = shadow(p.whole, at, k < 0 ? -0.3 - half : -0.01, k < 0 ? 0.01 : 0.3 + half);
            return s ? s[1] - s[0] : 0;
          }),
        ),
        share = (wide * up) / (at.w * (top - sill));
      if (share >= 0.5)
        add(p.id, 'window-covered', `it stands in front of ${Math.round(share * 100)}% of window ${j.id}`, {
          other: j.id,
          share: r3(share),
        });
    }
  }
  return out;
}
