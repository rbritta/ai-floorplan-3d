// The plan as data and as short text (`summary`).
// Part of the core: no DOM and no disk access. It runs in the browser (plan editor and 3D) and in Node
// (CLI, server, tests); import it through core.js.

import { goodWall, wallPath } from './walls.js';
import { heightOf, layerOf } from './furniture.js';
import {
  cm,
  fmt,
  index,
  isDoor,
  isDrawn,
  isFreeWindow,
  isObject,
  isOutdoor,
  isRoom,
  isWall,
  isWindow,
  levelOf,
  onPlan,
  r3,
} from './items.js';
import { outlineOf } from './fields.js';
import { wallThickness } from './house-settings.js';
import {
  box,
  ceilingOf,
  doorLine,
  floorOf,
  holes,
  inBox,
  insideOf,
  mezzanineTiers,
  netArea,
  shaped,
  straight,
  windowLine,
} from './shapes.js';
import { areas, buildLevels, ceilingHeight, coarseNote } from './wall-grid.js';

/**
 * Where a door's leaf goes: `side` 1 opens towards -y at rot 0 (+x at rot 90), -1 the other way; the hinge is at the
 * low end of the door's line, or the high end with `flip`. { opensInto: room id or 'outside', hinge } for a swing or
 * pivot door; nothing for a sliding door or an opening. `reach` is how far from the door's line the floor on that
 * side is looked for: past the face of its wall.
 */
function swing(d, rooms, reach) {
  const kind = d.opens || 'swing';
  if (kind !== 'swing' && kind !== 'pivot') return {};
  const l = d.side === -1 ? -1 : 1,
    a = ((Number(d.rot) || 0) * Math.PI) / 180,
    // a pivot door turns on an axis halfway between its middle and its end
    hx = ((d.flip ? 1 : -1) * (d.w || 0.8)) / (kind === 'pivot' ? 4 : 2);
  const into = beside(d, rooms, l, reach, isRoom) || beside(d, rooms, l, reach, isOutdoor);
  const hinge = Math.abs(Math.cos(a)) > 0.5 ? d.x + hx * Math.cos(a) : d.y + hx * Math.sin(a);
  return { opensInto: into ? into.id : 'outside', hinge: r3(hinge) };
}
/** The room or area (the first of `rooms` that `is` one) `reach` metres from a door or window's line, on side l. */
function beside(d, rooms, l, reach, is) {
  const a = ((Number(d.rot) || 0) * Math.PI) / 180,
    px = d.x + reach * l * Math.sin(a),
    py = d.y - reach * l * Math.cos(a);
  return rooms.find(r => is(r) && (shaped(r) ? insideOf(r, px, py) : inBox(box(r), px, py))) || null;
}

/**
 * The plan as data: house, scenario (with its version), lot, levels, areas, and each room, outdoor area, object, door
 * and window with its position, area and where it stands (an object says the `room` it is in). `summary` writes it as
 * text; `summary --json` prints it.
 */
export function summaryData(house, items, scenario = null) {
  const lot = (house && house.lot) || {},
    builds = buildLevels(house, items),
    byId = index(items);
  const result = (id, what) => {
    for (const b of builds) if (b[what][id]) return b[what][id];
    return null;
  };
  const usable = Object.assign({}, ...builds.map(b => b.usable)),
    inside = Object.assign({}, ...builds.map(b => b.inside)),
    tiers = mezzanineTiers(items);
  // the rooms and areas on a door's level, the smaller first (in an L, the smaller room takes the overlap)
  const placedHere = d =>
    items
      .filter(r => (isRoom(r) || isOutdoor(r)) && onPlan(r) && levelOf(r, byId) === levelOf(d, byId))
      .sort((a, b) => a.w * a.h - b.w * b.h);
  // the room an object stands in, or the outdoor area: the one its middle is over (in an L, the smaller room)
  const standsIn = r => {
    const has = a => (shaped(a) ? insideOf(a, r.x, r.y) : inBox(box(a), r.x, r.y)),
      here = placedHere(r),
      a = here.find(a => isRoom(a) && has(a)) || here.find(a => isOutdoor(a) && has(a));
    return a ? { room: a.id } : {};
  };
  // how far from the line of a door the floor begins: half its wall (a drawn one has its own thickness) and a step
  const reachOf = res => {
    const w = res && res.drawn && byId[res.drawn[0]];
    return ((w && w.thickness) || wallThickness(house)) / 2 + 0.275;
  };
  // the rooms and areas a drawn wall stands between: what is on each side of its middle
  const sidesOf = w => {
    const [x0, y0] = w.from,
      [x1, y1] = w.to,
      mid = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, rot: (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI },
      reach = (w.thickness || wallThickness(house)) / 2 + 0.1,
      here = placedHere(w),
      sides = [1, -1].map(l => beside(mid, here, l, reach, r => isRoom(r) || isOutdoor(r)));
    return [...new Set(sides.filter(Boolean).map(r => r.id))];
  };
  const placed = r => {
    const [a, b, c, e] = box(r),
      cut = holes(r, items);
    return {
      id: r.id,
      name: r.name ?? null,
      type: r.type,
      level: levelOf(r, byId),
      x: [r3(a), r3(c)],
      y: [r3(b), r3(e)],
      size: [r3(c - a), r3(e - b)],
      ...(r.rot && !straight(r) ? { rot: r.rot } : {}),
      area: r3(netArea(r, items)),
      ...(shaped(r) ? { outline: outlineOf(r).map(p => p.map(r3)) } : {}),
      ...(cut.length ? { cutBy: cut.map(h => h.id) } : {}),
    };
  };
  return {
    house: { id: house.id ?? null, name: house.name || house.id || null },
    scenario: scenario
      ? { id: scenario.id ?? null, name: scenario.name || scenario.id || null, version: scenario.version || 0 }
      : null,
    lot: {
      width: lot.width ?? null,
      depth: lot.depth ?? null,
      ...(lot.x || lot.y ? { x: lot.x || 0, y: lot.y || 0 } : {}),
    },
    wallThickness: wallThickness(house),
    levels: builds.map(b => b.level),
    notes: builds.filter(b => b.g.coarse).map(b => coarseNote(b, builds.length > 1)),
    areas: areas(items, house, builds),
    reference: (house.references && house.references.areas) || null,
    rooms: items.filter(isRoom).map(r => ({
      ...placed(r),
      usable: usable[r.id] ?? null,
      inside: inside[r.id] ?? null,
      openTo: r.openTo || [],
      ...(isDrawn(r) ? { walls: 'drawn' } : {}),
      floor: floorOf(r, house),
      ceiling: ceilingOf(r, house),
    })),
    walls: items
      .filter(w => isWall(w) && onPlan(w) && goodWall(w))
      .map(w => ({
        id: w.id,
        name: w.name ?? null,
        level: levelOf(w, byId),
        from: w.from,
        to: w.to,
        length: r3(wallPath(w).length),
        thickness: w.thickness || wallThickness(house),
        height: w.height || ceilingHeight(house),
        ...(w.heightTo ? { heightTo: w.heightTo } : {}),
        ...(w.arc ? { arc: w.arc } : {}),
        ...(w.left ? { left: w.left } : {}),
        ...(w.right ? { right: w.right } : {}),
        rooms: sidesOf(w),
      })),
    outdoor: items.filter(isOutdoor).map(r => ({ ...placed(r), floor: floorOf(r, house) })),
    objects: items
      .filter(r => isObject(r) && onPlan(r))
      .map(r => ({
        ...placed(r),
        ...standsIn(r),
        height: heightOf(r),
        ...(r.kind ? { kind: r.kind, facing: r.facing || 'y+' } : {}),
        ...(r.z ? { z: r.z } : {}),
        // the mezzanine it stands on, or over: it goes with that one when the pages hide the mezzanine
        ...(tiers.on.has(r.id) && tiers.on.get(r.id) !== r.id ? { on: tiers.on.get(r.id) } : {}),
        ...(r.layer || r.kind ? { layer: layerOf(r) } : {}),
        ...(r.target ? { target: r.target } : {}),
        ...(r.group ? { group: r.group } : {}),
        ...(r.model ? { model: r.model } : {}),
      })),
    doors: items
      .filter(r => isDoor(r) && onPlan(r))
      .map(d => {
        const l = doorLine(d),
          res = result(d.id, 'doors'),
          here = placedHere(d),
          reach = reachOf(res),
          onto =
            res && res.ok && res.rooms.includes(null)
              ? beside(d, here, 1, reach, isOutdoor) || beside(d, here, -1, reach, isOutdoor)
              : null;
        return {
          id: d.id,
          name: d.name ?? null,
          opens: d.opens || 'swing',
          w: d.w,
          level: levelOf(d, byId),
          ...(straight(d)
            ? { line: { axis: l.o === 'v' ? 'x' : 'y', at: r3(l.c), from: r3(l.a), to: r3(l.b) } }
            : { line: null, x: d.x, y: d.y, rot: d.rot }),
          ...(d.glass ? { glass: true } : {}),
          between: res && res.ok ? res.rooms.map(x => x || 'outside') : null,
          ...swing(d, here, reach),
          // the yard, terrace or garage on its outer side, when one is drawn there
          ...(onto ? { onto: onto.id } : {}),
        };
      }),
    windows: items
      .filter(r => isWindow(r) && onPlan(r))
      .map(j => {
        const l = windowLine(j, byId[j.room]),
          free = isFreeWindow(j),
          res = free ? result(j.id, 'windows') : null;
        return {
          id: j.id,
          name: j.name ?? null,
          ...(free
            ? // one on a drawn wall says the rooms that wall closes
              { x: j.x, y: j.y, rot: j.rot || 0, level: levelOf(j, byId), rooms: res ? res.rooms.filter(Boolean) : [] }
            : { room: j.room, wall: j.wall || 'x+' }),
          w: j.full ? null : j.w || 1.2,
          full: !!j.full,
          ...(free
            ? {}
            : {
                axis: (j.wall || 'x+')[0] === 'x' ? 'y' : 'x',
                center: l && !j.full ? r3((l.a + l.b) / 2) : null,
              }),
          sill: j.sill ?? 0.9,
          top: j.top ?? 2.2,
          open: !!j.open,
          glass: !!j.open && !!j.glass,
        };
      }),
    offPlan: items.filter(r => r.onPlan === false).map(r => ({ id: r.id, name: r.name ?? null, type: r.type })),
  };
}

/**
 * A part of the plan's data, for a shorter answer. `plan`: everything but the objects and the drawn walls, which are
 * only counted (`objectCount`, by the room they stand in, and `wallCount`: furniture is most of a furnished house's
 * summary, and walls most of one drawn wall by wall). `room`: one room or outdoor area with the objects in it, its
 * drawn walls, the doors that lead to it and its windows (`only` names it).
 */
export function summaryPart(d, { plan = false, room = null } = {}) {
  if (room != null) {
    const mine = r => r.id === room;
    return {
      ...d,
      only: room,
      rooms: d.rooms.filter(mine),
      walls: d.walls.filter(w => w.rooms.includes(room)),
      outdoor: d.outdoor.filter(mine),
      objects: d.objects.filter(o => o.room === room),
      doors: d.doors.filter(x => (x.between || []).includes(room) || x.onto === room),
      windows: d.windows.filter(j => j.room === room || (j.rooms || []).includes(room)),
      offPlan: [],
    };
  }
  if (!plan) return d;
  const byRoom = {};
  for (const o of d.objects) byRoom[o.room || ''] = (byRoom[o.room || ''] || 0) + 1;
  const { objects, walls, ...rest } = d;
  return { ...rest, objectCount: { total: objects.length, byRoom }, wallCount: walls.length };
}

/**
 * Short text of the plan, to paste into a prompt. `part` asks for less: { plan: true } leaves the objects out,
 * { room: id } gives one room and what is in it (see `summaryPart`).
 */
export function summary(house, items, scenario, part = {}) {
  const d = summaryPart(summaryData(house, items, scenario), part),
    multi = d.levels.length > 1,
    ar = d.areas,
    lines = [];
  lines.push(
    `${d.house.name} · scenario ${d.scenario ? `${d.scenario.name} v${d.scenario.version}` : '?'} · lot ${d.lot.width} × ${d.lot.depth} m · walls ${cm(d.wallThickness)} cm` +
      (multi ? ` · levels ${d.levels.join(', ')} m` : ''),
  );
  // one room: the notes and the areas of the whole house are left to the whole summary
  if (d.only == null) {
    for (const n of d.notes) lines.push(`note: ${n}`);
    const ref = d.reference;
    lines.push(
      `areas: rooms ${fmt(ar.rooms)} m², usable ${fmt(ar.usable)}, built ${fmt(ar.built)}, rooms + garage ${fmt(ar.roomsAndGarage)}` +
        (ref
          ? ` (reference: ${Object.entries(ref)
              .filter(([k]) => k !== 'source')
              .map(([k, v]) => `${k} ${fmt(v)}`)
              .join(', ')})`
          : ''),
    );
  }
  const at = r => (multi ? ` level ${r.level}` : '');
  const line = r =>
    `${r.id} "${r.name}" ${r.type}: x ${r.x[0]}–${r.x[1]}, y ${r.y[0]}–${r.y[1]} (${fmt(r.size[0])} × ${fmt(r.size[1])} m${r.rot ? `, rotated ${r.rot}°` : ''})` +
    (r.outline ? `, outline of ${r.outline.length} points` : '') +
    (r.cutBy ? `, L-shaped: cut by ${r.cutBy.join(', ')}, net ${fmt(r.area)} m²` : `, ${fmt(r.area)} m²`) +
    (r.usable != null
      ? ` (usable ${fmt(r.usable)}${r.inside ? `, inside ${fmt(r.inside[0])} × ${fmt(r.inside[1])}` : ''})`
      : '') +
    at(r);
  const sec = (title, list, fn) => {
    if (!list.length) return;
    lines.push(`${title}:`);
    for (const r of list) lines.push('  ' + fn(r));
  };
  sec(
    'rooms',
    d.rooms,
    r =>
      line(r) + (r.openTo.length ? ` open to ${r.openTo.join(', ')}` : '') + ` floor ${r.floor} ceiling ${r.ceiling}`,
  );
  sec('outdoor', d.outdoor, r => line(r) + ` floor ${r.floor}`);
  if (d.objectCount && d.objectCount.total) {
    const by = Object.entries(d.objectCount.byRoom)
      .sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1))
      .map(([id, n]) => `${id || 'in no room'} ${n}`);
    lines.push(
      `objects: ${d.objectCount.total}, not listed here (${by.join(', ')}): summary --room <id> lists a room's, summary lists them all`,
    );
  }
  sec(
    'objects',
    d.objects || [],
    r =>
      line(r) +
      ` height ${r.height}` +
      (r.kind ? ` ${r.kind} facing ${r.facing}` : '') +
      (r.z ? ` z ${r.z}` : '') +
      (r.on ? ` on ${r.on}` : '') +
      (r.layer && r.layer !== 'furniture' ? ` layer ${r.layer}` : '') +
      (r.target ? ` looks at ${r.target.join(',')}` : '') +
      (r.group ? ` group ${r.group}` : '') +
      (r.model ? ` model ${r.model}` : ''),
  );
  if (d.wallCount)
    lines.push(
      `drawn walls: ${d.wallCount}, not listed here: summary --room <id> lists a room's, summary lists them all`,
    );
  sec(
    'drawn walls',
    d.walls || [],
    w =>
      `${w.id}${w.name ? ` "${w.name}"` : ''}: ${w.from.join(',')} to ${w.to.join(',')} (${fmt(w.length)} m, ${cm(w.thickness)} cm thick, ${fmt(w.height)}${w.heightTo ? ` to ${fmt(w.heightTo)}` : ''} m high${w.arc ? `, curved ${w.arc}°` : ''})` +
      (w.left || w.right ? ` left ${w.left || '-'} right ${w.right || '-'}` : '') +
      at(w),
  );
  sec(
    'doors',
    d.doors,
    x =>
      `${x.id} "${x.name}" ${x.opens} ${fmt(x.w)} m ` +
      (x.line
        ? `on line ${x.line.axis}=${x.line.at} from ${x.line.from} to ${x.line.to}`
        : `at ${x.x},${x.y} turned ${x.rot}°`) +
      (x.between ? ` between ${x.between.join(' and ')}${x.onto ? ` (${x.onto})` : ''}` : ' NOT ON A WALL') +
      (x.opensInto
        ? `, opens into ${x.opensInto}` +
          (x.line
            ? ` (${x.opens === 'pivot' ? 'pivot' : 'hinge'} at ${x.line.axis === 'x' ? 'y' : 'x'}=${x.hinge})`
            : '')
        : '') +
      at(x),
  );
  sec(
    'windows',
    d.windows,
    j =>
      `${j.id} "${j.name}" ${j.room ? `in ${j.room} wall ${j.wall}` : `at ${j.x},${j.y}${j.rot ? ` turned ${j.rot}°` : ''}${j.rooms && j.rooms.length ? ` of ${j.rooms.join(' and ')}` : ''}`}` +
      (j.full ? ' full' : ` ${fmt(j.w)} m`) +
      (j.center != null ? ` center ${j.axis}=${j.center}` : '') +
      ` sill ${j.sill} top ${j.top}${j.open ? (j.glass ? ' (beam, glass below it)' : ' (no glass below)') : ''}`,
  );
  sec('off the plan', d.offPlan, r => `${r.id} "${r.name}" ${r.type}`);
  return lines.join('\n');
}
