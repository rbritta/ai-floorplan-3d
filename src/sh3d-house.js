// Turns what a Sweet Home 3D file says (sh3d-read.js) into a house of this project: house.json, the items of its
// scenario, the models and the pictures. Nothing is written here: everything comes back in memory.
//
// Kept as drawn: walls (at any angle, curved, sloping, with the finish and the skirting of each side), rooms, doors and
// windows with the shape of their hole, furniture with its model, colours and pictures, levels, labels, the scan the
// plan was drawn over. What the program has no word for is worked out: what each room and piece is, which openings
// one walks through. Everything guessed, changed or left out is said in `notes`.
import path from 'node:path';
import { asciiName } from './image.js';
import { meanColour } from './pixels.js';
import { textureFile } from './textures.js';
import { pathPolygons } from './svg-path.js';
import { pieceModels } from './sh3d-models.js';
import { roomsOf } from './wall-rooms.js';
import { pieceIs, openingIs, roomIs, ROOM_TYPE } from './sh3d-words.js';
import { FORMAT, checkItem, cleanItem, fromOutline, r3 } from './core.js';
import { buildWalls, goodWall, wallPath, signedArea, inPolygon, crossesItself, JOINT } from './walls.js';

const MARGIN = 1; // metres of lot around the house
const MOST_POINTS = 500;
const RAD = Math.PI / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const same = (a, b, tol = 1e-4) => Math.abs(a - b) <= tol;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const slug = (text, most) =>
  asciiName(String(text || ''))
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, most)
    .replace(/^-+|-+$/g, '');

/** Gives each name a key of its own: "Bed", "Bed" → bed, bed-2. */
function namer(most, taken = []) {
  const used = new Set(taken);
  return (text, fallback) => {
    const base = slug(text, most - 4) || fallback;
    let key = base;
    for (let n = 2; used.has(key); n++) key = `${base}-${n}`;
    used.add(key);
    return key;
  };
}
/** The value with most weight in [[value, weight]], values within a millimetre being one. */
function commonest(pairs) {
  const sums = new Map();
  for (const [v, w] of pairs) sums.set(r3(v), (sums.get(r3(v)) || 0) + w);
  return [...sums].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
/** How far a point is from an outline. */
function toOutline(pts, x, y) {
  let best = Infinity;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length],
      [dx, dy] = [b[0] - a[0], b[1] - a[1]],
      l = dx * dx + dy * dy,
      t = l ? clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l, 0, 1) : 0;
    best = Math.min(best, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy));
  });
  return best;
}
const perimeter = pts => pts.reduce((s, p, i) => s + Math.hypot(p[0] - pts.at(i - 1)[0], p[1] - pts.at(i - 1)[1]), 0);
/** An outline with no point twice, nor any in the middle of a straight side. */
function tidy(points) {
  let pts = points.filter((p, i) => Math.hypot(p[0] - points.at(i - 1)[0], p[1] - points.at(i - 1)[1]) > 5e-4);
  const straight = (a, b, c) => {
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
    return (
      l > 1e-6 &&
      Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / l < 5e-4 &&
      (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) > 0
    );
  };
  if (pts.length > 4) pts = pts.filter((p, i) => !straight(pts.at(i - 1), p, pts[(i + 1) % pts.length]));
  while (pts.length > MOST_POINTS) pts = pts.filter((_, i) => i % 2 === 0);
  return pts;
}

/**
 * { house, items, files, models, notes, counts } from a file read by readSh3d: `files` are the pictures and models by
 * their path in the house, `models` the entries of the catalogue. `template` gives the defaults and the materials a
 * new house starts with, and `T` the words of its language.
 */
export async function houseFromSh3d(home, { id, name, locale = 'en', template, T }) {
  const notes = [],
    note = text => notes.push(text),
    files = new Map(),
    items = [],
    newId = namer(60),
    levels = new Map(home.levels.map(l => [l.id, l])),
    ground = { elevation: 0, height: home.wallHeight, shown: true },
    levelOf = o => levels.get(o.level) || ground,
    zOf = o => r3(clamp(levelOf(o).elevation, -10, 100)),
    // what stands together: the levels that show at one height are one floor, a hidden level is a floor by itself
    // (a layout as it could be, at the height of the one that is)
    floorOf = o => (levelOf(o).shown ? '' : `${o.level} `) + zOf(o),
    onLevel = z => (z ? { level: z } : {});

  // ---------- walls ----------
  const walls = joined(home, zOf, note);
  // a level with walls and no room drawn has the rooms its walls close
  const drawn = new Set(home.rooms.map(floorOf)),
    traced = [...new Set(walls.map(floorOf))]
      .filter(f => !drawn.has(f))
      .flatMap(f => {
        const here = walls.filter(w => floorOf(w) === f);
        return roomsOf(here).map(points => ({ level: here[0].level, name: '', points, ceilingShown: true }));
      });
  home = { ...home, rooms: [...home.rooms, ...traced] };

  // ---------- where 0, 0 goes ----------
  const flat = (list, out = []) => {
    for (const p of list)
      if (p.sort === 'group') flat(p.kids, out);
      else out.push(p);
    return out;
  };
  const pieces = flat(home.pieces),
    extent = [Infinity, Infinity, -Infinity, -Infinity],
    reach = (x, y, by = 0) => {
      extent[0] = Math.min(extent[0], x - by);
      extent[1] = Math.min(extent[1], y - by);
      extent[2] = Math.max(extent[2], x + by);
      extent[3] = Math.max(extent[3], y + by);
    };
  for (const w of walls) for (const [x, y] of wallPath(w).pts) reach(x, y, w.thickness / 2);
  for (const q of home.rooms) for (const [x, y] of q.points) reach(x, y);
  for (const p of pieces) {
    const [c, s] = [Math.abs(Math.cos(p.angle * RAD)), Math.abs(Math.sin(p.angle * RAD))],
      [w, d] = p.box;
    for (const k of [-1, 1]) reach(p.x + (k * (w * c + d * s)) / 2, p.y + (k * (w * s + d * c)) / 2);
  }
  if (!Number.isFinite(extent[0])) extent.splice(0, 4, 0, 0, 8, 8);
  // whole centimetres, so what was drawn on round numbers stays on them
  const DX = r3(MARGIN - Math.floor(extent[0] * 100 + 1e-6) / 100),
    DY = r3(MARGIN - Math.floor(extent[1] * 100 + 1e-6) / 100),
    at = ([x, y]) => [r3(x + DX), r3(y + DY)],
    up = v => Math.ceil(v * 10 - 1e-6) / 10,
    lot = { width: up(extent[2] + DX + MARGIN), depth: up(extent[3] + DY + MARGIN) };
  for (const w of walls) [w.from, w.to] = [at(w.from), at(w.to)];

  // ---------- finishes ----------
  const materials = Object.fromEntries(
      Object.entries(template.materials).map(([k, m]) => [k, { ...m, name: (T.materialNames || {})[k] || m.name }]),
    ),
    finishKey = finishes(home, { materials, files, T, DX, DY, note });

  // ---------- heights ----------
  const heights = new Map(); // of the walls of each level
  for (const w of walls) {
    if (!heights.has(w.z)) heights.set(w.z, []);
    heights.get(w.z).push([Math.max(w.height, w.heightTo ?? 0), wallPath(w).length]);
  }
  const usedZ = [...walls, ...home.rooms, ...pieces].map(zOf),
    topZ = Math.max(...usedZ, 0);
  /** How high the ceiling of a room is: under the next level, or on the walls when there is none above. */
  const ceilingOf = q => {
    const z = zOf(q);
    if (z < topZ) return levelOf(q).height;
    const here = walls.filter(w => floorOf(w) === floorOf(q)),
      pts = q.points.map(at),
      around = q.ceilingFlat
        ? here
        : here.filter(w => {
            const p = wallPath(w).pts;
            return [p[0], p[p.length >> 1], p.at(-1)].some(e => toOutline(pts, ...e) < w.thickness / 2 + 0.1);
          });
    return (
      Math.max(...(around.length ? around : here).map(w => Math.max(w.height, w.heightTo ?? 0)), 0) || home.wallHeight
    );
  };
  // the usual ceiling is the one of the rooms that show: a hidden layout does not set the height of the house
  const byArea = list => commonest(list.map(q => [ceilingOf(q), Math.abs(signedArea(q.points))])),
    usual = clamp(
      byArea(home.rooms.filter(q => levelOf(q).shown)) ??
        byArea(home.rooms) ??
        commonest([...heights.values()].flat()) ??
        home.wallHeight,
      1.5,
      20,
    ),
    thick = clamp(commonest(walls.map(w => [w.thickness, wallPath(w).length])) ?? 0.15, 0.05, 0.6);

  // ---------- wall items ----------
  for (const w of walls) {
    const side = s => finishKey(w[s], { wall: w, side: s }),
      sides = { left: side('left'), right: side('right') },
      board = s => {
        const b = w.boards[s];
        if (!b || !(b.height > 0)) return undefined;
        const material = finishKey(b.finish) || sides[s];
        return {
          height: r3(Math.min(b.height, 5)),
          thickness: r3(clamp(b.thickness, 0.001, 0.5)),
          ...(material ? { material } : {}),
        };
      };
    w.item = {
      id: newId('wall', 'wall'),
      type: 'wall',
      ...onLevel(w.z),
      // the walls of a hidden level stay off the plan, like its rooms and its furniture
      ...(levelOf(w).shown ? {} : { onPlan: false }),
      from: w.from,
      to: w.to,
      ...(same(w.thickness, thick) ? {} : { thickness: r3(clamp(w.thickness, 0.005, 5)) }),
      ...(same(w.height, usual) ? {} : { height: r3(clamp(w.height, 0.01, 50)) }),
      ...(w.heightTo != null && !same(w.heightTo, w.height) ? { heightTo: r3(clamp(w.heightTo, 0.01, 50)) } : {}),
      ...(Math.abs(w.arc) > 0.1 ? { arc: r3(clamp(w.arc, -350, 350)) } : {}),
      ...sides,
      topFinish: w.top ? finishKey({ color: w.top }) : undefined,
      skirtingLeft: board('left'),
      skirtingRight: board('right'),
    };
    items.push(w.item);
  }

  // ---------- doors and windows, furniture ----------
  const models = pieceModels(home),
    problems = new Map(), // why a piece has no model → names
    loose = [],
    raised = [],
    sunk = [],
    hidden = [],
    moved = [],
    objects = [], // { item, room, z } to tell what each room is
    doors = [],
    groupKey = namer(32);
  const groups = new Map(); // the outermost group of each piece
  const inGroup = (list, key) => {
    for (const p of list) {
      if (p.sort !== 'group') {
        if (key) groups.set(p, key);
        continue;
      }
      inGroup(p.kids, key || groupKey(p.name, 'group'));
    }
  };
  inGroup(home.pieces, null);
  const cover = opening => {
    const here = walls.filter(w => w.z === opening.z).map(w => w.item);
    return buildWalls(here, [{ ...opening, id: 'it' }], { thickness: thick, height: usual }).openings.it.cover;
  };
  const wear = async p => {
    const got = p.model ? await models.use(p) : { problem: 'no model in the file' };
    if (got.problem) {
      if (!problems.has(got.problem)) problems.set(got.problem, new Set());
      problems.get(got.problem).add(p.name || p.catalog || 'a piece with no name');
      return { fields: p.color ? { color: p.color } : {} };
    }
    return {
      fields: { model: got.key, ...(got.mirror ? { mirror: true } : {}) },
      color: got.color,
      size: models.models[got.key].size,
    };
  };
  for (const p of pieces) {
    const z = zOf(p),
      off = !p.shown || !levelOf(p).shown,
      [x, y] = [p.x + DX, p.y + DY],
      rot = p.angle,
      place = { ...onLevel(z), x: r3(x), y: r3(y) },
      worn = await wear(p),
      common = off ? { onPlan: false } : {};
    if (off) hidden.push(p.name || p.catalog);
    if (p.moves.length) moved.push(p.name || p.catalog);
    if (p.sort === 'opening' && !p.pitch && !p.roll) {
      const o = opening(p, x, y, z);
      // one with less than half of it on a wall is a thing standing there, as `validate` would say
      if (cover(o) >= 0.5) {
        const what = openingIs(p),
          glass = what.glass || undefined,
          base = {
            name: p.name || (o.door ? T.door : T.types.window),
            ...common,
            ...place,
            w: r3(clamp(p.size[0], 0.1, o.door ? 10 : 30)),
            ...(rot ? { rot } : {}),
            depth: r3(clamp(p.size[1], 0.01, 5)),
            ...(o.cut ? { cut: o.cut } : {}),
            ...worn.fields,
          };
        if (o.oddShape) note(`${base.name}: the shape of its opening could not be read; it is a rectangle here`);
        if (o.door) {
          if (p.z > 0.001) raised.push(`${base.name} (${Math.round(p.z * 100)} cm)`);
          const item = {
            id: newId(p.name, 'door'),
            type: 'door',
            ...base,
            height: r3(clamp(p.z + p.size[2], 0.5, 10)),
            ...swing(p, what),
            glass,
          };
          items.push(item);
          doors.push({ x: item.x, y: item.y, z });
        } else
          items.push({
            id: newId(p.name, 'window'),
            type: 'window',
            ...base,
            sill: r3(clamp(p.z, 0, 20)),
            top: r3(clamp(Math.max(p.z, 0) + p.size[2], 0.01, 20)),
          });
        continue;
      }
      loose.push(p.name || p.catalog);
    }
    const what = pieceIs(p),
      [w, d, h] = (p.pitch || p.roll ? worn.size : p.size) || p.box,
      size = v => r3(Math.max(v, 0.005)),
      side = rot % 90 === 0;
    if (p.z < -0.001) sunk.push(p.name || p.catalog);
    const item = {
      id: newId(p.name, 'object'),
      type: 'object',
      name: p.name || (what.kind && T.kinds[what.kind]) || T.types.object,
      ...common,
      ...place,
      w: size(side && rot % 180 ? d : w),
      h: size(side && rot % 180 ? w : d),
      ...(side ? { facing: ['y+', 'x-', 'y-', 'x+'][rot / 90] } : { facing: 'y+', rot }),
      height: r3(clamp(h, 0.01, 50)),
      ...(p.z > 0.0005 ? { z: r3(Math.min(p.z, 50)) } : {}),
      ...(what.kind ? { kind: what.kind } : {}),
      ...(what.layer ? { layer: what.layer } : {}),
      ...(worn.color ? { color: worn.color } : {}),
      ...worn.fields,
      ...(worn.fields.model ? { stretch: true } : {}),
      ...(groups.has(p) ? { group: groups.get(p) } : {}),
    };
    items.push(item);
    if (!off) objects.push({ x: item.x, y: item.y, z, kind: what.kind, room: what.room });
  }

  // ---------- rooms ----------
  const labels = home.labels.filter(l => l.text).map(l => ({ ...l, z: zOf(l), at: at([l.x, l.y]) })),
    rooms = [],
    strips = [];
  let crossed = 0;
  for (const q of home.rooms) {
    const pts = tidy(q.points.map(at)),
      z = zOf(q);
    if (pts.length < 3 || Math.abs(signedArea(pts)) < 0.01) continue;
    const near = doors.filter(d => d.z === z && (inPolygon(pts, d.x, d.y) || toOutline(pts, d.x, d.y) < 0.35)),
      // a strip of floor drawn under a door: here the floor goes into the opening by itself
      across = (2 * Math.abs(signedArea(pts))) / perimeter(pts);
    if (across < 0.35 && near.length && !q.name) {
      strips.push(q);
      continue;
    }
    if (crossesItself(pts)) crossed++;
    rooms.push({ q, pts, z, doors: near.length, inside: objects.filter(o => o.z === z && inPolygon(pts, o.x, o.y)) });
  }
  for (const r of rooms) {
    r.name = r.q.name;
    // a room with no name and a text over it: that is its name
    if (!r.name) {
      const l = labels.find(l => !l.used && l.z === r.z && inPolygon(r.pts, ...l.at));
      if (l) {
        r.name = l.text.split(/\r?\n/)[0].trim();
        l.used = true;
      }
    }
    r.is = roomIs(r.name) || (r.name ? 'room' : null) || guess(r);
    r.guessed = !r.name;
  }
  const guessed = rooms.filter(r => r.guessed);
  for (const kind of new Set(guessed.map(r => r.is))) {
    const list = guessed.filter(r => r.is === kind);
    list.forEach(
      (r, i) => (r.name = list.length > 1 || kind === 'room' ? `${T.roomNames[kind]} ${i + 1}` : T.roomNames[kind]),
    );
  }
  for (const r of rooms) {
    let type = ROOM_TYPE[r.is];
    // a terrace closed by walls on nearly every side is a room of the house
    if (
      type === 'outdoor' &&
      closed(
        r,
        walls.filter(w => floorOf(w) === floorOf(r.q)),
      ) > 0.75
    )
      type = 'living';
    const { points, ...box } = fromOutline(r.pts),
      rect = r.pts.length === 4 && r.pts.every((p, i) => p[0] === r.pts.at(i - 1)[0] || p[1] === r.pts.at(i - 1)[1]),
      inner = type !== 'outdoor' && type !== 'garage',
      ceiling = clamp(ceilingOf(r.q), 1.5, 20);
    r.item = {
      id: newId(r.name, 'room'),
      name: r.name,
      type,
      ...(levelOf(r.q).shown ? {} : { onPlan: false }),
      ...onLevel(r.z),
      ...box,
      ...(rect ? {} : { points }),
      ...(inner ? { walls: 'drawn' } : {}),
      floor: finishKey(r.q.floor, { floor: r.pts }),
      ...(inner && !same(ceiling, usual) ? { ceilingHeight: r3(ceiling) } : {}),
      ...(inner ? { ceilingFinish: finishKey(r.q.ceiling, { floor: r.pts }) } : {}),
    };
  }
  items.unshift(...rooms.map(r => r.item));

  // ---------- the house ----------
  const groundFinish = finishKey(home.ground, { floor: null }),
    paint = groundFinish && materials[groundFinish],
    house = {
      format: FORMAT,
      id,
      name: name || home.name || id,
      locale,
      defaultScenario: 'current',
      lot,
      defaults: {
        ...template.defaults,
        ceilingHeight: r3(usual),
        wetCeilingHeight: r3(usual),
        wallThickness: r3(thick),
      },
      materials,
      surroundings: [
        {
          name: T.groundName,
          x0: -30,
          x1: r3(lot.width + 30),
          y0: -30,
          y1: r3(lot.depth + 30),
          level: -0.03,
          ...(paint && paint.image ? { material: groundFinish } : { color: paint ? paint.color : '#a8a8a8' }),
        },
      ],
      fences: [],
      labels: labels
        .filter(l => !l.used)
        .map(l => ({ text: l.text, x: l.at[0], y: l.at[1], ...(l.angle ? { angle: l.angle } : {}) })),
    };
  if (paint && !paint.image) delete materials[groundFinish];
  const c = home.compass;
  if (c && c.shown) {
    const [x, y] = at([c.x, c.y]),
      within = x > -2 && y > -2 && x < lot.width + 2 && y < lot.depth + 2;
    house.north = within ? { x, y, angle: c.north } : { x: 0.8, y: 0.8, angle: c.north };
  }
  // a home whose ceilings were hidden was looked at from above: the 3D opens without the roof too
  const bare = home.rooms.filter(q => !q.ceilingShown).length;
  if (bare > home.rooms.length / 2) house.view3d = { view: 'open' };
  scan(home, { house, files, DX, DY, note });

  // ---------- the catalogue ----------
  const catalogue = {},
    today = new Date().toISOString().slice(0, 10);
  for (const [key, m] of Object.entries(models.models)) {
    const p = m.piece,
      what = p.sort === 'opening' ? {} : pieceIs(p),
      file = `models/${key}.glb`;
    files.set(file, m.bytes);
    catalogue[key] = {
      name: p.name || p.catalog || key,
      ...(what.kind ? { kind: what.kind } : {}),
      size: m.size.map(r3),
      file,
      bytes: m.bytes.length,
      source: p.catalog ? `Sweet Home 3D, ${p.catalog}` : 'Sweet Home 3D',
      ...(p.license ? { license: p.license } : {}),
      ...(p.author ? { author: p.author } : {}),
      added: today,
    };
  }

  // ---------- what the person has to know ----------
  const list = (names, most = 6) => {
    const each = new Map();
    for (const n of names) each.set(n, (each.get(n) || 0) + 1);
    const all = [...each].map(([n, k]) => (k > 1 ? `${n} (${k})` : n));
    return all.length > most ? `${all.slice(0, most).join(', ')} and ${all.length - most} more` : all.join(', ');
  };
  if (guessed.length)
    note(
      `${plural(guessed.length, 'room')} had no name: named by what is inside (${list(
        guessed.map(r => r.name),
        12,
      )}); set <id> name="..." type=... where it is wrong`,
    );
  if (traced.length)
    note(
      `${plural(traced.length, 'room')} made from what the walls close, on ${drawn.size ? 'a level' : 'a plan'} with no rooms drawn`,
    );
  if (!home.rooms.length && walls.length)
    note(
      'the file has no rooms and its walls close none: add them (add living "Living room" points="x,y x,y ...") for floors and areas',
    );
  if (strips.length)
    note(`${plural(strips.length, 'strip')} of floor under a door left out: the floor goes into an opening by itself`);
  if (home.damaged)
    note(
      `${plural(home.damaged, 'wall, room or piece', 'walls, rooms or pieces')} with a place that cannot be read left out`,
    );
  if (raised.length) note(`doors a little above the floor now start on it, to be walked through: ${list(raised)}`);
  if (loose.length) note(`doors and windows on no wall came as objects: ${list(loose)}`);
  if (sunk.length) note(`pieces that began under the floor now stand on it: ${list(sunk)}`);
  if (hidden.length) note(`hidden in the file, kept off the plan here: ${list(hidden)}`);
  const hiddenWalls = walls.filter(w => !levelOf(w).shown).length;
  if (hiddenWalls) note(`${plural(hiddenWalls, 'wall')} of a hidden level kept off the plan`);
  // two levels at one height are two layouts of the same floor: said, so that nobody takes them for one
  const atHeight = new Map();
  for (const l of home.levels) atHeight.set(zOf({ level: l.id }), [...(atHeight.get(zOf({ level: l.id })) || []), l]);
  for (const same of atHeight.values())
    if (same.length > 1)
      note(
        `levels ${list(same.map(l => l.name || l.id))} are at the same height${same.some(l => !l.shown) ? ': what is on the hidden one is off the plan (set <id> onPlan=true shows a piece; a layout to compare belongs in a scenario of its own)' : ': their rooms and walls share one floor here'}`,
      );
  if (moved.length) note(`pieces with parts moved by hand (a door left open) are as their model comes: ${list(moved)}`);
  if (crossed)
    note(`${plural(crossed, 'room')} with an outline that crosses itself: redraw ${crossed > 1 ? 'them' : 'it'}`);
  for (const [why, names] of problems) note(`no 3D model (${why}): ${list(names)}; drawn as a simple piece`);
  if (models.missing.size) note(`pictures the file does not have: ${list(models.missing)}`);
  if (pieces.some(p => p.stairs)) note('the hole a staircase makes in the floor above is not drawn');
  if (home.lines) note(`${plural(home.lines, 'line')} drawn on the plan left out`);
  if (home.measures) note(`${plural(home.measures, 'dimension line')} left out: the plan gives the measures`);
  if (c && c.lat != null && c.lon != null) {
    const [lat, lon] = [c.lat, c.lon].map(v => Math.round((v / RAD) * 1e5) / 1e5);
    // Paris is what the program writes when it does not know
    if (!same(lat, 48.86667) || !same(lon, 2.33333))
      note(
        `the file says it is at ${lat}, ${lon} (often only the city the program guessed): if that is the house, house-set geo='{"lat":${lat},"lon":${lon},"x":${r3(lot.width / 2)},"y":${r3(lot.depth / 2)}}'`,
      );
  }

  const good = [];
  for (const raw of items) {
    const item = { id: raw.id, ...cleanItem(raw) },
      bad = checkItem(item);
    if (bad.length) note(`${raw.name || raw.id} left out: ${bad.map(b => b.msg).join('; ')}`);
    else good.push(item);
  }
  const count = type => good.filter(i => i.type === type).length;
  return {
    house,
    items: good,
    files,
    models: catalogue,
    notes,
    counts: {
      levels: new Set(good.map(i => i.level || 0)).size,
      rooms: good.filter(i => rooms.some(r => r.item.id === i.id)).length,
      walls: count('wall'),
      doors: count('door'),
      windows: count('window'),
      objects: count('object'),
      models: Object.keys(catalogue).length,
      textures: [...files.keys()].filter(f => f.startsWith('textures/')).length,
    },
  };
}

// ---------- walls ----------

/** The walls that can be drawn, their linked ends on one point, each said once: { ...wall, z }. */
function joined(home, zOf, note) {
  const list = home.walls
      .map(w => ({ ...w, z: zOf(w), height: w.height ?? home.wallHeight, from: [...w.from], to: [...w.to] }))
      .filter(goodWall),
    by = new Map(list.map(w => [w.id, w])),
    end = (w, k) => (k ? w.to : w.from);
  for (const w of list)
    w.next.forEach((other, k) => {
      const o = by.get(other);
      if (!o || o === w) return;
      const e = o.next.indexOf(w.id),
        [p, q] = [end(w, k), e < 0 ? null : end(o, e)];
      if (q && Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.05) [p[0], p[1]] = q;
    });
  const finishes = w => ['left', 'right'].filter(s => w[s] || w.boards[s]).length;
  const covers = (a, b) => {
    // whether b lies in a: the same level, line and thickness, no longer and no higher. Two levels at one height
    // (a layout as it is and a hidden one as it could be) each keep their walls
    if (a.z !== b.z || a.level !== b.level || a.arc || b.arc || !same(a.thickness, b.thickness, 0.002)) return false;
    if (Math.max(b.height, b.heightTo ?? 0) > Math.min(a.height, a.heightTo ?? a.height) + 0.001) return false;
    const [dx, dy] = [a.to[0] - a.from[0], a.to[1] - a.from[1]],
      l = Math.hypot(dx, dy);
    return [b.from, b.to].every(p => {
      const [x, y] = [p[0] - a.from[0], p[1] - a.from[1]],
        t = (x * dx + y * dy) / l;
      return Math.abs(x * dy - y * dx) / l < 0.006 && t > -JOINT && t < l + JOINT;
    });
  };
  const gone = new Set();
  for (const b of list)
    if (list.some(a => a !== b && !gone.has(a) && covers(a, b) && (finishes(b) <= finishes(a) || !covers(b, a))))
      gone.add(b);
  if (gone.size) note(`${plural(gone.size, 'wall')} drawn over another left out`);
  return list.filter(w => goodWall(w) && !gone.has(w));
}
/** How much of the outline of a room has a wall at least 2 m high along it, from 0 to 1; `walls` are its floor's. */
function closed(room, walls) {
  const here = walls.filter(w => w.height >= 2).map(w => ({ pts: wallPath(w).pts, t: w.thickness })),
    near = (x, y) =>
      here.some(({ pts, t }) =>
        pts.some((a, i) => {
          const b = pts[i + 1];
          if (!b) return false;
          const [dx, dy] = [b[0] - a[0], b[1] - a[1]],
            k = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
          return Math.hypot(x - a[0] - k * dx, y - a[1] - k * dy) < t / 2 + 0.15;
        }),
      );
  let hit = 0,
    all = 0;
  room.pts.forEach((a, i) => {
    const b = room.pts[(i + 1) % room.pts.length],
      n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.2));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      all++;
      if (near(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) hit++;
    }
  });
  return hit / all;
}

// ---------- openings ----------

/** The hole a door or a window makes, as buildWalls takes it, and whether one walks through it. */
function opening(p, x, y, z) {
  const what = openingIs(p),
    tall = p.z < 0.15 && p.z + p.size[2] >= 1.8,
    door =
      p.z < 0.15 &&
      ((what.door && !what.window) || (tall && !what.fixed && (what.opens || p.sashes.length > 0 || !what.window))),
    bot = door ? 0 : Math.max(0, p.z),
    { left, top, width, height, shape } = p.hole;
  let cut = null,
    oddShape = false;
  const drawn = shape ? pathPolygons(shape) : null;
  if (shape && (!drawn || !drawn.length)) oddShape = true;
  const whole =
      drawn && drawn.length ? drawn.sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)))[0] : null,
    square = [
      [0, 0],
      [0, 1],
      [1, 1],
      [1, 0],
    ];
  const share = v => Math.round(clamp(v, 0, 1) * 1e4) / 1e4,
    pts = (whole || square).map(([u, v]) => {
      const across = left + u * width;
      return [share(p.mirror ? 1 - across : across), share(1 - (top + v * height))];
    }),
    full = pts.length === 4 && pts.every(q => q.every(v => v < 0.002 || v > 0.998));
  if (!full && Math.abs(signedArea(pts)) > 1e-3) cut = pts;
  return {
    x,
    y,
    z,
    rot: p.angle,
    w: p.size[0],
    reach: p.size[1] / 2,
    bot,
    top: Math.max(0, p.z) + p.size[2],
    cut,
    door: !!door,
    oddShape,
  };
}
/** How a door opens, by its sashes: to which side, on which hinge. */
function swing(p, what) {
  const n = p.sashes.length,
    opens = what.opens && what.opens !== 'none' ? what.opens : n ? 'swing' : what.opens || 'slide';
  if (!n) return { opens };
  const s = p.sashes[0],
    // angles go against the clock, from the right: half a turn below is the front of the piece
    front = Math.sin(s.to) < Math.sin(s.from) - 1e-6 || (same(s.to, s.from) && Math.sin(s.to) < 0),
    right = s.x > 0.5 !== !!p.mirror;
  return { opens, side: front ? -1 : 1, flip: n === 1 && right, ...(n > 1 ? { leaves: n } : {}) };
}

// ---------- what a room is ----------

function guess({ inside, doors }) {
  const has = room => inside.some(o => o.room === room),
    seats = inside.filter(o => ['chair', 'stool', 'bench'].includes(o.kind)).length,
    dining = has('dining') || (seats >= 3 && inside.some(o => o.kind === 'table')),
    bed = has('bedroom') && inside.some(o => o.kind === 'bed');
  if (bed) return 'bedroom';
  if (has('kitchen')) return has('living') || dining ? 'livingKitchen' : 'kitchen';
  if (has('bathroom')) return 'bathroom';
  if (has('living') && dining) return 'livingDining';
  if (has('office')) return 'office';
  if (has('living')) return 'living';
  if (dining) return 'dining';
  if (has('laundry')) return 'laundry';
  if (has('garage')) return 'garage';
  if (has('terrace')) return 'terrace';
  if (inside.some(o => o.kind === 'wardrobe')) return 'closet';
  return doors >= 3 ? 'hallway' : 'room';
}

// ---------- finishes ----------

/**
 * Gives the material of a finish of the file, making it the first time: finishKey(finish, { wall, side } | { floor })
 * → its key, or undefined when the file says nothing about that surface.
 */
function finishes(home, { materials, files, T, DX, DY, note }) {
  const keys = new Map(),
    pictures = new Map(),
    newKey = namer(40, Object.keys(materials));
  const keep = (material, name) => {
    const k = JSON.stringify(material);
    if (!keys.has(k)) {
      const key = newKey(name, 'finish');
      keys.set(k, key);
      materials[key] = material;
    }
    return keys.get(k);
  };
  const picture = t => {
    if (!pictures.has(t.image)) {
      const bytes = home.file(t.image),
        ext = path.extname(home.spelled(t.image) || ''),
        kept = bytes && textureFile(bytes, `${t.name || path.basename(t.image, ext)}${ext || '.jpg'}`);
      if (kept) files.set(kept.image, kept.bytes);
      else
        note(`the picture of the finish "${t.name || t.image}" ${bytes ? 'could not be read' : 'is not in the file'}`);
      pictures.set(t.image, kept && { image: kept.image, color: meanColour(kept.bytes) || '#cccccc' });
    }
    return pictures.get(t.image);
  };
  return (f, where = {}) => {
    if (!f) return undefined;
    const glossy = f.shine >= 0.2 ? { glossy: true } : {},
      t = f.texture,
      pic = t && picture(t);
    if (!pic) {
      if (!f.color) return undefined;
      return keep({ name: `${T.paint} ${f.color}`, color: f.color, ...glossy }, `paint-${f.color.slice(1)}`);
    }
    let [w, h] = [t.width, t.height],
      angle = t.angle,
      from = [t.shift[0] * w, t.shift[1] * h];
    if (t.fits && where.wall) {
      // one picture over the whole side
      [w, h] = [wallPath(where.wall).length, Math.max(where.wall.height, where.wall.heightTo ?? 0)];
      [angle, from] = [0, [0, 0]];
    } else if (t.fits && where.floor) {
      const xs = where.floor.map(p => p[0]),
        ys = where.floor.map(p => p[1]);
      [w, h] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
      [angle, from] = [0, [Math.min(...xs), -Math.max(...ys)]];
    } else if ('floor' in where) from = [from[0] + DX, from[1] - DY]; // the plan has moved, and its floors with it
    [w, h] = [w, h].map(v => r3(clamp(v, 0.001, 100)));
    // where it starts, as less than one picture: it repeats
    const [c, s] = [Math.cos(angle * RAD), Math.sin(angle * RAD)],
      within = (v, size) => {
        const q = ((v % size) + size) % size;
        return size - q < 5e-4 ? 0 : q;
      },
      [p, q] = [within(from[0] * c - from[1] * s, w), within(from[0] * s + from[1] * c, h)],
      offset = [r3(p * c + q * s) || 0, r3(-p * s + q * c) || 0];
    return keep(
      {
        name: t.name || T.picture,
        color: pic.color,
        image: pic.image,
        size: [w, h],
        ...(angle ? { angle } : {}),
        ...(offset[0] || offset[1] ? { offset } : {}),
        ...glossy,
        source: ['Sweet Home 3D', t.catalog, t.author].filter(Boolean).join(', '),
      },
      t.name || 'picture',
    );
  };
}

/** The scan the plan was drawn over, as the picture under the plan. */
function scan(home, { house, files, DX, DY, note }) {
  const backs = [home.background, ...home.levels.map(l => l.background)].filter(Boolean),
    b = backs.find(q => q.shown) || backs[0];
  if (!b) return;
  if (backs.length > 1) note(`${plural(backs.length, 'scan')} under the plan: only the first came`);
  const bytes = home.file(b.image),
    kept = bytes && textureFile(bytes, 'scan.jpg'),
    [[x0, y0], [x1, y1]] = b.line,
    px = Math.hypot(x1 - x0, y1 - y0);
  if (!kept || !(px > 0) || !(b.long > 0)) return void note('the scan under the plan could not be read');
  const file = kept.image.replace(/^textures\//, 'base/'),
    k = b.long / px;
  files.set(file, kept.bytes);
  house.baseImage = {
    file,
    x: r3(DX - b.origin[0]),
    y: r3(DY - b.origin[1]),
    width: r3(kept.width * k),
    height: r3(kept.height * k),
    opacity: b.shown ? 0.6 : 0,
  };
}
