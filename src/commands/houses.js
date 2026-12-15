// Houses in the config, and the server.
import fs from 'node:fs';
import path from 'node:path';
import { readConfig, readJson, writeJson, withLock, pickHouse, ID, fail, ROOT, LOCALES } from '../house.js';
import { FORMAT } from '../core.js';
import { stringsFor } from '../../app/strings.js';

export default [
  {
    name: 'houses',
    group: 'Houses',
    usage: 'houses',
    help: 'houses in config.local.json (FLOORPLAN3D_CONFIG points elsewhere); * = the one used without --house',
    run: ({ out }) => {
      const c = readConfig();
      let used = null;
      try {
        used = pickHouse(c).id;
      } catch {
        used = null;
      }
      out(
        c.houses.map(x => `${x.id === used ? '*' : ' '} ${x.id}  ${x.folder}`).join('\n') || `no house in ${c.file}`,
        { houses: c.houses, default: used },
      );
    },
  },
  {
    name: 'new-house',
    group: 'Houses',
    usage: 'new-house <id> <folder> [--name "..."] [--width 10] [--depth 25] [--locale en|pt-BR] [--example]',
    help: 'creates a house folder and adds it to the config, as the house used when --house is not given',
    more:
      'An empty lot from the template, or with --example a copy of the example house to play with.\n' +
      'The config (config.local.json, or FLOORPLAN3D_CONFIG) is created when missing.',
    args: [2, 2],
    options: { name: 'text', width: 'number', depth: 'number', locale: 'text', example: 'bool' },
    run: ({ args, opts, out }) => {
      const [id, folder] = args;
      if (!ID.test(id)) throw fail('house id: lowercase letters, digits and hyphens');
      if (opts.example && (opts.width != null || opts.depth != null || opts.locale))
        throw fail('--example copies the example house as it is: no --width, --depth or --locale');
      const locale = opts.locale || 'en';
      if (!LOCALES.includes(locale)) throw fail(`--locale: ${LOCALES.join(' or ')}`);
      for (const k of ['width', 'depth'])
        if (opts[k] != null && !(opts[k] > 0 && opts[k] < 1000)) throw fail(`--${k} is the lot's size in metres`);
      const dir = path.resolve(folder);
      if (fs.existsSync(path.join(dir, 'house.json'))) throw fail(`there is already a house.json in ${dir}`);
      const cfgFile = readConfig().file;
      const T = stringsFor(locale),
        tpl = readJson(path.join(ROOT, 'examples', 'example-house', 'house.json'));
      const lot = { width: opts.width ?? 10, depth: opts.depth ?? 25 };
      const materials = Object.fromEntries(
        Object.entries(tpl.materials).map(([k, m]) => [k, { ...m, name: (T.materialNames || {})[k] || m.name }]),
      );
      withLock(cfgFile, () => {
        const raw = fs.existsSync(cfgFile) ? readJson(cfgFile) : { port: 3127, houses: [] };
        if ((raw.houses || []).some(h => h.id === id)) throw fail(`house ${id} is already in ${cfgFile}`);
        if (opts.example) {
          fs.cpSync(path.join(ROOT, 'examples', 'example-house'), dir, { recursive: true });
          const h = readJson(path.join(dir, 'house.json'));
          writeJson(path.join(dir, 'house.json'), { ...h, id, name: opts.name || h.name });
          return register(raw);
        }
        const house = {
          format: FORMAT,
          id,
          name: opts.name || id,
          locale,
          defaultScenario: 'current',
          lot,
          defaults: tpl.defaults,
          materials,
          surroundings: [
            {
              name: T.groundName,
              x0: -30,
              x1: lot.width + 30,
              y0: -30,
              y1: lot.depth + 30,
              level: -0.03,
              color: '#8f9478',
            },
            { name: T.lotName, x0: 0, x1: lot.width, y0: 0, y1: lot.depth, level: 0, color: '#7fa05a' },
          ],
          fences: [],
          labels: [],
        };
        fs.mkdirSync(path.join(dir, 'photos', 'thumbs'), { recursive: true });
        writeJson(path.join(dir, 'house.json'), house);
        writeJson(path.join(dir, 'scenarios', 'current.json'), { name: T.asItIs, version: 1, items: [] });
        register(raw);
      });
      // the rest of the config stays as written; the new folder is relative to the config when it is below it,
      // and the new house becomes the default
      function register(raw) {
        const rel = path.relative(path.dirname(path.resolve(cfgFile)), dir);
        const where = !rel.startsWith('..') && !path.isAbsolute(rel) ? rel || '.' : dir;
        writeJson(cfgFile, {
          ...raw,
          houses: [...(raw.houses || []), { id, folder: where.replace(/\\/g, '/') }],
          default: id,
        });
      }
      out(`house ${id} created in ${dir} and added to ${cfgFile}`, { ok: true, id, folder: dir, config: cfgFile });
    },
  },
  {
    name: 'serve',
    group: 'Houses',
    usage: 'serve [--port N]',
    help: 'starts the server (plan and 3D in the browser, on 127.0.0.1)',
    options: { port: 'number' },
    run: async ({ opts }) => {
      const { serve } = await import('../server.js');
      await serve({ port: opts.port });
    },
  },
];
