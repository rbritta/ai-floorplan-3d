// Photos: catalog, linking to rooms, descriptions, importing images and pulling frames from video.
import path from 'node:path';
import { need, fail } from '../house.js';
import { suggest } from '../core.js';
import { readCatalog, changeCatalog, importPhotos, frames, whereShown } from '../photos.js';

const ordered = (cat, list) => {
  const ks = Object.keys(cat.photos);
  return [...new Set(list)].sort((p, q) => ks.indexOf(p) - ks.indexOf(q));
};
/** A surrounding of house.json (a street, a sidewalk) with that id: photos of what is outside the lot go on it. */
const outside = (h, id) => (h.surroundings || []).find(s => s.id === id);
/** Changes the photos of a surrounding with that id, if the scenario has no item with it; null when there is none. */
function onOutside(ctx, id, fn) {
  const { house, scenarioId } = ctx;
  if (
    house()
      .scenario(scenarioId())
      .items.some(r => r.id === id) ||
    !outside(house().house, id)
  )
    return null;
  return house().changeHouse(h => void fn(outside(h, id)), ctx.guard());
}
const known = (cat, ids) => {
  // own names only: "constructor" is no photo
  const missing = ids.filter(f => !Object.hasOwn(cat.photos, f));
  if (missing.length) throw fail(`no photo ${missing.join(', ')} in the catalog (see photos)`, 404);
};
/** "a.jpg → f-01" lines, then the files left out and why. */
const report = ({ imported, skipped }) =>
  [
    `${imported.length} photo(s)${imported.length ? ':' : ''}`,
    ...imported.map(x => `${path.basename(x.from)} → ${x.id}`),
    ...(skipped.length
      ? [`${skipped.length} left out:`, ...skipped.map(x => `${path.basename(x.from)}: ${x.why}`)]
      : []),
  ].join('\n');
/** Photos tagged "discard" (blurred, repeated, not of the house) stay in the catalog but out of the to-do lists. */
export const discarded = photo => (photo.tags || []).includes('discard');

export default [
  {
    name: 'photos',
    group: 'Photos',
    usage: 'photos [--unassigned] [--room ID] [--undescribed]',
    help: 'lists the photos with where they appear and their description',
    more: '--unassigned and --undescribed leave out photos tagged "discard" (describe <photo> --tags discard).',
    options: { unassigned: 'bool', room: 'text', undescribed: 'bool' },
    run: ({ house, scenarioId, opts, out }) => {
      const cat = readCatalog(house().folder),
        shown = [...house().scenario(scenarioId()).items, ...(house().house.surroundings || []).filter(s => s.id)],
        where = whereShown(shown);
      // a room that is not there is a typo, not a room without photos
      if (opts.room && !shown.some(r => r.id === opts.room)) {
        const near = suggest(
          String(opts.room),
          shown.map(r => r.id),
        );
        throw fail(`--room ${opts.room}: no such item${near ? ` (did you mean ${near}?)` : ''}; items lists them`, 404);
      }
      const l = Object.entries(cat.photos)
        .map(([id, f]) => ({ id, ...f, items: where[id] || [] }))
        .filter(
          f =>
            (!opts.unassigned || !f.items.length) &&
            (!opts.room || f.items.includes(opts.room)) &&
            (!opts.undescribed || !f.description) &&
            !((opts.unassigned || opts.undescribed) && discarded(f)),
        );
      out(
        l
          .map(
            f =>
              `${f.id.padEnd(8)} ${(f.items.join(',') || '—').padEnd(28)} ${f.description || ''}` +
              (f.tags && f.tags.length ? `  #${f.tags.join(' #')}` : '') +
              (f.source ? `  [${f.source}]` : ''),
          )
          .join('\n') || 'none',
        l,
      );
    },
  },
  {
    name: 'link',
    group: 'Photos',
    writes: true,
    usage: 'link <item> <photo> [photo...]',
    help: 'says the photos show the item (room, door, window..., or a street or sidewalk of house.json by its id)',
    args: [2, Infinity],
    run: ctx => {
      const { house, args, change, done } = ctx,
        cat = readCatalog(house().folder),
        ids = args.slice(1);
      known(cat, ids);
      done(
        `${ids.join(', ')} on ${args[0]}`,
        onOutside(ctx, args[0], s => {
          s.photos = ordered(cat, [...(s.photos || []), ...ids]);
        }) ||
          change(c => {
            const r = need(c, args[0]);
            r.photos = ordered(cat, [...(r.photos || []), ...ids]);
          }),
      );
    },
  },
  {
    name: 'unlink',
    group: 'Photos',
    writes: true,
    usage: 'unlink <item> <photo> [photo...]',
    help: 'removes the photos from the item (or from a street or sidewalk of house.json)',
    args: [2, Infinity],
    run: ctx => {
      const { args, change, done } = ctx,
        ids = args.slice(1);
      done(
        `${ids.join(', ')} off ${args[0]}`,
        onOutside(ctx, args[0], s => {
          const missing = ids.filter(f => !(s.photos || []).includes(f));
          if (missing.length) throw fail(`${args[0]} does not have ${missing.join(', ')}`, 404);
          s.photos = (s.photos || []).filter(f => !ids.includes(f));
          if (!s.photos.length) delete s.photos;
        }) ||
          change(c => {
            const r = need(c, args[0]),
              missing = ids.filter(f => !(r.photos || []).includes(f));
            if (missing.length) throw fail(`${args[0]} does not have ${missing.join(', ')}`, 404);
            r.photos = (r.photos || []).filter(f => !ids.includes(f));
          }),
      );
    },
  },
  {
    name: 'move-photo',
    group: 'Photos',
    writes: true,
    usage: 'move-photo <photo> <from> <to>',
    help: 'the photo was on one item and belongs to another (an item, or a street or sidewalk of house.json by its id)',
    args: [3, 3],
    run: ctx => {
      const { args, change, done, house, scenarioId } = ctx,
        [photo, fromId, toId] = args,
        cat = readCatalog(house().folder);
      known(cat, [photo]);
      const items = house().scenario(scenarioId()).items,
        // a street or a sidewalk keeps its photos in house.json, an item in the scenario
        out = id => !items.some(r => r.id === id) && !!outside(house().house, id),
        take = (o, id) => {
          if (!(o.photos || []).includes(photo)) throw fail(`${id} does not have ${photo}`, 404);
          o.photos = o.photos.filter(f => f !== photo);
          if (!o.photos.length && out(id)) delete o.photos;
        },
        put = o => void (o.photos = ordered(cat, [...(o.photos || []), photo])),
        say = `${photo}: ${fromId} → ${toId}`;
      if (!out(fromId) && !out(toId))
        return done(
          say,
          change(c => {
            const from = need(c, fromId),
              to = need(c, toId);
            take(from, fromId);
            put(to);
          }),
        );
      if (out(fromId) && out(toId))
        return done(
          say,
          house().changeHouse(h => {
            take(outside(h, fromId), fromId);
            put(outside(h, toId));
          }, ctx.guard()),
        );
      // one in the scenario, the other in house.json: two files. It goes onto the new one first, so a failure in
      // between leaves the photo on both, never on neither.
      const from = out(fromId) ? outside(house().house, fromId) : need({ items }, fromId);
      if (!(from.photos || []).includes(photo)) throw fail(`${fromId} does not have ${photo}`, 404);
      // --if-version is about the scenario, which is written second: a stale one is refused before the first write,
      // so "the scenario changed" means nothing was written
      const had = ctx.guard().ifVersion,
        now = house().scenario(scenarioId()).version;
      if (had != null && had !== now) throw fail(`the scenario changed (version ${now}, you had ${had})`, 409);
      if (out(toId)) {
        house().changeHouse(h => put(outside(h, toId)), { ...ctx.guard(), ifVersion: null });
        return done(
          say,
          change(c => take(need(c, fromId), fromId)),
        );
      }
      const r = change(c => put(need(c, toId)));
      house().changeHouse(h => take(outside(h, fromId), fromId), { ...ctx.guard(), ifVersion: null });
      done(say, r);
    },
  },
  {
    name: 'describe',
    group: 'Photos',
    writes: true,
    usage: 'describe <photo> "text" [--tags a,b] [--clear]',
    help: 'stores what the photo shows (the next AI reads the text instead of opening the image)',
    args: [1, Infinity],
    options: { tags: 'text', clear: 'bool' },
    run: ({ house, args, opts, done, guard }) => {
      const text = args.slice(1).join(' ').trim();
      if (!text && !opts.clear && opts.tags == null)
        throw fail('describe <photo> "text": the text is missing (--clear empties the description)');
      if (text && opts.clear) throw fail('a text or --clear, not both');
      const r = changeCatalog(
        house().folder,
        cat => {
          const f = Object.hasOwn(cat.photos, args[0]) ? cat.photos[args[0]] : null;
          if (!f) throw fail(`no photo ${args[0]} in the catalog (see photos)`, 404);
          if (text || opts.clear) f.description = text;
          if (opts.tags != null)
            f.tags = String(opts.tags)
              .split(',')
              .map(s => s.trim())
              .filter(Boolean);
        },
        guard(),
      );
      done(`${args[0]} ${opts.clear ? 'cleared' : 'described'}`, r);
    },
  },
  {
    name: 'import',
    group: 'Photos',
    writes: true,
    usage: 'import <file|folder>... [--prefix f] [--source "..."]',
    help: 'brings images into the house (JPEG, thumbnail, catalog); prints file → id',
    more: 'An image already in the catalog (same bytes) is left out, and so is one ffmpeg cannot read; the rest go in.',
    args: [1, Infinity],
    options: { prefix: 'text', source: 'text' },
    run: async ({ house, args, opts, out, guard }) => {
      const r = await importPhotos(
        house().folder,
        args.map(x => path.resolve(x)),
        { prefix: opts.prefix || 'f', source: opts.source || '', guard: guard() },
      );
      // every command that writes answers { ok, changed, version, ... } with --json
      out(report(r) + (r.version ? `\ncatalog version ${r.version}` : ''), {
        ok: true,
        changed: r.imported.length > 0,
        ...r,
      });
    },
  },
  {
    name: 'frames',
    group: 'Photos',
    writes: true,
    usage: 'frames <video> [--scenes 0.3 | --every 2] [--prefix v] [--max 80]',
    help: 'pulls photos from a video (the first frame and each scene change, or every N seconds)',
    args: [1, 1],
    options: { scenes: 'number', every: 'number', prefix: 'text', max: 'number' },
    run: async ({ house, args, opts, out, guard }) => {
      if (opts.scenes != null && opts.every != null) throw fail('--scenes or --every, not both');
      if (opts.max != null && !(Number.isInteger(opts.max) && opts.max > 0))
        throw fail('--max is a whole number above 0');
      const list = await frames(house().folder, path.resolve(args[0]), {
        scenes: opts.scenes ?? null,
        every: opts.every ?? 2,
        prefix: opts.prefix || 'v',
        max: opts.max ?? 80,
        guard: guard(),
      });
      const st = list.stopped;
      out(
        `${list.imported.length} frame(s): ${list.imported.map(x => x.id).join(', ') || 'none'}` +
          (list.skipped.length ? ` (${list.skipped.length} left out: the same image as one already in)` : '') +
          (st
            ? `\nstopped at --max ${st.max}, at ${st.at} of ${st.of}: the rest of the video is not in (--max higher, or --every longer)`
            : ''),
        { ok: true, changed: list.imported.length > 0, ...list },
      );
    },
  },
];
