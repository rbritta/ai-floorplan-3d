// Houses drawn in another program.
import fs from 'node:fs';
import path from 'node:path';
import { configPath, readJson, writeJson, withLock, fail, ROOT, LOCALES } from '../house.js';
import { validate } from '../core.js';
import { fitProblems } from '../fit.js';
import { checkNewHouse, register } from '../new-house.js';
import { readSh3d } from '../sh3d-read.js';
import { houseFromSh3d } from '../sh3d-house.js';
import { stringsFor } from '../../app/strings.js';

const configOf = file => (fs.existsSync(file) ? readJson(file) : { port: 3127, houses: [] });
const COUNTED = { levels: 'level', rooms: 'room', walls: 'wall', doors: 'door', windows: 'window', objects: 'object' };
const counted = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

export default [
  {
    name: 'import-sh3d',
    group: 'Houses',
    usage: 'import-sh3d <file.sh3d> <id> <folder> [--name "..."] [--locale en|pt-BR] [--keep-default]',
    help: 'makes a house from a Sweet Home 3D file: walls, rooms, doors, windows, furniture, colours and textures',
    more:
      'Everything the file has comes in its place and size: walls at any angle, curved or sloping, with the finish of\n' +
      'each side and the skirting; rooms of any shape with their floors; doors and windows with the shape of their\n' +
      'opening; furniture with its own 3D model, colours and textures; levels, texts and the scan under the plan. What\n' +
      'the program does not say is worked out: the kind of each room and piece (rooms with no name are named by what is\n' +
      'inside), and the openings one walks through. The answer lists what was guessed, changed or left out.\n' +
      'The file is only read. The new house becomes the one used without --house, unless --keep-default. To import\n' +
      'again, give another id and folder. A file saved by a Sweet Home 3D older than 5.3 has to be saved again first.',
    args: [3, 3],
    options: { name: 'text', locale: 'text', 'keep-default': 'bool' },
    globals: ['json'],
    run: async ({ args, opts, out }) => {
      const [src, id, folder] = args,
        dir = path.resolve(folder),
        locale = opts.locale || 'en',
        cfgFile = configPath();
      if (!LOCALES.includes(locale)) throw fail(`--locale: ${LOCALES.join(' or ')}`);
      if (!fs.existsSync(src) || !fs.statSync(src).isFile()) throw fail(`no file ${src}`, 404);
      const free = raw => {
        checkNewHouse(id, dir);
        if ((raw.houses || []).some(h => h.id === id)) throw fail(`house ${id} is already in ${cfgFile}`, 409);
      };
      free(configOf(cfgFile)); // now, and not after a minute of work
      const T = stringsFor(locale),
        home = readSh3d(fs.readFileSync(src), path.basename(src)),
        got = await houseFromSh3d(home, {
          id,
          name: opts.name || path.basename(src, path.extname(src)),
          locale,
          template: readJson(path.join(ROOT, 'examples', 'example-house', 'house.json')),
          T,
        });
      withLock(cfgFile, () => {
        const raw = configOf(cfgFile);
        free(raw);
        fs.mkdirSync(path.join(dir, 'photos', 'thumbs'), { recursive: true });
        for (const [name, bytes] of got.files) {
          fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
          fs.writeFileSync(path.join(dir, name), bytes);
        }
        if (Object.keys(got.models).length)
          writeJson(path.join(dir, 'models', 'models.json'), { format: 1, models: got.models });
        writeJson(path.join(dir, 'scenarios', 'current.json'), {
          name: T.asItIs,
          version: 1,
          updated: new Date().toISOString(),
          items: got.items,
        });
        writeJson(path.join(dir, 'house.json'), got.house); // last: a folder with it is a whole house
        register(cfgFile, raw, id, dir, { keepDefault: opts['keep-default'] });
      });
      const problems = [...validate(got.house, got.items), ...fitProblems(got.house, got.items)],
        n = level => problems.filter(p => p.level === level).length,
        c = got.counts;
      out(
        [
          `house ${id} created in ${dir} from ${path.basename(src)}: ${Object.entries(COUNTED)
            .map(([k, one]) => counted(c[k], one))
            .join(', ')}, ${counted(c.models, '3D model')}, ${counted(c.textures, 'texture')}`,
          ...got.notes.map(t => `- ${t}`),
          problems.length
            ? `validate: ${counted(n('error'), 'error')}, ${counted(n('warning'), 'warning')} (validate --house ${id} lists them)`
            : 'validate: no problems',
        ].join('\n'),
        {
          ok: true,
          id,
          folder: dir,
          config: cfgFile,
          counts: c,
          notes: got.notes,
          errors: n('error'),
          warnings: n('warning'),
        },
      );
    },
  },
];
