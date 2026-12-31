// Walls worked out from the rooms: the cell grid of a level, `build`, and the areas that come out of it.
// Part of the core: no DOM and no disk access. It runs in the browser (plan editor and 3D) and in Node
// (CLI, server, tests); import it through core.js.

import { buildWalls, gapCells, goodWall, wallPath } from './walls.js';
import {
  index,
  isDoor,
  isDrawn,
  isFreeWindow,
  isRoom,
  isWall,
  isWindow,
  levelOf,
  levels,
  onPlan,
  r3,
  r6,
} from './items.js';
import { outlineOf } from './fields.js';
import { parapetOf, parapetOfRoom, wallThickness } from './house-settings.js';
import {
  box,
  ceilingOf,
  doorHeight,
  doorLine,
  holes,
  openingPlace,
  shaped,
  sizeOf,
  straight,
  unionArea,
  windowLine,
} from './shapes.js';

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
export const EMPTY = 0,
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
        cut = s2 => (sides[i][s2] === 'shared' ? T / 2 : 0),
        w = c - a - cut('x-') - cut('x+'),
        h = e - b - cut('y-') - cut('y+');
      // a drawn wall standing in the room (the thicker wall of the room beside it, drawn by hand) takes floor the
      // worked-out walls know nothing of: the tape then reads less than this, so no measure is given. It is looked
      // for where the tape goes, a cell and a half in from each face (a room off the grid has a cell of wall there
      // at most), and by the floor it takes (a cell along two sides is what such a room loses anyway)
      if (drawnWalls.length) {
        const d = 1.5 * S,
          [fa, fb, fc, fe] = [a + cut('x-') + d, b + cut('y-') + d, c - cut('x+') - d, e - cut('y+') - d];
        const wallAlong = (x0, y0, x1, y1) => {
          const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / S));
          for (let k = 0, run = 0; k <= n; k++) {
            const p = cellAt(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n);
            run = p >= 0 && kind[p] === WALL ? run + 1 : 0;
            // 30 cm of wall in a row: less is the end of a neighbour's wall or a pillar, not a wall along this side
            if (run * S >= 0.3 - 1e-9) return true;
          }
          return false;
        };
        if (
          mine[i] * S * S < w * h - 2 * S * (w + h) ||
          (fc > fa &&
            fe > fb &&
            (wallAlong(fa, fb, fa, fe) ||
              wallAlong(fc, fb, fc, fe) ||
              wallAlong(fa, fb, fc, fb) ||
              wallAlong(fa, fe, fc, fe)))
        )
          return [r.id, null];
      }
      return [r.id, [r3(w), r3(h)]];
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
export const ceilingHeight = house => ((house && house.defaults) || {}).ceilingHeight || 2.8;
/** The box around a drawn wall, curve and thickness included. */
export function wallBox(w, thickness = 0.15) {
  const pts = wallPath(w).pts,
    half = (w.thickness || thickness) / 2,
    xs = pts.map(p => p[0]),
    ys = pts.map(p => p[1]);
  return [Math.min(...xs) - half, Math.min(...ys) - half, Math.max(...xs) + half, Math.max(...ys) + half];
}

/** One build per level, lowest first. */
export const buildLevels = (house, items) => levels(items).map(l => build(house, items, l));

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

/** The warning for a level whose rooms spread so far that the grid got coarser, naming the room furthest out. */
export function coarseNote(b, multi) {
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
