// See: images to check the model (3D render, photo sheet, a room next to its photos).
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { byId, need, fail } from '../house.js';
import { isRoom, levels, HOUSE_ID } from '../core.js';
import { readCatalog, photoFile, thumbnail, whereShown } from '../photos.js';
import { render as renderPage, sheet, defaultOut, CORNERS } from '../render.js';
import { discarded } from './photos.js';

/**
 * The house to render, as the temporary server knows it: the id it has in the config (which may differ from the id
 * inside house.json), or, with --folder, a config of that folder alone.
 */
export const configFor = house => {
  const H = house();
  if (H.configId) return { house: H.configId };
  const id = HOUSE_ID.test(String(H.house.id)) ? H.house.id : 'house';
  return { house: id, config: { houses: [{ id, folder: H.folder }] } };
};
const render = (ctx, more) => renderPage({ ...configFor(ctx.house), scenario: ctx.scenarioId(), ...more });

export default [
  {
    name: 'render',
    group: 'See (JPEG image)',
    usage:
      'render [--view open|top|front|low] [--camera "x,y,h x,y,h"] [--inside ID [--from x-y-]] [--highlight ID] [--level M] [--hide L,L | --only L,L] [--no-mezzanine] [--no-fences] [--guides depth,lines] [--night] [--scene-only] [--page plan] [--phone] [--out file.jpg]',
    help: 'picture of the 3D view or of the plan (renders/ in the house folder unless --out)',
    more:
      `--inside walks into a room and looks across it from a corner: --from ${CORNERS.join(', ')} (x-y- by default sees the x+ and y+ walls).\n` +
      '--camera looks from one point at another, each x,y,height in metres: where a photo of the house was taken from\n' +
      'and what it shows (--camera "19,-5,1.6 9,4,2.5" is someone on the far sidewalk looking at the front).\n' +
      '--hide and --only take layers (furniture, garden, cameras, lights...: furniture lists them); --night turns the lights on (3D).\n' +
      '--no-mezzanine leaves out the mezzanine (an object of that kind) and what stands on it, to show what is under it.\n' +
      '--no-fences leaves out the fences of the lot (walls, railings, gates), to see the house from the street (3D).\n' +
      '--guides depth,lines also writes what an image model takes as a guide (a ControlNet and the like), from the same\n' +
      'camera, as PNG beside the picture (-depth.png, -lines.png): depth with near in white and far in black, lines with\n' +
      'the edges of what is seen in white on black. The picture is then of the scene alone, with no names on it, so the\n' +
      'three have one size and show the same.',
    options: {
      view: 'text',
      inside: 'text',
      from: 'text',
      camera: 'text',
      highlight: 'text',
      level: 'number',
      'scene-only': 'bool',
      hide: 'text',
      only: 'text',
      'no-mezzanine': 'bool',
      'no-fences': 'bool',
      guides: 'text',
      night: 'bool',
      page: 'text',
      phone: 'bool',
      out: 'text',
    },
    run: async ctx => {
      const o = ctx.opts,
        c = ctx.house().scenario(ctx.scenarioId());
      // before the browser starts: a wrong id or level is a quick error
      for (const k of ['inside', 'highlight']) if (o[k]) need(c, o[k]);
      if (o.level != null && !levels(c.items).includes(o.level))
        throw fail(`no level ${o.level}; levels: ${levels(c.items).join(', ')}`, 404);
      let camera = null;
      if (o.camera != null) {
        const n = String(o.camera)
          .split(/[\s,;>]+/)
          .filter(Boolean)
          .map(Number);
        if (n.length !== 6 || !n.every(Number.isFinite))
          throw fail('--camera is "x,y,height x,y,height": the point it looks from and the point it looks at');
        camera = { from: n.slice(0, 3), to: n.slice(3) };
      }
      const f = await render(ctx, {
        view: o.view || 'open',
        inside: o.inside,
        from: o.from,
        camera,
        highlight: o.highlight,
        level: o.level ?? null,
        sceneOnly: !!o['scene-only'],
        hide: o.hide,
        only: o.only,
        mezzanine: !o['no-mezzanine'],
        fences: !o['no-fences'],
        night: !!o.night,
        out: o.out,
        phone: !!o.phone,
        page: o.page || '3d',
        guides:
          o.guides == null
            ? null
            : String(o.guides)
                .split(/[\s,]+/)
                .filter(Boolean),
      });
      if (typeof f === 'string') ctx.out(f, { file: f });
      else ctx.out([f.file, ...Object.entries(f.guides).map(([k, g]) => `${k}: ${g}`)].join('\n'), f);
    },
  },
  {
    name: 'sheet',
    group: 'See (JPEG image)',
    usage:
      'sheet [photo...] [--room ID] [--unassigned] [--all] [--columns 5] [--large] [--page 1] [--per-page 20] [--out file.jpg]',
    help: 'many photos in one image, with id and room (20 to an image: --page for the next ones)',
    more:
      '5 columns, or 3 with --large. --unassigned leaves out the photos tagged "discard". More than --per-page photos\n' +
      '(20; 12 with --large) go on several images: --page 2 makes the second, and the answer says how many there are.\n' +
      'Bigger sheets come out too small for a model to tell rooms apart.',
    args: [0, Infinity],
    options: {
      room: 'text',
      unassigned: 'bool',
      all: 'bool',
      columns: 'number',
      large: 'bool',
      page: 'number',
      'per-page': 'number',
      out: 'text',
    },
    run: async ({ house, scenarioId, args, opts, out }) => {
      const H = house(),
        cat = readCatalog(H.folder),
        items = H.scenario(scenarioId()).items,
        where = whereShown(items),
        name = id => (byId({ items }, id) || {}).name || id;
      if (!args.length && !opts.room && !opts.unassigned && !opts.all)
        throw fail('say which: photo ids, --room, --unassigned or --all');
      const missing = args.filter(f => !cat.photos[f]);
      if (missing.length) throw fail(`no photo ${missing.join(', ')}`, 404);
      let ids = args.length ? args : Object.keys(cat.photos);
      if (opts.room) ids = ids.filter(f => (where[f] || []).includes(opts.room));
      if (opts.unassigned) ids = ids.filter(f => !(where[f] || []).length && !discarded(cat.photos[f]));
      if (!ids.length) throw fail('no photo matches', 404);
      const per = opts['per-page'] ?? (opts.large ? 12 : 20),
        pages = Math.ceil(ids.length / per),
        page = opts.page ?? 1;
      if (!(Number.isInteger(per) && per > 0 && per <= 200)) throw fail('--per-page goes from 1 to 200');
      if (opts.columns != null && !(Number.isInteger(opts.columns) && opts.columns >= 1 && opts.columns <= 12))
        throw fail('--columns is a whole number from 1 to 12');
      if (!(Number.isInteger(page) && page >= 1 && page <= pages)) throw fail(`--page goes from 1 to ${pages}`);
      const all = ids.length;
      ids = ids.slice((page - 1) * per, page * per);
      const large = !!opts.large,
        small = f => (fs.existsSync(thumbnail(H.folder, f)) ? thumbnail(H.folder, f) : photoFile(H.folder, cat, f));
      const f = await sheet({
        items: ids.map(p => ({
          file: large ? photoFile(H.folder, cat, p) : small(p),
          label: p,
          note: (where[p] || []).map(name).join(', '),
        })),
        columns: opts.columns || (large ? 3 : 5),
        width: large ? 480 : 240,
        out:
          opts.out ||
          defaultOut(
            H.folder,
            `sheet-${opts.room || (opts.unassigned ? 'unassigned' : 'photos')}${pages > 1 ? `-${page}` : ''}.jpg`,
          ),
      });
      out(
        `${ids.length} photo(s) in ${f}` +
          (pages > 1
            ? ` (page ${page} of ${pages}, ${all} in all: --page ${page < pages ? page + 1 : 1} for the next)`
            : ''),
        { file: f, photos: ids, page, pages, total: all },
      );
    },
  },
  {
    name: 'compare',
    group: 'See (JPEG image)',
    usage: 'compare <room> [--out file.jpg]',
    help: 'the 3D view from inside the room, from two opposite corners, next to its photos, in one image',
    args: [1, 1],
    options: { out: 'text' },
    run: async ctx => {
      const H = ctx.house(),
        r = need(H.scenario(ctx.scenarioId()), ctx.args[0]);
      if (!isRoom(r))
        throw fail(
          `${r.id} is ${r.type === 'object' ? 'an object' : `a ${r.type}`}: compare looks at a room from inside`,
        );
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-compare-')),
        tmp = path.join(dir, 'inside.jpg'),
        back = path.join(dir, 'back.jpg'),
        top = path.join(dir, 'top.jpg'),
        cat = readCatalog(H.folder);
      try {
        await render(ctx, { inside: r.id, sceneOnly: true, out: tmp, size: { width: 1300, height: 750 } });
        await render(ctx, {
          inside: r.id,
          from: 'x+y+',
          sceneOnly: true,
          out: back,
          size: { width: 1300, height: 750 },
        });
        await render(ctx, {
          view: 'top',
          highlight: r.id,
          sceneOnly: true,
          out: top,
          size: { width: 1300, height: 750 },
        });
        const f = await sheet({
          title: `${r.name}: 3D vs photos`,
          items: [
            { file: tmp, label: '3D inside, from x-y-', note: 'sees the x+ and y+ walls' },
            { file: back, label: '3D inside, from x+y+', note: 'sees the x- and y- walls' },
            { file: top, label: '3D, from above' },
            ...(r.photos || [])
              .filter(p => cat.photos[p])
              .map(p => ({ file: photoFile(H.folder, cat, p), label: p, note: cat.photos[p].description || '' })),
          ],
          columns: 3,
          width: 480,
          out: ctx.opts.out || defaultOut(H.folder, `compare-${r.id}.jpg`),
        });
        ctx.out(f, { file: f });
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  },
];
