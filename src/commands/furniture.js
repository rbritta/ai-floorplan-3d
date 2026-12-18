// Furniture: the catalog of kinds and presets, and `place`, which puts a piece against a wall of a room from its
// usual size, so an AI furnishing a room from photos says "the wardrobe on the x+ wall, 30 cm from the corner" and
// not four coordinates.
import { byId, need, putItem, setFields, fail } from '../house.js';
import {
  box,
  build,
  houseFor,
  index,
  isRoom,
  isArea,
  levelOf,
  rot180,
  wallThickness,
  ceilingOf,
  r3,
  fmt,
  ITEM_ID,
  toNumber,
  isWindow,
  windowLine,
} from '../core.js';
import { FURNITURE, PRESETS, LAYERS, KINDS, FACINGS, layerOf, heightOf } from '../furniture.js';
import { pairs } from './plan.js';
import { readModels } from '../models.js';

const size3 = s => s.map(n => fmt(n)).join(' × ');
const OPPOSITE = { 'x-': 'x+', 'x+': 'x-', 'y-': 'y+', 'y+': 'y-' };

/** What a name stands for: a model of the house (its real size), a preset (kind and size) or a kind (its usual size). */
function piece(name, models = {}) {
  if (models[name]) return { model: name, kind: models[name].kind, size: models[name].size };
  if (PRESETS[name]) return { preset: name, ...PRESETS[name] };
  if (FURNITURE[name]) return { kind: name, size: FURNITURE[name].size };
  const all = [...KINDS, ...Object.keys(PRESETS)],
    near = all.filter(k => k.startsWith(String(name).slice(0, 3)));
  throw fail(
    `no model, kind or preset "${name}"${near.length ? ` (did you mean ${near.slice(0, 4).join(', ')}?)` : ''}: models and furniture list them`,
  );
}

/**
 * The inner faces of a room: its rectangle less half a wall on each side it shares with another room (an outer
 * wall grows outward, so there the face is the rectangle's edge). An outdoor area: its rectangle.
 */
function innerFaces(h, items, room) {
  const [x0, y0, x1, y1] = box(room);
  if (!isRoom(room)) return [x0, y0, x1, y1];
  const sides = build(h, items, levelOf(room, index(items))).sides[room.id] || {},
    T = wallThickness(h),
    cut = s => (sides[s] === 'shared' ? T / 2 : 0);
  return [x0 + cut('x-'), y0 + cut('y-'), x1 - cut('x+'), y1 - cut('y+')];
}

/** The windows of the room on the wall a piece stands against that it covers: along that wall and in height. */
function coversWindows(house, items, room, wall, me) {
  const [x0, y0, x1, y1] = box(me),
    [a, b] = wall[0] === 'y' ? [x0, x1] : [y0, y1],
    z0 = Number(me.z) || 0,
    z1 = z0 + heightOf(me),
    out = [];
  if (/rug$/.test(me.kind) || me.kind === 'curtain') return out;
  for (const w of items) {
    if (!isWindow(w) || w.room !== room.id || (w.wall || 'x+') !== wall) continue;
    const l = windowLine(w, room);
    if (!l) continue;
    const sill = w.sill ?? 0.9,
      top = (w.top ?? 2.2) < 0 ? ceilingOf(room, house) + w.top : (w.top ?? 2.2);
    if (Math.min(b, l.b) - Math.max(a, l.a) > 0.02 && Math.min(z1, top) > Math.max(z0, sill)) out.push(w.id);
  }
  return out;
}

/** Objects on the same level whose footprint and height overlap the box, by how much (in cm, the smaller side). */
function overlaps(items, me) {
  const idx = index(items),
    [a0, b0, a1, b1] = box(me),
    z0 = me.z || 0,
    z1 = z0 + heightOf(me);
  const out = [];
  for (const o of items) {
    if (o.id === me.id || o.type !== 'object' || !Number.isFinite(o.x) || o.onPlan === false) continue;
    if (/rug$/.test(o.kind) || /rug$/.test(me.kind)) continue; // a rug goes under things
    if (levelOf(o, idx) !== levelOf(me, idx)) continue;
    const [c0, d0, c1, d1] = box(o),
      oz0 = o.z || 0,
      oz1 = oz0 + heightOf(o);
    const dx = Math.min(a1, c1) - Math.max(a0, c0),
      dy = Math.min(b1, d1) - Math.max(b0, d0),
      dz = Math.min(z1, oz1) - Math.max(z0, oz0);
    if (dx > 0.01 && dy > 0.01 && dz > 0.01) out.push({ id: o.id, cm: Math.round(Math.min(dx, dy) * 100) });
  }
  return out;
}

/** How far the box goes past the room's inner faces, per side (cm), for the sides it does. */
function sticksOut(faces, me) {
  const [a0, b0, a1, b1] = box(me),
    [f0, g0, f1, g1] = faces,
    out = {};
  for (const [s, d] of [
    ['x-', f0 - a0],
    ['y-', g0 - b0],
    ['x+', a1 - f1],
    ['y+', b1 - g1],
  ])
    if (d > 0.005) out[s] = Math.round(d * 100);
  return out;
}

/** Where a piece goes above the floor when z= is not given: the preset's, the kind's, or under the ceiling. */
function zFor(p, room, h, height) {
  const k = FURNITURE[p.kind] || {};
  if (p.z != null) return { z: p.z };
  if (k.z != null) return { z: k.z };
  if (k.mount === 'ceiling' && room && isRoom(room))
    return { z: r3(Math.max(0, ceilingOf(room, h) - (height ?? p.size[2]))) };
  return {};
}

export default [
  {
    name: 'furniture',
    group: 'Read',
    usage: 'furniture [kind|preset] [--layer L]',
    help: 'the kinds an object can be drawn as, the presets (a kind with a size) and the layers',
    more:
      'An object with kind=<kind> is drawn as that piece (sofa, bed, tree, camera...), built from parts sized to its box;\n' +
      'facing= says where its front looks (x- x+ y- y+, y+ by default). place puts one against a wall by its usual size.\n' +
      'Sizes are across (along the front) × deep (back to front) × height, in metres.',
    args: [0, 1],
    options: { layer: 'text' },
    run: ({ args, opts, out }) => {
      if (args[0]) {
        const p = piece(args[0]),
          k = FURNITURE[p.kind];
        const one = {
          name: args[0],
          ...(p.preset ? { preset: p.preset } : {}),
          kind: p.kind,
          size: p.size,
          layer: k.layer || 'furniture',
          about: k.about,
          color: k.color,
          ...(k.accent ? { accent: k.accent } : {}),
          ...((p.z ?? k.z) != null ? { z: p.z ?? k.z } : {}),
          ...(k.mount ? { mount: k.mount } : {}),
        };
        return out(
          `${args[0]}${p.preset ? ` (preset of ${p.kind})` : ''}: ${size3(p.size)} m · layer ${one.layer} · ${k.about}` +
            ` · color ${k.color}${k.accent ? ` accent ${k.accent}` : ''}`,
          one,
        );
      }
      if (opts.layer && !LAYERS[opts.layer])
        throw fail(`no layer "${opts.layer}"; layers: ${Object.keys(LAYERS).join(', ')}`);
      const kinds = KINDS.filter(k => !opts.layer || (FURNITURE[k].layer || 'furniture') === opts.layer).map(k => ({
          kind: k,
          size: FURNITURE[k].size,
          layer: FURNITURE[k].layer || 'furniture',
          about: FURNITURE[k].about,
          ...(FURNITURE[k].z != null ? { z: FURNITURE[k].z } : {}),
          ...(FURNITURE[k].mount ? { mount: FURNITURE[k].mount } : {}),
          ...(FURNITURE[k].variants ? { states: FURNITURE[k].variants } : {}),
        })),
        names = new Set(kinds.map(k => k.kind)),
        presets = Object.entries(PRESETS)
          .filter(([, p]) => names.has(p.kind))
          .map(([name, p]) => ({ preset: name, kind: p.kind, size: p.size, ...(p.z ? { z: p.z } : {}) }));
      out(
        `kinds (across × deep × height, m):\n` +
          kinds
            .map(
              k =>
                `  ${k.kind.padEnd(11)} ${size3(k.size).padEnd(18)} ${k.layer.padEnd(10)} ${k.about}` +
                (k.states ? ` (states: ${k.states.join(', ')})` : '') +
                (k.z != null
                  ? ` (place: z ${k.z})`
                  : k.mount === 'full'
                    ? ' (place: up to the ceiling)'
                    : k.mount
                      ? ' (place: under the ceiling)'
                      : ''),
            )
            .join('\n') +
          (presets.length
            ? `\npresets:\n` +
              presets.map(p => `  ${p.preset.padEnd(17)} ${p.kind.padEnd(9)} ${size3(p.size)}`).join('\n')
            : '') +
          `\nlayers: ${Object.keys(LAYERS).join(', ')} (layer= on an object overrides its kind's)\nfacings: ${FACINGS.join(', ')}`,
        { kinds, presets, layers: Object.keys(LAYERS), facings: FACINGS },
      );
    },
  },
  {
    name: 'place',
    group: 'Change',
    writes: true,
    usage:
      'place <id> <kind|preset|model> room=<id> [wall=x-|x+|y-|y+] [at=start|center|end|<m>] [gap=<m>] [field=value ...]',
    help: 'puts a piece against a wall of a room (or in its middle), at its usual size, facing into the room',
    more:
      'wall= is the wall its back goes against; it then faces into the room. at= slides it along that wall: start (the\n' +
      'corner at the lower x or y), end, center (the default), or metres from that corner to the piece; or give the\n' +
      'centre along the wall as x= (y- and y+ walls) or y= (x- and x+ walls). gap= leaves\n' +
      'space between the wall and its back. Without wall= it stands in the middle of the room (or at x= y=), facing y+\n' +
      'unless facing= says. across= deep= height= change the size; any object field goes along (name=, color=, z=, layer=).\n' +
      'A model of the house (models lists them) goes in at its real size and is drawn from its glTF file in 3D.\n' +
      'An id that exists is placed again, keeping its other fields. The answer says what it overlaps, where it sticks\n' +
      'out of the room and which window of that wall it stands in front of.',
    args: [2, Infinity],
    run: ({ args, change, done, house }) => {
      const [id, what, ...rest] = args;
      if (!ITEM_ID.test(id))
        throw fail(`id "${id}": ASCII letters, digits, "-" and "_", starting with a letter or digit (e.g. bed-2)`);
      const p = piece(what, readModels(house().folder).models),
        raw = Object.fromEntries(
          rest.map(w => {
            const i = w.indexOf('=');
            if (i < 1) throw fail(`expected field=value, got "${w}"`);
            return [w.slice(0, i), w.slice(i + 1)];
          }),
        );
      const num = (k, v) => {
        const n = toNumber(v);
        if (!Number.isFinite(n) || n < 0) throw fail(`${k} is metres (got "${v}")`);
        return n;
      };
      const own = { room: null, wall: null, at: null, gap: 0, across: null, deep: null };
      for (const k of Object.keys(own))
        if (k in raw) {
          own[k] = raw[k];
          delete raw[k];
        }
      if (own.wall && !FACINGS.includes(own.wall)) throw fail(`wall= is one of ${FACINGS.join(', ')}`);
      const gap = num('gap', own.gap),
        across = own.across != null ? num('across', own.across) : p.size[0],
        deep = own.deep != null ? num('deep', own.deep) : p.size[1];
      if (!(across > 0 && deep > 0)) throw fail('across and deep are more than 0');
      const fields = pairs(Object.entries(raw).map(([k, v]) => `${k}=${v}`));
      if ('kind' in fields || 'w' in fields || 'h' in fields)
        throw fail('place sets kind, w and h itself: give the kind or preset as the second word, and across= deep=');
      let said = '',
        extra = {};
      const r = change(c => {
        const h = houseFor(house().house, c),
          cur = byId(c, id);
        if (cur && cur.type !== 'object') throw fail(`${id} is a ${cur.type}, not an object`, 409);
        const room = own.room ? need(c, own.room) : null;
        if (room && !isArea(room)) throw fail(`${own.room} is a ${room.type}: room= is a room or an outdoor area`);
        if (room && ![0, 90].includes(rot180(room))) throw fail(`${own.room} is turned: place works at 0° and 90°`);
        if (!room && !(Number.isFinite(fields.x) && Number.isFinite(fields.y)))
          throw fail('say where: room= (and wall=), or x= y=');
        if (own.wall && !room) throw fail('wall= goes with room=');
        const facing = fields.facing || (own.wall ? OPPOSITE[own.wall] : (cur && cur.facing) || 'y+'),
          alongX = facing === 'y+' || facing === 'y-',
          w = alongX ? across : deep,
          hh = alongX ? deep : across;
        let x = fields.x,
          y = fields.y;
        const faces = room ? innerFaces(h, c.items, room) : null;
        if (room && own.wall) {
          const [f0, g0, f1, g1] = faces,
            onX = own.wall[0] === 'y', // the wall runs along x
            lo = onX ? f0 : g0,
            hi = onX ? f1 : g1,
            len = across;
          const along = onX ? x : y;
          let mid;
          // without at=, the coordinate along the wall (x= on a y wall, y= on an x wall) is its centre
          if (own.at == null) mid = Number.isFinite(along) ? along : (lo + hi) / 2;
          else if (own.at === 'start') mid = lo + len / 2;
          else if (own.at === 'end') mid = hi - len / 2;
          else if (own.at === 'center') mid = (lo + hi) / 2;
          else mid = lo + num('at', own.at) + len / 2;
          const back = {
            'x-': f0 + gap + deep / 2,
            'x+': f1 - gap - deep / 2,
            'y-': g0 + gap + deep / 2,
            'y+': g1 - gap - deep / 2,
          }[own.wall];
          if (onX) [x, y] = [mid, back];
          else [x, y] = [back, mid];
        } else if (room && !Number.isFinite(x)) {
          [x, y] = [(faces[0] + faces[2]) / 2, (faces[1] + faces[3]) / 2];
        }
        const placed = {
          ...fields,
          kind: p.kind,
          // a model draws the piece in 3D; a kind or preset placed over it takes it away
          model: p.model,
          facing,
          x: r3(x),
          y: r3(y),
          w: r3(w),
          h: r3(hh),
          rot: 0,
          // a preset brings its height; a kind changed on an existing piece drops the old one (its kind's applies)
          ...(fields.height === undefined
            ? p.preset || p.model
              ? { height: p.size[2] }
              : (FURNITURE[p.kind] || {}).mount === 'full' && room && isRoom(room)
                ? { height: ceilingOf(room, h) } // a piece of wall goes up to the ceiling of its room
                : cur && cur.kind !== p.kind
                  ? { height: undefined }
                  : {}
            : {}),
          ...(fields.z === undefined ? zFor(p, room, h, fields.height) : {}),
          ...(room && room.level && fields.level === undefined ? { level: room.level } : {}),
        };
        if (facing === 'y+') placed.facing = undefined;
        if (cur) setFields(c, id, placed);
        else {
          for (const k of Object.keys(placed)) if (placed[k] === undefined) delete placed[k];
          const order = Math.max(0, ...c.items.map(o => o.order || 0)) + 1;
          putItem(c, { name: id, type: 'object', onPlan: true, photos: [], notes: '', order, ...placed, id });
        }
        const me = byId(c, id),
          [a, b, e, f] = box(me),
          hit = overlaps(c.items, me),
          past = faces ? sticksOut(faces, me) : {},
          covers = room && own.wall ? coversWindows(h, c.items, room, own.wall, me) : [];
        extra = {
          ...(p.model ? { model: p.model } : {}),
          kind: p.kind,
          facing,
          x: [r3(a), r3(e)],
          y: [r3(b), r3(f)],
          layer: layerOf(me),
          overlaps: hit,
          sticksOut: past,
          covers,
        };
        said =
          ` at x ${r3(a)}–${r3(e)} y ${r3(b)}–${r3(f)} (${fmt(e - a)} × ${fmt(f - b)}), facing ${facing}` +
          (hit.length ? `; overlaps ${hit.map(o => `${o.id} by ${o.cm} cm`).join(', ')}` : '') +
          (Object.keys(past).length
            ? `; sticks out of ${room.id} ${Object.entries(past)
                .map(([s, cm]) => `${cm} cm on ${s}`)
                .join(', ')}`
            : '') +
          (covers.length ? `; in front of window ${covers.join(', ')}` : '');
      });
      done(`${id} placed${said}`, r, extra);
    },
  },
];
