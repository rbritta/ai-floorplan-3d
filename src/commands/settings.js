// house.json from the command line: settings, materials, fences, roofs and the aerial photo.
// --in-scenario keeps the change in the open scenario (scenario.house), on top of house.json, so a renovation can try
// another floor or wall without touching the house as it is.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fail, looseValue, setHousePath, checkHouseChange } from '../house.js';
import { houseFor, floorOf, COLOR, isArea, fmt, FENCE_TYPES } from '../core.js';
import { withoutMetadata, pixelSize, asciiName } from '../image.js';
import { keepTexture } from '../textures.js';

const copy = v => JSON.parse(JSON.stringify(v));

/**
 * Runs fn(target, effective) on house.json, or on the scenario's own settings with --in-scenario.
 * A result with a new error (a lot of -5 m, an unknown key, a wall 2 m thick) is refused; see checkHouse.
 */
function edit(ctx, fn) {
  const base = ctx.house().house;
  if (ctx.opts['in-scenario'])
    return ctx.change(c => {
      const was = houseFor(base, c),
        over = c.house ? copy(c.house) : {};
      fn(over, was);
      checkHouseChange(was, houseFor(base, { house: over }));
      if (Object.keys(over).length) c.house = over;
      else delete c.house;
    });
  // house.js checks the result (checkHouseChange) and what it does to every scenario
  return ctx.house().changeHouse(h => void fn(h, h), ctx.guard());
}
const where = ctx => (ctx.opts['in-scenario'] ? ` in scenario ${ctx.scenarioId()}` : '');
/**
 * Placement of an image from two of its pixels whose place on the lot is known ("120,340=0,0;980,350=12,0"):
 * scale, turn and position, as baseImage fields (turned around the image's centre).
 */
export function fromPoints(text, size) {
  const pairs = String(text || '')
    .split(';')
    .map(p => p.split('=').map(q => q.split(',').map(v => Number(v.trim()))));
  const ok =
    pairs.length === 2 && pairs.every(p => p.length === 2 && p.every(q => q.length === 2 && q.every(Number.isFinite)));
  if (!ok)
    throw fail('--points is "px,py=x,y;px,py=x,y": two pixels of the image and where each is on the lot, in metres');
  const [[p1, w1], [p2, w2]] = pairs;
  const du = [p2[0] - p1[0], p2[1] - p1[1]],
    dw = [w2[0] - w1[0], w2[1] - w1[1]],
    lu = Math.hypot(...du),
    lw = Math.hypot(...dw);
  if (lu < 5 || lw < 0.5) throw fail('--points: take two points far apart (at least 5 pixels and 0.5 m)');
  const s = lw / lu,
    t = Math.atan2(dw[1], dw[0]) - Math.atan2(du[1], du[0]),
    cos = Math.cos(t),
    sin = Math.sin(t);
  const c = [size.width / 2 - p1[0], size.height / 2 - p1[1]],
    cx = w1[0] + s * (c[0] * cos - c[1] * sin),
    cy = w1[1] + s * (c[0] * sin + c[1] * cos),
    width = size.width * s,
    height = size.height * s;
  let deg = (t * 180) / Math.PI;
  deg = ((((deg + 180) % 360) + 360) % 360) - 180;
  const r = v => Math.round(v * 1000) / 1000;
  return { x: r(cx - width / 2), y: r(cy - height / 2), width: r(width), height: r(height), angle: r(deg) };
}
/** 0.6x0.6 or 0.6 as [width, height] or [width], in metres. */
const sizeText = text => {
  const p = String(text)
    .toLowerCase()
    .split('x')
    .map(s => Number(s.trim().replace(',', '.')));
  if (p.length > 2 || !p.every(v => v > 0 && v <= 100))
    throw fail('--size is width x height in metres (e.g. --size 0.6x0.6, or 0.6)');
  return p;
};
const point = (text, name) => {
  const p = String(text || '')
    .split(',')
    .map(s => Number(s.trim()));
  if (p.length !== 2 || !p.every(Number.isFinite)) throw fail(`--${name} is x,y in metres (e.g. --${name} 0,12.5)`);
  return p;
};

/** How the house asks its 3D page to open (view3d), in a line. */
const opens = v =>
  [
    v.scenario && `scenario ${v.scenario}`,
    v.view && `view ${v.view}`,
    v.night === true && 'at night',
    v.labels === false && 'without the names',
    v.camera &&
      Array.isArray(v.camera.from) &&
      Array.isArray(v.camera.to) &&
      `camera from ${v.camera.from.join(', ')} to ${v.camera.to.join(', ')}`,
  ]
    .filter(Boolean)
    .join(' · ');

/** Width and height in pixels of an image file (JPEG, PNG or WebP), or null. */
export const imageSize = file => pixelSize(fs.readFileSync(file));

/** The items and defaults that wear a finish. */
const wears = (it, key) =>
  ['floor', 'ceilingFinish', 'left', 'right', 'topFinish'].some(k => it[k] === key) ||
  ['skirtingLeft', 'skirtingRight'].some(k => it[k] && it[k].material === key);

export default [
  {
    name: 'house',
    group: 'House',
    usage: 'house',
    help: 'the house settings: lot, defaults, materials, fences, roofs, aerial photo (and the scenario’s own, if any)',
    run: ctx => {
      const h = ctx.house().house,
        c = ctx.house().scenario(ctx.scenarioId()),
        eff = houseFor(h, c),
        mats = eff.materials || {};
      const used = new Set(c.items.filter(isArea).map(r => floorOf(r, eff)));
      const lines = [
        `${eff.name} (${eff.id}) · house.json v${h.version || 0} · locale ${eff.locale || 'en'} · default scenario ${eff.defaultScenario || 'current'}`,
        `lot ${eff.lot?.width} × ${eff.lot?.depth} m${eff.lot?.x || eff.lot?.y ? `, its corner at ${eff.lot.x || 0},${eff.lot.y || 0}` : ''}`,
        `defaults: ${JSON.stringify(eff.defaults || {})}`,
        `materials: ${Object.entries(mats)
          .map(
            ([k, m]) =>
              `${k}${m.color ? ' ' + m.color : ''}${m.image ? ' ' + m.image : ''}${m.pattern ? ' ' + m.pattern : ''}${used.has(k) ? '*' : ''}`,
          )
          .join(', ')}  (* = a floor in use)`,
        `fences: ${(eff.fences || []).map((f, i) => `${i} ${f.name || f.type} (${f.type || 'railing'})`).join(', ') || 'none'}`,
        `roofs: ${(eff.roofs || []).map((f, i) => `${i} ${f.name || '?'} (${f.slope ? `${f.slope}% to ${f.falls}` : 'level'}, ${fmt(f.height)} m)`).join(', ') || 'none'}`,
        `surroundings: ${(eff.surroundings || []).map((x, i) => `${i} ${x.name || '?'} ${x.color || x.material || ''}`.trim()).join(', ') || 'none'}`,
        `labels: ${(eff.labels || []).map((x, i) => `${i} "${x.text}"${x.style ? ` (${x.style})` : ''}`).join(', ') || 'none'}`,
        `references: ${eff.references ? Object.keys(eff.references).join(', ') : 'none'}${eff.north ? ` · north arrow at ${eff.north.x},${eff.north.y}` : ''}`,
        `aerial photo: ${eff.baseImage ? `${eff.baseImage.file} at ${eff.baseImage.x},${eff.baseImage.y} ${fmt(eff.baseImage.width)} × ${fmt(eff.baseImage.height)} m` : 'none'}`,
      ];
      if (h.view3d && typeof h.view3d === 'object' && opens(h.view3d)) lines.push(`3D opens: ${opens(h.view3d)}`);
      if (c.house) lines.push(`scenario ${c.id} changes: ${JSON.stringify(c.house)}`);
      ctx.out(lines.join('\n'), { house: h, scenario: c.house || null, effective: eff });
    },
  },
  {
    name: 'house-set',
    group: 'House',
    writes: true,
    usage: 'house-set <path>=<value> ... [--in-scenario]',
    help: 'e.g. house-set defaults.ceilingHeight=2.7 lot.width=12 name="Beach house" (empty value removes)',
    more:
      'Numbers, true/false and JSON ([..], {..}) are parsed; anything else is text. Paths: FORMAT.md, "House".\n' +
      'A number in the path is a position in a list (surroundings.2.color=#777777: house lists them with their\n' +
      'positions); path+=value adds to a list (labels+=\'{"text":"Main St","x":5,"y":-2,"style":"street"}\');\n' +
      'surroundings.2= removes that entry. A piece of ground has x0, x1, y0, y1, or points=[[x,y]...]. Names, notes, colours and other text keys stay text (name=2024).\n' +
      'A roof: roofs+=\'{"name":"Main roof","x0":0,"x1":9,"y0":2,"y1":12,"height":2.9,"slope":30,"falls":"x"}\'\n' +
      '(height: its underside at the low edge; slope in percent; falls: x-, x+, y-, y+, or x, y for two pitches).\n' +
      'How the 3D page opens: view3d.scenario=<id> view3d.view=front|open|low|top view3d.night=true\n' +
      'view3d.labels=false view3d.camera=\'{"from":[22,-9,20],"to":[7.5,12,0]}\' (each [x, y, height] in metres);\n' +
      'view3d= takes it away. render never follows it: a picture shows what its own options ask.',
    args: [1, Infinity],
    options: { 'in-scenario': 'bool' },
    run: ctx => {
      const sets = ctx.args.map(p => {
        const i = p.indexOf('='),
          append = i > 1 && p[i - 1] === '+';
        if (i < 1) throw fail(`expected path=value, got "${p}"`);
        const key = p.slice(0, append ? i - 1 : i);
        return [key, looseValue(p.slice(i + 1), key), append];
      });
      if (sets.some(([k]) => /^(format|id)$/.test(k))) throw fail('format and id cannot change');
      if (ctx.opts['in-scenario'] && sets.some(([k]) => /^(name|locale|defaultScenario)$|^view3d(\.|$)/.test(k)))
        throw fail('name, locale, defaultScenario and view3d belong to the house, not to a scenario');
      for (const [k, v] of sets) {
        // a scenario named as the default, or as the one the 3D opens on, has to be there
        const id =
          k === 'defaultScenario' || k === 'view3d.scenario'
            ? v
            : k === 'view3d' && v && typeof v === 'object'
              ? v.scenario
              : undefined;
        if (
          id !== undefined &&
          !ctx
            .house()
            .scenarios()
            .some(s => s.id === id)
        )
          throw fail(`scenario ${id} does not exist`, 404);
      }
      const r = edit(ctx, (t, eff) => {
        for (const [k, v, append] of sets) {
          // a scenario changes a list of the house as a whole: it starts from the house's list
          const top = k.split('.')[0];
          if (t !== eff && t[top] === undefined && Array.isArray(eff[top]) && (append || k.includes('.')))
            t[top] = copy(eff[top]);
          setHousePath(t, k, v, { append, overlay: t !== eff });
        }
      });
      ctx.done(`${sets.map(([k]) => k).join(', ')} set${where(ctx)}`, r);
    },
  },
  {
    name: 'material',
    group: 'House',
    writes: true,
    usage:
      'material <key> [--color #rrggbb] [--image <file>|none] [--size 0.6x0.6] [--angle 45] [--offset x,y] [--name "..."] [--source "..."] [--glossy] [--pattern relief|none] [--in-scenario]',
    help: 'creates or changes a finish: a colour or a picture (floors use it by key: set <room> floor=<key>)',
    more:
      '--image is a photo of the tile, the wood or the fabric (JPEG, PNG, WebP, BMP, TGA or GIF): a copy goes into the\n' +
      "house folder's textures/ and it is repeated over the surface. --size is how big one picture is, in metres:\n" +
      'width x height, or the width alone (the height follows its proportions; 1 m wide when nothing is said).\n' +
      '--angle turns it (degrees, clockwise seen from in front) and --offset moves where it starts (metres to the right\n' +
      'and up). On a floor it lies along the plan; on a wall it starts at the ground. --color shows while it loads.\n' +
      '--image none goes back to the colour.',
    args: [1, 1],
    options: {
      color: 'text',
      image: 'text',
      size: 'text',
      angle: 'number',
      offset: 'text',
      name: 'text',
      source: 'text',
      glossy: 'bool',
      pattern: 'text',
      'in-scenario': 'bool',
    },
    run: ctx => {
      const key = ctx.args[0],
        o = ctx.opts;
      if (!/^[A-Za-z][A-Za-z0-9_-]{0,40}$/.test(key)) throw fail('material key: letters, digits, "-" and "_"');
      if (o.color != null && !COLOR.test(o.color)) throw fail('--color like #8a5a35');
      if (o.pattern != null && !['relief', 'none'].includes(o.pattern)) throw fail('--pattern relief or none');
      const size = o.size != null ? sizeText(o.size) : null,
        offset = o.offset != null ? point(o.offset, 'offset') : null,
        folder = ctx.house().folder;
      let bytes = null;
      if (o.image != null && o.image !== 'none') {
        const src = path.resolve(o.image);
        if (!fs.existsSync(src) || !fs.statSync(src).isFile()) throw fail(`${src} does not exist`, 404);
        bytes = fs.readFileSync(src);
      }
      const r = edit(ctx, (t, eff) => {
        const m = { ...((eff.materials || {})[key] || {}) };
        if (o.image === 'none') for (const k of ['image', 'size', 'angle', 'offset']) delete m[k];
        else if (bytes) {
          const kept = keepTexture(folder, bytes, path.basename(o.image));
          if (!kept) throw fail(`${o.image} is not an image that can be read (JPEG, PNG, WebP, BMP, TGA or GIF)`);
          m.image = kept.image;
          // another picture has its own proportions: the size of the old one is not its size
          if (!size) delete m.size;
          if (!m.color) m.color = '#cccccc';
        }
        if (!m.image && (size || o.angle != null || offset))
          throw fail(`--size, --angle and --offset are of a picture: ${key} has none (--image <file>)`);
        if (size) {
          const px = size.length < 2 ? pixelSize(fs.readFileSync(path.join(folder, m.image))) : null;
          m.size = px
            ? [size[0], Math.round((size[0] * px.height * 1e4) / px.width) / 1e4]
            : [size[0], size[1] ?? size[0]];
        }
        if (o.angle != null) m.angle = o.angle;
        if (m.angle === 0) delete m.angle;
        if (offset) m.offset = offset;
        if (m.offset && !m.offset.some(Boolean)) delete m.offset;
        if (o.color != null) m.color = o.color;
        if (o.name != null) m.name = o.name;
        if (o.source != null) m.source = o.source;
        if (o.glossy != null) {
          if (o.glossy) m.glossy = true;
          else delete m.glossy;
        }
        if (o.pattern === 'relief') m.pattern = 'relief';
        if (o.pattern === 'none') delete m.pattern;
        if (!m.color && !m.pattern) throw fail(`${key} needs --color (or --image <file>, or --pattern relief)`);
        t.materials = { ...(t.materials || {}), [key]: m };
      });
      ctx.done(`material ${key} saved${where(ctx)}`, r);
    },
  },
  {
    name: 'material-remove',
    group: 'House',
    writes: true,
    usage: 'material-remove <key> [--in-scenario] [--force]',
    help: 'removes a finish nothing uses',
    more:
      'Looked for in the items and in the settings (defaults, fences, roofs, surroundings) of the house and of every\n' +
      'scenario that wears the finish of the house (one with a finish of its own under that key does not); with\n' +
      '--in-scenario, in that scenario alone. A scenario that cannot be read may use it: the removal is refused and\n' +
      'names it; --force removes all the same.',
    args: [1, 1],
    options: { 'in-scenario': 'bool', force: 'bool' },
    run: ctx => {
      const key = ctx.args[0];
      const r = edit(ctx, (t, eff) => {
        if (!Object.hasOwn(eff.materials || {}, key)) throw fail(`no material ${key}`, 404);
        const users = [],
          blind = [];
        // the settings that name a finish: the defaults and the lists drawn around the house
        const inSettings = (h, at) => {
          const d = (h && h.defaults) || {};
          if (['wall', 'ceiling', 'beam'].some(k => d[k] === key) || Object.values(d.floors || {}).includes(key))
            users.push(at + 'defaults');
          for (const k of ['surroundings', 'fences', 'roofs'])
            if (Array.isArray(h && h[k]) && h[k].some(x => x && (x.material === key || x.lining === key)))
              users.push(at + k);
        };
        // taken out of one scenario (--in-scenario), the finish is looked for in that one alone
        const only = ctx.opts['in-scenario'] ? ctx.scenarioId() : null;
        for (const s of ctx.house().scenarios()) {
          if (only && s.id !== only) continue;
          let c;
          try {
            c = ctx.house().scenario(s.id);
          } catch {
            blind.push(s.id);
            continue;
          }
          // a scenario with a finish of its own under this key does not wear the one of the house
          if (!only && Object.hasOwn((c.house && c.house.materials) || {}, key)) continue;
          users.push(...c.items.filter(it => wears(it, key)).map(it => `${s.id}/${it.id}`));
          // a scenario's own settings use finishes too
          if (c.house) inSettings(c.house, `${s.id}/`);
        }
        inSettings(eff, '');
        if (users.length) {
          const u = [...new Set(users)];
          throw fail(`${key} is in use: ${u.slice(0, 12).join(', ')}${u.length > 12 ? '...' : ''}`, 409);
        }
        if (blind.length && !ctx.opts.force)
          throw fail(
            `cannot tell whether ${blind.join(', ')} uses ${key}: it cannot be read (see scenarios). --force removes the finish all the same`,
            409,
          );
        if (ctx.opts['in-scenario']) t.materials = { ...(t.materials || {}), [key]: null };
        else delete t.materials[key];
      });
      ctx.done(`material ${key} removed${where(ctx)}`, r);
    },
  },
  {
    name: 'fence-add',
    group: 'House',
    writes: true,
    usage:
      'fence-add <name> --from x,y --to x,y [--type wall|railing|gate|feature] [--height m] [--thickness m] [--curb m] [--material key] [--color #hex] [--in-scenario]',
    help: 'a wall, railing or gate on the lot (the house wall does the job where it touches)',
    more: 'A railing stands on a low base 0.25 m high: --curb sets it, and --curb 0 leaves it out (a gate of bars).',
    args: [1, 1],
    options: {
      from: 'text',
      to: 'text',
      type: 'text',
      height: 'number',
      thickness: 'number',
      curb: 'number',
      material: 'text',
      color: 'text',
      'in-scenario': 'bool',
    },
    run: ctx => {
      const o = ctx.opts,
        type = o.type || 'wall';
      if (o.curb != null && !(o.curb >= 0 && o.curb <= 1.5)) throw fail('--curb from 0 to 1.5 m');
      if (!FENCE_TYPES.includes(type)) throw fail(`--type: ${FENCE_TYPES.join(', ')}`);
      if (o.color != null && !COLOR.test(o.color)) throw fail('--color like #8d8e8a');
      for (const k of ['height', 'thickness']) if (o[k] != null && !(o[k] > 0)) throw fail(`--${k} above 0`);
      const fence = { name: ctx.args[0], from: point(o.from, 'from'), to: point(o.to, 'to'), type };
      for (const k of ['height', 'thickness', 'curb', 'material', 'color']) if (o[k] != null) fence[k] = o[k];
      let already = false;
      const r = edit(ctx, (t, eff) => {
        if (fence.material && !Object.hasOwn(eff.materials || {}, fence.material))
          throw fail(`no material ${fence.material}`, 404);
        // the same command run again (a retry) adds nothing; another fence on the same line is a mistake
        const all = t.fences ?? eff.fences ?? [],
          same = (a, b) => JSON.stringify(a) === JSON.stringify(b),
          there = all.find(
            f =>
              (same(f.from, fence.from) && same(f.to, fence.to)) || (same(f.from, fence.to) && same(f.to, fence.from)),
          );
        if (there && same({ ...there }, { ...there, ...fence })) return void (already = true);
        if (there)
          throw fail(
            `there is already a fence from ${there.from} to ${there.to} (${there.name || there.type}): fence-remove it first, or house-set its fields`,
            409,
          );
        t.fences = [...all, fence];
      });
      ctx.done(`fence ${fence.name} ${already ? 'is already there' : 'added'}${where(ctx)}`, r);
    },
  },
  {
    name: 'fence-remove',
    group: 'House',
    writes: true,
    usage: 'fence-remove <name|index> [--in-scenario]',
    help: 'removes a fence (see house for names and indexes)',
    args: [1, 1],
    options: { 'in-scenario': 'bool' },
    run: ctx => {
      const which = ctx.args[0];
      const r = edit(ctx, (t, eff) => {
        const list = [...(t.fences ?? eff.fences ?? [])];
        let i = list.findIndex(f => f.name === which);
        if (i < 0 && /^\d+$/.test(which)) i = Number(which);
        if (!(i >= 0 && i < list.length)) throw fail(`no fence ${which} (see house)`, 404);
        list.splice(i, 1);
        t.fences = list;
      });
      ctx.done(`fence ${which} removed${where(ctx)}`, r);
    },
  },
  {
    name: 'base',
    group: 'House',
    writes: true,
    usage:
      'base [image] [--points "px,py=x,y;px,py=x,y"] [--x -4] [--y -4] [--width m] [--height m] [--opacity 0.85] [--angle deg] | base --remove',
    help: 'puts an aerial photo or a scanned plan under the editor, in metres',
    more:
      'The image (JPEG, PNG or WebP) is copied into base/ under a plain name and a short hash of its content,\n' +
      'without its metadata (EXIF: where and when it was taken, the camera).\n' +
      '--points places it from two pixels whose spot on the lot you know (two corners of the lot, say:\n' +
      '"120,340=0,0;980,350=12,0"): scale, turn and position come out of them. Without --points and --width, its\n' +
      "corner is 4 m left of and 4 m above the lot's corner, it is the lot's width plus 8 m wide, and its height\n" +
      'follows the image. Change the numbers until the walls sit on the photo; --width or --height alone keeps\n' +
      'the proportions the photo is drawn with (give both to stretch it). base --remove takes it away\n' +
      '(the file stays in base/).',
    args: [0, 1],
    options: {
      x: 'number',
      y: 'number',
      width: 'number',
      height: 'number',
      opacity: 'number',
      angle: 'number',
      remove: 'bool',
      points: 'text',
    },
    run: ctx => {
      const o = ctx.opts,
        H = ctx.house(),
        lot = H.house.lot || { width: 10, depth: 20 };
      if (o.remove) {
        if (ctx.args.length) throw fail('base --remove takes no image');
        return ctx.done(
          'aerial photo removed',
          H.changeHouse(h => void delete h.baseImage, ctx.guard()),
        );
      }
      if (o.points != null && ['x', 'y', 'width', 'height', 'angle'].some(k => o[k] != null))
        throw fail('--points works out x, y, width, height and angle: give one or the other');
      const cur = H.house.baseImage || null;
      if (!ctx.args.length && !cur) throw fail('base <image>: no aerial photo yet');
      if (o.opacity != null && !(o.opacity >= 0 && o.opacity <= 1)) throw fail('--opacity goes from 0 to 1');
      for (const k of ['width', 'height']) if (o[k] != null && !(o[k] > 0)) throw fail(`--${k} in metres, above 0`);
      let file = cur && cur.file,
        size = null,
        src = null,
        bytes = null;
      if (ctx.args.length) {
        src = path.resolve(ctx.args[0]);
        if (!fs.existsSync(src)) throw fail(`${src} does not exist`, 404);
        if (!/\.(jpe?g|png|webp)$/i.test(src)) throw fail('the image is a JPEG, PNG or WebP');
        // an aerial photo says where it was taken (EXIF GPS) and with what: only the picture is kept
        bytes = withoutMetadata(fs.readFileSync(src));
        if (!bytes) throw fail(`${src} could not be read as a JPEG, PNG or WebP`);
        // named by its content: a new image never overwrites the one an earlier version of house.json points to,
        // so restore house brings the old photo back with its placement
        const ext = path.extname(src).toLowerCase(),
          sum = crypto.createHash('sha1').update(fs.readFileSync(src)).digest('hex').slice(0, 8);
        file = `base/${asciiName(path.basename(src, path.extname(src)))}-${sum}${ext}`;
        size = imageSize(src);
      } else if (o.points != null) size = imageSize(path.join(H.folder, file));
      if (o.points != null && !size)
        throw fail('--points: the size of the image could not be read (a JPEG, PNG or WebP)');
      const fresh = !!src,
        pts = o.points != null ? fromPoints(o.points, size) : null,
        // another image starts over: where the old one was put, its turn and its size were measured on the old one
        next = { ...(fresh ? {} : cur || {}), file, ...(pts || {}) };
      if (fresh && cur && cur.opacity != null) next.opacity = cur.opacity;
      next.x = o.x ?? next.x ?? -4;
      next.y = o.y ?? next.y ?? -4;
      // one side given alone for the photo already there keeps the proportions it is drawn with: the other side
      // follows, instead of staying as it was and stretching the photo
      const drawn = !fresh && !pts && cur && cur.width > 0 && cur.height > 0 ? cur : null,
        r3 = v => Math.round(v * 1000) / 1000,
        follow = (given, other, mine) =>
          drawn && given != null && other == null
            ? r3((given * drawn[mine]) / (mine === 'width' ? drawn.height : drawn.width))
            : null;
      // a new image starts over (lot + 8 m wide, its own proportions) unless --points placed it
      next.width =
        o.width ?? follow(o.height, o.width, 'width') ?? (fresh && !pts ? null : next.width) ?? lot.width + 8;
      next.height =
        o.height ??
        follow(o.width, o.height, 'height') ??
        (fresh && !pts ? null : next.height) ??
        (size ? Math.round((next.width * size.height * 1000) / size.width) / 1000 : null);
      if (next.height == null) throw fail('--height: the image size could not be read (a JPEG, PNG or WebP)');
      if (o.opacity != null) next.opacity = o.opacity;
      if (o.angle != null) next.angle = o.angle;
      if (next.angle === 0) delete next.angle;
      const r = H.changeHouse(h => {
        // copied only once the version check passed
        if (src) {
          fs.mkdirSync(path.join(H.folder, 'base'), { recursive: true });
          fs.writeFileSync(path.join(H.folder, file), bytes);
        }
        h.baseImage = next;
      }, ctx.guard());
      ctx.done(
        `aerial photo ${file} at ${next.x},${next.y}, ${fmt(next.width)} × ${fmt(next.height)} m${next.angle ? `, turned ${next.angle}°` : ''}`,
        r,
        { baseImage: next },
      );
    },
  },
];
