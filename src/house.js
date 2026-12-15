// Disk side of ai-floorplan-3d: reads and writes a house (a folder with house.json and scenarios/*.json).
// Every write is atomic (tmp + rename), bumps the scenario `version` and keeps the previous one in history/<scenario>/.
// Used by the CLI and the server; nothing here knows about HTTP.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FORMAT, isArea, r3 } from './core.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const ITEM_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export function fail(msg, status = 400) {
  const e = new Error(msg);
  e.status = status;
  return e;
}

/** Local config (kept out of git): { port, houses: [{ id, folder }], playwright, ffmpeg }. FLOORPLAN3D_CONFIG points elsewhere. */
export function readConfig(file = process.env.FLOORPLAN3D_CONFIG || path.join(ROOT, 'config.local.json')) {
  if (!fs.existsSync(file)) return { port: 3127, houses: [], file };
  const c = JSON.parse(fs.readFileSync(file, 'utf8')),
    dir = path.dirname(path.resolve(file));
  // a relative folder is relative to the config file itself
  const houses = (c.houses || []).map(x => ({ ...x, folder: path.resolve(dir, x.folder) }));
  return { port: 3127, ...c, houses, file };
}

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
export function writeJson(file, d) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(d, null, 1) + '\n');
  fs.renameSync(tmp, file);
}
const stamp = (d = new Date()) =>
  d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15) + String(d.getMilliseconds()).padStart(3, '0');

/** Opens the house in a folder. */
export function open(folder) {
  const file = path.join(folder, 'house.json');
  if (!fs.existsSync(file)) throw fail(`no house.json in ${folder}`, 404);
  const house = readJson(file);
  if (house.format !== FORMAT)
    throw fail(`house.json is in format ${house.format}; this version reads format ${FORMAT}`, 500);
  const dirS = path.join(folder, 'scenarios'),
    dirH = path.join(folder, 'history');
  const fileS = id => {
    if (!ID.test(id)) throw fail(`invalid scenario: ${id}`);
    return path.join(dirS, id + '.json');
  };

  const api = {
    folder,
    house,
    defaultScenario: () => house.defaultScenario || 'current',
    scenarios() {
      if (!fs.existsSync(dirS)) return [];
      return fs
        .readdirSync(dirS)
        .filter(f => f.endsWith('.json'))
        .map(f => {
          const c = readJson(path.join(dirS, f));
          return {
            id: f.slice(0, -5),
            name: c.name || f.slice(0, -5),
            version: c.version || 0,
            base: c.base || null,
            updated: c.updated || null,
          };
        })
        .sort((a, b) =>
          a.id === api.defaultScenario() ? -1 : b.id === api.defaultScenario() ? 1 : a.id.localeCompare(b.id),
        );
    },
    /** { id, name, version, items, ... } */
    scenario(id = api.defaultScenario()) {
      const f = fileS(id);
      if (!fs.existsSync(f)) throw fail(`scenario ${id} does not exist`, 404);
      const c = readJson(f);
      c.id = id;
      c.items = c.items || [];
      c.version = c.version || 0;
      return c;
    },
    /**
     * Changes a scenario in a synchronous function: `change(c)` edits c.items in place.
     * `ifVersion` refuses if someone wrote first (409). The previous version goes to the history.
     */
    change(id, change, { ifVersion = null, origin = 'cli', keep = true } = {}) {
      const c = api.scenario(id);
      if (ifVersion != null && c.version !== ifVersion)
        throw fail(`the scenario changed (version ${c.version}, you had ${ifVersion})`, 409);
      const before = JSON.stringify(c);
      const r = change(c);
      if (JSON.stringify(c) === before) return { version: c.version, changed: false, r };
      if (keep) api.keep(id, JSON.parse(before), origin);
      c.version += 1;
      c.updated = new Date().toISOString();
      c.origin = origin;
      const { id: _id, ...data } = c;
      writeJson(fileS(id), data);
      return { version: c.version, changed: true, r };
    },
    keep(id, c, origin) {
      const d = path.join(dirH, id);
      if (origin === 'browser') {
        // dragging on the plan saves on every gesture: keep at most one every 2 minutes
        const last = fs.existsSync(d) ? fs.readdirSync(d).sort().pop() : null;
        if (last && Date.now() - fs.statSync(path.join(d, last)).mtimeMs < 120000) return;
      }
      const { id: _id, ...data } = c;
      writeJson(path.join(d, `${stamp()}-v${c.version}-${origin}.json`), data);
      const all = fs.readdirSync(d).sort();
      for (const f of all.slice(0, Math.max(0, all.length - 400))) fs.rmSync(path.join(d, f));
    },
    history(id = api.defaultScenario()) {
      const d = path.join(dirH, id);
      return fs.existsSync(d) ? fs.readdirSync(d).sort().reverse() : [];
    },
    restore(id, file) {
      const f = path.join(dirH, id, path.basename(file));
      if (!fs.existsSync(f)) throw fail(`no ${file} in the history of ${id}`, 404);
      const old = readJson(f);
      return api.change(
        id,
        c => {
          c.items = old.items;
        },
        { origin: 'restore' },
      );
    },
    /** Copy of a scenario, to try a renovation without touching the original. */
    copy(from, to, name) {
      if (!ID.test(to)) throw fail('scenario id: lowercase letters, digits and hyphens');
      if (fs.existsSync(fileS(to))) throw fail(`scenario ${to} already exists`, 409);
      const c = api.scenario(from);
      writeJson(fileS(to), {
        name: name || to,
        base: from,
        copiedAt: new Date().toISOString(),
        version: 1,
        items: c.items,
      });
      return api.scenario(to);
    },
  };
  return api;
}

/** Opens from the config: --folder wins, then --house, then FLOORPLAN3D_HOUSE, then the first house in the config. */
export function openFromConfig({ folder, house, config } = {}) {
  if (folder) return open(path.resolve(folder));
  const cfg = config || readConfig();
  const id = house || process.env.FLOORPLAN3D_HOUSE || (cfg.houses[0] && cfg.houses[0].id);
  const c = cfg.houses.find(x => x.id === id);
  if (!c)
    throw fail(id ? `house ${id} is not in the config (${cfg.file})` : `no house in the config (${cfg.file})`, 404);
  return open(c.folder);
}

// ---------- item operations (the CLI and the server share them) ----------

const NUM = new Set(['x', 'y', 'w', 'h', 'rot', 'ceilingHeight', 'height', 'center', 'sill', 'top', 'order', 'side']);
const BOOL = new Set(['onPlan', 'flip', 'full', 'open', 'label']);
const LIST = new Set(['photos', 'openTo']);

/** Turns a CLI "field=value" into the right type. Lists are comma separated; an empty value removes the field. */
export function valueOf(field, txt) {
  if (txt === '') return undefined;
  if (NUM.has(field)) {
    const v = Number(String(txt).replace(',', '.'));
    if (!isFinite(v)) throw fail(`${field} must be a number`);
    return v;
  }
  if (BOOL.has(field)) {
    if (!/^(true|false|yes|no|1|0)$/i.test(txt)) throw fail(`${field} is true or false`);
    return /^(true|yes|1)$/i.test(txt);
  }
  if (LIST.has(field))
    return String(txt)
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
  return String(txt);
}

/** Item ready to store: without id, coordinates rounded to the millimetre. */
export function clean(item) {
  const o = {};
  for (const [k, v] of Object.entries(item)) {
    if (k === 'id' || v === undefined) continue;
    o[k] = typeof v === 'number' && ['x', 'y', 'w', 'h', 'center'].includes(k) ? r3(v) : v;
  }
  return o;
}

export function byId(c, id) {
  return c.items.find(r => r.id === id);
}

/** Stores (creates or replaces) a whole item. */
export function putItem(c, item) {
  if (!item || !ITEM_ID.test(item.id || '')) throw fail('item without a valid id');
  const i = c.items.findIndex(r => r.id === item.id),
    next = { id: item.id, ...clean(item) };
  if (i >= 0) c.items[i] = next;
  else c.items.push(next);
  return next;
}
export function removeItem(c, id) {
  const i = c.items.findIndex(r => r.id === id);
  if (i < 0) throw fail(`${id} does not exist`, 404);
  const [r] = c.items.splice(i, 1);
  for (const o of c.items) if (o.openTo) o.openTo = o.openTo.filter(x => x !== id);
  return r;
}
export function setFields(c, id, fields) {
  const r = byId(c, id);
  if (!r) throw fail(`${id} does not exist`, 404);
  for (const [k, v] of Object.entries(fields)) {
    if (k === 'id') continue;
    if (v === undefined) delete r[k];
    else r[k] = v;
  }
  return r;
}
export function openBetween(c, a, b, open = true) {
  const A = byId(c, a),
    B = byId(c, b);
  if (!A || !B) throw fail(`${!A ? a : b} does not exist`, 404);
  if (!isArea(A) || !isArea(B)) throw fail('walls can only be opened between rooms');
  for (const [X, y] of [
    [A, b],
    [B, a],
  ]) {
    const s = new Set(X.openTo || []);
    open ? s.add(y) : s.delete(y);
    if (s.size) X.openTo = [...s];
    else delete X.openTo;
  }
}
