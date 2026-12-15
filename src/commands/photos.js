// Photos: catalog, linking to rooms, descriptions, importing images and pulling frames from video.
import path from 'node:path';
import { byId, fail } from '../house.js';
import { readCatalog, writeCatalog, importPhotos, frames, whereShown } from '../photos.js';

const ordered = (cat, l) => {
  const ks = Object.keys(cat.photos);
  return [...new Set(l)].sort((p, q) => ks.indexOf(p) - ks.indexOf(q));
};
const need = (c, id) => {
  const r = byId(c, id);
  if (!r) throw fail(`${id} does not exist`, 404);
  return r;
};

export default [
  {
    name: 'photos',
    group: 'Photos',
    usage: 'photos [--unassigned] [--room ID] [--undescribed]',
    help: 'lists the photos with where they appear and their description',
    run: ({ H, sid, o, out }) => {
      const cat = readCatalog(H().folder),
        where = whereShown(H().scenario(sid()).items);
      const l = Object.entries(cat.photos)
        .map(([id, f]) => ({ id, ...f, items: where[id] || [] }))
        .filter(
          f =>
            (!o.unassigned || !f.items.length) &&
            (!o.room || f.items.includes(o.room)) &&
            (!o.undescribed || !f.description),
        );
      out(
        l
          .map(
            f =>
              `${f.id.padEnd(8)} ${(f.items.join(',') || '—').padEnd(28)} ${f.description || ''}${f.source ? `  [${f.source}]` : ''}`,
          )
          .join('\n') || 'none',
        l,
      );
    },
  },
  {
    name: 'link',
    group: 'Photos',
    usage: 'link <item> <photo> [photo...]',
    help: 'says the photos show the item (room, door, window...)',
    run: ({ H, a, change, done }) => {
      const cat = readCatalog(H().folder);
      for (const f of a.slice(1)) if (!cat.photos[f]) throw fail(`no photo ${f}`, 404);
      done(
        `${a.slice(1).join(', ')} on ${a[0]}`,
        change(c => {
          const r = need(c, a[0]);
          r.photos = ordered(cat, [...(r.photos || []), ...a.slice(1)]);
        }),
      );
    },
  },
  {
    name: 'unlink',
    group: 'Photos',
    usage: 'unlink <item> <photo> [photo...]',
    help: 'removes the photos from the item',
    run: ({ a, change, done }) =>
      done(
        `${a.slice(1).join(', ')} off ${a[0]}`,
        change(c => {
          const r = need(c, a[0]);
          r.photos = (r.photos || []).filter(f => !a.slice(1).includes(f));
        }),
      ),
  },
  {
    name: 'move-photo',
    group: 'Photos',
    usage: 'move-photo <photo> <from> <to>',
    help: 'the photo was on one item and belongs to another',
    run: ({ a, change, done, H }) => {
      const cat = readCatalog(H().folder);
      done(
        `${a[0]}: ${a[1]} → ${a[2]}`,
        change(c => {
          const from = need(c, a[1]),
            to = need(c, a[2]);
          from.photos = (from.photos || []).filter(f => f !== a[0]);
          to.photos = ordered(cat, [...(to.photos || []), a[0]]);
        }),
      );
    },
  },
  {
    name: 'describe',
    group: 'Photos',
    usage: 'describe <photo> "text" [--tags a,b]',
    help: 'stores what the photo shows (the next AI reads the text instead of opening the image)',
    run: ({ H, a, o, out }) => {
      const cat = readCatalog(H().folder),
        f = cat.photos[a[0]];
      if (!f) throw fail(`no photo ${a[0]}`, 404);
      f.description = a.slice(1).join(' ');
      if (o.tags)
        f.tags = String(o.tags)
          .split(',')
          .map(s => s.trim())
          .filter(Boolean);
      writeCatalog(H().folder, cat);
      out(`${a[0]} described`, { ok: true });
    },
  },
  {
    name: 'import',
    group: 'Photos',
    usage: 'import <file|folder>... [--prefix f] [--source "..."]',
    help: 'brings images into the house (JPEG, thumbnail, catalog)',
    run: async ({ H, a, o, out }) => {
      const ids = await importPhotos(
        H().folder,
        a.map(x => path.resolve(x)),
        { prefix: o.prefix || 'f', source: o.source || '' },
      );
      out(`${ids.length} photo(s): ${ids.join(', ')}`, ids);
    },
  },
  {
    name: 'frames',
    group: 'Photos',
    usage: 'frames <video> [--scenes 0.3 | --every 2] [--prefix v] [--max 80]',
    help: 'pulls photos from a video (on scene changes or every N seconds)',
    run: async ({ H, a, o, out }) => {
      const ids = await frames(H().folder, path.resolve(a[0]), {
        scenes: o.scenes != null ? Number(o.scenes) : null,
        every: o.every ? Number(o.every) : 2,
        prefix: o.prefix || 'v',
        max: o.max ? Number(o.max) : 80,
      });
      out(`${ids.length} frame(s): ${ids.join(', ')}`, ids);
    },
  },
];
