// Export: the plan as SVG or DXF, the 3D model as glTF, and a static copy of the pages.
import fs from 'node:fs';
import path from 'node:path';
import { fail } from '../house.js';
import { houseFor } from '../core.js';
import { toSvg, toDxf, staticCopy } from '../export.js';
import { exportGltf } from '../render.js';
import { configFor } from './render.js';

const write = (file, text) => {
  const f = path.resolve(file);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
  return f;
};

export default [
  {
    name: 'export',
    group: 'Export',
    usage:
      'export [--svg plan.svg] [--dxf plan.dxf] [--gltf house.glb] [--static folder [--all-photos] [--with-notes] [--no-photos]] [--level M]',
    help: 'the plan as SVG or DXF, the 3D model as glTF, or the pages as a static site',
    more: 'SVG: one level (--level, the lowest by default), 100 units per metre.\nDXF: metres, layers WALLS, ROOMS, DOORS, WINDOWS, NAMES; each level drawn above the previous one.\nIn both, the size written on a room is exact (max. = the box a room that is not one rectangle fits in); the\nwall faces drawn lie on the 2.5 cm grid of the walls: measure from the labels.\nglTF: binary .glb from the 3D page (needs playwright-core and Chrome, like render).\nStatic: a folder for a web server (npx serve, GitHub Pages; not opened from disk). It opens read-only,\nand ?edit=1 edits a copy kept in the visitor’s browser. It is meant to be shared: only the photos shown on\nsome item go (not the ones tagged discard), without notes, photo sources and where the house is (geo), and\nthe photos go without their EXIF (one that is not a JPEG, PNG or WebP is left out and named). Exported again\ninto the same folder, the earlier copy’s own files are replaced and nothing else there is touched: a file\nsomebody put where the copy has one stops the export, which names it. The copy is made whole before the\nfolder changes; a scenario that cannot be read is left out and named.\n--all-photos puts every photo in; --with-notes puts in the notes, the\nphoto sources and geo (the coordinates of the house): only for a copy that stays private.',
    options: {
      svg: 'text',
      dxf: 'text',
      gltf: 'text',
      static: 'text',
      level: 'number',
      'no-photos': 'bool',
      'all-photos': 'bool',
      'with-notes': 'bool',
    },
    run: async ctx => {
      const o = ctx.opts;
      if (!o.svg && !o.dxf && !o.gltf && !o.static) throw fail('say what to export: --svg, --dxf, --gltf or --static');
      // an option for an export that was not asked for would be silently left out
      if (o.level != null && !o.svg)
        throw fail('--level goes with --svg (the DXF has every level, one above the other)');
      for (const k of ['all-photos', 'with-notes', 'no-photos'])
        if (o[k] && !o.static) throw fail(`--${k} goes with --static`);
      const H = ctx.house(),
        c = H.scenario(ctx.scenarioId()),
        h = houseFor(H.house, c),
        done = {};
      if (o.svg) done.svg = write(o.svg, toSvg(h, c.items, { level: o.level ?? null }));
      if (o.dxf) done.dxf = write(o.dxf, toDxf(h, c.items));
      if (o.gltf) done.gltf = await exportGltf({ ...configFor(ctx.house), scenario: ctx.scenarioId(), out: o.gltf });
      let left = [],
        st = null;
      if (o.static) {
        st = staticCopy(H, o.static, {
          photos: !o['no-photos'],
          allPhotos: !!o['all-photos'],
          notes: !!o['with-notes'],
        });
        done.static = st.dir;
        left = st.skipped;
      }
      ctx.out(
        Object.entries(done)
          .map(([k, f]) => `${k}: ${f}`)
          .join('\n') +
          (st
            ? `\n${st.photos} photo(s) in${st.photosLeftOut ? `, ${st.photosLeftOut} left out (not shown on any item, or tagged discard: --all-photos puts them in)` : ''}${st.notes ? '; notes included' : '; notes and photo sources left out (--with-notes)'}`
            : '') +
          (st && st.replaced
            ? '\nthe copy that was in that folder was written over (its own files; nothing else)'
            : '') +
          (left.length
            ? `\nleft out (a path outside the house folder, a file that cannot go as it is, or a scenario that cannot be read): ${left.join(', ')}`
            : ''),
        {
          ok: true,
          ...done,
          ...(st ? { skipped: left, photos: st.photos, photosLeftOut: st.photosLeftOut, replaced: st.replaced } : {}),
        },
      );
    },
  },
];
