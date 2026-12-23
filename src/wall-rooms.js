// The rooms that drawn walls close: for a plan that has walls and no rooms. No disk access.
//
// The centre lines are cut where they meet and cross, what leads nowhere is dropped, and each area left between them
// is a room, brought in by half the thickness of the walls around it.
import { goodWall, wallPath, signedArea, JOINT } from './walls.js';

const REACH = 0.1; // a gap nobody fits through, between an end and the face of another wall, is closed
const SMALLEST = 0.5; // m²: less is the space between two walls, not a room

/** The point of the segment a-b closest to p: { at, far }. */
function closest(a, b, p) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]],
    l = dx * dx + dy * dy,
    t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0,
    at = [a[0] + t * dx, a[1] + t * dy];
  return { at, far: Math.hypot(p[0] - at[0], p[1] - at[1]) };
}
/** Where two segments cross, or null. */
function crossing(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]],
    s = [d[0] - c[0], d[1] - c[1]],
    k = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(k) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / k,
    u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / k;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + t * r[0], a[1] + t * r[1]] : null;
}

/** An outline brought in by `half` of each side (points clockwise on the plan, sides[i] from point i to the next). */
function broughtIn(pts, sides) {
  const n = pts.length,
    lines = pts.map((a, i) => {
      const b = pts[(i + 1) % n],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]),
        d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l],
        // the inside of a clockwise outline (y down) is on the right of each side
        by = [-d[1] * sides[i], d[0] * sides[i]];
      return { a: [a[0] + by[0], a[1] + by[1]], b: [b[0] + by[0], b[1] + by[1]], d };
    }),
    out = [];
  lines.forEach((line, i) => {
    const before = lines.at(i - 1),
      k = before.d[0] * line.d[1] - before.d[1] * line.d[0];
    // going straight on: the end of one side and the start of the next, a step apart where the thickness changes
    if (Math.abs(k) < 0.02) return void out.push(before.b, line.a);
    const t = ((line.a[0] - before.a[0]) * line.d[1] - (line.a[1] - before.a[1]) * line.d[0]) / k;
    out.push([before.a[0] + t * before.d[0], before.a[1] + t * before.d[1]]);
  });
  return out;
}

/**
 * The outlines of the rooms closed by the walls of one level: [[x, y], …] each, along the faces of the walls.
 * `thickness` is that of a wall that does not say.
 */
export function roomsOf(walls, thickness = 0.15) {
  const list = walls.filter(goodWall).map(w => ({ pts: wallPath(w).pts, half: (w.thickness ?? thickness) / 2 })),
    lines = []; // { a, b, half }
  list.forEach((w, i) => {
    for (let k = 0; k + 1 < w.pts.length; k++) lines.push({ a: w.pts[k], b: w.pts[k + 1], half: w.half });
    // an end drawn up to the face of another wall goes on to its centre line
    for (const end of [w.pts[0], w.pts.at(-1)]) {
      let best = null;
      list.forEach((o, j) => {
        if (j === i) return;
        for (let k = 0; k + 1 < o.pts.length; k++) {
          const c = closest(o.pts[k], o.pts[k + 1], end);
          if (c.far < o.half + REACH && (!best || c.far < best.far)) best = c;
        }
      });
      if (best && best.far > JOINT) lines.push({ a: end, b: best.at, half: w.half });
    }
  });

  // the points where lines meet, those within a joint being one
  const nodes = [],
    cells = new Map(),
    cell = v => Math.floor(v / JOINT),
    nodeOf = p => {
      const [cx, cy] = p.map(cell);
      for (let x = cx - 1; x <= cx + 1; x++)
        for (let y = cy - 1; y <= cy + 1; y++)
          for (const n of cells.get(`${x},${y}`) || [])
            if (Math.hypot(nodes[n].at[0] - p[0], nodes[n].at[1] - p[1]) <= JOINT) return n;
      nodes.push({ at: p, to: new Map() }); // the node at the other end → half the thickness between them
      const key = `${cx},${cy}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(nodes.length - 1);
      return nodes.length - 1;
    };
  lines.forEach((l, i) => {
    const [dx, dy] = [l.b[0] - l.a[0], l.b[1] - l.a[1]],
      stops = [l.a, l.b];
    lines.forEach((o, j) => {
      if (i === j) return;
      const hit = crossing(l.a, l.b, o.a, o.b);
      if (hit) stops.push(hit);
      for (const p of [o.a, o.b]) {
        const c = closest(l.a, l.b, p);
        if (c.far <= JOINT) stops.push(p);
      }
    });
    const along = p => (p[0] - l.a[0]) * dx + (p[1] - l.a[1]) * dy,
      ids = stops.sort((p, q) => along(p) - along(q)).map(nodeOf);
    for (let k = 0; k + 1 < ids.length; k++) {
      const [a, b] = [ids[k], ids[k + 1]];
      if (a === b) continue;
      const half = Math.max(l.half, nodes[a].to.get(b) || 0);
      nodes[a].to.set(b, half);
      nodes[b].to.set(a, half);
    }
  });

  // a wall that ends in the middle of a room closes nothing
  const ends = nodes.map((_, i) => i).filter(i => nodes[i].to.size === 1);
  while (ends.length) {
    const i = ends.pop(),
      [other] = nodes[i].to.keys();
    if (other === undefined) continue;
    nodes[i].to.delete(other);
    nodes[other].to.delete(i);
    if (nodes[other].to.size === 1) ends.push(other);
  }

  // round each area, always taking the next line on the same hand
  const angle = (i, j) => Math.atan2(nodes[j].at[1] - nodes[i].at[1], nodes[j].at[0] - nodes[i].at[0]),
    round = nodes.map((n, i) => [...n.to.keys()].sort((a, b) => angle(i, a) - angle(i, b))),
    seen = new Set(),
    rooms = [];
  nodes.forEach((_, start) => {
    for (const first of round[start]) {
      if (seen.has(`${start}>${first}`)) continue;
      const ids = [];
      let [i, j] = [start, first];
      while (!seen.has(`${i}>${j}`)) {
        seen.add(`${i}>${j}`);
        ids.push(i);
        const r = round[j];
        [i, j] = [j, r.at(r.indexOf(i) - 1)];
      }
      const pts = ids.map(k => nodes[k].at);
      if (signedArea(pts) <= 0) continue; // the outside, which goes round the other way
      const inside = broughtIn(
        pts,
        ids.map((k, n) => nodes[k].to.get(ids[(n + 1) % ids.length])),
      );
      if (signedArea(inside) >= SMALLEST) rooms.push(inside);
    }
  });
  return rooms;
}
