// Houses in the config, and the server.
import fs from 'node:fs';
import path from 'node:path';
import { readConfig, configPath, readJson, writeJson, withLock, pickHouse, ID, fail, ROOT, LOCALES } from '../house.js';
import { FORMAT } from '../core.js';
import { stringsFor } from '../../app/strings.js';

/**
 * The house used without --house as the config stands: its "default", or its only house (which is used without
 * being named). Adding a house must not move it by accident.
 */
const usedNow = raw => {
  const list = raw.houses || [];
  // a "default" that names no house stops every command: no house is in use, and the new one takes its place
  if (raw.default != null) return list.some(h => h.id === raw.default) ? raw.default : null;
  return list.length === 1 ? list[0].id : null;
};

export default [
  {
    name: 'houses',
    group: 'Houses',
    usage: 'houses [--default <id>] [--remove <id>] [--add <id> <folder>]',
    help: 'houses in config.local.json (FLOORPLAN3D_CONFIG points elsewhere); * = the one used without --house',
    more:
      '--default <id> makes that house the one used without --house. --remove <id> takes it out of the config only:\n' +
      'its folder stays where it is. --add <id> <folder> puts a house folder that already exists (a new clone, another\n' +
      'machine) back in the config.',
    args: [0, 1],
    options: { default: 'text', remove: 'text', add: 'text' },
    globals: ['json'],
    run: ({ out, opts, args }) => {
      if ([opts.default, opts.remove, opts.add].filter(x => x != null).length > 1)
        throw fail('--default, --remove or --add, one at a time');
      if (opts.add != null) {
        const id = opts.add,
          file = configPath();
        if (!ID.test(id)) throw fail('the id: lowercase letters, digits and hyphens');
        if (!args[0]) throw fail('houses --add <id> <folder>: the folder that has the house.json');
        const dir = path.resolve(args[0]);
        if (!fs.existsSync(path.join(dir, 'house.json'))) throw fail(`there is no house.json in ${dir}`, 404);
        readJson(path.join(dir, 'house.json')); // a broken one is named now, not at the next command
        withLock(file, () => {
          const raw = fs.existsSync(file) ? readJson(file) : { port: 3127, houses: [] };
          if ((raw.houses || []).some(h => h.id === id)) throw fail(`house ${id} is already in ${file}`, 409);
          const rel = path.relative(path.dirname(path.resolve(file)), dir);
          const where = !rel.startsWith('..') && !path.isAbsolute(rel) ? rel || '.' : dir;
          const houses = [...(raw.houses || []), { id, folder: where.replace(/\\/g, '/') }];
          // the house used until now stays the one used (also when it was the only one, used without a "default")
          writeJson(file, { ...raw, houses, default: usedNow(raw) ?? id });
        });
        return out(`house ${id} (${dir}) added to ${file}`, { ok: true, id, folder: dir });
      }
      if (args.length) throw fail('houses takes a folder only with --add');
      if (opts.default != null || opts.remove != null) {
        const id = opts.default ?? opts.remove,
          file = configPath();
        let msg = '';
        withLock(file, () => {
          const raw = fs.existsSync(file) ? readJson(file) : { houses: [] };
          if (!(raw.houses || []).some(h => h.id === id))
            throw fail(`house ${id} is not in ${file} (houses lists them)`, 404);
          if (opts.default != null) {
            writeJson(file, { ...raw, default: id });
            msg = `${id} is now the house used without --house`;
          } else {
            const houses = raw.houses.filter(h => h.id !== id),
              next = { ...raw, houses };
            if (raw.default === id) delete next.default;
            writeJson(file, next);
            msg = `${id} taken out of ${file}; its folder was kept`;
          }
        });
        return out(msg, { ok: true, id });
      }
      const c = readConfig(undefined, { lenient: true });
      let used = null;
      try {
        used = pickHouse(c).id;
      } catch {
        used = null;
      }
      out(
        (c.houses.map(x => `${x.id === used ? '*' : ' '} ${x.id}  ${x.folder}`).join('\n') || `no house in ${c.file}`) +
          (c.problem ? `\n${c.problem}` : ''),
        { houses: c.houses, default: used, ...(c.problem && { problem: c.problem }) },
      );
    },
  },
  {
    name: 'new-house',
    group: 'Houses',
    usage:
      'new-house <id> <folder> [--name "..."] [--width 10] [--depth 25] [--locale en|pt-BR] [--example] [--keep-default]',
    help: 'creates a house folder and adds it to the config, as the house used when --house is not given',
    more:
      'An empty lot from the template, or with --example a copy of the example house to play with.\n' +
      'The config (config.local.json, or FLOORPLAN3D_CONFIG) is created when missing. The new house becomes the one\n' +
      'used without --house; --keep-default leaves that as it was (houses --default <id> changes it later).',
    args: [2, 2],
    options: {
      name: 'text',
      width: 'number',
      depth: 'number',
      locale: 'text',
      example: 'bool',
      'keep-default': 'bool',
    },
    globals: ['json'],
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
      // a house that lost its house.json still has its plan: a new house written over it would empty the scenario
      const there = sub => fs.existsSync(path.join(dir, sub)) && fs.readdirSync(path.join(dir, sub)).length > 0;
      if (there('scenarios') || there('history'))
        throw fail(
          `${dir} already holds the scenarios of a house (without its house.json): pick another folder, or bring its house.json back (history/_house keeps the old versions)`,
          409,
        );
      if (opts.example && there('.'))
        throw fail(`${dir} is not empty: --example copies the whole example house into an empty folder`, 409);
      const cfgFile = configPath();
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
        writeJson(path.join(dir, 'scenarios', 'current.json'), {
          name: T.asItIs,
          version: 1,
          updated: new Date().toISOString(),
          items: [],
        });
        register(raw);
      });
      // the rest of the config stays as written; the new folder is relative to the config when it is below it,
      // and the new house becomes the default (unless --keep-default and there is one)
      function register(raw) {
        const rel = path.relative(path.dirname(path.resolve(cfgFile)), dir);
        const where = !rel.startsWith('..') && !path.isAbsolute(rel) ? rel || '.' : dir;
        writeJson(cfgFile, {
          ...raw,
          houses: [...(raw.houses || []), { id, folder: where.replace(/\\/g, '/') }],
          default: (opts['keep-default'] && usedNow(raw)) || id,
        });
      }
      out(`house ${id} created in ${dir} and added to ${cfgFile}`, { ok: true, id, folder: dir, config: cfgFile });
    },
  },
  {
    name: 'serve',
    group: 'Houses',
    usage: 'serve [--port N]',
    help: 'starts the server (plan and 3D in the browser, on 127.0.0.1), with every house in the config',
    options: { port: 'number' },
    globals: [],
    run: async ({ opts }) => {
      const { serve } = await import('../server.js');
      await serve({ port: opts.port });
    },
  },
];
