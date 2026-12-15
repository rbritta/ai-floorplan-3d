// See: images to check the model (3D render, photo sheet, a room next to its photos).
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { byId, fail } from '../house.js';
import { readCatalog, photoFile, thumbnail, whereShown } from '../photos.js';
import { render as renderPage, sheet, defaultOut } from '../render.js';

// with --folder, the house is rendered without being in the config
const render = (o, H, opts) =>
  renderPage({
    house: o.folder ? H().house.id : o.house,
    scenario: o.scenario,
    ...(o.folder ? { config: { houses: [{ id: H().house.id, folder: H().folder }] } } : {}),
    ...opts,
  });

export default [
  {
    name: 'render',
    group: 'See (JPEG image)',
    usage:
      'render [--view open|top|front|low] [--inside ID] [--highlight ID] [--scene-only] [--page plan] [--phone] [--out file.jpg]',
    help: 'picture of the 3D view or of the plan',
    run: async ({ o, H, out }) => {
      const f = await render(o, H, {
        view: o.view,
        inside: o.inside,
        highlight: o.highlight,
        sceneOnly: !!o['scene-only'],
        out: o.out,
        phone: !!o.phone,
        page: o.page,
      });
      out(f, { file: f });
    },
  },
  {
    name: 'sheet',
    group: 'See (JPEG image)',
    usage: 'sheet [photo...] [--room ID] [--unassigned] [--all] [--columns 4] [--large] [--out file.jpg]',
    help: 'many photos in one image, with id and room',
    run: async ({ H, sid, a, o, out }) => {
      const cat = readCatalog(H().folder),
        items = H().scenario(sid()).items,
        where = whereShown(items),
        name = id => (byId({ items }, id) || {}).name || id;
      let ids = a.length ? a : Object.keys(cat.photos);
      if (o.room) ids = ids.filter(f => (where[f] || []).includes(o.room));
      if (o.unassigned) ids = ids.filter(f => !(where[f] || []).length);
      if (!a.length && !o.room && !o.unassigned && !o.all) throw fail('say which: ids, --room, --unassigned or --all');
      const large = !!o.large,
        small = f =>
          fs.existsSync(thumbnail(H().folder, f)) ? thumbnail(H().folder, f) : photoFile(H().folder, cat, f);
      const f = await sheet({
        items: ids.map(p => ({
          file: large ? photoFile(H().folder, cat, p) : small(p),
          label: p,
          note: (where[p] || []).map(name).join(', '),
        })),
        columns: Number(o.columns || (large ? 3 : 5)),
        width: large ? 480 : 240,
        out: o.out || defaultOut(`sheet-${o.room || (o.unassigned ? 'unassigned' : 'photos')}.jpg`),
      });
      out(`${ids.length} photo(s) in ${f}`, { file: f, photos: ids });
    },
  },
  {
    name: 'compare',
    group: 'See (JPEG image)',
    usage: 'compare <room> [--out file.jpg]',
    help: 'the 3D view from inside the room next to its photos, in one image',
    run: async ({ H, sid, a, o, out }) => {
      const c = H().scenario(sid()),
        r = byId(c, a[0]);
      if (!r) throw fail(`${a[0]} does not exist`, 404);
      const tmp = path.join(os.tmpdir(), `floorplan3d-inside-${process.pid}.jpg`),
        top = tmp.replace('.jpg', '-top.jpg'),
        cat = readCatalog(H().folder);
      try {
        await render(o, H, { inside: r.id, sceneOnly: true, out: tmp, size: { width: 1300, height: 750 } });
        await render(o, H, {
          view: 'top',
          highlight: r.id,
          sceneOnly: true,
          out: top,
          size: { width: 1300, height: 750 },
        });
        const f = await sheet({
          title: `${r.name}: 3D vs photos`,
          items: [
            { file: tmp, label: '3D, inside' },
            { file: top, label: '3D, from above' },
            ...(r.photos || []).map(p => ({
              file: photoFile(H().folder, cat, p),
              label: p,
              note: cat.photos[p].description || '',
            })),
          ],
          columns: 3,
          width: 480,
          out: o.out || defaultOut(`compare-${r.id}.jpg`),
        });
        out(f, { file: f });
      } finally {
        fs.rmSync(tmp, { force: true });
        fs.rmSync(top, { force: true });
      }
    },
  },
];
