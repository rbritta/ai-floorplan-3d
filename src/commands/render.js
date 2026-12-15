// See: images to check the model (3D render, photo sheet, a room next to its photos).
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { byId, need, fail } from '../house.js';
import { readCatalog, photoFile, thumbnail, whereShown } from '../photos.js';
import { render as renderPage, sheet, defaultOut, CORNERS } from '../render.js';
import { discarded } from './photos.js';

/**
 * The house to render, as the temporary server knows it: the id it has in the config (which may differ from the id
 * inside house.json), or, with --folder, a config of that folder alone.
 */
export const configFor = (opts, house) => {
  const H = house();
  if (H.configId) return { house: H.configId };
  const id = /^[a-z0-9][a-z0-9-]{0,63}$/.test(String(H.house.id)) ? H.house.id : 'house';
  return { house: id, config: { houses: [{ id, folder: H.folder }] } };
};
const render = (ctx, more) => renderPage({ ...configFor(ctx.opts, ctx.house), scenario: ctx.scenarioId(), ...more });

export default [
  {
    name: 'render',
    group: 'See (JPEG image)',
    usage:
      'render [--view open|top|front|low] [--inside ID [--from x-y-]] [--highlight ID] [--level M] [--scene-only] [--page plan] [--phone] [--out file.jpg]',
    help: 'picture of the 3D view or of the plan (renders/ in the house folder unless --out)',
    more: `--inside walks into a room and looks across it from a corner: --from ${CORNERS.join(', ')} (x-y- by default sees the x+ and y+ walls).`,
    options: {
      view: 'text',
      inside: 'text',
      from: 'text',
      highlight: 'text',
      level: 'number',
      'scene-only': 'bool',
      page: 'text',
      phone: 'bool',
      out: 'text',
    },
    run: async ctx => {
      const o = ctx.opts;
      const f = await render(ctx, {
        view: o.view || 'open',
        inside: o.inside,
        from: o.from,
        highlight: o.highlight,
        level: o.level ?? null,
        sceneOnly: !!o['scene-only'],
        out: o.out,
        phone: !!o.phone,
        page: o.page || '3d',
      });
      ctx.out(f, { file: f });
    },
  },
  {
    name: 'sheet',
    group: 'See (JPEG image)',
    usage: 'sheet [photo...] [--room ID] [--unassigned] [--all] [--columns 5] [--large] [--out file.jpg]',
    help: 'many photos in one image, with id and room',
    more: '5 columns, or 3 with --large. --unassigned leaves out the photos tagged "discard".',
    args: [0, Infinity],
    options: { room: 'text', unassigned: 'bool', all: 'bool', columns: 'number', large: 'bool', out: 'text' },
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
        out: opts.out || defaultOut(H.folder, `sheet-${opts.room || (opts.unassigned ? 'unassigned' : 'photos')}.jpg`),
      });
      out(`${ids.length} photo(s) in ${f}`, { file: f, photos: ids });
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
      const tmp = path.join(os.tmpdir(), `floorplan3d-inside-${process.pid}-${Date.now()}.jpg`),
        back = tmp.replace('.jpg', '-back.jpg'),
        top = tmp.replace('.jpg', '-top.jpg'),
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
        for (const f of [tmp, back, top]) fs.rmSync(f, { force: true });
      }
    },
  },
];
