// Boxes, L shapes and areas of items, finish defaults, doors and windows as lines, objects turned together.
// Part of the core: no DOM and no disk access. It runs in the browser (plan editor and 3D) and in Node
// (CLI, server, tests); import it through core.js.

import { heightOf } from './furniture.js';
import { inPolygon, signedArea } from './walls.js';
import {
  WALLS,
  index,
  isArea,
  isDoor,
  isFreeWindow,
  isObject,
  isOutdoor,
  isRoom,
  levelOf,
  onPlan,
  r3,
  r6,
} from './items.js';
import { fitted, isPoints, outlineOf } from './fields.js';

/** Rotation normalised to 0..179, to know whether width and length swap axes. */
export const rot180 = item => (((item.rot || 0) % 180) + 180) % 180;
export const straight = item => {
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
export const sizeOf = item =>
  item.w * item.h * (isPoints(item.points) ? Math.abs(signedArea(fitted({ ...item, w: 1, h: 1 }))) : 1);
export const shaped = item => isPoints(item.points);
/** L-shaped rooms: the smaller item cuts the larger one (on a tie, the larger id cuts). */
export const cuts = (cutter, item) => {
  const a = sizeOf(cutter),
    b = sizeOf(item);
  return a < b - 1e-9 || (Math.abs(a - b) < 1e-9 && String(cutter.id) > String(item.id));
};
export const sameLevel = (a, b, byId) => levelOf(a, byId) === levelOf(b, byId);
export const inBox = ([x0, y0, x1, y1], x, y, m = 0) => x >= x0 - m && x <= x1 + m && y >= y0 - m && y <= y1 + m;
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
export function sampled([x0, y0, x1, y1], fn) {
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
export function rectUnion(boxes) {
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
