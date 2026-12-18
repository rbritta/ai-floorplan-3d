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
  isObject,
  windowLine,
  holes,
  isDoor,
  onPlan,
  doorLine,
  doorHeight,
} from '../core.js';
import { FURNITURE, PRESETS, LAYERS, KINDS, FACINGS, layerOf, heightOf, turnOf } from '../furniture.js';
import { pairs } from './plan.js';
import { readModels } from '../models.js';

const size3 = s => s.map(n => fmt(n)).join(' × ');
const OPPOSITE = { 'x-': 'x+', 'x+': 'x-', 'y-': 'y+', 'y+': 'y-' };

/** What a name stands for: a model of the house (its real size), a preset (kind and size) or a kind (its usual size). */
function piece(name, models = {}) {
  // own names only: "constructor" is no model, though every object answers to it
  if (Object.hasOwn(models, name)) return { model: name, kind: models[name].kind, size: models[name].size };
  if (Object.hasOwn(PRESETS, name)) return { preset: name, ...PRESETS[name] };
  if (Object.hasOwn(FURNITURE, name)) return { kind: name, size: FURNITURE[name].size };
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

/**
 * The parts of a room that another room takes (an L shape: the smaller room cuts the larger one), each grown by the
 * wall that stands around it: nothing of this room stands there. [{ id, box }].
 */
function cutsOf(h, items, room) {
  const T = wallThickness(h),
    by = index(items);
  return holes(room, items).map(k => {
    const g = isRoom(room) ? T / 2 : isRoom(by[k.id]) ? T : 0;
    return { id: k.id, box: [k.box[0] - g, k.box[1] - g, k.box[2] + g, k.box[3] + g] };
  });
}
/** The biggest rectangle of the faces that no cut reaches: where "the middle of the room" is in an L. */
function freeRect(faces, cut) {
  const [f0, g0, f1, g1] = faces,
    clear = r => r[2] - r[0] > 0.05 && r[3] - r[1] > 0.05,
    hits = (r, k) =>
      Math.min(r[2], k.box[2]) - Math.max(r[0], k.box[0]) > 0.01 &&
      Math.min(r[3], k.box[3]) - Math.max(r[1], k.box[1]) > 0.01;
  const all = cut
    .flatMap(k => [
      [f0, g0, k.box[0], g1],
      [k.box[2], g0, f1, g1],
      [f0, g0, f1, k.box[1]],
      [f0, k.box[3], f1, g1],
    ])
    .filter(r => clear(r) && !cut.some(k => hits(r, k)));
  return all.sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0] || faces;
}
/** Across (along its front) and deep (back to front) of a piece as it stands now. */
function sizeNow(o) {
  const [a, b, e, f] = turnOf(o) ? [0, 0, o.w, o.h] : box(o);
  return (o.facing || 'y+')[0] === 'y' ? [r3(e - a), r3(f - b)] : [r3(f - b), r3(e - a)];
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

/**
 * The doors a piece stands in the way of: on its level, within 30 cm of the door's wall, along more than 5 cm of the
 * opening, and not hung above it. A rug on the floor is walked over.
 */
function blocksDoors(house, items, me) {
  if (/rug$/.test(me.kind) || me.kind === 'curtain') return [];
  const idx = index(items),
    [x0, y0, x1, y1] = box(me),
    z0 = Number(me.z) || 0,
    reach = wallThickness(house) / 2 + 0.3;
  return items
    .filter(d => {
      if (!isDoor(d) || !onPlan(d) || !(d.w > 0) || levelOf(d, idx) !== levelOf(me, idx)) return false;
      const l = doorLine(d),
        [a, b, c0, c1] = l.o === 'v' ? [y0, y1, x0, x1] : [x0, x1, y0, y1];
      return Math.min(b, l.b) - Math.max(a, l.a) > 0.05 && c1 > l.c - reach && c0 < l.c + reach && z0 < doorHeight(d);
    })
    .map(d => d.id);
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
          ...(k.variants ? { states: k.variants } : {}),
        };
        return out(
          `${args[0]}${p.preset ? ` (preset of ${p.kind})` : ''}: ${size3(p.size)} m · layer ${one.layer} · ${k.about}` +
            ` · color ${k.color}${k.accent ? ` accent ${k.accent}` : ''}` +
            (one.states ? ` · states: ${one.states.join(', ')} (set <id> ${one.states[0]}=true)` : '') +
            (one.z != null
              ? ` · place: z ${one.z}`
              : k.mount === 'full'
                ? ' · place: up to the ceiling'
                : k.mount
                  ? ' · place: under the ceiling'
                  : ''),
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
      'An id that exists is placed again, keeping its other fields: the same kind keeps its size and height (a preset\n' +
      'or a model brings its own), and it takes the level of the room it goes to. rot= is only for a piece off the\n' +
      'grid without wall= (rot=30); facing= turns its front. In an L-shaped room a wall is the part of that side the\n' +
      'other room leaves. The answer says what it overlaps, where it sticks out of the room, how far it is into a\n' +
      'room that takes a corner of this one, and which window of that wall it stands in front of.',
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
      const own = { room: null, wall: null, at: null, gap: null, across: null, deep: null };
      for (const k of Object.keys(own))
        if (k in raw) {
          own[k] = raw[k];
          delete raw[k];
        }
      if (own.wall && !FACINGS.includes(own.wall)) throw fail(`wall= is one of ${FACINGS.join(', ')}`);
      // what would be left out without a word is refused instead
      if (!own.wall && (own.at != null || own.gap != null))
        throw fail(
          `${own.at != null ? 'at=' : 'gap='} goes with wall= (along that wall, away from it): without a wall the piece stands at x= y=, or in the middle of the room`,
        );
      if (own.at != null && !['start', 'center', 'end'].includes(own.at) && !(toNumber(own.at) >= 0))
        throw fail(`at= is start, center, end, or metres from the start corner of the wall (got "${own.at}")`);
      const gap = own.gap != null ? num('gap', own.gap) : 0;
      const fields = pairs(Object.entries(raw).map(([k, v]) => `${k}=${v}`));
      if ('kind' in fields || 'w' in fields || 'h' in fields)
        throw fail('place sets kind, w and h itself: give the kind or preset as the second word, and across= deep=');
      if (fields.rot !== undefined) {
        if (own.wall)
          throw fail(
            'rot= does not go with wall=: against a wall the piece stands square to it (facing= turns its front)',
          );
        if (fields.rot % 90 === 0 && fields.rot % 360 !== 0)
          throw fail(
            `rot=${fields.rot}: say where its front looks with facing= (${FACINGS.join(', ')}); rot= is for a piece off the grid (rot=30)`,
          );
      }
      if (own.wall) {
        const across = own.wall[0],
          along = across === 'x' ? 'y' : 'x';
        if (fields[across] !== undefined)
          throw fail(
            `wall=${own.wall} already says ${across} (the back of the piece goes against that wall): ${along}= or at= slides it along the wall, gap= brings it away from it`,
          );
        if (own.at != null && fields[along] !== undefined)
          throw fail(`at= or ${along}=, not both: each says where along the wall`);
      }
      let said = '',
        extra = {};
      const r = change(c => {
        const h = houseFor(house().house, c),
          cur = byId(c, id);
        if (cur && cur.type !== 'object') throw fail(`${id} is a ${cur.type}, not an object`, 409);
        const room = own.room ? need(c, own.room) : null;
        if (room && (!isArea(room) || isObject(room)))
          throw fail(
            `${own.room} is ${isObject(room) ? 'an object' : `a ${room.type}`}: room= is a room or an outdoor area` +
              (isObject(room) ? ` (to stand it on ${own.room}, give x= y= and z=${fmt(heightOf(room))})` : ''),
          );
        if (room && ![0, 90].includes(rot180(room))) throw fail(`${own.room} is turned: place works at 0° and 90°`);
        if (!room && !(Number.isFinite(fields.x) && Number.isFinite(fields.y)))
          throw fail('say where: room= (and wall=), or x= y=');
        if (own.wall && !room) throw fail('wall= goes with room=');
        // the same kind placed again keeps the size and the height it has (a preset or a model brings its own)
        const same = !!cur && cur.kind === p.kind && !p.preset && !p.model && !cur.model && Number.isFinite(cur.x),
          was = same ? sizeNow(cur) : null,
          across = own.across != null ? num('across', own.across) : was ? was[0] : p.size[0],
          deep = own.deep != null ? num('deep', own.deep) : was ? was[1] : p.size[1];
        if (!(across > 0 && deep > 0)) throw fail('across and deep are more than 0');
        const facing = fields.facing || (own.wall ? OPPOSITE[own.wall] : (cur && cur.facing) || 'y+'),
          alongX = facing === 'y+' || facing === 'y-',
          w = alongX ? across : deep,
          hh = alongX ? deep : across;
        if (fields.corner && fields.corner[0] === facing[0])
          throw fail(
            `corner=${fields.corner}: the end an L sofa turns at is beside its front; with its front to ${facing} that is ${alongX ? 'x- or x+' : 'y- or y+'}`,
          );
        let x = fields.x,
          y = fields.y,
          where = '';
        const faces = room ? innerFaces(h, c.items, room) : null,
          cut = room ? cutsOf(h, c.items, room) : [];
        if (room && own.wall) {
          const [f0, g0, f1, g1] = faces,
            onX = own.wall[0] === 'y', // the wall runs along x
            far = own.wall[1] === '+',
            len = onX ? w : hh, // along the wall
            out = onX ? hh : w, // from the wall into the room
            side = { 'x-': f0, 'x+': f1, 'y-': g0, 'y+': g1 }[own.wall];
          // an L-shaped room: the stretches of this side another room takes, and where that room's wall faces this one
          const taken = cut
            .filter(k => (far ? k.box[onX ? 3 : 2] >= side - 0.01 : k.box[onX ? 1 : 0] <= side + 0.01))
            .map(k => ({
              id: k.id,
              a: k.box[onX ? 0 : 1],
              b: k.box[onX ? 2 : 3],
              face: far ? k.box[onX ? 1 : 0] : k.box[onX ? 3 : 2],
            }));
          let free = [onX ? [f0, f1] : [g0, g1]];
          for (const t of taken)
            free = free
              .flatMap(([a, b]) =>
                t.b <= a || t.a >= b
                  ? [[a, b]]
                  : [
                      [a, Math.min(b, t.a)],
                      [Math.max(a, t.b), b],
                    ],
              )
              .filter(([a, b]) => b - a > 0.05);
          // the wall is what is left of the side: its longest free stretch (the whole side in a plain room)
          const [lo, hi] = free.length
            ? free.reduce((m, q) => (q[1] - q[0] > m[1] - m[0] ? q : m))
            : onX
              ? [f0, f1]
              : [g0, g1];
          const along = onX ? x : y;
          let mid;
          // without at=, the coordinate along the wall (x= on a y wall, y= on an x wall) is its centre
          if (own.at == null) mid = Number.isFinite(along) ? along : (lo + hi) / 2;
          else if (own.at === 'start') mid = lo + len / 2;
          else if (own.at === 'end') mid = hi - len / 2;
          else if (own.at === 'center') mid = (lo + hi) / 2;
          else mid = lo + num('at', own.at) + len / 2;
          // a spot where the other room takes the side: the wall there is that room's, and the back goes against it
          const under = taken.filter(t => mid > t.a && mid < t.b),
            face = !under.length
              ? side
              : far
                ? Math.min(...under.map(t => t.face))
                : Math.max(...under.map(t => t.face)),
            back = far ? face - gap - out / 2 : face + gap + out / 2;
          if (onX) [x, y] = [mid, back];
          else [x, y] = [back, mid];
          if (under.length)
            where = `; against the wall of ${under.map(t => t.id).join(', ')}, which takes that part of side ${own.wall}`;
          else if (taken.length && free.length)
            where = `; wall ${own.wall} of ${room.id} is ${fmt(hi - lo)} m long here (${taken.map(t => t.id).join(', ')} takes the rest)`;
        } else if (room) {
          // each coordinate not given is the middle of the room; in an L, the middle of its biggest plain part
          let mid = faces;
          if (!Number.isFinite(x) && !Number.isFinite(y) && cut.length) mid = freeRect(faces, cut);
          if (!Number.isFinite(x)) x = (mid[0] + mid[2]) / 2;
          if (!Number.isFinite(y)) y = (mid[1] + mid[3]) / 2;
        }
        const kind = FURNITURE[p.kind] || {},
          newKind = !!cur && cur.kind !== p.kind,
          // the height the piece ends up with, for where it hangs
          height = fields.height ?? (same ? cur.height : undefined),
          hang = fields.z !== undefined ? {} : zFor(p, room, h, height);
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
          rot: fields.rot ?? 0,
          // a preset brings its height; the same kind placed again keeps its own; a kind changed on an existing
          // piece drops the old one (its kind's applies)
          ...(fields.height === undefined
            ? p.preset || p.model
              ? { height: p.size[2] }
              : same && cur.height != null
                ? {}
                : kind.mount === 'full' && room && isRoom(room)
                  ? { height: ceilingOf(room, h) } // a piece of wall goes up to the ceiling of its room
                  : newKind
                    ? { height: undefined }
                    : {}
            : {}),
          // how high it starts: its own when the same kind is placed again (a lamp is hung again from the ceiling of
          // its room); another kind does not inherit the height the old one stood at
          ...(fields.z !== undefined
            ? {}
            : same && cur.z != null && kind.mount !== 'ceiling'
              ? {}
              : Object.keys(hang).length || !newKind
                ? hang
                : { z: undefined }),
          // it is on the floor of its room: a piece brought down from upstairs loses the level it had
          ...(room && fields.level === undefined ? { level: room.level || undefined } : {}),
          // an L sofa turned to another wall: an end that is no longer beside its front means nothing
          ...(fields.corner === undefined && cur && cur.corner && cur.corner[0] === facing[0]
            ? { corner: undefined }
            : {}),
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
          covers = room && own.wall ? coversWindows(h, c.items, room, own.wall, me) : [],
          blocks = blocksDoors(h, c.items, me),
          // an L-shaped room: how far the piece is into the room that takes its corner
          into = room
            ? holes(room, c.items)
                .map(k => {
                  const dx = Math.min(e, k.box[2]) - Math.max(a, k.box[0]),
                    dy = Math.min(f, k.box[3]) - Math.max(b, k.box[1]);
                  return dx > 0.01 && dy > 0.01 ? { id: k.id, cm: Math.round(Math.min(dx, dy) * 100) } : null;
                })
                .filter(Boolean)
            : [];
        extra = {
          ...(p.model ? { model: p.model } : {}),
          kind: p.kind,
          facing,
          x: [r3(a), r3(e)],
          y: [r3(b), r3(f)],
          z: me.z || 0,
          height: heightOf(me),
          level: me.level || 0,
          layer: layerOf(me),
          overlaps: hit,
          sticksOut: past,
          covers,
          blocks,
          into,
        };
        said =
          `${p.model ? ` (model ${p.model})` : ''} at x ${r3(a)}–${r3(e)} y ${r3(b)}–${r3(f)} (${fmt(e - a)} × ${fmt(f - b)}), facing ${facing}` +
          (me.z ? `, z ${me.z}` : '') +
          (me.level ? `, level ${me.level}` : '') +
          where +
          (into.length
            ? `; ${into.map(o => `${o.cm} cm into ${o.id}`).join(', ')}, which takes that part of ${room.id} (an L): it is not in ${room.id} there`
            : '') +
          (hit.length ? `; overlaps ${hit.map(o => `${o.id} by ${o.cm} cm`).join(', ')}` : '') +
          (Object.keys(past).length
            ? `; sticks out of ${room.id} ${Object.entries(past)
                .map(([s, cm]) => `${cm} cm on ${s}`)
                .join(', ')}`
            : '') +
          (covers.length ? `; in front of window ${covers.join(', ')}` : '') +
          (blocks.length ? `; in the way of door ${blocks.join(', ')}` : '');
      });
      done(`${id} placed${said}`, r, extra);
    },
  },
];
