// Houses in the config, and the server.
import fs from 'node:fs';
import path from 'node:path';
import { readConfig, configPath, readJson, writeJson, withLock, pickHouse, ID, fail, ROOT, LOCALES } from '../house.js';
import { FORMAT, suggest } from '../core.js';
import { checkNewHouse, holds, register } from '../new-house.js';
import { stringsFor } from '../../app/strings.js';

/** The documents that ship with the package, by the word guide takes. */
const GUIDES = {
  agents: ['AGENTS.md', 'how an AI agent works with a house: where to start, the rules, the commands'],
  recipes: [
    'RECIPES.md',
    'step by step: a new house, from a floor plan, photos, a renovation, a mezzanine, other tools',
  ],
  format: ['FORMAT.md', 'every field of house.json and of a scenario, and every check of validate'],
  features: ['FEATURES.md', 'what the package does, a line each'],
  design: ['DESIGN.md', 'why it is made this way'],
  changelog: ['CHANGELOG.md', 'what changed in each version'],
};

export default [
  {
    name: 'guide',
    group: 'Houses',
    usage: 'guide [agents|recipes|format|features|design|changelog]',
    help: 'prints a document of the package (agents: how an AI agent works with a house); alone, lists them',
    more:
      'The documents come with the package, wherever it was installed: an agent that starts in the folder of a house\n' +
      'reads them from here. To make it do so, put a line in its instructions (CLAUDE.md, AGENTS.md): "This house is\n' +
      'modelled with ai-floorplan-3d: run ai-floorplan-3d guide agents before you change it". Links between the\n' +
      'documents ([RECIPES.md](RECIPES.md)) name the other words of this command.',
    args: [0, 1],
    options: {},
    globals: ['json'],
    run: ({ out, args }) => {
      const all = Object.entries(GUIDES).map(([name, [file, what]]) => ({ name, file: path.join(ROOT, file), what }));
      if (!args[0]) {
        const wide = Math.max(...all.map(g => g.name.length));
        return out(all.map(g => `guide ${g.name.padEnd(wide)}  ${g.what}`).join('\n') + `\nthe files are in ${ROOT}`, {
          ok: true,
          folder: ROOT,
          documents: all,
        });
      }
      const word = String(args[0]).toLowerCase().replace(/\.md$/, ''),
        g = all.find(x => x.name === word);
      if (!g) {
        const near = suggest(word, Object.keys(GUIDES));
        throw fail(
          `no guide "${args[0]}"${near ? ` (did you mean ${near}?)` : ''}; there are ${Object.keys(GUIDES).join(', ')}`,
          404,
        );
      }
      let text;
      try {
        text = fs.readFileSync(g.file, 'utf8').replace(/^\uFEFF/, '');
      } catch {
        throw fail(`${path.basename(g.file)} is not in this install (${ROOT})`, 404);
      }
      out(text.trimEnd(), { ok: true, name: g.name, file: g.file, text });
    },
  },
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
          // the house used until now stays the one used (also when it was the only one, used without a "default")
          register(file, raw, id, dir, { keepDefault: true });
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
      const dir = path.resolve(folder);
      if (opts.example && (opts.width != null || opts.depth != null || opts.locale))
        throw fail('--example copies the example house as it is: no --width, --depth or --locale');
      const locale = opts.locale || 'en';
      if (!LOCALES.includes(locale)) throw fail(`--locale: ${LOCALES.join(' or ')}`);
      for (const k of ['width', 'depth'])
        if (opts[k] != null && !(opts[k] > 0 && opts[k] < 1000)) throw fail(`--${k} is the lot's size in metres`);
      checkNewHouse(id, dir);
      if (opts.example && holds(dir, '.'))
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
          return register(cfgFile, raw, id, dir, { keepDefault: opts['keep-default'] });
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
        register(cfgFile, raw, id, dir, { keepDefault: opts['keep-default'] });
      });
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
