// What every command that makes a house does: the folder has to be free, and the config gets to know it.
import fs from 'node:fs';
import path from 'node:path';
import { ID, fail, writeJson } from './house.js';

/**
 * The house used without --house as the config stands: its "default", or its only house (which is used without
 * being named). Adding a house must not move it by accident.
 */
export const usedNow = raw => {
  const list = raw.houses || [];
  // a "default" that names no house stops every command: no house is in use, and the new one takes its place
  if (raw.default != null) return list.some(h => h.id === raw.default) ? raw.default : null;
  return list.length === 1 ? list[0].id : null;
};

/** Whether a folder inside a house's one has something in it. */
export const holds = (dir, sub) => fs.existsSync(path.join(dir, sub)) && fs.readdirSync(path.join(dir, sub)).length > 0;

/** Refuses an id that cannot be one and a folder that is, or was, a house. */
export function checkNewHouse(id, dir) {
  if (!ID.test(id)) throw fail('house id: lowercase letters, digits and hyphens');
  if (fs.existsSync(path.join(dir, 'house.json'))) throw fail(`there is already a house.json in ${dir}`);
  // a house that lost its house.json still has its plan: a new house written over it would empty the scenario
  if (holds(dir, 'scenarios') || holds(dir, 'history'))
    throw fail(
      `${dir} already holds the scenarios of a house (without its house.json): pick another folder, or bring its house.json back (history/_house keeps the old versions)`,
      409,
    );
}

/** The folder of a house as the config says it: relative when it is below the config. */
export const folderFor = (cfgFile, dir) => {
  const rel = path.relative(path.dirname(path.resolve(cfgFile)), dir);
  return (!rel.startsWith('..') && !path.isAbsolute(rel) ? rel || '.' : dir).replace(/\\/g, '/');
};

/**
 * Adds a house to the config, the rest of it staying as written. It becomes the one used without --house, unless
 * `keepDefault` and there is one.
 */
export function register(cfgFile, raw, id, dir, { keepDefault = false } = {}) {
  writeJson(cfgFile, {
    ...raw,
    houses: [...(raw.houses || []), { id, folder: folderFor(cfgFile, dir) }],
    default: (keepDefault && usedNow(raw)) || id,
  });
}
