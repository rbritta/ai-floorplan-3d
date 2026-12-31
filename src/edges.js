// Edges of rooms: pairs that nearly line up, openings carried with a room, the alignment `align` proposes.
// Part of the core: no DOM and no disk access. It runs in the browser (plan editor and 3D) and in Node
// (CLI, server, tests); import it through core.js.

import { WALLS, cm, index, isDoor, isDrawn, isFreeWindow, isRoom, isWindow, onPlan, r3 } from './items.js';
import { lotBox, wallThickness } from './house-settings.js';
import { box, doorLine, fromBox, rot180, sameLevel, straight } from './shapes.js';

export function edges(item) {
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
