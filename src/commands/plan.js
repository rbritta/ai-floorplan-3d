// Commands that read and change the plan of the open scenario.
import fs from 'node:fs';
import path from 'node:path';
import { byId, need, putItem, removeWithWindows, setFields, openBetween, fail } from '../house.js';
import {
  TYPES,
  parseValue,
  checkValue,
  build,
  holes,
  WALLS,
  box,
  fromBox,
  rot180,
  validate,
  summary,
  summaryData,
  summaryPart,
  suggest,
  proposeAlignment,
  carryOpenings,
  isArea,
  isRoom,
  isWindow,
  isOpening,
  windowLine,
  wallThickness,
  houseFor,
  levelOf,
  index,
  isInnerPath,
  r3,
  fmt,
  toNumber,
  beside,
  fieldHint,
  fieldsOf,
  ITEM_ID,
  isWall,
  isDrawn,
  isFreeWindow,
  isOutdoor,
  onPlan,
  outlineOf,
  fromOutline,
  pointsText,
  nearestDrawnWall,
  wallPath,
} from '../core.js';
import { buildWalls, goodWall, inPolygon } from '../walls.js';
import { layerOf } from '../furniture.js';
import { fitProblems } from '../fit.js';
import { targets, groupsOf } from './groups.js';
import { readModels } from '../models.js';

const EDGE_KEYS = ['x0', 'y0', 'x1', 'y1'];
/** A floor= (or the side of a drawn wall) must be one of the materials the scenario sees (the house's and its own). */
function knownFloor(fields, h) {
  const mats = h.materials || {};
  const said = ['floor', 'left', 'right', 'topFinish'].map(k => fields[k]);
  for (const k of ['skirtingLeft', 'skirtingRight']) said.push(fields[k]?.material);
  for (const k of said)
    if (k !== undefined && !Object.hasOwn(mats, k))
      throw fail(
        `no material "${k}"${fieldHint(String(k), Object.keys(mats))}: material <key> creates one; keys: ${Object.keys(mats).join(', ')}`,
      );
}
/**
 * field=value words as an object. x0 y0 x1 y1 (the edges, as summary shows them) are numbers; outline, the corners of
 * a room of any shape on the plan.
 */
export const pairs = list =>
  Object.fromEntries(
    list.map(p => {
      const i = p.indexOf('=');
      if (i < 1) throw fail(`expected field=value, got "${p}"`);
      const k = p.slice(0, i),
        v = p.slice(i + 1);
      if (EDGE_KEYS.includes(k)) {
        const n = toNumber(v);
        if (!Number.isFinite(n)) throw fail(`${k} is a coordinate in metres (got "${v}")`);
        return [k, n];
      }
      if (k === 'outline') {
        const pts = v === '' ? undefined : pointsText(v);
        if (pts === null) throw fail(`outline is the corners on the plan: outline="0,0 4,0 4,3 0,3" (got "${v}")`);
        return [k, pts];
      }
      return [k, parseValue(k, v)];
    }),
  );
/**
 * The edges x0 y0 x1 y1, as summary prints them, turned into the centre and size the file keeps (w and h swap at
 * 90°). Edges not given keep the item's own; a new item needs all four.
 */
export function fromEdges(fields, item = null, type = item && item.type) {
  if ('outline' in fields) {
    const { outline, ...rest } = fields;
    if (!TYPES[type] || !(TYPES[type].room || TYPES[type].outdoor))
      throw fail('outline is for rooms and outdoor areas');
    if (['x', 'y', 'w', 'h', 'points', ...EDGE_KEYS].some(k => k in rest))
      throw fail('give the outline or the centre and size, not both');
    if (!outline) return { ...rest, points: undefined };
    const p = checkValue('points', outline);
    if (p) throw fail(p.replace('points', 'outline'));
    return { rot: 0, ...rest, ...fromOutline(outline) };
  }
  if (!EDGE_KEYS.some(k => k in fields)) return fields;
  // a door has no box of its own (the wall gives its depth) and a window is told along its wall
  if (type === 'door') throw fail('a door is its centre on the wall and its width (x= y= w=), not edges');
  if (type === 'window') throw fail('a window is told along its wall (center= w=), not by edges');
  if (type === 'wall') throw fail('a wall goes from one point to another (from=0,0 to=4,0), it has no edges');
  if (['x', 'y', 'w', 'h'].some(k => k in fields))
    throw fail('give the edges (x0 y0 x1 y1) or the centre and size (x y w h), not both');
  // the rotation given in the same command counts: w and h swap by where the item ends up, not where it was
  const shape = { ...(item || {}), rot: fields.rot ?? (item && item.rot) ?? 0 },
    cur = item && Number.isFinite(item.x) ? box(item) : [],
    b = EDGE_KEYS.map((k, j) => fields[k] ?? cur[j]);
  if (!b.every(Number.isFinite))
    throw fail(
      item ? `${item.id} has no box yet (no x y w h): give all four edges` : 'x0 y0 x1 y1: a new item needs all four',
    );
  if (!(b[2] > b[0] && b[3] > b[1])) throw fail('x1 goes above x0 and y1 above y0');
  if (![0, 90].includes(rot180(shape))) throw fail('edges work at 0° and 90°');
  const rest = { ...fields };
  for (const k of EDGE_KEYS) delete rest[k];
  return { ...rest, ...fromBox(shape, b) };
}
const itemLine = r => {
  // a file edited by hand may hold an item without its id or type: the list still shows it, validate says what it lacks
  const id = String(r.id ?? '(no id)');
  if (isWall(r) && goodWall(r))
    return `${id.padEnd(18)} wall        ${r.from.join(',')} to ${r.to.join(',')} (${fmt(wallPath(r).length)} m)${r.name ? `  ${r.name}` : ''}${r.onPlan === false ? '  [off the plan]' : ''}`;
  if (!isArea(r) || !Number.isFinite(r.x))
    return `${id.padEnd(18)} ${String(r.type).padEnd(11)} ${r.name}${r.onPlan === false ? '  [off the plan]' : ''}`;
  const [a, b, c, e] = box(r);
  // an object: what it is drawn as, where its front looks, how high it starts and its layer, when not the defaults
  const what =
    r.type === 'object' && (r.kind || r.z || r.layer || r.group)
      ? `  [${[
          r.kind,
          r.facing && r.facing !== 'y+' ? `facing ${r.facing}` : '',
          r.z ? `z ${r.z}` : '',
          layerOf(r) !== 'furniture' ? layerOf(r) : '',
          r.group ? `group ${r.group}` : '',
        ]
          .filter(Boolean)
          .join(' ')}]`
      : '';
  return `${id.padEnd(18)} ${r.type.padEnd(11)} x ${r3(a)}–${r3(c)} y ${r3(b)}–${r3(e)} (${fmt(c - a)} × ${fmt(e - b)})  ${r.name}${what}`;
};
/**
 * Rotation of a door at (x, y): 90 when the nearest room edge on its level runs along y, otherwise 0, or the way the
 * nearest drawn wall goes; with the distance to that line. { rot, d }, or null with no wall on its level.
 */
function nearestWall(items, { x, y, level = 0 }) {
  const byId = index(items);
  let best = nearestDrawnWall(items, { x, y, level });
  for (const r of items.filter(
    r => isRoom(r) && !isDrawn(r) && [0, 90].includes(rot180(r)) && levelOf(r, byId) === (level || 0),
  )) {
    const [x0, y0, x1, y1] = box(r),
      cy = Math.min(Math.max(y, y0), y1),
      cx = Math.min(Math.max(x, x0), x1);
    for (const [d, rot] of [
      [Math.hypot(x - x0, y - cy), 90],
      [Math.hypot(x - x1, y - cy), 90],
      [Math.hypot(x - cx, y - y0), 0],
      [Math.hypot(x - cx, y - y1), 0],
    ])
      if (!best || d < best.d) best = { d, rot };
  }
  return best;
}
/** Each room or area that cuts another (an L shape): [who takes the overlap, who loses it], one entry a pair. */
const cutters = items => {
  const out = new Map();
  for (const r of items.filter(isArea))
    for (const h of holes(r, items)) out.set(JSON.stringify([h.id, r.id]), [h.id, r.id]);
  return out;
};
/** What changed in who cuts whom, as text for the answer ("" when nothing did). */
function lShapes(before, after) {
  const was = cutters(before),
    now = cutters(after),
    say = [];
  // the two ids stay apart until the sentence: a key cut at a separator breaks on an id that has the separator in it
  for (const [k, [a, b]] of now) if (!was.has(k)) say.push(`${a} now cuts ${b} (an L: it takes the overlap)`);
  for (const [k, [a, b]] of was) if (!now.has(k)) say.push(`${a} no longer cuts ${b}`);
  return say.length ? `; ${say.join('; ')}` : '';
}
/**
 * Moves the doors and windows of a room that changed, as the plan editor does. Returns their ids. `skip`: the ones
 * another room of the same change already carried (a door on the wall two rooms share moves once, not once for each).
 */
export function carry(c, before, house, skip = []) {
  const after = byId(c, before.id);
  if (!after || !isRoom(before)) return [];
  const changes = carryOpenings(
    before,
    after,
    c.items.filter(o => isOpening(o) && !skip.includes(o.id)),
    wallThickness(houseFor(house, c)),
  );
  for (const [id, f] of Object.entries(changes)) Object.assign(byId(c, id), f);
  return Object.keys(changes);
}
const carried = ids => (ids && ids.length ? ` (carried ${ids.join(', ')})` : '');
const scenarioHouse = ({ house, scenarioId }) => {
  const c = house().scenario(scenarioId());
  return { c, h: houseFor(house().house, c) };
};

export default [
  {
    name: 'summary',
    group: 'Read',
    usage: 'summary [--plan | --room ID]',
    help: 'the plan as short text (to paste into a prompt); with --json, as data',
    more:
      'A furnished house is mostly furniture. --plan leaves the objects out and counts them by room (and the walls\n' +
      'drawn one by one, counted): rooms, outdoor areas, doors and windows, the place to start. --room ID gives one\n' +
      'room or outdoor area with the objects in it, its drawn walls, the doors that lead to it or open onto it and\n' +
      'its windows. Without either, everything.',
    options: { plan: 'bool', room: 'text' },
    run: ctx => {
      const { c, h } = scenarioHouse(ctx),
        { plan, room } = ctx.opts;
      if (plan && room != null) throw fail('summary takes --plan or --room, not both');
      if (room != null && !c.items.some(r => r.id === room && (isRoom(r) || isOutdoor(r)))) {
        const near = suggest(
          room,
          c.items.filter(r => isRoom(r) || isOutdoor(r)).map(r => r.id),
        );
        throw fail(`no room or outdoor area "${room}"${near ? ` (did you mean ${near}?)` : ''}`, 404);
      }
      const part = { plan: !!plan, room: room ?? null };
      if (ctx.json) return ctx.out(null, summaryPart(summaryData(h, c.items, c), part));
      ctx.out(summary(h, c.items, c, part));
    },
  },
  {
    name: 'items',
    group: 'Read',
    usage: 'items [--type T] [--layer L] [--group G]',
    help: 'lists the items (--layer: the objects of one layer, such as cameras or lights)',
    options: { type: 'text', layer: 'text', group: 'text' },
    run: ({ house, scenarioId, opts, out }) => {
      if (opts.type && !TYPES[opts.type])
        throw fail(`unknown type: ${opts.type}; types: ${Object.keys(TYPES).join(', ')}`);
      const l = house()
        .scenario(scenarioId())
        .items.filter(r => r && typeof r === 'object') // an entry that is no item: validate reports it
        .filter(r => !opts.type || r.type === opts.type)
        .filter(r => !opts.layer || (r.type === 'object' && layerOf(r) === opts.layer))
        .filter(r => !opts.group || r.group === opts.group);
      out(l.map(itemLine).join('\n') || 'none', l);
    },
  },
  {
    name: 'show',
    group: 'Read',
    usage: 'show <id>',
    help: 'one item as JSON',
    args: [1, 1],
    run: ({ house, scenarioId, args, print }) => print(JSON.stringify(need(house().scenario(scenarioId()), args[0]))),
  },
  {
    name: 'area',
    group: 'Read',
    usage: 'area',
    help: 'areas (rooms, usable, built, rooms + garage) and the reference',
    more: 'rooms: the room rectangles (an overlap counted once); usable: their floor without the walls;\nbuilt: floor and walls; rooms + garage: the room rectangles and the garages.',
    run: ctx => {
      const { c, h } = scenarioHouse(ctx),
        d = summaryData(h, c.items, c),
        ar = d.areas,
        ref = (h.references || {}).areas;
      ctx.out(
        d.notes.map(n => `note: ${n}\n`).join('') +
          `rooms ${fmt(ar.rooms)} m² · usable ${fmt(ar.usable)} · built ${fmt(ar.built)} · rooms + garage ${fmt(ar.roomsAndGarage)}` +
          (ref
            ? ` · ${ref.source || 'reference'}: ` +
              [
                ['usable', ref.usable],
                ['built', ref.built],
              ]
                .filter(([, v]) => v > 0)
                .map(([k, v]) => `${k} ${fmt(v)}`)
                .join(', ')
            : ''),
        { ...ar, reference: ref || null, notes: d.notes },
      );
    },
  },
  {
    name: 'validate',
    group: 'Read',
    usage: 'validate [--strict]',
    help: 'problems: invalid fields, walls drawn twice, doors off walls, rooms off the lot... (exit code 2 on errors)',
    more:
      'Errors: what is broken (an invalid field, a door on no wall, a room bigger than the lot). Warnings: what is\n' +
      'probably wrong (edges a few cm apart, a room with no way in, a wardrobe inside the bed or in the way of a\n' +
      'door). Exit code 2 on errors; with --strict, on warnings too. With --json each problem has a code (gap, step,\n' +
      'door-not-on-wall, no-way-in, object-overlap...) and its numbers.',
    options: { strict: 'bool' },
    run: ctx => {
      const { c, h } = scenarioHouse(ctx),
        p = [...validate(h, c.items), ...fitProblems(h, c.items)];
      const img = h.baseImage && h.baseImage.file;
      if (img && isInnerPath(img) && !fs.existsSync(path.join(ctx.house().folder, img)))
        p.push({ level: 'warning', id: null, code: 'base-image', msg: `baseImage ${img} is not in the house folder` });
      for (const [k, m] of Object.entries(h.materials || {}))
        if (m && isInnerPath(m.image) && !fs.existsSync(path.join(ctx.house().folder, m.image)))
          p.push({
            level: 'warning',
            id: null,
            code: 'no-picture',
            path: `materials.${k}.image`,
            msg: `material ${k}: ${m.image} is not in the house folder: drawn in its colour`,
          });
      const models = readModels(ctx.house().folder).models;
      for (const it of c.items)
        // (an entry that is no item at all is already in the list, as an error)
        if (it && it.model && !Object.hasOwn(models, it.model))
          p.push({
            level: 'warning',
            id: it.id,
            code: 'no-model',
            msg: `model ${it.model} is not in models/ (models lists them; model-add brings one in): drawn as its kind`,
          });
      // the scenario the 3D opens on (house.json view3d) may have been removed since
      const first = (ctx.house().house.view3d || {}).scenario;
      if (
        typeof first === 'string' &&
        !ctx
          .house()
          .scenarios()
          .some(s => s.id === first)
      )
        p.push({
          level: 'warning',
          id: null,
          code: 'house',
          path: 'view3d.scenario',
          msg: `house.json: view3d.scenario ${first} is not a scenario of this house: the 3D page opens on the default one`,
        });
      if (p.some(x => x.level === 'error' || (ctx.opts.strict && x.level === 'warning'))) ctx.exitCode = 2;
      ctx.out(
        p.length
          ? p.map(x => `${x.level.padEnd(7)} ${String(x.id ?? '-').padEnd(18)} ${x.msg}`).join('\n')
          : 'no problems',
        p,
      );
    },
  },

  {
    name: 'set',
    group: 'Change',
    writes: true,
    usage: 'set <id> field=value ...',
    help: 'e.g. set suite floor=wood notes="..." (an empty value removes the field)',
    more:
      'Changing x, y, w, h of a room moves its doors and windows along. To move one side of a room, use edge.\n' +
      'x0 y0 x1 y1 give edges instead of the centre and size, as summary shows them: set suite x1=6.2.\n' +
      'Fields per type: FORMAT.md.',
    args: [2, Infinity],
    run: ({ args, change, done, house }) => {
      const fields = pairs(args.slice(1));
      let moved = [],
        left = [],
        ls = '';
      if ('id' in fields)
        throw fail(`an id does not change: add the item again under the new id and remove ${args[0]}`);
      const r = change(c => {
        const before = { ...need(c, args[0]) },
          all = c.items.map(x => ({ ...x }));
        knownFloor(fields, houseFor(house().house, c));
        // another type keeps only the fields it has, as on the plan editor
        if (TYPES[fields.type])
          left = Object.keys(before).filter(k => !(k in fields) && !fieldsOf(fields.type).includes(k));
        setFields(c, args[0], { ...fromEdges(fields, before), ...Object.fromEntries(left.map(k => [k, undefined])) });
        moved = carry(c, before, house().house);
        ls = lShapes(all, c.items);
      });
      const gone = left.length ? `; left behind, not of this type: ${left.join(', ')}` : '';
      done(`${args[0]} changed${gone}${carried(moved)}${ls}`, r, { carried: moved, ...(left.length ? { left } : {}) });
    },
  },
  {
    name: 'move',
    group: 'Change',
    writes: true,
    usage: 'move <id or group> <dx> <dy> [--group]',
    help: 'shifts by metres (a window slides along its wall; a group moves as one)',
    more: 'An id that is also in a group moves alone; --group moves its whole group. group lists the groups.',
    args: [3, 3],
    options: { group: 'bool' },
    run: ({ args, opts, change, done, house }) => {
      const dx = toNumber(args[1]),
        dy = toNumber(args[2]);
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw fail('move <id> <dx> <dy>: two numbers in metres');
      let moved = [],
        ls = '';
      let many = null,
        alsoGroup = '';
      const r = change(c => {
        const me = byId(c, args[0]);
        // the id of one piece and the name of its group can be the same word: say so, the group stayed put
        if (me && me.group && !opts.group)
          alsoGroup = `; only it: ${me.group === args[0] ? `${args[0]} is also the name of its group` : `it is in group ${me.group}`} (--group moves all of it)`;
        else if (me && !opts.group && groupsOf(c.items)[args[0]])
          alsoGroup = `; only it: there is also a group ${args[0]}, which it is not in (--group moves that group)`;
        const t = byId(c, args[0]) && !opts.group ? null : targets(c, args[0], !!opts.group);
        if (t) {
          for (const it of t.items) {
            it.x = r3(it.x + dx);
            it.y = r3(it.y + dy);
          }
          many = t;
          return;
        }
        const item = need(c, args[0]),
          all = c.items.map(x => ({ ...x }));
        if (isWall(item)) {
          item.from = [r3(item.from[0] + dx), r3(item.from[1] + dy)];
          item.to = [r3(item.to[0] + dx), r3(item.to[1] + dy)];
          return;
        }
        if (isWindow(item) && !isFreeWindow(item)) {
          const l = windowLine(item, byId(c, item.room));
          if (!l) throw fail(`${item.id} is on ${item.room}, which does not exist`, 404);
          if (item.full) throw fail(`${item.id} takes the whole wall: it does not slide`);
          const along = (item.wall || 'x+')[0] === 'x' ? dy : dx;
          item.center = r3((l.a + l.b) / 2 + along);
          return;
        }
        if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) throw fail(`${item.id} has no position`);
        const before = { ...item };
        item.x = r3(item.x + dx);
        item.y = r3(item.y + dy);
        moved = carry(c, before, house().house);
        ls = lShapes(all, c.items);
      });
      if (many)
        return done(`group ${many.group} moved (${many.items.map(i => i.id).join(', ')})`, r, {
          moved: many.items.map(i => i.id),
        });
      done(`${args[0]} moved${carried(moved)}${ls}${alsoGroup}`, r, { carried: moved });
    },
  },
  {
    name: 'edge',
    group: 'Change',
    writes: true,
    usage: 'edge <id> <x-|x+|y-|y+> <value> [--inside]',
    help: 'moves one side of a room to the coordinate, keeping the opposite side; --inside: to a tape measure',
    more:
      'With --inside the value is the measure inside the room, wall face to wall face, as a tape gives it (the\n' +
      'kitchen is 4.10 deep: edge kitchen y+ 4.10 --inside). The side moves until summary shows that inside measure.\n' +
      "A room's rectangle is its inside where its wall is outer, and the middle of the wall where it touches another\n" +
      'room (half the wall is in each): the inside measure is the rectangle less half a wall per such side.',
    args: [3, 3],
    options: { inside: 'bool' },
    run: ({ args, change, done, house, opts }) => {
      const [id, side] = args,
        v = toNumber(args[2]),
        i = { 'x-': 0, 'y-': 1, 'x+': 2, 'y+': 3 }[side];
      if (i === undefined) throw fail(`side: ${WALLS.join(', ')}`);
      if (!Number.isFinite(v)) throw fail('edge <id> <side> <value>: the value is in metres');
      if (opts.inside && !(v >= 0.3)) throw fail('--inside: the measure inside the room, in metres');
      const lot = house().house.lot || {},
        most = Math.max(lot.width || 0, lot.depth || 0);
      if (opts.inside ? most && v > most : Math.abs(v) > 500)
        throw fail(
          `${v} m is more than ${opts.inside ? `the lot (${most} m)` : '500 m'}: sizes are in metres (${v} cm is ${r3(v / 100)} m)`,
        );
      let moved = [],
        ls = '',
        at = v,
        inner = null,
        along = [];
      const r = change(c => {
        const item = need(c, id),
          all = c.items.map(x => ({ ...x }));
        if (!isArea(item)) throw fail(`${id} is not a room or area`);
        if (![0, 90].includes(rot180(item))) throw fail(`${id} is rotated ${item.rot}°: edge works at 0° and 90°`);
        if (opts.inside && !isRoom(item)) throw fail('--inside measures a room between its walls');
        const before = { ...item },
          h = houseFor(house().house, c),
          axis = i % 2,
          sign = i >= 2 ? 1 : -1,
          idx = index(c.items),
          lvl = levelOf(item, idx);
        const insideNow = () => {
          const m = build(h, c.items, lvl).inside[id];
          if (!m)
            throw fail(
              `${id} is not one rectangle inside (another room cuts it, or a drawn wall stands in it): measure without --inside`,
            );
          return m[axis];
        };
        // a tape measure on a side shared with another room: that wall moves, and the room beyond it with it,
        // so the side stays shared and the measure stays what the tape said (the same where the wall between them
        // was opened: the two rooms keep touching)
        const mine = box(item),
          opp = { 0: 2, 2: 0, 1: 3, 3: 1 }[i],
          span = i % 2 ? [0, 2] : [1, 3];
        const others =
          opts.inside && ['shared', 'open'].includes(build(h, c.items, lvl).sides[id][side])
            ? c.items.filter(o => {
                if (o.id === id || !isRoom(o) || ![0, 90].includes(rot180(o)) || levelOf(o, idx) !== lvl) return false;
                const q = box(o);
                return (
                  Math.abs(q[opp] - mine[i]) < 0.005 &&
                  Math.min(q[span[1]], mine[span[1]]) - Math.max(q[span[0]], mine[span[0]]) > 0.05
                );
              })
            : [];
        const othersBefore = others.map(o => ({ ...o }));
        const put = to => {
          const n = box(item);
          n[i] = r3(to);
          if (n[2] - n[0] < 0.3 || n[3] - n[1] < 0.3) throw fail('it would be smaller than 30 cm');
          Object.assign(item, fromBox(item, n));
          for (const o of others) {
            const q = box(o);
            q[opp] = r3(to);
            if (q[2] - q[0] < 0.3 || q[3] - q[1] < 0.3) throw fail(`${o.id} would be smaller than 30 cm`);
            Object.assign(o, fromBox(o, q));
          }
        };
        if (!opts.inside) put(v);
        else put(box(item)[i] + sign * (v - insideNow()));
        // moving the side can change which walls it shares: measure again, at most twice more
        for (let k = 0; opts.inside && k < 2; k++) {
          const gap = v - insideNow();
          if (Math.abs(gap) < 0.0005) break;
          put(box(item)[i] + sign * gap);
        }
        at = r3(box(item)[i]);
        if (opts.inside) inner = insideNow();
        moved = carry(c, before, house().house);
        // a door on the wall the two rooms share went with the first one
        others.forEach((o, k) => moved.push(...carry(c, othersBefore[k], house().house, moved)));
        along = others.map(o => o.id);
        ls = lShapes(all, c.items);
      });
      done(
        `edge ${side} of ${id} at ${at}${inner != null ? ` (inside ${fmt(inner)} m along ${'xy'[i % 2]})` : ''}` +
          (along.length ? `; ${along.join(', ')} moved along (the side between them moved)` : '') +
          `${carried(moved)}${ls}`,
        r,
        { carried: moved, at, ...(inner != null ? { inside: inner } : {}), movedAlong: along },
      );
    },
  },
  {
    name: 'add',
    group: 'Change',
    writes: true,
    usage: 'add <type> <id> field=value ...',
    help: `creates an item (${Object.keys(TYPES).join(', ')})`,
    more:
      'Rooms, areas and objects need x y w h (the centre and the size), or the edges x0 y0 x1 y1 as summary shows\n' +
      'them; a room of another shape, outline="0,0 4,0 4,3 0,3", its corners in order. A door needs x y (w 0.8 by\n' +
      'default, and rot from the nearest wall: 90 on a wall along y); the answer says the room it opens into: a door\n' +
      'to the outside opens into its room, and side=1 or side=-1 says otherwise. A window needs room= (wall x+ by default), or\n' +
      'x y like a door. A wall, where walls are drawn one by one, needs from=0,0 to=4,0. An id is ASCII letters, digits, "-" and "_" (suite-2, not su\u00edte-2).',
    args: [2, Infinity],
    run: ({ args, change, done, house }) => {
      const [type, id, ...rest] = args;
      if (!TYPES[type]) throw fail(`unknown type: ${type}; types: ${Object.keys(TYPES).join(', ')}`);
      const fields = fromEdges(pairs(rest), null, type);
      if ('id' in fields) throw fail(`the id is the second word (add ${type} ${id} ...), not id=`);
      if ('type' in fields && fields.type !== type)
        throw fail(
          `the type is the first word (add ${fields.type} ${id} ...): type=${fields.type} here would make ${id} another thing`,
        );
      if (!ITEM_ID.test(id))
        throw fail(`id "${id}": ASCII letters, digits, "-" and "_", starting with a letter or digit (e.g. suite-2)`);
      let rot = null,
        far = false,
        same = false,
        where = null;
      const r = change(c => {
        const cur = byId(c, id);
        if (cur) {
          // the same add again (a retry) changes nothing; another item under that id is a conflict
          const eq = (a, b) =>
            typeof a === 'number' && typeof b === 'number'
              ? Math.abs(a - b) < 0.001
              : JSON.stringify(a) === JSON.stringify(b);
          if (cur.type === type && Object.entries(fields).every(([k, v]) => eq(cur[k], v))) return void (same = true);
          throw fail(`${id} already exists (set changes it, remove takes it out)`, 409);
        }
        knownFloor(fields, houseFor(house().house, c));
        const freeWindow = type === 'window' && !fields.room && Number.isFinite(fields.x) && Number.isFinite(fields.y);
        const base =
          type === 'door'
            ? { opens: 'swing', w: 0.8, rot: 0, side: 1, flip: false }
            : type === 'window'
              ? { ...(freeWindow ? { rot: 0 } : { wall: 'x+' }), w: 1.2, sill: 0.9, top: 2.2 }
              : type === 'wall'
                ? {}
                : { rot: 0 };
        if (type === 'window' && !fields.room && !freeWindow)
          throw fail('a window needs room=<room id>, or x= and y= on a drawn wall');
        const onWall = type === 'door' || freeWindow;
        if (onWall && fields.level === undefined && Number.isFinite(fields.x) && Number.isFinite(fields.y)) {
          // a door where rooms of two storeys meet the spot: which floor is it on?
          const idx = index(c.items),
            [x0, y0] = [fields.x, fields.y];
          const ls = [
            ...new Set(
              c.items
                .filter(
                  o =>
                    isRoom(o) &&
                    (([a, b, e, f]) => x0 >= a - 0.3 && x0 <= e + 0.3 && y0 >= b - 0.3 && y0 <= f + 0.3)(box(o)),
                )
                .map(o => levelOf(o, idx)),
            ),
          ].sort((a, b) => a - b);
          if (ls.length > 1)
            throw fail(`there are rooms of levels ${ls.join(' and ')} here: say which (level=${ls[ls.length - 1]})`);
          if (ls.length === 1 && ls[0]) fields.level = ls[0];
        }
        if (onWall && fields.rot === undefined && Number.isFinite(fields.x) && Number.isFinite(fields.y)) {
          const w = nearestWall(c.items, fields);
          far = !w || w.d > 0.3;
          base.rot = rot = far ? 0 : w.rot;
        }
        const order = Math.max(0, ...c.items.map(x => x.order || 0)) + 1;
        putItem(c, {
          ...(type === 'wall' ? {} : { name: id }),
          type,
          onPlan: true,
          photos: [],
          notes: '',
          order,
          ...base,
          ...fields,
          id,
        });
        const placed = () => summaryData(houseFor(house().house, c), c.items).doors.find(x => x.id === id);
        if (type === 'door') where = placed();
        // a door between a room and the outside (the street, a yard, a terrace) opens into the room, as front doors
        // do, unless side= says: with one number for all it would open inwards on two walls of a room and outwards
        // on the other two
        const inner = where && where.between ? where.between.filter(b => b !== 'outside') : [];
        if (
          fields.side === undefined &&
          inner.length === 1 &&
          where.between.length === 2 &&
          where.opensInto &&
          where.opensInto !== inner[0]
        ) {
          // kept only when it then does: on a wall of an odd shape the other side may be no better
          byId(c, id).side = -1;
          const turned = placed();
          if (turned.opensInto === inner[0]) where = turned;
          else delete byId(c, id).side;
        }
      });
      if (same) return done(`${id} is already there as given`, r);
      done(
        `${id} created` +
          (far
            ? ' (no room edge within 30 cm: rot 0 kept; validate says whether it stands on a wall)'
            : rot
              ? rot === 90
                ? ' (rot 90: on a wall along y)'
                : ` (rot ${rot}, as the wall there)`
              : '') +
          (where && where.between
            ? `, between ${where.between.join(' and ')}${where.level ? ` (level ${where.level})` : ''}`
            : '') +
          (where && where.opensInto ? `, opens into ${where.opensInto}` : ''),
        r,
        where
          ? { between: where.between, level: where.level, ...(where.opensInto ? { opensInto: where.opensInto } : {}) }
          : {},
      );
    },
  },
  {
    name: 'walls-around',
    group: 'Change',
    writes: true,
    usage: 'walls-around <room> [--thickness 0.15] [--height 2.8]',
    help: 'draws the walls of a room of any shape, one item per side, outside its outline',
    more:
      'The room then keeps to its drawn walls: they no longer follow its rectangle, and each may be moved, curved (arc),\n' +
      'given its own thickness, height and finish on each side (set <wall> left=white right=brick), or removed.\n' +
      "A side where a drawn wall already stands (the neighbour's) gets none.",
    args: [1, 1],
    options: { thickness: 'number', height: 'number' },
    run: ({ args, opts, change, done, house }) => {
      const made = [];
      const r = change(c => {
        const room = need(c, args[0]);
        if (!isRoom(room) && !isOutdoor(room)) throw fail(`${args[0]} is not a room or an outdoor area on the plan`);
        const h = houseFor(house().house, c),
          T = opts.thickness ?? wallThickness(h),
          lvl = levelOf(room, index(c.items)),
          pts = outlineOf(room),
          n = pts.length;
        const there = buildWalls(
          c.items.filter(w => isWall(w) && onPlan(w) && levelOf(w) === lvl),
          [],
          { thickness: wallThickness(h) },
        ).walls;
        // each side moved out by half a wall; where two meet is the end of both
        const side = i => {
          const [a, b] = [pts[(i + n) % n], pts[(i + 1 + n) % n]],
            l = Math.hypot(b[0] - a[0], b[1] - a[1]),
            u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
          return { p: [a[0] + (u[1] * T) / 2, a[1] - (u[0] * T) / 2], u, b };
        };
        const corner = (s, q) => {
          const cross = s.u[0] * q.u[1] - s.u[1] * q.u[0];
          if (Math.abs(cross) < 0.02) return [s.b[0] + (s.u[1] * T) / 2, s.b[1] - (s.u[0] * T) / 2];
          const t = ((q.p[0] - s.p[0]) * q.u[1] - (q.p[1] - s.p[1]) * q.u[0]) / cross;
          return [s.p[0] + s.u[0] * t, s.p[1] + s.u[1] * t];
        };
        let k = 0;
        const free = () => {
          do k++;
          while (byId(c, `${room.id}-w${k}`));
          return `${room.id}-w${k}`;
        };
        const order = Math.max(0, ...c.items.map(x => x.order || 0));
        for (let i = 0; i < n; i++) {
          const s = side(i),
            from = corner(side(i - 1), s),
            to = corner(s, side(i + 1)),
            mid = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
          if (there.some(w => inPolygon(w.outline, ...mid))) continue;
          const id = free();
          putItem(c, {
            id,
            type: 'wall',
            onPlan: true,
            photos: [],
            notes: '',
            order: order + made.length + 1,
            from,
            to,
            ...(opts.thickness ? { thickness: T } : {}),
            ...(opts.height || room.ceilingHeight ? { height: opts.height ?? room.ceilingHeight } : {}),
            ...(lvl ? { level: lvl } : {}),
          });
          made.push(id);
        }
        if (isRoom(room) && !isDrawn(room)) room.walls = 'drawn';
      });
      done(made.length ? `${made.length} walls around ${args[0]}: ${made.join(', ')}` : `${args[0]} has its walls`, r, {
        walls: made,
      });
    },
  },
  {
    name: 'remove',
    group: 'Change',
    writes: true,
    usage: 'remove <id>',
    help: 'takes the item out of the scenario (a room takes its windows with it)',
    args: [1, 1],
    run: ({ args, change, done }) => {
      let gone = [];
      const r = change(c => {
        gone = removeWithWindows(c, args[0]);
      });
      const more = gone.slice(1);
      done(`${args[0]} removed${more.length ? ` with ${more.join(', ')}` : ''}`, r, { removed: gone });
    },
  },
  {
    name: 'open',
    group: 'Change',
    writes: true,
    usage: 'open <a> <b>',
    help: 'removes the whole wall between two rooms',
    args: [2, 2],
    run: ({ args, change, done, house }) => {
      let left = [];
      const r = change(c => {
        // doors on the wall that goes away would stand in the air: say so
        const a = need(c, args[0]),
          o = need(c, args[1]),
          h = houseFor(house().house, c);
        for (const x of [a, o])
          if (isDrawn(x))
            throw fail(`the walls of ${x.id} are drawn: remove the wall between them (items --type wall)`);
        if (isRoom(a) && isRoom(o) && !beside(a, o, wallThickness(h)))
          throw fail(`${args[0]} and ${args[1]} do not touch: there is no wall between them to open`);
        const b = build(h, c.items, levelOf(a, index(c.items)));
        left = Object.entries(b.doors)
          .filter(([, d]) => d.ok && d.rooms.includes(args[0]) && d.rooms.includes(args[1]))
          .map(([id]) => id);
        openBetween(c, args[0], args[1], true);
      });
      done(
        `wall between ${args[0]} and ${args[1]} removed` +
          (left.length ? `; ${left.join(', ')} stood on it and now has no wall (remove ${left.join(' and ')})` : ''),
        r,
        { doorsLeft: left },
      );
    },
  },
  {
    name: 'close',
    group: 'Change',
    writes: true,
    usage: 'close <a> <b>',
    help: 'puts the wall between two rooms back',
    args: [2, 2],
    run: ({ args, change, done }) =>
      done(
        `wall between ${args[0]} and ${args[1]} back`,
        change(c => openBetween(c, args[0], args[1], false)),
      ),
  },
  {
    name: 'align',
    group: 'Change',
    writes: true,
    usage: 'align [--tol 0.25] [--keep <room>] [--apply]',
    help: 'puts edges drawn a few cm apart on one line (without --apply it only shows)',
    more:
      'Edges facing the same way less than --tol apart, facing edges closer than a wall thickness, and the edges\n' +
      'already on their lines, form groups; each group goes to one line: the edge of the --keep room if it is in the\n' +
      'group (say it after measuring a wall), otherwise the longest edge. A group spread over more than --tol, or one\n' +
      'that would push a room off the lot, is left alone. A wall-thick gap between two rooms is a wall, and is kept.\n' +
      'Doors on a moved line go to the new line; windows come along with their room.',
    options: { tol: 'number', keep: 'text', apply: 'bool' },
    run: ctx => {
      const { opts, out, change, house } = ctx;
      if (opts.tol != null && !(opts.tol > 0 && opts.tol <= 1)) throw fail('--tol goes from 0 to 1 m');
      const propose = c => {
        if (opts.keep) need(c, opts.keep);
        return proposeAlignment(c.items, { tol: opts.tol ?? 0.25, house: houseFor(house().house, c), keep: opts.keep });
      };
      const show = g =>
        `line ${g.target}: ` +
        g.edges
          .filter(e => Math.abs(e.from - g.target) > 1e-6)
          .map(e => `${e.id} ${e.side} ${e.from}`)
          .join(', ');
      const text = p =>
        [...p.groups.map(show), ...p.skipped.map(g => `${show(g)} (left alone: ${g.why})`)].join('\n') ||
        'nothing to align';
      if (!opts.apply) {
        if (opts['if-version'] != null || opts.note != null)
          throw fail('without --apply align only shows: --if-version and --note go with --apply');
        const p = propose(house().scenario(ctx.scenarioId()));
        return out(text(p) + (Object.keys(p.changes).length ? '\n(use --apply to save)' : ''), p);
      }
      // worked out again under the lock, on the scenario as it is at that moment
      let p = null;
      const r = change(cc => {
        p = propose(cc);
        for (const [id, fields] of Object.entries(p.changes)) Object.assign(need(cc, id), fields);
      });
      ctx.done(text(p) + (r.changed ? '\naligned' : ''), r, p);
    },
  },
];
