// Groups: objects that go together (a bar and its stools, a bed and its nightstands, the grill and its counters)
// share a `group`, so they move and turn as one: `move <group>`, `turn <group>`, and dragging one on the plan.
import { byId, need, setFields, fail } from '../house.js';
import { box, r3, fmt, turnObjects, LAYER_KEY, suggest } from '../core.js';

const isObj = r => r && r.type === 'object';
/** The groups of a scenario: { name: [objects] }. */
export const groupsOf = items => {
  // no inherited names: a group may be called "constructor" or "tostring" like any other
  const out = Object.create(null);
  for (const r of items) if (isObj(r) && r.group) (out[r.group] ||= []).push(r);
  return out;
};
/**
 * What a command acts on: the item with that id, or every object of the group with that name. With `whole`, the
 * whole group of that item (or of that name). An id wins over a group of the same name unless `whole` says.
 */
export function targets(c, name, whole = false) {
  const item = byId(c, name),
    groups = groupsOf(c.items);
  if (item && !whole) return { items: [item], group: null };
  // an item that is in no group, with a group of that very name: --group means that group
  const g = item ? item.group || (groups[name] ? name : null) : name;
  if (item && !g) throw fail(`${name} is in no group (group <name> ${name} ... puts it in one)`);
  if (g && groups[g]) return { items: groups[g], group: g };
  const near = suggest(String(name), [...c.items.map(x => x.id), ...Object.keys(groups)]);
  throw fail(`no item or group "${name}"${near ? ` (did you mean ${near}?)` : ''}`, 404);
}
const around = list => {
  const bs = list.map(box);
  return [
    Math.min(...bs.map(b => b[0])),
    Math.min(...bs.map(b => b[1])),
    Math.max(...bs.map(b => b[2])),
    Math.max(...bs.map(b => b[3])),
  ];
};
const where = list => {
  const [a, b, c, e] = around(list);
  return `x ${r3(a)}–${r3(c)} y ${r3(b)}–${r3(e)} (${fmt(c - a)} × ${fmt(e - b)})`;
};

export default [
  {
    name: 'group',
    group: 'Change',
    writes: true,
    usage: 'group [<name> [<id> ...]]',
    help: 'puts objects in a group that moves and turns as one; with a name alone, lists it; with nothing, lists all',
    more:
      'A group is a name (lowercase letters, digits and hyphens): group gourmet-bar bar stool-1 stool-2. An object is in\n' +
      'one group at most: naming it here takes it out of the one it was in. move <group> dx dy and turn <group> act on\n' +
      'all of it; on the plan, dragging one drags the group (Alt drags only that one). ungroup takes them out.',
    args: [0, Infinity],
    run: ({ args, house, scenarioId, change, done, out, opts }) => {
      const [name, ...ids] = args;
      if (!ids.length) {
        if (opts.note != null || opts['if-version'] != null)
          throw fail('group without ids only lists: --note and --if-version go with group <name> <id> ...');
        const c = house().scenario(scenarioId()),
          groups = groupsOf(c.items);
        if (name) {
          const list = groups[name];
          if (!list) throw fail(`no group "${name}"; groups: ${Object.keys(groups).join(', ') || 'none'}`, 404);
          return out(`${name}: ${where(list)}\n` + list.map(r => `  ${r.id.padEnd(18)} ${r.name}`).join('\n'), {
            group: name,
            box: around(list),
            items: list.map(r => r.id),
          });
        }
        const names = Object.keys(groups).sort();
        return out(
          names
            .map(g => `${g.padEnd(18)} ${String(groups[g].length).padStart(2)} objects  ${where(groups[g])}`)
            .join('\n') || 'no groups',
          Object.fromEntries(names.map(g => [g, groups[g].map(r => r.id)])),
        );
      }
      if (!LAYER_KEY.test(name))
        throw fail(`group "${name}": lowercase letters, digits and hyphens, like gourmet-bar (ids come after it)`);
      const r = change(c => {
        for (const id of ids) {
          const it = need(c, id);
          if (!isObj(it)) throw fail(`${id} is a ${it.type}: only objects go in groups`);
          setFields(c, id, { group: name });
        }
      });
      done(`${ids.join(', ')} in group ${name}`, r, { group: name, items: ids });
    },
  },
  {
    name: 'ungroup',
    group: 'Change',
    writes: true,
    usage: 'ungroup <name> [<id> ...]',
    help: 'takes objects out of a group (all of them when no id is given)',
    args: [1, Infinity],
    run: ({ args, change, done }) => {
      const [name, ...ids] = args;
      let gone = [];
      const r = change(c => {
        const list = groupsOf(c.items)[name];
        if (!list) throw fail(`no group "${name}"`, 404);
        for (const id of ids) if (!list.some(x => x.id === id)) throw fail(`${id} is not in group ${name}`);
        gone = ids.length ? ids : list.map(x => x.id);
        for (const id of gone) setFields(c, id, { group: undefined });
      });
      done(`${gone.join(', ')} out of group ${name}`, r, { items: gone });
    },
  },
  {
    name: 'turn',
    group: 'Change',
    writes: true,
    usage: 'turn <id or group> [90|180|270] [--group]',
    help: 'turns an object, or a group as one, clockwise on the plan about its centre (90 by default)',
    more:
      'Each piece turns about the centre of the group: its place, its front (facing) and where it looks (target).\n' +
      'An id that is also in a group turns alone; --group turns its whole group.',
    args: [1, 2],
    options: { group: 'bool' },
    run: ({ args, opts, change, done }) => {
      const deg = args[1] == null ? 90 : Number(args[1]);
      if (![90, 180, 270, -90].includes(deg)) throw fail('turn by 90, 180 or 270 (clockwise on the plan)');
      let said = '';
      const r = change(c => {
        const t = targets(c, args[0], !!opts.group);
        for (const it of t.items)
          if (!isObj(it)) throw fail(`${it.id} is a ${it.type}: turn works on objects (rooms: set rot=)`);
        const turned = turnObjects(t.items, (((deg / 90) % 4) + 4) % 4);
        for (const o of turned) {
          const cur = byId(c, o.id),
            f = {};
          for (const k of new Set([...Object.keys(cur), ...Object.keys(o)]))
            if (JSON.stringify(cur[k]) !== JSON.stringify(o[k])) f[k] = o[k];
          setFields(c, o.id, f);
        }
        const solo =
          !t.group && t.items[0].group ? `; only it (in group ${t.items[0].group}: --group turns all of it)` : '';
        said =
          `${t.group ? `group ${t.group} (${t.items.length} objects)` : t.items[0].id} turned ${deg}°, now ${where(t.items.map(i => byId(c, i.id)))}` +
          solo;
      });
      done(said, r);
    },
  },
];
