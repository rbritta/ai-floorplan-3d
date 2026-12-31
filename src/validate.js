// Plan problems (`validate`): every check of the house and its items, with a stable code each.
// Part of the core: no DOM and no disk access. It runs in the browser (plan editor and 3D) and in Node
// (CLI, server, tests); import it through core.js.

import { crossesItself, goodWall } from './walls.js';
import {
  TYPES,
  WALLS,
  cm,
  fmt,
  isArea,
  isDoor,
  isDrawn,
  isFreeWindow,
  isObject,
  isOpening,
  isOutdoor,
  isRoom,
  isWall,
  isWindow,
  levelOf,
  namedWayUp,
  onPlan,
  r3,
  r6,
} from './items.js';
import { checkItem } from './fields.js';
import { checkHouse, lotBox, wallThickness } from './house-settings.js';
import {
  beside,
  box,
  ceilingOf,
  doorHeight,
  doorLine,
  floorOf,
  inBox,
  insideOf,
  openingPlace,
  rectUnion,
  rot180,
  sameLevel,
  sampled,
  shaped,
  sideLine,
  sizeOf,
  straight,
} from './shapes.js';
import { EMPTY, WALL, areas, buildLevels, ceilingHeight, coarseNote, wallBox } from './wall-grid.js';
import { edgePairs, edges } from './edges.js';
import { heightOf } from './furniture.js';

/** How far under 0 a floor still is the ground floor, in metres (a sunken room, a slab drawn a step down). */
const GROUND_DIP = 0.5;
/** A piece that goes from one floor to the next is at least this tall, or most of the rise when that is less. */
const WAY_UP = 1.5;
// two floors up to this far apart are one step from each other (a sunken living room): no stairs between them
const ONE_STEP = 0.2;

/**
 * Plan problems: [{ level: 'error'|'warning', id, code, msg, ...numbers }]. `code` names the kind of problem (stable,
 * for scripts); the numbers, where there are some, are in metres. Each pair of rooms gets one warning per kind.
 */
export function validate(house, items) {
  const out = [],
    seen = new Set(),
    byId = Object.create(null);
  const add = (level, id, msg, code = 'other', data = {}) => out.push({ level, id, code, msg, ...data });
  const T = wallThickness(house),
    lot = (house && house.lot) || {},
    [LX0, LY0, LX1, LY1] = lotBox(house),
    materials = (house && house.materials) || null;
  for (const p of checkHouse(house || {})) add(p.level, null, 'house.json: ' + p.msg, 'house', { path: p.path });
  for (const k of ['wall', 'ceiling', 'beam'])
    if (materials && house.defaults && house.defaults[k] && !Object.hasOwn(materials, house.defaults[k]))
      add(
        'warning',
        null,
        `house.json: defaults.${k} is "${house.defaults[k]}", which is not in materials`,
        'material',
      );

  // what is drawn around and over the house names its finish too
  for (const k of ['surroundings', 'fences', 'roofs'])
    (Array.isArray(house && house[k]) ? house[k] : []).forEach((x, i) => {
      for (const f of ['material', 'lining'])
        if (materials && x && typeof x[f] === 'string' && x[f] && !Object.hasOwn(materials, x[f]))
          add(
            'warning',
            null,
            `house.json: ${k} ${x.name ? `"${x.name}"` : i + 1} has ${f} "${x[f]}", which is not in materials`,
            'material',
            { path: `${k}.${i}.${f}` },
          );
    });

  for (const r of items) {
    if (!r || typeof r !== 'object') {
      add('error', null, 'an item is not an object', 'item');
      continue;
    }
    if (r.id == null || r.id === '') {
      add('error', null, 'item without id', 'item');
      continue;
    }
    if (seen.has(r.id)) add('error', r.id, 'duplicate id', 'duplicate-id');
    seen.add(r.id);
    byId[r.id] = r;
    for (const p of checkItem(r))
      add(p.unknown ? 'warning' : 'error', r.id, p.msg, p.unknown ? 'unknown-field' : 'field', { field: p.field });
  }
  const good = items.filter(r => r && byId[r.id] === r && TYPES[r.type]);
  const numeric = r => ['x', 'y', 'w'].every(k => Number.isFinite(r[k])) && (isOpening(r) || Number.isFinite(r.h));
  const placed = good.filter(r => (isWall(r) ? goodWall(r) : isWindow(r) || numeric(r)));
  const known = key => !materials || Object.hasOwn(materials, key);

  // drawn walls
  for (const w of placed) {
    if (!onPlan(w) || !isWall(w)) continue;
    for (const [field, key] of [
      ['left', w.left],
      ['right', w.right],
      ['topFinish', w.topFinish],
      ['skirtingLeft', w.skirtingLeft && w.skirtingLeft.material],
      ['skirtingRight', w.skirtingRight && w.skirtingRight.material],
    ])
      if (key && !known(key)) add('warning', w.id, `${field} "${key}" is not in the house materials`, 'material');
    if (lot.width > 0 && lot.depth > 0) {
      const [a, b, c, e] = wallBox(w, T);
      if (c - a > lot.width * 1.5 + 1 || e - b > lot.depth * 1.5 + 1)
        add(
          'error',
          w.id,
          `${r3(c - a)} × ${r3(e - b)} m: bigger than the lot (${lot.width} × ${lot.depth} m). Points are in metres`,
          'bigger-than-lot',
        );
      else if (a < LX0 - 0.01 || b < LY0 - 0.01 || c > LX1 + 0.01 || e > LY1 + 0.01)
        add('warning', w.id, 'the wall goes past the lot line', 'past-lot');
    }
  }

  for (const r of placed) {
    if (!onPlan(r) || isOpening(r) || isWall(r)) continue;
    const [a, b, c, e] = box(r);
    if (Array.isArray(r.points) && crossesItself(r.points))
      add('warning', r.id, 'its outline crosses itself: the points go round it in order', 'outline-crosses');
    if (lot.width > 0 && lot.depth > 0 && (c - a > lot.width + 0.01 || e - b > lot.depth + 0.01))
      add(
        'error',
        r.id,
        `${r3(c - a)} × ${r3(e - b)} m: bigger than the lot (${lot.width} × ${lot.depth} m). Sizes are in metres`,
        'bigger-than-lot',
      );
    else if (isRoom(r) && lot.width > 0 && (a < LX0 - 0.01 || b < LY0 - 0.01 || c > LX1 + 0.01 || e > LY1 + 0.01))
      add('warning', r.id, 'room goes outside the lot', 'outside-lot');
    if (materials && (isRoom(r) || isOutdoor(r) || r.floor) && !Object.hasOwn(materials, floorOf(r, house)))
      add('warning', r.id, `floor "${floorOf(r, house)}" is not in the house materials`, 'material');
    if (materials && r.ceilingFinish && !Object.hasOwn(materials, r.ceilingFinish))
      add('warning', r.id, `ceilingFinish "${r.ceilingFinish}" is not in the house materials`, 'material');
    for (const o of Array.isArray(r.openTo) ? r.openTo : []) {
      if (!byId[o]) add('warning', r.id, `open to ${o}, which does not exist`, 'open-to', { other: o });
      else if (!isRoom(byId[o]))
        add('warning', r.id, `open to ${o}, which is not a room (only rooms have walls)`, 'open-to', { other: o });
      else if (!sameLevel(r, byId[o], byId))
        add('warning', r.id, `open to ${o}, which is on another level`, 'open-to', { other: o });
      else if (isDrawn(r) || isDrawn(byId[o]))
        add(
          'warning',
          r.id,
          `open to ${o}: the walls of ${isDrawn(r) ? r.id : o} are drawn, so what is open is where there is no wall`,
          'open-to',
          { other: o },
        );
      else if (!beside(r, byId[o], T))
        add('warning', r.id, `open to ${o}, which it does not touch: no wall between them to open`, 'open-to', {
          other: o,
        });
    }
    if (isRoom(r) && !straight(r) && !isDrawn(r))
      add(
        'warning',
        r.id,
        `turned ${r.rot}°: its walls come out in steps, and the checks between rooms leave it out`,
        'rotated',
      );
  }

  // rooms against each other
  const rooms = placed.filter(r => isRoom(r) && !isDrawn(r) && straight(r) && r.w > 0 && r.h > 0),
    drawnRooms = placed.filter(r => isDrawn(r) && r.w > 0 && r.h > 0),
    everyRoom = [...rooms, ...drawnRooms];
  const pairWarn = new Map();
  const warnPair = (a, b, kind, text, dist = null) => {
    const k = [a, b].sort().join('|') + '|' + kind;
    if (!pairWarn.has(k)) pairWarn.set(k, { id: a, other: b, texts: [], dist });
    pairWarn.get(k).texts.push(text);
  };
  for (const p of edgePairs(rooms, { thickness: T })) {
    if (p.kind === 'step')
      warnPair(
        p.a,
        p.b,
        'step',
        `edge ${p.sideA} (${p.ca}) is ${cm(p.dist)} cm from edge ${p.sideB} of ${p.b} (${p.cb})`,
        r3(p.dist),
      );
    else if (p.dist > 0)
      warnPair(
        p.a,
        p.b,
        'gap',
        `${cm(p.dist)} cm between its ${p.sideA} (${p.ca}) and the ${p.sideB} of ${p.b} (${p.cb})`,
        r3(p.dist),
      );
  }
  for (let i = 0; i < rooms.length; i++)
    for (let k = i + 1; k < rooms.length; k++) {
      const A = rooms[i],
        B = rooms[k];
      if (!sameLevel(A, B, byId)) continue;
      const a = box(A),
        b = box(B);
      const ox = Math.min(a[2], b[2]) - Math.max(a[0], b[0]),
        oy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
      if (ox > 0.01 && oy > 0.01 && Math.min(ox, oy) < T + 0.05)
        warnPair(
          A.id,
          B.id,
          'overlap',
          `overlaps ${B.id} by ${cm(Math.min(ox, oy))} cm along ${ox < oy ? 'x' : 'y'}`,
          r3(Math.min(ox, oy)),
        );
      // a strip with no floor: facing edges further apart than a thick wall, but close
      for (const [p, q, axis] of [
        [a[2], b[0], 'x'],
        [b[2], a[0], 'x'],
        [a[3], b[1], 'y'],
        [b[3], a[1], 'y'],
      ]) {
        const gap = q - p,
          span = axis === 'x' ? oy : ox;
        if (!(gap > 2 * T + 0.03 && gap < 0.6 && span > 0.3)) continue;
        // the strip between them, unless other rooms fill it
        const strip =
          axis === 'x'
            ? [p, Math.max(a[1], b[1]), q, Math.min(a[3], b[3])]
            : [Math.max(a[0], b[0]), p, Math.min(a[2], b[2]), q];
        const filled = rectUnion(
          rooms
            .filter(r => r !== A && r !== B && sameLevel(r, A, byId))
            .map(r => {
              const c = box(r);
              return [
                Math.max(c[0], strip[0]),
                Math.max(c[1], strip[1]),
                Math.min(c[2], strip[2]),
                Math.min(c[3], strip[3]),
              ];
            })
            .filter(c => c[2] > c[0] && c[3] > c[1]),
        );
        if (filled < 0.5 * (strip[2] - strip[0]) * (strip[3] - strip[1]))
          warnPair(
            A.id,
            B.id,
            'strip',
            `${cm(gap)} cm between it and ${B.id} along ${axis}: thicker than two walls`,
            r3(gap),
          );
      }
    }
  const advice = {
    step: 'on site this is probably one wall line (align fixes it)',
    gap: `touch them (one shared wall) or leave a wall's thickness (${cm(T)} cm) between them (align fixes it)`,
    overlap: 'if they share a wall, make the edges touch (align fixes small ones)',
    strip: 'there is a strip with no floor and no wall between them',
  };
  for (const [k, w] of pairWarn) {
    const kind = k.split('|')[2];
    add('warning', w.id, `${w.texts.join('; ')}: ${advice[kind]}`, kind, {
      other: w.other,
      ...(w.dist != null ? { dist: w.dist } : {}),
    });
  }

  // doors and windows, with the same walls the 3D view uses
  const builds = buildLevels(house, placed);
  const result = (id, what) => {
    for (const b of builds) if (b[what][id]) return b[what][id];
    return null;
  };
  // where a door's line may be: a room edge, the middle of an outer wall, or the middle of a wall between two rooms
  const wallLines = (o, level, a0, b0) => {
    const es = rooms
      .filter(r => levelOf(r, byId) === level)
      .flatMap(edges)
      .filter(e => e.o === o && b0 > e.a && a0 < e.b);
    const out = [];
    for (const e of es) out.push(e.c, e.c + (e.side[1] === '+' ? T / 2 : -T / 2));
    for (const e of es)
      for (const f of es)
        if (e.side[1] === '+' && f.side[1] === '-' && f.c > e.c && f.c - e.c <= 2 * T + 0.03) out.push((e.c + f.c) / 2);
    return out;
  };
  const doors = placed.filter(r => isDoor(r) && onPlan(r));
  const buildOf = item => builds.find(b => b.level === levelOf(item, byId));
  const wallAt = (b, x, y) => {
    const i = Math.floor((x - b.g.X0) / b.g.S),
      j = Math.floor((y - b.g.Y0) / b.g.S);
    return i >= 0 && j >= 0 && i < b.g.NX && j < b.g.NY && b.kind[j * b.g.NX + i] === WALL;
  };
  // the ground floor, where one walks in from the street: level 0, or the lowest level from a little under it up (a
  // floor drawn at -0.1). A house drawn wholly above (a flat at 9 m) has its lowest level for ground, one wholly
  // below its highest; a level under the ground is a basement, reached from inside like an upper floor
  const roomLevels = everyRoom.map(r => levelOf(r, byId)),
    about0 = roomLevels.filter(l => l >= -GROUND_DIP),
    ground0 = about0.length ? Math.min(...about0) : roomLevels.length ? Math.max(...roomLevels) : 0;
  const outdoors = placed.filter(r => isOutdoor(r) && straight(r));
  const toNothing = new Set();
  for (const d of doors) {
    const r = result(d.id, 'doors');
    if (!r || !r.ok) {
      const on = placed.find(
        o => isOutdoor(o) && straight(o) && sameLevel(o, d, byId) && inBox(box(o), d.x, d.y, 0.05),
      );
      add(
        'error',
        d.id,
        'door is not on any wall' +
          (!straight(d) ? `: turned ${r3(rot180(d))}°, it needs a drawn wall (type wall) that goes that way` : '') +
          (on
            ? `: ${on.id} has no walls; a gate on its line is a fence (fence-add <name> --from .. --to .. --type gate)`
            : ''),
        'door-not-on-wall',
      );
      continue;
    }
    // a door to the outside above the ground floor needs something to step out on (a balcony, a terrace)
    const dl = levelOf(d, byId);
    if (dl > ground0 + 0.3 && r.rooms.includes(null)) {
      const onto = outdoors.some(o => levelOf(o, byId) === dl && inBox(box(o), d.x, d.y, T + 0.3));
      if (!onto) {
        toNothing.add(d.id);
        add(
          'warning',
          d.id,
          `it leads outside at level ${dl}, where there is nothing to step on: add the balcony or terrace (an outdoor area on that level)`,
          'door-to-nothing',
        );
      }
    }
    // a door taller than the ceiling of a room it leads to (the height of a window is checked the same way)
    const low = r.rooms
      .filter(Boolean)
      .map(id => byId[id])
      .filter(x => x && isRoom(x) && !x.vaulted)
      .map(x => [ceilingOf(x, house), x.id])
      .sort((p, q) => p[0] - q[0])[0];
    if (low && doorHeight(d) > low[0] + 0.001)
      add(
        'warning',
        d.id,
        `it is ${fmt(doorHeight(d))} m high, above the ceiling of ${low[1]} (${fmt(low[0])} m)`,
        'door-top',
        { other: low[1] },
      );
    if (r.cover < 0.95)
      add(
        'warning',
        d.id,
        `only ${Math.round(r.cover * 100)}% of its ${fmt(d.w)} m has a wall: it is wider than its wall`,
        'door-wider',
        { cover: r3(r.cover) },
      );
    // on a drawn wall the door stands where it was put: there are no room sides to compare it with
    if (r.drawn) continue;
    const l = doorLine(d),
      off = Math.min(...wallLines(l.o, levelOf(d, byId), l.a, l.b).map(c => Math.abs(c - l.c)));
    if (off > 0.02 && off < Infinity) {
      add(
        'warning',
        d.id,
        `${cm(off)} cm off the wall line (${l.o === 'v' ? 'x' : 'y'}=${r3(l.c)}): put it on the line`,
        'door-off-line',
        { dist: r3(off) },
      );
      continue; // the checks below would only repeat this one in other words
    }
    // the frame needs wall on both ends: a door that runs past the end of the rooms' sides is in a corner
    const runs = rooms
      .filter(x => levelOf(x, byId) === dl)
      .flatMap(edges)
      .filter(e => e.o === l.o && Math.abs(e.c - l.c) <= T / 2 + 0.03 && e.b > l.a && e.a < l.b)
      .map(e => [e.a, e.b])
      .sort((p, q) => p[0] - q[0]);
    const merged = [];
    for (const [a0, b0] of runs)
      if (merged.length && a0 <= merged.at(-1)[1] + 0.01) merged.at(-1)[1] = Math.max(merged.at(-1)[1], b0);
      else merged.push([a0, b0]);
    const run = merged.find(([a0, b0]) => b0 > l.a && a0 < l.b);
    if (run && (l.a < run[0] + 0.05 - 0.001 || l.b > run[1] - 0.05 + 0.001)) {
      const end = l.a < run[0] + 0.05 ? run[0] : run[1];
      add(
        'warning',
        d.id,
        `it runs into the corner at ${l.o === 'v' ? 'y' : 'x'}=${r3(end)}: keep it at least 5 cm from the end of the wall (the frame needs it)`,
        'door-corner',
        { at: r3(end) },
      );
    }
    // a wall that runs into the opening from either side: the door would cut a piece out of it
    // (the wall the door stands in may be two walls thick on one side of the line, where two rooms a little apart
    // have the gap between them filled: a wall that runs into the door goes on past that)
    const b = buildOf(d);
    if (b) {
      const reach = T + 2 * b.g.S,
        far = 2 * T + 4 * b.g.S,
        v = l.o === 'v',
        hits = [];
      const runs = (t, side) => {
        for (let s = reach; s <= far + 1e-9; s += b.g.S)
          if (!(v ? wallAt(b, l.c + side * s, t) : wallAt(b, t, l.c + side * s))) return false;
        return true;
      };
      for (let t = l.a + T / 2 + 0.05; t <= l.b - T / 2 - 0.05; t += b.g.S)
        if (runs(t, 1) || runs(t, -1)) hits.push(r3(t));
      if (hits.length)
        add(
          'warning',
          d.id,
          `a wall runs into it at ${v ? 'y' : 'x'}=${hits[Math.floor(hits.length / 2)]}: the opening would cut it; move the door or make it narrower`,
          'door-across-wall',
          { at: hits[Math.floor(hits.length / 2)] },
        );
    }
  }
  for (const j of good.filter(r => isWindow(r) && onPlan(r))) {
    if (isFreeWindow(j)) {
      const r = result(j.id, 'windows');
      if (!r || !r.ok)
        add('error', j.id, 'the window is not on any wall: its x, y and rot say where it stands', 'window-not-on-wall');
      else if (r.cover < 0.95)
        add('warning', j.id, `only ${Math.round(r.cover * 100)}% of it has a wall`, 'window-wider', {
          cover: r3(r.cover),
        });
      continue;
    }
    const room = byId[j.room];
    if (!room) {
      add('warning', j.id, `window of a room that does not exist: ${j.room}`, 'window-room');
      continue;
    }
    if (!isRoom(room)) {
      add('warning', j.id, `window of ${j.room}, which is not a room on the plan`, 'window-room');
      continue;
    }
    if (j.wall != null && !WALLS.includes(j.wall)) continue; // checkItem already said it
    const side = sideLine(room, j.wall || 'x+');
    let placedOk = true;
    if (j.center != null && (j.center < side.a - 0.001 || j.center > side.b + 0.001)) {
      placedOk = false;
      // not on its wall at all: as broken as a door on no wall
      add(
        'error',
        j.id,
        `center ${j.center} is outside its wall (${r3(side.a)} to ${r3(side.b)}): the window is not on the wall`,
        'window-not-on-wall',
      );
    } else if (!j.full && (j.w || 1.2) > side.b - side.a + 0.001)
      add('warning', j.id, `${j.w || 1.2} m wide on a wall of ${fmt(side.b - side.a)} m`, 'window-wider');
    else if (!j.full && j.center != null) {
      const half = (j.w || 1.2) / 2,
        past = Math.max(side.a - (j.center - half), j.center + half - side.b);
      if (past > 0.005) {
        placedOk = false;
        add(
          'warning',
          j.id,
          `it runs ${cm(past)} cm past the end of its wall (${r3(side.a)} to ${r3(side.b)}): move its center or make it narrower`,
          'window-off-wall',
          { dist: r3(past) },
        );
      }
    }
    const r = result(j.id, 'windows');
    if (r && !r.ok && isDrawn(room) && placedOk) {
      add(
        'warning',
        j.id,
        `no wall there: the walls of ${room.id} are drawn, and none is on that side`,
        'window-no-wall',
      );
      continue;
    }
    if (r && r.ok && r.cover < 0.95 && placedOk)
      add(
        'warning',
        j.id,
        `only ${Math.round(r.cover * 100)}% of it has a wall: the rest is open to another room or covered by one`,
        'window-wider',
        { cover: r3(r.cover) },
      );
    if (r && !r.ok && placedOk) {
      const b = buildOf(room),
        open = b && b.sides[room.id] && b.sides[room.id][j.wall || 'x+'] === 'open';
      add(
        'warning',
        j.id,
        open
          ? 'no wall there: the window is on a side open to another room'
          : 'no wall there: another room covers that stretch of the side',
        'window-no-wall',
      );
    }
    const ceiling = ceilingOf(room, house),
      top = j.top ?? 2.2,
      topAt = top < 0 ? ceiling + top : top;
    if (topAt > ceiling + 0.001)
      add('warning', j.id, `top ${r3(topAt)} m is above the ceiling of ${room.id} (${ceiling} m)`, 'window-top');
  }

  // doors and windows drawn over each other on one wall
  const openings = [
    ...doors.map(d => ({ id: d.id, level: levelOf(d, byId), at: openingPlace(d), bot: 0, top: doorHeight(d) })),
    ...good
      .filter(j => isWindow(j) && onPlan(j) && (isFreeWindow(j) || isRoom(byId[j.room])))
      .map(j => {
        const room = byId[j.room],
          ceiling = room ? ceilingOf(room, house) : ceilingHeight(house),
          top = j.top ?? 2.2;
        return {
          id: j.id,
          level: levelOf(j, byId),
          at: openingPlace(j, room),
          bot: j.sill ?? 0.9,
          top: top < 0 ? ceiling + top : top,
        };
      }),
  ].filter(o => o.at);
  for (let i = 0; i < openings.length; i++)
    for (let k = i + 1; k < openings.length; k++) {
      const p = openings[i],
        q = openings[k];
      if (p.level !== q.level) continue;
      // q as seen from p: how far along its line and how far off it
      const a = (p.at.rot * Math.PI) / 180,
        dx = q.at.x - p.at.x,
        dy = q.at.y - p.at.y,
        turned = Math.abs(Math.sin(((q.at.rot - p.at.rot) * Math.PI) / 180));
      if (turned > 0.26 || Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) > T) continue;
      const lx = dx * Math.cos(a) + dy * Math.sin(a),
        along = Math.min(p.at.w / 2, lx + q.at.w / 2) - Math.max(-p.at.w / 2, lx - q.at.w / 2),
        up = Math.min(p.top, q.top) - Math.max(p.bot, q.bot);
      if (along > 0.01 && up > 0.01)
        add('warning', q.id, `overlaps ${p.id} on the same wall`, 'openings-overlap', { other: p.id });
    }

  // every room has a way in: doors and open walls from outside (on the ground floor), or at least one door elsewhere
  const OUT = '\u0000outside',
    links = new Map();
  const link = (a, b) => {
    for (const [x, y] of [
      [a, b],
      [b, a],
    ]) {
      if (!links.has(x)) links.set(x, new Set());
      links.get(x).add(y);
    }
  };
  for (const b of builds)
    for (const [id, r] of Object.entries(b.doors))
      if (r.ok && r.rooms.length && !toNothing.has(id)) link(r.rooms[0] ?? OUT, r.rooms[1] ?? OUT);
  for (const r of rooms)
    for (const o of r.openTo || []) if (byId[o] && isRoom(byId[o]) && beside(r, byId[o], T)) link(r.id, o);
  for (const b of builds) for (const [p, q] of b.passages) link(p ?? OUT, q ?? OUT);
  const reached = new Set([OUT]),
    todo = [OUT];
  while (todo.length) for (const y of links.get(todo.pop()) || []) if (!reached.has(y) && reached.add(y)) todo.push(y);
  // a house on a slope is entered from below: when no room of the ground level has a door or an open wall to the
  // outside and a lower level has one, the highest such level is where one walks in
  const opensOut = l => everyRoom.some(r => levelOf(r, byId) === l && (links.get(OUT) || new Set()).has(r.id)),
    under = [...new Set(roomLevels)].filter(l => l < ground0 && opensOut(l)),
    ground = !opensOut(ground0) && under.length ? Math.max(...under) : ground0;
  for (const r of everyRoom) {
    if (levelOf(r, byId) === ground) {
      if (!reached.has(r.id))
        add('warning', r.id, 'no way in: no chain of doors or open walls reaches it from outside', 'no-way-in');
    } else if (!links.has(r.id)) add('warning', r.id, 'no door and no open wall: nothing leads into it', 'no-way-in');
  }

  // rooms on more than one level and nothing to go from one to the other. What goes up is a piece of kind steps, or
  // one named for what it is (stairs, a ladder, a lift), tall enough to be it: the two steps at the front door, a
  // ladder shelf and a lift-top table are not. A room named so (a stairwell drawn as a room) counts as well
  const storeys = [...new Set(roomLevels)].sort((p, q) => p - q).filter((l, i, all) => !i || l - all[i - 1] > ONE_STEP),
    rise = storeys.length > 1 ? Math.min(...storeys.slice(1).map((l, i) => l - storeys[i])) : 0,
    goesUp = o =>
      !!o &&
      o.onPlan !== false &&
      (isRoom(o)
        ? namedWayUp(o)
        : isObject(o) && (o.kind === 'steps' || namedWayUp(o)) && heightOf(o) >= Math.min(WAY_UP, 0.6 * rise) - 0.001);
  if (storeys.length > 1 && !items.some(goesUp))
    add(
      'warning',
      null,
      `rooms on levels ${storeys.join(' and ')} m, and nothing to go from one to the other: add the stairs (an object of kind steps, or one named stairs, ladder or lift, as tall as the rise)`,
      'no-stairs',
    );

  // storeys: a floor inside the height of the room below it, a step inside one storey, a room with nothing under it
  const areaItems = placed.filter(r => isArea(r) && !isObject(r) && straight(r) && r.w > 0 && r.h > 0);
  const lowest = Math.min(...roomLevels);
  for (const B of everyRoom) {
    const lb = levelOf(B, byId);
    if (lb <= lowest || !straight(B)) continue;
    const bb = box(B),
      below = areaItems.filter(r => levelOf(r, byId) < lb);
    for (const A of below.filter(isRoom)) {
      const la = levelOf(A, byId),
        top = la + ceilingOf(A, house),
        ab = box(A);
      if (lb >= top - 0.001) continue;
      const ox = Math.min(ab[2], bb[2]) - Math.max(ab[0], bb[0]),
        oy = Math.min(ab[3], bb[3]) - Math.max(ab[1], bb[1]);
      if (ox > 0.01 && oy > 0.01)
        add(
          'warning',
          B.id,
          `its floor (level ${lb}) is inside the height of ${A.id} below it, whose ceiling is at ${r3(top)}: raise ${B.id} or lower that ceiling (a mezzanine is not a level: it is an object of kind mezzanine in the room, with z)`,
          'level-cut',
          { other: A.id },
        );
      else if ((ox > -T - 0.01 && oy > 0.3) || (oy > -T - 0.01 && ox > 0.3))
        add(
          'warning',
          B.id,
          `it is ${cm(lb - la)} cm above ${A.id} next to it, inside one storey: each level builds its own walls, so the wall between them comes out twice and the areas count it twice. A step inside a storey is not modelled yet: put both on one level`,
          'level-step',
          { other: A.id },
        );
    }
    const clip = r => {
      const c = box(r);
      return [Math.max(c[0], bb[0]), Math.max(c[1], bb[1]), Math.min(c[2], bb[2]), Math.min(c[3], bb[3])];
    };
    const share = [B, ...below].some(shaped)
      ? sampled(bb, (x, y) => insideOf(B, x, y) && below.some(r => insideOf(r, x, y))) / sizeOf(B)
      : rectUnion(below.map(clip).filter(c => c[2] > c[0] && c[3] > c[1])) / ((bb[2] - bb[0]) * (bb[3] - bb[1]));
    // the ground floor and what is under it stand on the ground: only a floor above asks what holds it
    if (lb > ground0 && share < 0.5)
      add(
        'warning',
        B.id,
        `nothing under ${Math.round((1 - share) * 100)}% of it: a balcony or an overhang is fine; otherwise check its level and place`,
        'floating',
        { share: r3(share) },
      );
  }

  // outer walls stand outside the room: one at the lot line goes past it
  if (lot.width > 0 && lot.depth > 0)
    for (const b of builds) {
      const kindAt = (x, y) => {
        const i = Math.floor((x - b.g.X0) / b.g.S),
          j = Math.floor((y - b.g.Y0) / b.g.S);
        return i >= 0 && j >= 0 && i < b.g.NX && j < b.g.NY ? b.kind[j * b.g.NX + i] : EMPTY;
      };
      for (const r of b.rooms) {
        if (isDrawn(r)) continue; // its walls say it themselves
        const [x0, y0, x1, y1] = box(r);
        if (x0 < LX0 - 0.01 || y0 < LY0 - 0.01 || x1 > LX1 + 0.01 || y1 > LY1 + 0.01) continue; // already said
        const past = [];
        const look = (side, beyond, pts) => {
          if (beyond > 0.01 && pts.some(([x, y]) => kindAt(x, y) === WALL)) past.push(`${side} ${cm(beyond)} cm`);
        };
        const ys = [0.25, 0.5, 0.75].map(t => y0 + t * (y1 - y0)),
          xs = [0.25, 0.5, 0.75].map(t => x0 + t * (x1 - x0));
        look(
          'x-',
          LX0 + T - x0,
          ys.map(y => [(LX0 + x0 - T) / 2, y]),
        );
        look(
          'x+',
          x1 + T - LX1,
          ys.map(y => [(LX1 + x1 + T) / 2, y]),
        );
        look(
          'y-',
          LY0 + T - y0,
          xs.map(x => [x, (LY0 + y0 - T) / 2]),
        );
        look(
          'y+',
          y1 + T - LY1,
          xs.map(x => [x, (LY1 + y1 + T) / 2]),
        );
        if (past.length)
          add(
            'warning',
            r.id,
            `its outer wall goes past the lot line (${past.join(', ')}): walls stand outside the room's rectangle`,
            'past-lot',
          );
      }
    }

  // a plan spread far apart is worked out on a coarser grid
  for (const b of builds) if (b.g.coarse) add('warning', null, coarseNote(b, builds.length > 1), 'coarse-grid');
  // the areas against the reference (the deed, the listing): more than 10% apart is worth a look
  const ref = house && house.references && house.references.areas;
  if (ref && builds.length) {
    const got = areas(placed, house, builds);
    for (const k of ['usable', 'built'])
      if (ref[k] > 0 && Math.abs(got[k] - ref[k]) > ref[k] * 0.1)
        add(
          'warning',
          null,
          `${k} area ${fmt(got[k])} m² is ${Math.round((Math.abs(got[k] - ref[k]) / ref[k]) * 100)}% ${got[k] > ref[k] ? 'above' : 'below'} the reference (${fmt(ref[k])} m²${ref.source ? `, ${ref.source}` : ''}): a room missing, one drawn twice, or the outer walls traced on the wrong side`,
          'reference-area',
          { area: k, value: r6(got[k]), reference: ref[k] },
        );
  }
  return out;
}
