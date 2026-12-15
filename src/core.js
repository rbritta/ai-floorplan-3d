// Core of ai-floorplan-3d: plan geometry and rules, with no DOM and no disk access.
// The same file runs in the browser (plan editor and 3D) and in Node (CLI, server, tests).
// Units are metres. x grows from the left side of the lot to the right; y grows from the front street to the back.
// FORMAT.md explains every field.

export const FORMAT = 1;

// Item types. A room is anything with walls; the rest is drawn in other ways.
export const TYPES = {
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
};
export const AREA_TYPES = Object.keys(TYPES).filter(t => TYPES[t].room || TYPES[t].outdoor || TYPES[t].object);
export const DOOR_KINDS = ['swing', 'slide', 'pivot', 'none'];
export const WALLS = ['x-', 'x+', 'y-', 'y+'];

export const isDoor = r => !!r && r.type === 'door';
export const isWindow = r => !!r && r.type === 'window';
export const isObject = r => !!r && r.type === 'object';
export const isOpening = r => isDoor(r) || isWindow(r);
export const onPlan = r => !!r && r.onPlan !== false;
/** A room with walls (living, private, bathroom, service, circulation) that is on the plan. */
export const isRoom = r => onPlan(r) && !!(TYPES[r.type] && TYPES[r.type].room);
/** An area without walls: yard, garage, pool, garden. */
export const isOutdoor = r => onPlan(r) && !!(TYPES[r.type] && TYPES[r.type].outdoor);
/** Anything that covers floor area on the plan (room, outdoor area, object). */
export const isArea = r => onPlan(r) && !isOpening(r);

export const r3 = v => Math.round(v * 1000) / 1000;
export const fmt = (n, locale = 'en-US') =>
  (Math.round(n * 100) / 100).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 2 });

/** Rotation normalised to 0..179, to know whether width and length swap axes. */
export const rot180 = r => (((r.rot || 0) % 180) + 180) % 180;

/** Axis-aligned box [x0, y0, x1, y1]. A 90° rotation swaps w and h; other angles use the bounding box. */
export function box(r) {
  const q = rot180(r);
  if (q === 0 || q === 90) {
    const bw = q === 90 ? r.h : r.w,
      bh = q === 90 ? r.w : r.h;
    return [r.x - bw / 2, r.y - bh / 2, r.x + bw / 2, r.y + bh / 2];
  }
  const t = ((r.rot || 0) * Math.PI) / 180,
    c = Math.abs(Math.cos(t)),
    s = Math.abs(Math.sin(t));
  const ex = (c * r.w + s * r.h) / 2,
    ey = (s * r.w + c * r.h) / 2;
  return [r.x - ex, r.y - ey, r.x + ex, r.y + ey];
}

/** Fields that put an item in the box [x0,y0,x1,y1], keeping its rotation (0 or 90). */
export function fromBox(r, [x0, y0, x1, y1]) {
  const q = rot180(r),
    o = { x: r3((x0 + x1) / 2), y: r3((y0 + y1) / 2) };
  if (q === 90) {
    o.h = r3(x1 - x0);
    o.w = r3(y1 - y0);
  } else {
    o.w = r3(x1 - x0);
    o.h = r3(y1 - y0);
  }
  return o;
}

/** L-shaped rooms: the smaller item cuts the larger one (on a tie, the larger id cuts). */
export const cuts = (o, r) => {
  const ao = o.w * o.h,
    ar = r.w * r.h;
  return ao < ar - 1e-9 || (Math.abs(ao - ar) < 1e-9 && String(o.id) > String(r.id));
};

/** Pieces of r taken by smaller overlapping items. Objects and openings do not cut. */
export function holes(r, items) {
  if (!isArea(r) || isObject(r)) return [];
  const q = rot180(r);
  if (q !== 0 && q !== 90) return [];
  const A = box(r),
    out = [];
  for (const o of items) {
    if (o === r || o.id === r.id || !isArea(o) || isObject(o) || !cuts(o, r)) continue;
    const qo = rot180(o);
    if (qo !== 0 && qo !== 90) continue;
    const B = box(o);
    const x0 = Math.max(A[0], B[0]),
      y0 = Math.max(A[1], B[1]),
      x1 = Math.min(A[2], B[2]),
      y1 = Math.min(A[3], B[3]);
    if (x1 - x0 > 0.01 && y1 - y0 > 0.01) out.push([x0, y0, x1, y1]);
  }
  return out;
}
export const netArea = (r, items) => r.w * r.h - holes(r, items).reduce((t, f) => t + (f[2] - f[0]) * (f[3] - f[1]), 0);

/** Area of the union of the items that pass the filter (m²), on a 10 cm grid. */
export function unionArea(items, filter) {
  const c = 0.1,
    x0 = -10,
    y0 = -10,
    nx = 400,
    ny = 600,
    m = new Uint8Array(nx * ny);
  let n = 0;
  for (const r of items) {
    if (!onPlan(r) || !filter(r)) continue;
    const t = ((r.rot || 0) * Math.PI) / 180,
      cs = Math.cos(t),
      sn = Math.sin(t);
    const ex = (Math.abs(cs) * r.w + Math.abs(sn) * r.h) / 2,
      ey = (Math.abs(sn) * r.w + Math.abs(cs) * r.h) / 2;
    const i0 = Math.max(0, Math.floor((r.x - ex - x0) / c)),
      i1 = Math.min(nx - 1, Math.ceil((r.x + ex - x0) / c));
    const j0 = Math.max(0, Math.floor((r.y - ey - y0) / c)),
      j1 = Math.min(ny - 1, Math.ceil((r.y + ey - y0) / c));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const px = x0 + (i + 0.5) * c - r.x,
          py = y0 + (j + 0.5) * c - r.y,
          lx = px * cs + py * sn,
          ly = -px * sn + py * cs;
        if (Math.abs(lx) < r.w / 2 && Math.abs(ly) < r.h / 2) {
          const q = j * nx + i;
          if (!m[q]) {
            m[q] = 1;
            n++;
          }
        }
      }
  }
  return n * c * c;
}
export const areas = items => ({
  rooms: unionArea(items, isRoom),
  withGarage: unionArea(items, r => isRoom(r) || r.type === 'garage'),
});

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
export function floorOf(r, house) {
  if (r.floor) return r.floor;
  const d = (house && house.defaults && house.defaults.floors) || {};
  return d[r.type] || FLOORS[r.type] || 'tile';
}
/** Ceiling height of a room: its `ceilingHeight` field, or the house default (wet rooms have their own). */
export function ceilingOf(r, house) {
  if (r.ceilingHeight) return r.ceilingHeight;
  const d = (house && house.defaults) || {};
  if (r.type === 'bathroom' || r.type === 'service') return d.wetCeilingHeight || 2.6;
  return d.ceilingHeight || 2.8;
}
/** Height of a door opening. */
export const doorHeight = d => d.height || (d.opens === 'pivot' ? 2.4 : 2.1);

// ---------- walls ----------
// The plan becomes a 5 cm grid: each cell belongs to the smallest room covering it, with a 10 cm margin that closes gaps.
// A wall is wherever two neighbouring cells have different owners (or an owner and nothing), except between rooms in `openTo`.

export const STEP = 0.05,
  MARGIN = 0.1;
export function grid(house) {
  const L = (house && house.lot) || { width: 15, depth: 25 },
    m = 4;
  const X0 = -m,
    Y0 = -m,
    NX = Math.round((L.width + 2 * m) / STEP),
    NY = Math.round((L.depth + 2 * m) / STEP);
  return {
    X0,
    Y0,
    NX,
    NY,
    S: STEP,
    gx: x => Math.round((x - X0) / STEP),
    gy: y => Math.round((y - Y0) / STEP),
    wx: i => X0 + i * STEP,
    wy: j => Y0 + j * STEP,
  };
}

/** Owner of each cell (index in L, or -1). L = list of rooms. */
export function rasterize(L, g) {
  const { NX, NY, gx, gy } = g,
    own = new Int16Array(NX * NY).fill(-1);
  const ord = L.map((r, i) => i).sort((a, b) => L[b].w * L[b].h - L[a].w * L[a].h);
  for (const d of [MARGIN, 0])
    for (const i of ord) {
      const [a, b, c, e] = box(L[i]);
      const i0 = Math.max(0, gx(a - d)),
        i1 = Math.min(NX, gx(c + d)),
        j0 = Math.max(0, gy(b - d)),
        j1 = Math.min(NY, gy(e + d));
      for (let j = j0; j < j1; j++) for (let k = i0; k < i1; k++) own[j * NX + k] = i;
    }
  return own;
}

/** Floor rectangles per owner (already cut for L shapes). */
export function rectangles(own, g) {
  const { NX, NY } = g,
    out = [];
  let act = new Map();
  for (let j = 0; j <= NY; j++) {
    const next = new Map();
    if (j < NY) {
      let i = 0;
      while (i < NX) {
        const o = own[j * NX + i];
        let k = i;
        while (k < NX && own[j * NX + k] === o) k++;
        if (o >= 0) {
          const key = o + ':' + i + ':' + k,
            r = act.get(key);
          if (r) {
            r.j1 = j + 1;
            act.delete(key);
            next.set(key, r);
          } else next.set(key, { o, i0: i, i1: k, j0: j, j1: j + 1 });
        }
        i = k;
      }
    }
    for (const r of act.values()) out.push(r);
    act = next;
  }
  return out.map(q => ({ o: q.o, x0: g.wx(q.i0), x1: g.wx(q.i1), y0: g.wy(q.j0), y1: g.wy(q.j1) }));
}

/**
 * Wall segments. Each: { o: 'v'|'h', c (fixed coordinate), t0, t1 (span), A, B (owners on each side, -1 = outside), op: [] }.
 * 'v' runs along y (fixed x); 'h' runs along x (fixed y).
 */
export function walls(own, L, g) {
  const { NX, NY, wx, wy } = g,
    open = new Set();
  L.forEach((r, i) =>
    (r.openTo || []).forEach(id => {
      const k = L.findIndex(o => o.id === id);
      if (k >= 0) {
        open.add(i + '|' + k);
        open.add(k + '|' + i);
      }
    }),
  );
  const seg = [];
  const run = (o, c, t, A, B) => {
    const l = seg[seg.length - 1];
    if (l && l.o === o && l.c === c && l.t1 === t && l.A === A && l.B === B) l.t1 = t + 1;
    else seg.push({ o, c, t0: t, t1: t + 1, A, B, op: [] });
  };
  for (let i = 0; i < NX - 1; i++)
    for (let j = 0; j < NY; j++) {
      const A = own[j * NX + i],
        B = own[j * NX + i + 1];
      if (A !== B && !open.has(A + '|' + B)) run('v', i + 1, j, A, B);
    }
  for (let j = 0; j < NY - 1; j++)
    for (let i = 0; i < NX; i++) {
      const A = own[j * NX + i],
        B = own[(j + 1) * NX + i];
      if (A !== B && !open.has(A + '|' + B)) run('h', j + 1, i, A, B);
    }
  for (const s of seg) {
    const v = s.o === 'v';
    s.c = +(v ? wx(s.c) : wy(s.c)).toFixed(3);
    s.t0 = +(v ? wy(s.t0) : wx(s.t0)).toFixed(3);
    s.t1 = +(v ? wy(s.t1) : wx(s.t1)).toFixed(3);
  }
  return seg;
}

/** Everything at once: rooms, cell owners, floors, walls. */
export function build(house, items) {
  const g = grid(house),
    L = items.filter(isRoom),
    own = rasterize(L, g);
  return { g, L, own, floors: rectangles(own, g), seg: walls(own, L, g) };
}

/** Line of a door: { o, c, a, b } (orientation, fixed coordinate, span). */
export function doorLine(d) {
  const v = rot180(d) === 90,
    c = v ? d.x : d.y,
    m = v ? d.y : d.x;
  return { o: v ? 'v' : 'h', c, a: m - d.w / 2, b: m + d.w / 2 };
}

/** Line of a window on its room's wall: { o, c, a, b } or null. No `center` = middle of the wall; `full` = the whole wall. */
export function windowLine(j, room) {
  if (!room) return null;
  const [a, b, c, e] = box(room),
    side = j.wall || 'x+',
    v = side[0] === 'x';
  const lin = side === 'x+' ? c : side === 'x-' ? a : side === 'y+' ? e : b;
  const t0 = v ? b : a,
    t1 = v ? e : c;
  if (j.full) return { o: v ? 'v' : 'h', c: lin, a: t0, b: t1 };
  const w = Math.min(j.w || 1.2, t1 - t0),
    mid = j.center != null ? j.center : (t0 + t1) / 2;
  return { o: v ? 'v' : 'h', c: lin, a: r3(mid - w / 2), b: r3(mid + w / 2) };
}

// ---------- checks ----------

function edges(r) {
  const [x0, y0, x1, y1] = box(r);
  return [
    { o: 'v', c: x0, a: y0, b: y1, side: 'x-' },
    { o: 'v', c: x1, a: y0, b: y1, side: 'x+' },
    { o: 'h', c: y0, a: x0, b: x1, side: 'y-' },
    { o: 'h', c: y1, a: x0, b: x1, side: 'y+' },
  ];
}

/**
 * Nearly aligned edges: two parallel edges of different rooms closer than `tol` (and more than 1 mm apart) whose spans touch.
 * On site that is the same wall; on the plan it becomes a step or a gap.
 * Outdoor areas are left out: they start at the outer face of the wall (15 cm further), and that is correct.
 */
export function nearlyAligned(items, tol = 0.25) {
  const A = items.filter(r => isRoom(r) && [0, 90].includes(rot180(r)));
  const out = [];
  for (let i = 0; i < A.length; i++)
    for (let k = i + 1; k < A.length; k++) {
      for (const p of edges(A[i]))
        for (const q of edges(A[k])) {
          if (p.o !== q.o) continue;
          const d = Math.abs(p.c - q.c),
            overlap = Math.min(p.b, q.b) - Math.max(p.a, q.a);
          if (d > 0.001 && d <= tol && overlap > -0.05)
            out.push({
              a: A[i].id,
              sideA: p.side,
              ca: r3(p.c),
              b: A[k].id,
              sideB: q.side,
              cb: r3(q.c),
              dist: r3(d),
              o: p.o,
            });
        }
    }
  return out;
}

/**
 * Alignment proposal: groups nearly aligned edges and moves each group to the coordinate of its longest edge
 * (the most "certain" wall). Returns { changes: { id: fields }, groups }. Doors on a moved edge move with it.
 */
export function proposeAlignment(items, tol = 0.25) {
  const pairs = nearlyAligned(items, tol),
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
  const byId = Object.fromEntries(items.map(r => [r.id, r])),
    groups = new Map();
  for (const k of parent.keys()) {
    const g = find(k);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(k);
  }
  const boxes = {},
    changes = {},
    res = [];
  const bx = id => boxes[id] || (boxes[id] = box(byId[id]).slice());
  const idx = { 'x-': 0, 'y-': 1, 'x+': 2, 'y+': 3 };
  for (const ks of groups.values()) {
    const es = ks.map(k => {
      const [id, side] = k.split('|'),
        e = edges(byId[id]).find(x => x.side === side);
      return { id, side, c: e.c, len: e.b - e.a };
    });
    const target = es.slice().sort((p, q) => q.len - p.len)[0].c;
    res.push({ target: r3(target), edges: es.map(e => ({ id: e.id, side: e.side, from: r3(e.c) })) });
    for (const e of es) if (Math.abs(e.c - target) > 1e-6) bx(e.id)[idx[e.side]] = target;
  }
  const lines = [];
  for (const [id, c] of Object.entries(boxes)) {
    const r = byId[id],
      o = box(r),
      n = fromBox(r, c),
      d = {};
    for (const k of Object.keys(n)) if (Math.abs(n[k] - r[k]) > 1e-6) d[k] = n[k];
    if (Object.keys(d).length) changes[id] = d;
    for (const [side, i] of Object.entries(idx))
      if (Math.abs(o[i] - c[i]) > 1e-6)
        lines.push({
          o: side[0] === 'x' ? 'v' : 'h',
          from: o[i],
          to: c[i],
          a: side[0] === 'x' ? o[1] : o[0],
          b: side[0] === 'x' ? o[3] : o[2],
        });
  }
  for (const d of items.filter(isDoor)) {
    const l = doorLine(d),
      m = lines.find(x => x.o === l.o && Math.abs(x.from - l.c) < 0.08 && l.b > x.a && l.a < x.b);
    if (m) changes[d.id] = l.o === 'v' ? { x: r3(m.to) } : { y: r3(m.to) };
  }
  return { changes, groups: res };
}

/** Plan problems: [{ level: 'error'|'warning', id, msg }]. */
export function validate(house, items) {
  const out = [],
    ids = new Set(),
    byId = {};
  const L = (house && house.lot) || { width: 15, depth: 25 };
  for (const r of items) {
    if (!r.id) {
      out.push({ level: 'error', id: null, msg: 'item without id' });
      continue;
    }
    if (ids.has(r.id)) out.push({ level: 'error', id: r.id, msg: 'duplicate id' });
    ids.add(r.id);
    byId[r.id] = r;
    if (!TYPES[r.type]) out.push({ level: 'error', id: r.id, msg: `unknown type: ${r.type}` });
    if (!isWindow(r))
      for (const k of ['x', 'y', 'w'])
        if (typeof r[k] !== 'number' || !isFinite(r[k]))
          out.push({ level: 'error', id: r.id, msg: `field ${k} is not a number` });
    if (isArea(r) && !(r.h > 0 && r.w > 0)) out.push({ level: 'error', id: r.id, msg: 'width or length is zero' });
  }
  for (const r of items) {
    if (!onPlan(r) || isOpening(r)) continue;
    const [a, b, c, e] = box(r);
    if (isRoom(r) && (a < -0.01 || b < -0.01 || c > L.width + 0.01 || e > L.depth + 0.01))
      out.push({ level: 'warning', id: r.id, msg: 'room goes outside the lot' });
    for (const o of r.openTo || [])
      if (!byId[o]) out.push({ level: 'warning', id: r.id, msg: `open to ${o}, which does not exist` });
  }
  const { seg } = build(house, items);
  for (const d of items.filter(r => isDoor(r) && onPlan(r))) {
    const l = doorLine(d),
      ok = seg.some(s => s.o === l.o && Math.abs(s.c - l.c) <= 0.2 && s.t1 > l.a && s.t0 < l.b);
    if (!ok) out.push({ level: 'warning', id: d.id, msg: 'door is not on any wall' });
  }
  for (const j of items.filter(r => isWindow(r) && onPlan(r))) {
    const c = byId[j.room];
    if (!c) {
      out.push({ level: 'warning', id: j.id, msg: `window of a room that does not exist: ${j.room}` });
      continue;
    }
    if (!WALLS.includes(j.wall)) out.push({ level: 'warning', id: j.id, msg: `invalid wall: ${j.wall}` });
  }
  for (const p of nearlyAligned(items))
    out.push({
      level: 'warning',
      id: p.a,
      msg: `edge ${p.sideA} (${p.ca}) is ${Math.round(p.dist * 100)} cm from edge ${p.sideB} of ${p.b} (${p.cb}): on site this is the same wall`,
    });
  return out;
}

/** Short text of the plan, to paste into a prompt. */
export function summary(house, items, scenario) {
  const L = (house && house.lot) || {},
    ar = areas(items),
    lines = [];
  lines.push(
    `${house.name || house.id} · scenario ${scenario ? scenario.name || scenario.id : '?'} · lot ${L.width} × ${L.depth} m`,
  );
  const ref = house.references && house.references.areas;
  lines.push(
    `room area ${fmt(ar.rooms)} m², with garage ${fmt(ar.withGarage)} m²` +
      (ref
        ? ` (reference: ${Object.entries(ref)
            .filter(([k]) => k !== 'source')
            .map(([k, v]) => `${k} ${fmt(v)}`)
            .join(', ')})`
        : ''),
  );
  const line = r => {
    const [a, b, c, e] = box(r);
    return `${r.id} "${r.name}" ${r.type}: x ${r3(a)}–${r3(c)}, y ${r3(b)}–${r3(e)} (${fmt(c - a)} × ${fmt(e - b)} m)`;
  };
  const sec = (t, f, fn) => {
    const l = items.filter(f);
    if (!l.length) return;
    lines.push(`${t}:`);
    for (const r of l) lines.push('  ' + fn(r));
  };
  sec(
    'rooms',
    isRoom,
    r =>
      line(r) +
      (r.openTo && r.openTo.length ? ` open to ${r.openTo.join(', ')}` : '') +
      ` floor ${floorOf(r, house)} ceiling ${ceilingOf(r, house)}`,
  );
  sec('outdoor', isOutdoor, r => line(r) + ` floor ${floorOf(r, house)}`);
  sec(
    'objects',
    r => isObject(r) && onPlan(r),
    r => line(r) + ` height ${r.height || 0.8}`,
  );
  sec(
    'doors',
    r => isDoor(r) && onPlan(r),
    d => {
      const l = doorLine(d);
      return `${d.id} "${d.name}" ${d.opens || 'swing'} ${fmt(d.w)} m on line ${l.o === 'v' ? 'x' : 'y'}=${r3(l.c)} from ${r3(l.a)} to ${r3(l.b)}`;
    },
  );
  sec(
    'windows',
    r => isWindow(r) && onPlan(r),
    j =>
      `${j.id} "${j.name}" in ${j.room} wall ${j.wall}${j.full ? ' full' : ` ${fmt(j.w || 1.2)} m`} sill ${j.sill ?? 0.9} top ${j.top ?? 2.2}${j.open ? ' (no glass below)' : ''}`,
  );
  sec(
    'off the plan',
    r => r.onPlan === false,
    r => `${r.id} "${r.name}" ${r.type}`,
  );
  return lines.join('\n');
}
