// Disk side of ai-floorplan-3d: reads and writes a house (a folder with house.json, scenarios/*.json and photos/).
// Every write holds a lock on the file, is atomic (tmp + rename) and keeps the previous version in history/.
// Used by the CLI and the server; nothing here knows about HTTP.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FORMAT,
  ITEM_ID,
  COLOR,
  TYPES,
  isRoom,
  levelOf,
  index,
  checkItem,
  cleanItem,
  parseValue,
  fieldsOf,
  suggest,
  houseFor,
} from './core.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
export { ITEM_ID };
const isId = v => typeof v === 'string' && ID.test(v);

export function fail(msg, status = 400) {
  const e = new Error(msg);
  e.status = status;
  return e;
}

/** Local config (kept out of git): { port, houses: [{ id, folder }], allowedHosts, playwright, ffmpeg }. */
export function readConfig(file = process.env.FLOORPLAN3D_CONFIG || path.join(ROOT, 'config.local.json')) {
  if (!fs.existsSync(file)) return { port: 3127, houses: [], file };
  const raw = readJson(file),
    dir = path.dirname(path.resolve(file));
  // a relative folder is relative to the config file itself
  const houses = (raw.houses || []).map(x => ({ ...x, folder: path.resolve(dir, x.folder) }));
  return { port: 3127, ...raw, houses, file };
}

// ---------- files ----------

const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** Windows refuses a rename or a read for a moment while another process has the file open: try again. */
function retry(fn) {
  for (let i = 0; ; i++) {
    try {
      return fn();
    } catch (e) {
      if (!BUSY.has(e.code) || i >= 60) throw e;
      pause(10 + i * 5);
    }
  }
}
export const readJson = file => retry(() => JSON.parse(fs.readFileSync(file, 'utf8')));
export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1) + '\n');
  try {
    retry(() => fs.renameSync(tmp, file));
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

/**
 * Runs fn holding `<file>.lock`, so two processes (two CLI calls, the CLI and the server) never write the same file
 * at once. A lock older than 10 s is left over from a process that died, and is taken over.
 */
export function withLock(file, fn) {
  const lock = file + '.lock',
    started = Date.now();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (;;) {
    try {
      fs.closeSync(fs.openSync(lock, 'wx'));
      break;
    } catch (e) {
      if (e.code !== 'EEXIST' && !BUSY.has(e.code)) throw e;
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > 10000) {
          fs.rmSync(lock, { force: true });
          continue;
        }
      } catch {
        continue; // released between the two calls
      }
      if (Date.now() - started > 20000) throw fail(`${file} is locked by another process (${lock})`, 409);
      pause(5 + Math.random() * 20);
    }
  }
  try {
    return fn();
  } finally {
    retry(() => fs.rmSync(lock, { force: true }));
  }
}

const stamp = (d = new Date()) =>
  d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15) + String(d.getMilliseconds()).padStart(3, '0');
export const HISTORY_MAX = 400;
// dragging on the plan saves on every gesture: one browser version after another keeps at most one every 2 minutes
const BROWSER_PAUSE = 120000;

/** History of one file: history/<name>/<stamp>-v<version>-<origin>.json, newest last on disk. */
function historyOf(dir) {
  return {
    dir,
    list: () =>
      fs.existsSync(dir)
        ? fs
            .readdirSync(dir)
            .filter(f => f.endsWith('.json'))
            .sort()
            .reverse()
        : [],
    read(file) {
      const f = path.join(dir, path.basename(String(file || '')));
      if (!file || !fs.existsSync(f)) throw fail(`no ${file || '(file)'} in ${dir}; see the history command`, 404);
      return readJson(f);
    },
    keep(data, { origin, replaced, always = false, version = null }) {
      if (!always && origin === 'browser' && replaced === 'browser') {
        const last = this.list()[0];
        if (
          last &&
          last.endsWith('-browser.json') &&
          Date.now() - fs.statSync(path.join(dir, last)).mtimeMs < BROWSER_PAUSE
        )
          return;
      }
      const name = `${stamp()}${version != null ? `-v${version}` : ''}-${origin}.json`;
      writeJson(path.join(dir, name), data);
      const all = fs
        .readdirSync(dir)
        .filter(f => f.endsWith('.json'))
        .sort();
      for (const f of all.slice(0, Math.max(0, all.length - HISTORY_MAX)))
        fs.rmSync(path.join(dir, f), { force: true });
    },
  };
}

// ---------- a house ----------

/** Opens the house in a folder. */
export function open(folder) {
  const houseFile = path.join(folder, 'house.json');
  if (!fs.existsSync(houseFile)) throw fail(`no house.json in ${folder}`, 404);
  const readHouse = () => {
    const h = readJson(houseFile);
    if (h.format !== FORMAT)
      throw fail(`house.json is in format ${h.format}; this version reads format ${FORMAT}`, 500);
    return h;
  };
  const house = readHouse();
  const dirS = path.join(folder, 'scenarios'),
    dirH = path.join(folder, 'history');
  const fileS = id => {
    if (!isId(id)) throw fail(`invalid scenario id: ${id}`);
    return path.join(dirS, id + '.json');
  };
  const scenarioHistory = id => historyOf(path.join(dirH, id));
  const houseHistory = historyOf(path.join(dirH, '_house'));

  const api = {
    folder,
    house,
    defaultScenario: () => api.house.defaultScenario || 'current',
    scenarios() {
      if (!fs.existsSync(dirS)) return [];
      const out = [];
      for (const f of fs.readdirSync(dirS).filter(f => f.endsWith('.json'))) {
        const id = f.slice(0, -5);
        if (!isId(id)) continue;
        try {
          const c = readJson(path.join(dirS, f));
          out.push({
            id,
            name: c.name || id,
            version: c.version || 0,
            base: c.base || null,
            updated: c.updated || null,
          });
        } catch (e) {
          out.push({ id, name: id, version: 0, base: null, updated: null, error: e.message });
        }
      }
      const first = api.defaultScenario();
      return out.sort((a, b) => (a.id === first ? -1 : b.id === first ? 1 : a.id.localeCompare(b.id)));
    },
    /** { id, name, version, items, house?, ... } */
    scenario(id = api.defaultScenario()) {
      const f = fileS(id);
      if (!fs.existsSync(f)) throw fail(`scenario ${id} does not exist`, 404);
      const c = readJson(f);
      c.id = id;
      c.items = Array.isArray(c.items) ? c.items : [];
      c.version = c.version || 0;
      return c;
    },
    /** The house with the scenario's own settings on top. */
    houseFor: id => houseFor(api.house, api.scenario(id)),
    /**
     * Changes a scenario in a synchronous function: `change(c)` edits c.items (or c.house) in place.
     * `ifVersion` refuses if someone wrote first (409). The previous version goes to the history.
     */
    change(id, change, { ifVersion = null, origin = 'cli', always = false } = {}) {
      return withLock(fileS(id), () => {
        const c = api.scenario(id);
        if (ifVersion != null && c.version !== ifVersion)
          throw fail(`the scenario changed (version ${c.version}, you had ${ifVersion})`, 409);
        const before = JSON.stringify(c);
        const r = change(c);
        if (JSON.stringify(c) === before) return { version: c.version, changed: false, r };
        const { id: _id, ...old } = JSON.parse(before);
        scenarioHistory(id).keep(old, { origin, replaced: old.origin, always, version: old.version });
        c.version += 1;
        c.updated = new Date().toISOString();
        c.origin = origin;
        const { id: _id2, ...data } = c;
        writeJson(fileS(id), data);
        return { version: c.version, changed: true, r };
      });
    },
    history: (id = api.defaultScenario()) => scenarioHistory(id).list(),
    /**
     * Brings the items back from a version in the history. Photo links come back too, unless keepPhotos:
     * the answer says how many items had their links changed.
     */
    restore(id, file, { keepPhotos = false } = {}) {
      if (!file) throw fail('restore <file>: say which version (see history)');
      const old = scenarioHistory(id).read(file);
      let relinked = 0;
      const r = api.change(
        id,
        c => {
          const now = index(c.items);
          const items = (old.items || []).map(item => {
            const cur = now[item.id];
            const same = JSON.stringify((cur && cur.photos) || []) === JSON.stringify(item.photos || []);
            if (cur && !same) {
              if (keepPhotos) return { ...item, photos: cur.photos };
              relinked++;
            }
            return item;
          });
          c.items = items;
          if (old.house) c.house = old.house;
          else delete c.house;
        },
        { origin: 'restore', always: true },
      );
      return { ...r, relinked };
    },
    /** Copy of a scenario, to try a renovation without touching the original. */
    copy(from, to, name) {
      if (!isId(to)) throw fail('copy <new-id>: lowercase letters, digits and hyphens');
      return withLock(fileS(to), () => {
        if (fs.existsSync(fileS(to))) throw fail(`scenario ${to} already exists`, 409);
        const c = api.scenario(from);
        writeJson(fileS(to), {
          name: name || to,
          base: from,
          copiedAt: new Date().toISOString(),
          version: 1,
          ...(c.house ? { house: c.house } : {}),
          items: c.items,
        });
        return api.scenario(to);
      });
    },
    /** Changes house.json in a synchronous function, with the same lock and history as a scenario. */
    changeHouse(change, { origin = 'cli' } = {}) {
      return withLock(houseFile, () => {
        const h = readHouse(),
          before = JSON.stringify(h);
        const r = change(h);
        if (JSON.stringify(h) === before) return { changed: false, r };
        if (h.format !== FORMAT) throw fail('format cannot change');
        houseHistory.keep(JSON.parse(before), { origin, always: true });
        writeJson(houseFile, h);
        api.house = h;
        return { changed: true, r };
      });
    },
    houseHistory: () => houseHistory.list(),
    restoreHouse(file) {
      if (!file) throw fail('restore --house <file>: say which version (see history --house)');
      const old = houseHistory.read(file);
      return api.changeHouse(
        h => {
          for (const k of Object.keys(h)) delete h[k];
          Object.assign(h, old);
        },
        { origin: 'restore' },
      );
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
    throw fail(
      id
        ? `house ${id} is not in the config (${cfg.file})`
        : `no house in the config (${cfg.file}); use --folder or new-house`,
      404,
    );
  return open(c.folder);
}

// ---------- item operations (the CLI and the server share them) ----------

/** Turns a CLI "field=value" into the right type. Lists are comma separated; an empty value removes the field. */
export const valueOf = parseValue;
export const clean = cleanItem;

export function byId(c, id) {
  return c.items.find(r => r.id === id);
}
export function need(c, id) {
  const r = byId(c, id);
  if (!r) {
    const near = suggest(
      String(id),
      c.items.map(x => x.id),
    );
    throw fail(`${id} does not exist${near ? ` (did you mean ${near}?)` : ''}`, 404);
  }
  return r;
}
const problems = (list, only = null) => {
  const l = only ? list.filter(p => only.has(p.field) || !p.field) : list;
  if (l.length) throw fail(l.map(p => p.msg).join('; '));
};

/** Stores (creates or replaces) a whole item, after checking every field. */
export function putItem(c, item) {
  if (!item || typeof item !== 'object' || !ITEM_ID.test(item.id || '')) throw fail('item without a valid id');
  const next = { id: item.id, ...cleanItem(item) };
  problems(checkItem(next));
  const i = c.items.findIndex(r => r.id === item.id);
  if (i >= 0) c.items[i] = next;
  else c.items.push(next);
  return next;
}

/**
 * Stores an item the browser changed, field by field against the copy it started from (`base`):
 * fields the browser did not touch keep what is on disk now (a note the CLI just wrote survives a drag).
 * The same field changed on both sides, or an item that went away meanwhile, is a conflict (409).
 */
export function mergeItem(c, id, item, base) {
  const cur = byId(c, id);
  if (!base) {
    if (cur) throw fail(`${id} already exists: reload`, 409);
    return putItem(c, { ...item, id });
  }
  if (!cur) throw fail(`${id} was removed meanwhile`, 409);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const out = { ...cur };
  for (const k of new Set([...Object.keys(item), ...Object.keys(base)])) {
    if (k === 'id' || same(item[k], base[k])) continue;
    if (!same(cur[k], base[k]) && !same(cur[k], item[k]))
      throw fail(`${id}: ${k} was changed meanwhile (now ${JSON.stringify(cur[k])}): reload`, 409);
    if (item[k] === undefined) delete out[k];
    else out[k] = item[k];
  }
  return putItem(c, out);
}

/** Takes an item out (and out of every openTo). With `base`, refuses if it changed meanwhile. */
export function removeItem(c, id, base = null) {
  const i = c.items.findIndex(r => r.id === id);
  if (i < 0) throw fail(`${id} does not exist`, 404);
  if (base) {
    const { id: _a, ...now } = c.items[i],
      { id: _b, ...was } = base;
    if (JSON.stringify(cleanItem(now)) !== JSON.stringify(cleanItem(was)))
      throw fail(`${id} was changed meanwhile: reload`, 409);
  }
  const [r] = c.items.splice(i, 1);
  for (const o of c.items)
    if (Array.isArray(o.openTo)) {
      o.openTo = o.openTo.filter(x => x !== id);
      if (!o.openTo.length) delete o.openTo;
    }
  return r;
}

/** Sets fields (undefined removes one) and checks the result. */
export function setFields(c, id, fields) {
  const r = need(c, id),
    type = fields.type ?? r.type;
  if (!TYPES[type]) throw fail(`unknown type ${JSON.stringify(type)}; types: ${Object.keys(TYPES).join(', ')}`);
  const allowed = fieldsOf(type);
  for (const k of Object.keys(fields))
    if (k !== 'id' && fields[k] !== undefined && !allowed.includes(k)) {
      if (TYPES[type].opening && k === 'h')
        throw fail(
          `a ${type} has no h: its width is w${type === 'door' ? ' and the height of the opening is height' : ''}`,
        );
      const near = suggest(k, allowed);
      throw fail(
        `a ${type} has no field "${k}"${near ? ` (did you mean "${near}"?)` : ''}; fields: ${allowed.join(', ')}`,
      );
    }
  const next = { ...r };
  for (const [k, v] of Object.entries(fields)) {
    if (k === 'id') continue;
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  problems(checkItem(next), fields.type ? null : new Set([...Object.keys(fields), 'x', 'y', 'w', 'h', 'room']));
  Object.keys(r).forEach(k => delete r[k]);
  Object.assign(r, { id, ...cleanItem(next) });
  return r;
}

/** Opens (or closes) the wall between two rooms: both sides keep the other in `openTo`. */
export function openBetween(c, a, b, open = true) {
  const A = need(c, a),
    B = need(c, b);
  for (const X of [A, B])
    if (!isRoom(X))
      throw fail(`${X.id} is ${TYPES[X.type] ? `a ${X.type}` : 'not a room'}: only rooms have walls to open`);
  if (a === b) throw fail('two different rooms');
  const byIdAll = index(c.items);
  if (levelOf(A, byIdAll) !== levelOf(B, byIdAll)) throw fail(`${a} and ${b} are on different levels`);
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

// ---------- house.json fields ----------

const HOUSE_KEYS = [
  'name',
  'locale',
  'defaultScenario',
  'lot',
  'defaults',
  'materials',
  'surroundings',
  'fences',
  'baseImage',
  'references',
  'labels',
  'north',
];
const POSITIVE = new Set([
  'lot.width',
  'lot.depth',
  'defaults.ceilingHeight',
  'defaults.wetCeilingHeight',
  'defaults.wallThickness',
  'baseImage.width',
  'baseImage.height',
]);
const NUMBER =
  /^(north\.(x|y|angle)|baseImage\.(x|y|opacity|angle)|defaults\.parapet|references\.areas\.(usable|built))$/;
export const LOCALES = ['en', 'pt-BR'];

/** Text from the command line as a JSON value: numbers, true/false, [..] and {..} are parsed; the rest stays text. */
export function looseValue(text) {
  if (text === '') return undefined;
  const t = String(text).trim();
  if (/^-?\d+([.,]\d+)?$/.test(t)) return Number(t.replace(',', '.'));
  if (t === 'true' || t === 'false') return t === 'true';
  if (/^[[{]/.test(t))
    try {
      return JSON.parse(t);
    } catch {
      throw fail(`not valid JSON: ${t}`);
    }
  return String(text);
}

/** Sets a dotted path in a house (or a scenario's house settings), after checking the value. */
export function setHousePath(h, dotted, value) {
  const keys = String(dotted).split('.');
  if (!keys.every(k => /^[A-Za-z0-9_-]+$/.test(k))) throw fail(`invalid path: ${dotted}`);
  if (!HOUSE_KEYS.includes(keys[0])) {
    const near = suggest(keys[0], HOUSE_KEYS);
    throw fail(
      `house.json has no "${keys[0]}"${near ? ` (did you mean "${near}"?)` : ''}; keys: ${HOUSE_KEYS.join(', ')}`,
    );
  }
  if (value !== undefined) {
    if (POSITIVE.has(dotted) && !(typeof value === 'number' && value > 0))
      throw fail(`${dotted} must be a number above 0`);
    if (NUMBER.test(dotted) && typeof value !== 'number') throw fail(`${dotted} must be a number`);
    if (dotted === 'locale' && !LOCALES.includes(value)) throw fail(`locale: ${LOCALES.join(' or ')}`);
    if (/\.color$/.test(dotted) && !COLOR.test(String(value))) throw fail(`${dotted} must be a colour like #8a5a35`);
  }
  let o = h;
  for (const k of keys.slice(0, -1)) {
    if (o[k] == null) o[k] = {};
    else if (typeof o[k] !== 'object' || Array.isArray(o[k])) throw fail(`${k} in ${dotted} is not an object`);
    o = o[k];
  }
  const last = keys[keys.length - 1];
  if (value === undefined) delete o[last];
  else o[last] = value;
}
