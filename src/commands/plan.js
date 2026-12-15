// Commands that read and change the plan of the open scenario.
import { byId, putItem, removeItem, setFields, openBetween, fail, valueOf } from '../house.js';
import { TYPES, box, fromBox, validate, summary, areas, proposeAlignment, isArea, r3, fmt } from '../core.js';

const pairs = list =>
  Object.fromEntries(
    list.map(p => {
      const i = p.indexOf('=');
      if (i < 1) throw fail(`expected field=value, got "${p}"`);
      const k = p.slice(0, i);
      return [k, valueOf(k, p.slice(i + 1))];
    }),
  );
const itemLine = r => {
  if (!isArea(r)) return `${r.id.padEnd(18)} ${r.type.padEnd(11)} ${r.name}`;
  const [a, b, c, e] = box(r);
  return `${r.id.padEnd(18)} ${r.type.padEnd(11)} x ${r3(a)}–${r3(c)} y ${r3(b)}–${r3(e)} (${fmt(c - a)} × ${fmt(e - b)})  ${r.name}${r.onPlan === false ? '  [off the plan]' : ''}`;
};
const need = (c, id) => {
  const r = byId(c, id);
  if (!r) throw fail(`${id} does not exist`, 404);
  return r;
};

export default [
  {
    name: 'summary',
    group: 'Read',
    usage: 'summary',
    help: 'the plan as short text (to paste into a prompt)',
    run: ({ H, sid, out }) => {
      const c = H().scenario(sid()),
        t = summary(H().house, c.items, c);
      out(t, { text: t });
    },
  },
  {
    name: 'items',
    group: 'Read',
    usage: 'items [--type T]',
    help: 'lists the items',
    run: ({ H, sid, o, out }) => {
      const l = H()
        .scenario(sid())
        .items.filter(r => !o.type || r.type === o.type);
      out(l.map(itemLine).join('\n'), l);
    },
  },
  {
    name: 'show',
    group: 'Read',
    usage: 'show <id>',
    help: 'one item as JSON',
    run: ({ H, sid, a, print }) => print(JSON.stringify(need(H().scenario(sid()), a[0]), null, 1)),
  },
  {
    name: 'area',
    group: 'Read',
    usage: 'area',
    help: 'areas (rooms, with garage) and the reference',
    run: ({ H, sid, out }) => {
      const c = H().scenario(sid()),
        ar = areas(c.items),
        ref = (H().house.references || {}).areas;
      out(
        `rooms ${fmt(ar.rooms)} m² · with garage ${fmt(ar.withGarage)} m²` +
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
    help: 'nearly aligned walls, doors off walls, rooms outside the lot...',
    run: ({ H, sid, out }) => {
      const c = H().scenario(sid()),
        p = validate(H().house, c.items);
      out(
        p.length ? p.map(x => `${x.level.padEnd(7)} ${String(x.id).padEnd(18)} ${x.msg}`).join('\n') : 'no problems',
        p,
      );
    },
  },

  {
    name: 'set',
    group: 'Change',
    usage: 'set <id> field=value ...',
    help: 'e.g. set suite w=3.9 floor=wood notes="..." (an empty value removes the field)',
    run: ({ a, change, done }) => {
      const fields = pairs(a.slice(1));
      done(
        `${a[0]} changed`,
        change(c => setFields(c, a[0], fields)),
      );
    },
  },
  {
    name: 'move',
    group: 'Change',
    usage: 'move <id> <dx> <dy>',
    help: 'shifts by metres',
    run: ({ a, change, done }) => {
      const dx = Number(a[1]),
        dy = Number(a[2]);
      if (!isFinite(dx) || !isFinite(dy)) throw fail('move <id> <dx> <dy>');
      done(
        `${a[0]} moved`,
        change(c => {
          const r = need(c, a[0]);
          r.x = r3(r.x + dx);
          r.y = r3(r.y + dy);
        }),
      );
    },
  },
  {
    name: 'edge',
    group: 'Change',
    usage: 'edge <id> <x-|x+|y-|y+> <value>',
    help: 'moves one side of a room to the coordinate, keeping the opposite side',
    run: ({ a, change, done }) => {
      const side = a[1],
        v = Number(String(a[2]).replace(',', '.')),
        i = { 'x-': 0, 'y-': 1, 'x+': 2, 'y+': 3 }[side];
      if (i === undefined || !isFinite(v)) throw fail('edge <id> <x-|x+|y-|y+> <value>');
      done(
        `edge ${side} of ${a[0]} at ${v}`,
        change(c => {
          const r = byId(c, a[0]);
          if (!r || !isArea(r)) throw fail(`${a[0]} is not a room or area`, 404);
          const b = box(r);
          b[i] = v;
          if (b[2] - b[0] < 0.3 || b[3] - b[1] < 0.3) throw fail('it would be smaller than 30 cm');
          Object.assign(r, fromBox(r, b));
        }),
      );
    },
  },
  {
    name: 'add',
    group: 'Change',
    usage: 'add <type> <id> field=value ...',
    help: `creates an item (${Object.keys(TYPES).join(', ')})`,
    run: ({ a, change, done }) => {
      const [type, id, ...rest] = a;
      if (!TYPES[type]) throw fail(`unknown type: ${type}`);
      done(
        `${id} created`,
        change(c => {
          if (byId(c, id)) throw fail(`${id} already exists`, 409);
          const base =
            type === 'door'
              ? { opens: 'swing', w: 0.8, h: 0.15, rot: 0, side: 1, flip: false }
              : type === 'window'
                ? { wall: 'x+', w: 1.2, sill: 0.9, top: 2.2 }
                : { w: 3, h: 3, rot: 0 };
          const order = Math.max(0, ...c.items.map(r => r.order || 0)) + 1;
          putItem(c, { id, name: id, type, onPlan: true, photos: [], notes: '', order, ...base, ...pairs(rest) });
        }),
      );
    },
  },
  {
    name: 'remove',
    group: 'Change',
    usage: 'remove <id>',
    help: 'takes the item out of the scenario',
    run: ({ a, change, done }) =>
      done(
        `${a[0]} removed`,
        change(c => removeItem(c, a[0])),
      ),
  },
  {
    name: 'open',
    group: 'Change',
    usage: 'open <a> <b>',
    help: 'removes the whole wall between two rooms',
    run: ({ a, change, done }) =>
      done(
        `wall between ${a[0]} and ${a[1]} removed`,
        change(c => openBetween(c, a[0], a[1], true)),
      ),
  },
  {
    name: 'close',
    group: 'Change',
    usage: 'close <a> <b>',
    help: 'puts the wall between two rooms back',
    run: ({ a, change, done }) =>
      done(
        `wall between ${a[0]} and ${a[1]} back`,
        change(c => openBetween(c, a[0], a[1], false)),
      ),
  },
  {
    name: 'align',
    group: 'Change',
    usage: 'align [--tol 0.25] [--apply]',
    help: 'puts nearly aligned edges on the same line (without --apply it only shows)',
    run: ({ H, sid, o, out, change }) => {
      const c = H().scenario(sid()),
        p = proposeAlignment(c.items, o.tol ? Number(o.tol) : 0.25);
      const txt =
        p.groups
          .map(
            g =>
              `line ${g.target}: ` +
              g.edges
                .filter(e => Math.abs(e.from - g.target) > 1e-6)
                .map(e => `${e.id} ${e.side} ${e.from}`)
                .join(', '),
          )
          .join('\n') || 'nothing to align';
      if (!o.apply) return out(txt + (Object.keys(p.changes).length ? '\n(use --apply to save)' : ''), p);
      const r = change(cc => {
        for (const [id, fields] of Object.entries(p.changes)) setFields(cc, id, fields);
      });
      out(txt + `\naligned · version ${r.version}`, { ...p, version: r.version });
    },
  },
];
