// Drawn walls: the ones that are items of their own (`type: "wall"`), from one point to another at any angle, straight
// or curved, each side with its own finish. No DOM and no disk access: the pages load this file too, through the core.
//
// A wall is a centre line with a thickness. From there:
//  1. path      the centre line as points (a curve becomes short straight pieces);
//  2. joints    where ends meet, each wall is cut so that their faces meet in one edge (a mitre);
//  3. cells     the wall seen from above, as convex pieces;
//  4. openings  each cell is split by the sides of the doors and windows, and what is left of its height is kept;
//  5. faces     what the 3D draws: each face with its side, its corners and where a picture on it falls, in metres.
//
// Sides are named for someone walking from `from` to `to`: `left` and `right`. y grows down the plan, so walking
// along x+ the right side is the one that looks to y+.

/** Ends closer than this meet (5 mm). */
export const JOINT = 0.005;
const EPS = 1e-6,
  THIN = 0.001;
const RAD = Math.PI / 180;

const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const isPoint = p => Array.isArray(p) && p.length === 2 && p.every(v => typeof v === 'number' && Number.isFinite(v));
/** A wall that can be drawn: two ends that are not the same point. */
export const goodWall = w =>
  !!w && isPoint(w.from) && isPoint(w.to) && Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1]) > THIN;

/** Signed area of a polygon: above 0 when its points go clockwise on the plan (y down). */
export const signedArea = pts => {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i],
      [bx, by] = pts[(i + 1) % pts.length];
    s += ax * by - bx * ay;
  }
  return s / 2;
};
/** Whether a point is inside a polygon of any shape (even-odd). */
export function inPolygon(pts, x, y) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[i],
      [bx, by] = pts[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}
/** Whether two sides of a polygon cross each other: an outline drawn as a bow tie has no clear inside. */
export function crossesItself(pts) {
  const n = pts.length,
    side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < n; i++)
    for (let k = i + 2; k < n; k++) {
      if (i === 0 && k === n - 1) continue; // neighbours round the end
      const [a, b, c, d] = [pts[i], pts[i + 1], pts[k], pts[(k + 1) % n]];
      if (side(a, b, c) * side(a, b, d) < -1e-12 && side(c, d, a) * side(c, d, b) < -1e-12) return true;
    }
  return false;
}

// ---------- 1. the centre line ----------

/**
 * The centre line of a wall: { pts, at, angle, length }. `at` is how far along the wall each point is and `angle` the
 * way the wall goes there (radians, clockwise on the plan). `arc` is how many degrees the wall turns from one end to
 * the other, clockwise when above 0; its middle is off the straight line between the ends by at most 2 mm per piece.
 */
export function wallPath(w) {
  const [ax, ay] = w.from,
    [bx, by] = w.to,
    chord = Math.hypot(bx - ax, by - ay),
    dir = Math.atan2(by - ay, bx - ax),
    turn = Math.max(-350, Math.min(350, num(w.arc, 0))) * RAD;
  if (Math.abs(turn) < 0.002)
    return { pts: [w.from.slice(), w.to.slice()], at: [0, chord], angle: [dir, dir], length: chord };
  const radius = chord / 2 / Math.sin(Math.abs(turn) / 2),
    length = radius * Math.abs(turn),
    step = 2 * Math.acos(Math.max(0, 1 - 0.002 / radius)),
    n = Math.max(4, Math.min(96, Math.ceil(Math.abs(turn) / step))),
    start = dir - turn / 2,
    k = turn / length;
  const pts = [],
    at = [],
    angle = [];
  for (let i = 0; i <= n; i++) {
    const a = start + (turn * i) / n;
    pts.push([ax + (Math.sin(a) - Math.sin(start)) / k, ay + (Math.cos(start) - Math.cos(a)) / k]);
    at.push((length * i) / n);
    angle.push(a);
  }
  pts[n] = w.to.slice(); // exactly there, or the joint with the next wall would open
  return { pts, at, angle, length };
}

// ---------- 2. joints ----------

/**
 * The ends that meet, in groups: [[{ wall, end }]]. `list` is [{ path }]; an end alone is not in any group.
 */
function meetings(list) {
  const ends = [];
  list.forEach((w, i) => {
    const n = w.path.pts.length - 1;
    ends.push({ wall: i, end: 0, p: w.path.pts[0], a: w.path.angle[0] });
    ends.push({ wall: i, end: 1, p: w.path.pts[n], a: w.path.angle[n] + Math.PI });
  });
  const groups = [];
  for (const e of ends) {
    const g = groups.find(q => Math.hypot(q[0].p[0] - e.p[0], q[0].p[1] - e.p[1]) <= JOINT);
    if (g) g.push(e);
    else groups.push([e]);
  }
  return groups;
}
const right = a => [-Math.sin(a), Math.cos(a)];

/**
 * Where the two faces of each wall end: { [wall]: [{ left, right, others }, { left, right, others }] } for its two
 * ends. `half(i, side)` is how far the face is from the centre line. Going round a joint, the face of one wall ends
 * where it meets the facing one of the next; two that go the same way, or meet at a very sharp angle, are cut square.
 */
function joints(list, half) {
  const out = list.map(() => [null, null]);
  for (const g of meetings(list)) {
    const turn = e => ((e.a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    // looking from the joint into the wall, its right side is the wall's own right only at its first end
    const halfOf = (e, side) => half(e.wall, (e.end === 0) === (side === 'right') ? 'right' : 'left');
    const foot = (e, side) => {
      const s = side === 'right' ? 1 : -1,
        n = right(e.a);
      return [e.p[0] + s * n[0] * halfOf(e, side), e.p[1] + s * n[1] * halfOf(e, side)];
    };
    const corner = (e, side) => {
      let best = null,
        gap = Infinity;
      for (const o of g) {
        if (o === e) continue;
        const d = side === 'right' ? turn({ a: o.a - e.a }) : turn({ a: e.a - o.a });
        // the same way (two walls drawn one over the other) is no neighbour
        if (d < 0.05 || d > 2 * Math.PI - 0.05) continue;
        if (d < gap - 1e-9) {
          gap = d;
          best = o;
        }
      }
      const p = foot(e, side);
      if (!best) return p;
      const q = foot(best, side === 'right' ? 'left' : 'right'),
        [ux, uy] = [Math.cos(e.a), Math.sin(e.a)],
        [vx, vy] = [Math.cos(best.a), Math.sin(best.a)],
        cross = ux * vy - uy * vx;
      if (Math.abs(cross) < 0.05) return p; // one goes on from the other
      const t = ((q[0] - p[0]) * vy - (q[1] - p[1]) * vx) / cross,
        x = [p[0] + ux * t, p[1] + uy * t],
        most = 5 * Math.max(halfOf(e, side), half(best.wall, 'left'), half(best.wall, 'right'));
      return Math.hypot(x[0] - e.p[0], x[1] - e.p[1]) > most ? p : x;
    };
    for (const e of g) {
      const l = corner(e, 'left'),
        r = corner(e, 'right');
      out[e.wall][e.end] = {
        left: e.end === 0 ? l : r,
        right: e.end === 0 ? r : l,
        others: g.filter(o => o !== e).map(o => o.wall),
      };
    }
  }
  return out;
}

// ---------- 3. cells ----------
// A cell is a convex piece of the wall seen from above: `pts` [[x, y]], `u` how far along the wall each point is, and
// `tags`, what the side from each point to the next is: 'left', 'right', 'end' (of the wall), 'in' (between two cells
// of a curve, never seen) or 'cut' (the side of an opening). Cut in halves (see strip) it also has the `side` it is of.

/** Cells between two faces of a wall, given their points along it. `ends` are the points in the middle of the joint. */
function strip(L, R, uL, uR, tagL, tagR, ends) {
  const out = [],
    n = L.length - 1;
  for (let k = 0; k < n; k++) {
    const pts = [L[k], L[k + 1]],
      u = [uL[k], uL[k + 1]],
      tags = [tagL];
    if (k === n - 1 && ends) {
      tags.push('end');
      pts.push(ends[1].p);
      u.push(ends[1].u);
    }
    tags.push(k === n - 1 ? 'end' : 'in');
    pts.push(R[k + 1], R[k]);
    u.push(uR[k + 1], uR[k]);
    tags.push(tagR);
    if (k === 0 && ends) {
      tags.push('end');
      pts.push(ends[0].p);
      u.push(ends[0].u);
    }
    tags.push(k === 0 ? 'end' : 'in');
    out.push(tidy({ pts, u, tags }));
  }
  return out.filter(Boolean);
}
/** The same cells, each cut in two along the centre line: the paint of a side goes round the corner up to there. */
function halves(L, M, R, uL, uM, uR) {
  const out = [],
    n = M.length - 1;
  for (let k = 0; k < n; k++) {
    const [first, last] = [k === 0 ? 'end' : 'in', k === n - 1 ? 'end' : 'in'];
    out.push(
      tidy({
        side: 'left',
        pts: [L[k], L[k + 1], M[k + 1], M[k]],
        u: [uL[k], uL[k + 1], uM[k + 1], uM[k]],
        tags: ['left', last, 'in', first],
      }),
      tidy({
        side: 'right',
        pts: [M[k], M[k + 1], R[k + 1], R[k]],
        u: [uM[k], uM[k + 1], uR[k + 1], uR[k]],
        tags: ['in', last, 'right', first],
      }),
    );
  }
  return out.filter(Boolean);
}
/** A cell without repeated points, going clockwise on the plan; null when nothing is left of it. */
function tidy(c) {
  const side = c.side ? { side: c.side } : {},
    pts = [],
    u = [],
    tags = [];
  c.pts.forEach((p, i) => {
    const q = c.pts[(i + 1) % c.pts.length];
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-5) return;
    pts.push(p);
    u.push(c.u[i]);
    tags.push(c.tags[i]);
  });
  const a = pts.length > 2 ? signedArea(pts) : 0;
  if (Math.abs(a) < 1e-7) return null;
  if (a > 0) return { ...side, pts, u, tags };
  // turned round, the side that left a point is the one that reaches it
  const n = pts.length,
    back = [...Array(n).keys()].reverse();
  return { ...side, pts: back.map(i => pts[i]), u: back.map(i => u[i]), tags: back.map(i => tags[(i - 1 + n) % n]) };
}
/** Cuts a cell along the line where f is 0: [the part where f < 0, the part where f > 0], either may be null. */
function split(c, f, tag = 'cut') {
  const d = c.pts.map(f);
  if (d.every(v => v <= EPS)) return [c, null];
  if (d.every(v => v >= -EPS)) return [null, c];
  const part = keep => {
    const pts = [],
      u = [],
      tags = [],
      n = c.pts.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n,
        a = d[i] * keep,
        b = d[j] * keep;
      if (a >= 0) {
        pts.push(c.pts[i]);
        u.push(c.u[i]);
        tags.push(c.tags[i]);
      }
      if ((a > 0 && b < 0) || (a < 0 && b > 0)) {
        const t = a / (a - b);
        pts.push([c.pts[i][0] + (c.pts[j][0] - c.pts[i][0]) * t, c.pts[i][1] + (c.pts[j][1] - c.pts[i][1]) * t]);
        u.push(c.u[i] + (c.u[j] - c.u[i]) * t);
        // leaving the kept part the new side is the cut; coming back in, it is the old one going on
        tags.push(a > 0 ? tag : c.tags[i]);
      } else if (a === 0 && b < 0) tags[tags.length - 1] = tag;
    }
    return pts.length > 2 ? tidy({ side: c.side, pts, u, tags }) : null;
  };
  return [part(-1), part(1)];
}

// ---------- 4. openings ----------

/**
 * The outline of an opening that is not a rectangle, cut into upright strips: [{ t0, t1, gaps: [[lo0, lo1, hi0,
 * hi1]] }], t across the opening and the heights as parts of it, from 0 to 1. Between two corners every side of the
 * outline is a straight line, so the strips are exact.
 */
export function openingStrips(cut) {
  if (!Array.isArray(cut) || cut.length < 3) return [{ t0: 0, t1: 1, gaps: [[0, 0, 1, 1]] }];
  const ts = [...new Set(cut.map(p => Math.round(p[0] * 1e6) / 1e6))].sort((a, b) => a - b),
    out = [];
  for (let i = 1; i < ts.length; i++) {
    const [t0, t1] = [ts[i - 1], ts[i]],
      m = (t0 + t1) / 2;
    if (t1 - t0 < 1e-5) continue;
    const at = [];
    cut.forEach((p, k) => {
      const q = cut[(k + 1) % cut.length],
        [a, b] = p[0] < q[0] ? [p, q] : [q, p];
      if (!(a[0] < m && b[0] > m)) return;
      const v = t => a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
      at.push([v(t0), v(t1)]);
    });
    at.sort((p, q) => p[0] + p[1] - q[0] - q[1]);
    const gaps = [];
    for (let k = 0; k + 1 < at.length; k += 2) gaps.push([at[k][0], at[k][1], at[k + 1][0], at[k + 1][1]]);
    if (gaps.length) out.push({ t0, t1, gaps });
  }
  return out;
}
/** What is left of the heights of a cell once a gap is taken: the wall below it and the wall above it. */
function without(spans, lo, hi) {
  const out = [];
  for (const s of spans) {
    const under = {
        lo: s.lo,
        hi: s.hi.map((v, i) => Math.max(s.lo[i], Math.min(v, lo[i]))),
        ...(s.top && s.hi.every((v, i) => v <= lo[i]) ? { top: true } : {}),
      },
      over = {
        lo: s.lo.map((v, i) => Math.min(s.hi[i], Math.max(v, hi[i]))),
        hi: s.hi,
        ...(s.top ? { top: true } : {}),
      };
    for (const p of [under, over]) if (p.hi.some((v, i) => v - p.lo[i] > THIN)) out.push(p);
  }
  return out;
}

/**
 * Cuts the openings out of cells. Each opening is { x, y, rot, w, reach, bot, top, cut }: a box `w` wide along `rot`
 * that takes the walls going its way (up to 45° off) whose body is within `reach` of its line. Cells come back with
 * `spans` ([{ lo, hi }], heights at each of their points) and `gaps`, what the openings took: { op (the place of the
 * opening in the list), lo, hi } with the heights as functions of a point. `touched(op, from, to)` hears where, across
 * an opening, there was a wall.
 */
function carve(cells, openings, topAt, touched = () => {}) {
  let list = cells.map(c => ({ ...c, gaps: [] }));
  openings.forEach((o, k) => {
    const cos = Math.cos(o.rot * RAD),
      sin = Math.sin(o.rot * RAD),
      along = p => (p[0] - o.x) * cos + (p[1] - o.y) * sin,
      across = p => -(p[0] - o.x) * sin + (p[1] - o.y) * cos,
      half = o.w / 2;
    const next = [];
    for (const c of list) {
      const away = c.pts.map(along);
      if (Math.min(...away) >= half - EPS || Math.max(...away) <= -half + EPS || !goesWith(c, cos, sin)) {
        next.push(c);
        continue;
      }
      const [before, rest] = split(c, p => along(p) + half),
        [mid, after] = rest ? split(rest, p => along(p) - half) : [null, null];
      const v = mid ? mid.pts.map(across) : [];
      if (!mid || Math.min(...v) > o.reach || Math.max(...v) < -o.reach) {
        next.push(c);
        continue;
      }
      for (const p of [before, after]) if (p) next.push({ ...p, gaps: c.gaps });
      const t = mid.pts.map(along);
      touched(k, Math.min(...t), Math.max(...t));
      // an opening of another shape goes on in upright strips
      let left = mid;
      for (const s of o.strips) {
        if (!left) break;
        const [skip, on] = split(left, p => along(p) + half - s.t0 * o.w);
        if (skip) next.push({ ...skip, gaps: c.gaps });
        const [here, more] = on ? split(on, p => along(p) + half - s.t1 * o.w) : [null, null];
        left = more;
        if (!here) continue;
        const height = (a, b) => p => {
          const q = Math.max(0, Math.min(1, ((along(p) + half) / o.w - s.t0) / (s.t1 - s.t0)));
          return o.bot + (o.top - o.bot) * (a + (b - a) * q);
        };
        next.push({
          ...here,
          gaps: [...c.gaps, ...s.gaps.map(g => ({ op: k, lo: height(g[0], g[1]), hi: height(g[2], g[3]) }))],
        });
      }
      if (left) next.push({ ...left, gaps: c.gaps });
    }
    list = next;
  });
  return list.map(c => {
    const top = c.u.map(topAt);
    let spans = [{ lo: top.map(() => 0), hi: top, top: true }];
    for (const g of c.gaps) spans = without(spans, c.pts.map(g.lo), c.pts.map(g.hi));
    return { ...c, spans };
  });
}
/** Whether a cell runs the way of an opening, up to 45° off. */
function goesWith(c, cos, sin) {
  let best = 0,
    way = null;
  c.pts.forEach((p, i) => {
    if (c.tags[i] !== 'left' && c.tags[i] !== 'right') return;
    const q = c.pts[(i + 1) % c.pts.length],
      l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l > best) {
      best = l;
      way = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    }
  });
  return !!way && Math.abs(way[0] * cos + way[1] * sin) > 0.7;
}

// ---------- the walls of a level ----------

/**
 * The drawn walls of one level with their joints and openings.
 *
 * `walls` are the wall items; `openings` are { id, x, y, rot, w, reach, bot, top, cut } (metres, degrees); `house`
 * gives what a wall does not say: { thickness, height }.
 * Returns { walls, openings }: each wall { id, item, path, thickness, height: [at its start, at its end], outline,
 * cells, halves(), skirting }, and for each opening id { cover (the share of its width that has a wall), walls (ids) }.
 * `halves()` gives the cells cut along the centre line, each with its `side`: what the 3D paints.
 */
export function buildWalls(walls, openings = [], house = {}) {
  const list = walls.filter(goodWall).map(item => {
    const height = num(item.height, house.height || 2.8);
    return {
      id: item.id,
      item,
      path: wallPath(item),
      thickness: num(item.thickness, house.thickness || 0.15),
      height: [height, num(item.heightTo, height)],
    };
  });
  const board = (w, side) => {
    const b = w.item[side === 'left' ? 'skirtingLeft' : 'skirtingRight'];
    return b && num(b.height, 0) > 0
      ? { height: b.height, thickness: num(b.thickness, 0.01), material: b.material }
      : null;
  };
  const ops = openings.map(o => ({ ...o, rot: num(o.rot, 0), strips: openingStrips(o.cut) })),
    found = ops.map(() => ({ spans: [], walls: new Set() }));
  const inner = joints(list, i => list[i].thickness / 2),
    boards = list.some(w => board(w, 'left') || board(w, 'right')),
    // the faces of the skirting boards meet at the corners too: the same joints, further out
    outer = boards
      ? joints(list, (i, side) => list[i].thickness / 2 + (board(list[i], side) || { thickness: 0 }).thickness)
      : null;
  list.forEach((w, i) => {
    const { pts, at, angle, length } = w.path,
      n = pts.length - 1,
      topAt = u => w.height[0] + ((w.height[1] - w.height[0]) * Math.max(0, Math.min(length, u))) / length;
    // how far along the wall a corner of a joint is
    const along = (p, end) => {
      const a = angle[end ? n : 0],
        q = pts[end ? n : 0];
      return (end ? length : 0) + (p[0] - q[0]) * Math.cos(a) + (p[1] - q[1]) * Math.sin(a);
    };
    const face = (corners, side, d) => {
      const s = side === 'right' ? 1 : -1,
        P = pts.map((p, k) => {
          const r = right(angle[k]);
          return [p[0] + s * r[0] * d, p[1] + s * r[1] * d];
        }),
        U = at.slice();
      P[0] = corners[0][side];
      P[n] = corners[1][side];
      U[0] = along(P[0], 0);
      U[n] = along(P[n], 1);
      // on a curve a corner may come after the next points: they go with it
      for (let k = 1; k < n && U[k] < U[0]; k++) [P[k], U[k]] = [P[0], U[0]];
      for (let k = n - 1; k > 0 && U[k] > U[n]; k--) [P[k], U[k]] = [P[n], U[n]];
      return [P, U];
    };
    const half = w.thickness / 2,
      [L, uL] = face(inner[i], 'left', half),
      [R, uR] = face(inner[i], 'right', half),
      middle = [
        { p: pts[0], u: 0 },
        { p: pts[n], u: length },
      ];
    w.outline = [...L, ...(inner[i][1].others.length > 1 ? [pts[n]] : []), ...[...R].reverse()];
    if (inner[i][0].others.length > 1) w.outline.push(pts[0]);
    // where three walls or more meet, each goes to the middle of the joint; elsewhere it is on the line anyway
    w.cells = carve(strip(L, R, uL, uR, 'left', 'right', middle), ops, topAt, (k, a, b) => {
      found[k].spans.push([a, b]);
      found[k].walls.add(w.id);
    });
    w.halves = () => carve(halves(L, pts, R, uL, at, uR), ops, topAt);
    // an end against another wall at least as high is never seen
    w.capped = [0, 1].map(e => {
      const o = inner[i][e].others.map(k => {
        const x = list[k],
          near = Math.hypot(x.path.pts[0][0] - pts[e ? n : 0][0], x.path.pts[0][1] - pts[e ? n : 0][1]) <= JOINT;
        return x.height[near ? 0 : 1];
      });
      return !o.length || Math.max(...o) < w.height[e] - THIN;
    });
    w.skirting = [];
    for (const side of ['left', 'right']) {
      const b = board(w, side);
      if (!b) continue;
      const [F, uF] = face(outer[i], side, half + b.thickness),
        cells =
          side === 'left' ? strip(F, L, uF, uL, 'left', 'back', null) : strip(R, F, uR, uF, 'back', 'right', null);
      w.skirting.push({
        side,
        material: b.material,
        cells: carve(cells, ops, u => Math.min(b.height, topAt(u))),
      });
    }
  });
  return {
    walls: list,
    openings: Object.fromEntries(
      ops.map((o, k) => [
        o.id,
        {
          cover: Math.min(1, covered(found[k].spans) / (o.w || 1)),
          walls: [...found[k].walls],
        },
      ]),
    ),
  };
}
/** The length covered by stretches that may lie over each other. */
function covered(spans) {
  let total = 0,
    end = -Infinity;
  for (const [a, b] of spans.slice().sort((p, q) => p[0] - q[0])) {
    if (b <= end) continue;
    total += b - Math.max(a, end);
    end = b;
  }
  return total;
}

// ---------- 5. faces ----------

/**
 * The faces of cells with their heights, for the 3D: calls face(tag, corners, uv, side) with corners [[x, y, height]] in the
 * order that looks outwards in the 3D page (x, height, y) and uv in metres, as a picture hung on that face is seen
 * from in front of it. Tags: 'left', 'right', 'end', 'cut' (the sides of an opening), 'top', 'sill' (the top of the
 * wall under a window) and 'under' (the bottom of the wall over a door); `side` is the half it is of, in cells cut in
 * halves.
 * `most` is the greatest height drawn (the view with low walls).
 */
export function cellFaces(cells, { length = 0, capped = [true, true], most = Infinity } = {}, face) {
  // a picture on a side starts at its corner on the `from` end: where each side begins along the wall
  const from = { left: Infinity, right: Infinity };
  for (const c of cells)
    c.tags.forEach((t, i) => {
      if (t in from) from[t] = Math.min(from[t], c.u[i], c.u[(i + 1) % c.u.length]);
    });
  for (const c of cells) {
    const n = c.pts.length;
    for (const s of c.spans) {
      const lo = s.lo.map(v => Math.min(v, most)),
        hi = s.hi.map(v => Math.min(v, most));
      if (!hi.some((v, i) => v - lo[i] > THIN)) continue;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n,
          tag = c.tags[i];
        if (tag === 'in' || tag === 'back') continue;
        if (tag === 'end' && !capped[(c.u[i] + c.u[j]) / 2 > length / 2 ? 1 : 0]) continue;
        const [a, b] = [c.pts[i], c.pts[j]],
          // seen from in front, the left side runs back to its start; across the end of a wall or the side of an
          // opening, a picture starts at the corner
          along = u => (tag === 'left' ? from.left - u : u - from.right),
          [ua, ub] = tag in from ? [along(c.u[i]), along(c.u[j])] : [Math.hypot(a[0] - b[0], a[1] - b[1]), 0];
        face(
          tag,
          [
            [...a, lo[i]],
            [...a, hi[i]],
            [...b, hi[j]],
            [...b, lo[j]],
          ],
          [
            [ua, lo[i]],
            [ua, hi[i]],
            [ub, hi[j]],
            [ub, lo[j]],
          ],
          c.side,
        );
      }
      const flat = z => [c.pts.map((p, i) => [...p, z[i]]), c.pts.map(p => [p[0], -p[1]])],
        [up, uv] = flat(hi);
      face(s.top || hi.some(v => v >= most) ? 'top' : 'sill', up.reverse(), uv.reverse(), c.side);
      if (lo.some(v => v > THIN)) face('under', ...flat(lo), c.side);
    }
  }
}
/** What an opening took from cells, as cells of their own as high as the gap: where its glass goes. */
export const gapCells = (cells, op) =>
  cells.flatMap(c =>
    c.gaps.filter(g => g.op === op).map(g => ({ ...c, spans: [{ lo: c.pts.map(g.lo), hi: c.pts.map(g.hi) }] })),
  );
