// Commands that read and change the plan of the open scenario.
import fs from 'node:fs';
import path from 'node:path';
import { byId, need, putItem, removeItem, setFields, openBetween, fail, valueOf } from '../house.js';
import {
  TYPES,
  WALLS,
  box,
  fromBox,
  rot180,
  validate,
  summary,
  areas,
  proposeAlignment,
  carryOpenings,
  isArea,
  isRoom,
  isWindow,
  isOpening,
  windowLine,
  wallThickness,
  houseFor,
  r3,
  fmt,
} from '../core.js';

/** field=value words as an object. */
export const pairs = list =>
  Object.fromEntries(
    list.map(p => {
      const i = p.indexOf('=');
      if (i < 1) throw fail(`expected field=value, got "${p}"`);
      const k = p.slice(0, i);
      return [k, valueOf(k, p.slice(i + 1))];
    }),
  );
const itemLine = r => {
  if (!isArea(r) || !Number.isFinite(r.x)) return `${r.id.padEnd(18)} ${String(r.type).padEnd(11)} ${r.name}`;
  const [a, b, c, e] = box(r);
  return `${r.id.padEnd(18)} ${r.type.padEnd(11)} x ${r3(a)}–${r3(c)} y ${r3(b)}–${r3(e)} (${fmt(c - a)} × ${fmt(e - b)})  ${r.name}${r.onPlan === false ? '  [off the plan]' : ''}`;
};
/** Moves the doors and windows of a room that changed, as the plan editor does. Returns their ids. */
export function carry(c, before, house) {
  const after = byId(c, before.id);
  if (!after || !isRoom(before)) return [];
  const changes = carryOpenings(before, after, c.items.filter(isOpening), wallThickness(houseFor(house, c)));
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
    usage: 'summary',
    help: 'the plan as short text (to paste into a prompt)',
    run: ctx => {
      const { c, h } = scenarioHouse(ctx),
        t = summary(h, c.items, c);
      ctx.out(t, { text: t });
    },
  },
  {
    name: 'items',
    group: 'Read',
    usage: 'items [--type T]',
    help: 'lists the items',
    options: { type: 'text' },
    run: ({ house, scenarioId, opts, out }) => {
      if (opts.type && !TYPES[opts.type])
        throw fail(`unknown type: ${opts.type}; types: ${Object.keys(TYPES).join(', ')}`);
      const l = house()
        .scenario(scenarioId())
        .items.filter(r => !opts.type || r.type === opts.type);
      out(l.map(itemLine).join('\n') || 'none', l);
    },
  },
  {
    name: 'show',
    group: 'Read',
    usage: 'show <id>',
    help: 'one item as JSON',
    args: [1, 1],
    run: ({ house, scenarioId, args, print }) =>
      print(JSON.stringify(need(house().scenario(scenarioId()), args[0]), null, 1)),
  },
  {
    name: 'area',
    group: 'Read',
    usage: 'area',
    help: 'areas (rooms, usable, built, with garage) and the reference',
    run: ctx => {
      const { c, h } = scenarioHouse(ctx),
        ar = areas(c.items, h),
        ref = (h.references || {}).areas;
      ctx.out(
        `rooms ${fmt(ar.rooms)} m² · usable ${fmt(ar.usable)} · built ${fmt(ar.built)} · with garage ${fmt(ar.withGarage)}` +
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
        { ...ar, reference: ref || null },
      );
    },
  },
  {
    name: 'validate',
    group: 'Read',
    usage: 'validate',
    help: 'problems: invalid fields, walls drawn twice, doors off walls, rooms off the lot... (exit code 2 on errors)',
    run: ctx => {
      const { c, h } = scenarioHouse(ctx),
        p = validate(h, c.items);
      const img = h.baseImage && h.baseImage.file;
      if (img && !fs.existsSync(path.join(ctx.house().folder, img)))
        p.push({ level: 'warning', id: null, msg: `baseImage ${img} is not in the house folder` });
      if (p.some(x => x.level === 'error')) ctx.exitCode = 2;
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
    usage: 'set <id> field=value ...',
    help: 'e.g. set suite floor=wood notes="..." (an empty value removes the field)',
    more: 'Changing x, y, w, h of a room moves its doors and windows along. To move one side of a room, use edge.\nFields per type: FORMAT.md.',
    args: [2, Infinity],
    run: ({ args, change, done, house }) => {
      const fields = pairs(args.slice(1));
      let moved = [];
      const r = change(c => {
        const before = { ...need(c, args[0]) };
        setFields(c, args[0], fields);
        moved = carry(c, before, house().house);
      });
      done(`${args[0]} changed${carried(moved)}`, r, { carried: moved });
    },
  },
  {
    name: 'move',
    group: 'Change',
    usage: 'move <id> <dx> <dy>',
    help: 'shifts by metres (a window slides along its wall)',
    args: [3, 3],
    run: ({ args, change, done, house }) => {
      const dx = Number(String(args[1]).replace(',', '.')),
        dy = Number(String(args[2]).replace(',', '.'));
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw fail('move <id> <dx> <dy>: two numbers in metres');
      let moved = [];
      const r = change(c => {
        const item = need(c, args[0]);
        if (isWindow(item)) {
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
      });
      done(`${args[0]} moved${carried(moved)}`, r, { carried: moved });
    },
  },
  {
    name: 'edge',
    group: 'Change',
    usage: 'edge <id> <x-|x+|y-|y+> <value>',
    help: 'moves one side of a room to the coordinate, keeping the opposite side',
    args: [3, 3],
    run: ({ args, change, done, house }) => {
      const [id, side] = args,
        v = Number(String(args[2]).replace(',', '.')),
        i = { 'x-': 0, 'y-': 1, 'x+': 2, 'y+': 3 }[side];
      if (i === undefined) throw fail(`side: ${WALLS.join(', ')}`);
      if (!Number.isFinite(v)) throw fail('edge <id> <side> <value>: the value is a coordinate in metres');
      let moved = [];
      const r = change(c => {
        const item = need(c, id);
        if (!isArea(item)) throw fail(`${id} is not a room or area`);
        if (![0, 90].includes(rot180(item))) throw fail(`${id} is rotated ${item.rot}°: edge works at 0° and 90°`);
        const before = { ...item },
          b = box(item);
        b[i] = v;
        if (b[2] - b[0] < 0.3 || b[3] - b[1] < 0.3) throw fail('it would be smaller than 30 cm');
        Object.assign(item, fromBox(item, b));
        moved = carry(c, before, house().house);
      });
      done(`edge ${side} of ${id} at ${v}${carried(moved)}`, r, { carried: moved });
    },
  },
  {
    name: 'add',
    group: 'Change',
    usage: 'add <type> <id> field=value ...',
    help: `creates an item (${Object.keys(TYPES).join(', ')})`,
    more: 'Rooms, areas and objects need x y w h; a door needs x y (w 0.8 by default); a window needs room= (wall x+ by default).',
    args: [2, Infinity],
    run: ({ args, change, done }) => {
      const [type, id, ...rest] = args;
      if (!TYPES[type]) throw fail(`unknown type: ${type}; types: ${Object.keys(TYPES).join(', ')}`);
      const fields = pairs(rest);
      const r = change(c => {
        if (byId(c, id)) throw fail(`${id} already exists`, 409);
        const base =
          type === 'door'
            ? { opens: 'swing', w: 0.8, rot: 0, side: 1, flip: false }
            : type === 'window'
              ? { wall: 'x+', w: 1.2, sill: 0.9, top: 2.2 }
              : { rot: 0 };
        if (type === 'window' && !fields.room) throw fail('a window needs room=<room id>');
        if (type === 'window') need(c, fields.room);
        const order = Math.max(0, ...c.items.map(x => x.order || 0)) + 1;
        putItem(c, { id, name: id, type, onPlan: true, photos: [], notes: '', order, ...base, ...fields });
      });
      done(`${id} created`, r);
    },
  },
  {
    name: 'remove',
    group: 'Change',
    usage: 'remove <id>',
    help: 'takes the item out of the scenario (a room takes its windows with it)',
    args: [1, 1],
    run: ({ args, change, done }) => {
      let gone = [];
      const r = change(c => {
        const item = removeItem(c, args[0]);
        if (isRoom(item) || TYPES[item.type]?.room)
          gone = c.items.filter(x => isWindow(x) && x.room === item.id).map(x => removeItem(c, x.id).id);
      });
      done(`${args[0]} removed${gone.length ? ` with ${gone.join(', ')}` : ''}`, r, { removed: [args[0], ...gone] });
    },
  },
  {
    name: 'open',
    group: 'Change',
    usage: 'open <a> <b>',
    help: 'removes the whole wall between two rooms',
    args: [2, 2],
    run: ({ args, change, done }) =>
      done(
        `wall between ${args[0]} and ${args[1]} removed`,
        change(c => openBetween(c, args[0], args[1], true)),
      ),
  },
  {
    name: 'close',
    group: 'Change',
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
    usage: 'align [--tol 0.25] [--apply]',
    help: 'puts edges drawn a few cm apart on one line (without --apply it only shows)',
    more: 'Edges facing the same way less than --tol apart join the longest one; facing edges closer than a wall thickness come together.\nA wall-thick gap between two rooms is a wall, and is kept. Doors and windows come along.',
    options: { tol: 'number', apply: 'bool' },
    run: ctx => {
      const { opts, out, change } = ctx,
        { c, h } = scenarioHouse(ctx);
      if (opts.tol != null && !(opts.tol > 0 && opts.tol <= 1)) throw fail('--tol goes from 0 to 1 m');
      const p = proposeAlignment(c.items, { tol: opts.tol ?? 0.25, house: h });
      const show = g =>
        `line ${g.target}: ` +
        g.edges
          .filter(e => Math.abs(e.from - g.target) > 1e-6)
          .map(e => `${e.id} ${e.side} ${e.from}`)
          .join(', ');
      const txt =
        [...p.groups.map(show), ...p.skipped.map(g => show(g) + ' (left alone: a room would leave the lot)')].join(
          '\n',
        ) || 'nothing to align';
      if (!opts.apply) return out(txt + (Object.keys(p.changes).length ? '\n(use --apply to save)' : ''), p);
      const r = change(cc => {
        for (const [id, fields] of Object.entries(p.changes)) Object.assign(need(cc, id), fields);
      });
      out(txt + `\naligned · version ${r.version}`, { ...p, version: r.version });
    },
  },
];
