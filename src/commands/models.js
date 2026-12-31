// Models: 3D files from elsewhere (a CC0 library, a model of the owner's own car) that objects use instead of the
// drawn pieces. model-add brings one in (normalised to metres, y up, front to +z), models lists them, place and
// set model=<key> use them.
import { fail } from '../house.js';
import { fmt } from '../core.js';
import { readModels, addModel, removeModel } from '../models.js';
import { KINDS } from '../furniture.js';

const size3 = s => s.map(n => fmt(n)).join(' × ');
const FRONTS = ['+z', '-z', '+x', '-x'];

export default [
  {
    name: 'models',
    group: 'Read',
    usage: 'models [key]',
    help: 'the 3D models of the house (models/), with their size, kind and licence',
    args: [0, 1],
    run: ({ args, house, out }) => {
      const cat = readModels(house().folder).models;
      if (args[0]) {
        const e = Object.hasOwn(cat, args[0]) ? cat[args[0]] : null;
        if (!e) throw fail(`no model "${args[0]}"; models: ${Object.keys(cat).join(', ') || 'none'}`, 404);
        return out(JSON.stringify(e, null, 1), { key: args[0], ...e });
      }
      const keys = Object.keys(cat).sort();
      out(
        keys
          .map(k => {
            const e = cat[k];
            return `${k.padEnd(20)} ${size3(e.size).padEnd(20)} ${(e.kind || '-').padEnd(9)} ${e.license || 'licence?'}  ${e.name !== k ? e.name : ''}`;
          })
          .join('\n') || 'no models (model-add brings one in)',
        cat,
      );
    },
  },
  {
    name: 'model-add',
    group: 'House',
    usage:
      'model-add <file|https://...> <key> [--name "..."] [--kind K] [--front +z|-z|+x|-x] [--up +y|+z] [--length M | --height M | --scale N] [--license "CC0"] [--author "..."] [--source "..."]',
    help: 'brings a 3D model into the house (.glb, .gltf, .obj, .3ds, .dae, or a .zip with one): models/<key>.glb, in metres with its front to +z',
    more:
      'The images and other files a model needs, next to it or in the .zip, are packed into the one .glb. --front is\n' +
      "the side the model's front looks to in the file (glTF: +z); --up +z for a model made z-up. The size: as the\n" +
      'file says (glTF and .dae say metres; an .obj or .3ds is often in centimetres or millimetres: --scale 0.01), or\n' +
      '--length (its longest side across the floor), --height or --scale. --kind draws it on the plan, and while it\n' +
      'loads in 3D, as that piece. Record --license and --author: a CC-BY model needs its author credited.\n' +
      'Then: place <id> <key> room=... wall=..., or set <id> model=<key>. Draco, meshopt and KTX2 files are refused.',
    args: [2, 2],
    options: {
      name: 'text',
      kind: 'text',
      front: 'text',
      up: 'text',
      length: 'number',
      height: 'number',
      scale: 'number',
      license: 'text',
      author: 'text',
      source: 'text',
    },
    run: async ({ args, opts, house, out }) => {
      const [src, key] = args;
      if (opts.kind && !KINDS.includes(opts.kind))
        throw fail(`--kind: one of ${KINDS.join(', ')} (furniture lists them)`);
      if (opts.front && !FRONTS.includes(opts.front)) throw fail(`--front: ${FRONTS.join(', ')}`);
      if ([opts.length, opts.height, opts.scale].filter(v => v != null).length > 1)
        throw fail('--length, --height or --scale: one of them');
      const { entry: e, missing } = await addModel(house().folder, src, key, opts);
      const big = Math.max(...e.size),
        warn =
          big > 30
            ? `; ${fmt(big)} m is a lot: centimetres? (--scale 0.01, or --length)`
            : big < 0.05
              ? `; ${fmt(big)} m is very small: --length or --height give it its real size`
              : '';
      out(
        `model ${key} saved: ${size3(e.size)} m (across × deep × height), ${Math.round(e.bytes / 1024)} KB${e.license ? '' : '; no --license recorded'}${warn}${missing.length ? `; pictures not found, left out: ${missing.join(', ')}` : ''}`,
        { ok: true, key, ...e, ...(missing.length ? { missing } : {}) },
      );
    },
  },
  {
    name: 'model-remove',
    group: 'House',
    usage: 'model-remove <key> [--force]',
    help: 'takes a model out of the house (refused while an object of any scenario uses it)',
    more: 'A scenario that cannot be read may use it: the removal is refused and names it; --force removes all the same.',
    args: [1, 1],
    options: { force: 'bool' },
    run: ({ args, opts, house, out }) => {
      const H = house(),
        users = [],
        blind = [];
      if (!Object.hasOwn(readModels(H.folder).models, args[0])) throw fail(`no model "${args[0]}"`, 404);
      for (const s of H.scenarios()) {
        let c;
        try {
          c = H.scenario(s.id);
        } catch {
          blind.push(s.id);
          continue;
        }
        for (const it of c.items) if (it.model === args[0]) users.push(`${s.id}:${it.id}`);
      }
      if (users.length) throw fail(`${args[0]} is in use by ${users.join(', ')}: set <id> model= first`, 409);
      if (blind.length && !opts.force)
        throw fail(
          `cannot tell whether ${blind.join(', ')} uses ${args[0]}: it cannot be read (see scenarios). --force removes the model all the same`,
          409,
        );
      removeModel(H.folder, args[0]);
      out(`model ${args[0]} removed`, { ok: true, removed: args[0] });
    },
  },
];
