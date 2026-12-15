// Houses in the config, and the server.
import fs from 'node:fs';
import path from 'node:path';
import { readConfig, ID, fail, ROOT } from '../house.js';
import { FORMAT } from '../core.js';

export default [
  {
    name: 'houses',
    group: 'Houses',
    usage: 'houses',
    help: 'houses in config.local.json',
    noHouse: true,
    run: ({ out }) => {
      const c = readConfig();
      out(c.houses.map(x => `${x.id}  ${x.folder}`).join('\n') || `no house in ${c.file}`, c.houses);
    },
  },
  {
    name: 'new-house',
    group: 'Houses',
    usage: 'new-house <id> <folder> [--name "..."] [--width 10] [--depth 25] [--locale en]',
    help: 'creates a house folder from the template and adds it to the config',
    noHouse: true,
    run: ({ a, o, out }) => {
      const [id, folder] = a;
      if (!ID.test(id || '') || !folder) throw fail('new-house <id> <folder>');
      const dir = path.resolve(folder);
      if (fs.existsSync(path.join(dir, 'house.json'))) throw fail(`there is already a house.json in ${dir}`, 409);
      const tpl = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples', 'example-house', 'house.json'), 'utf8'));
      const L = { width: Number(o.width || 10), depth: Number(o.depth || 25) };
      const house = {
        format: FORMAT,
        id,
        name: o.name || id,
        locale: o.locale || 'en',
        defaultScenario: 'current',
        lot: L,
        defaults: tpl.defaults,
        materials: tpl.materials,
        surroundings: [
          { name: 'Ground', x0: -30, x1: L.width + 30, y0: -30, y1: L.depth + 30, level: -0.03, color: '#8f9478' },
          { name: 'Lot', x0: 0, x1: L.width, y0: 0, y1: L.depth, level: 0, color: '#7fa05a' },
        ],
        fences: [],
        labels: [],
      };
      fs.mkdirSync(path.join(dir, 'scenarios'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'photos', 'thumbs'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'house.json'), JSON.stringify(house, null, 1) + '\n');
      fs.writeFileSync(
        path.join(dir, 'scenarios', 'current.json'),
        JSON.stringify({ name: 'As it is', version: 1, items: [] }, null, 1) + '\n',
      );
      const cfg = readConfig(),
        { file, ...data } = cfg;
      data.houses = [
        ...cfg.houses.filter(c => c.id !== id).map(c => ({ ...c, folder: c.folder.replace(/\\/g, '/') })),
        { id, folder: dir.replace(/\\/g, '/') },
      ];
      fs.writeFileSync(file, JSON.stringify(data, null, 1) + '\n');
      out(`house ${id} created in ${dir}`, { ok: true, id, folder: dir });
    },
  },
  {
    name: 'serve',
    group: 'Houses',
    usage: 'serve [--port N]',
    help: 'starts the server (plan and 3D in the browser)',
    noHouse: true,
    run: async ({ o }) => {
      const { serve } = await import('../server.js');
      await serve({ port: o.port ? Number(o.port) : undefined });
      return 'stays';
    },
  },
];
