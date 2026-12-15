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
    usage: 'export [--svg plan.svg] [--dxf plan.dxf] [--gltf house.glb] [--static folder] [--level M] [--no-photos]',
    help: 'the plan as SVG or DXF, the 3D model as glTF, or the pages as a static site',
    more: 'SVG: one level (--level, the lowest by default), 100 units per metre.\nDXF: metres, layers WALLS, ROOMS, DOORS, WINDOWS, NAMES; each level drawn above the previous one.\nglTF: binary .glb from the 3D page (needs playwright-core and Chrome, like render).\nStatic: a folder any web server can host; it opens read-only, and ?edit=1 edits a copy kept in the visitor’s browser.',
    options: { svg: 'text', dxf: 'text', gltf: 'text', static: 'text', level: 'number', 'no-photos': 'bool' },
    run: async ctx => {
      const o = ctx.opts;
      if (!o.svg && !o.dxf && !o.gltf && !o.static) throw fail('say what to export: --svg, --dxf, --gltf or --static');
      const H = ctx.house(),
        c = H.scenario(ctx.scenarioId()),
        h = houseFor(H.house, c),
        done = {};
      if (o.svg) done.svg = write(o.svg, toSvg(h, c.items, { level: o.level ?? null }));
      if (o.dxf) done.dxf = write(o.dxf, toDxf(h, c.items));
      if (o.gltf) done.gltf = await exportGltf({ ...configFor(o, ctx.house), scenario: ctx.scenarioId(), out: o.gltf });
      if (o.static) done.static = staticCopy(H, o.static, { photos: !o['no-photos'] }).dir;
      ctx.out(
        Object.entries(done)
          .map(([k, f]) => `${k}: ${f}`)
          .join('\n'),
        done,
      );
    },
  },
];
