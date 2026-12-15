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
  HOUSE_KEYS,
  LOCALES,
  isRoom,
  levelOf,
  index,
  checkItem,
  checkHouse,
  cleanItem,
  parseValue,
  fieldsOf,
  fieldHint,
  suggest,
  houseFor,
} from './core.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
export { ITEM_ID, LOCALES };
const isId = v => typeof v === 'string' && ID.test(v);

export function fail(msg, status = 400) {
  const e = new Error(msg);
  e.status = status;
  return e;
}

/** Local config (kept out of git): { port, houses: [{ id, folder }], default, allowedHosts, playwright, ffmpeg }. */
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

const LOCK_STALE = 10000,
  LOCK_WAIT = 20000;
/** One try at taking `<file>.lock`: true when taken. A lock older than 10 s is left over from a process that died. */
function takeLock(lock) {
  for (let i = 0; i < 3; i++) {
    try {
      fs.closeSync(fs.openSync(lock, 'wx'));
      return true;
    } catch (e) {
      if (e.code !== 'EEXIST' && !BUSY.has(e.code)) throw e;
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs <= LOCK_STALE) return false;
        fs.rmSync(lock, { force: true });
      } catch {
        // released between the two calls: try again
      }
    }
  }
  return false;
}
const locked = (file, lock) => fail(`${file} is locked by another process (${lock})`, 409);

/**
 * Runs fn holding `<file>.lock`, so two processes (two CLI calls, the CLI and the server) never write the same file
 * at once. A lock older than 10 s is left over from a process that died, and is taken over. The CLI waits blocking;
 * the server uses withLockAsync, which waits without stopping its other requests.
 */
export function withLock(file, fn) {
  const lock = file + '.lock',
    started = Date.now();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  while (!takeLock(lock)) {
    if (Date.now() - started > LOCK_WAIT) throw locked(file, lock);
    pause(5 + Math.random() * 20);
  }
  try {
    return fn();
  } finally {
    retry(() => fs.rmSync(lock, { force: true }));
  }
}
export async function withLockAsync(file, fn) {
  const lock = file + '.lock',
    started = Date.now();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  while (!takeLock(lock)) {
    if (Date.now() - started > LOCK_WAIT) throw locked(file, lock);
    await new Promise(ok => setTimeout(ok, 10 + Math.random() * 30));
  }
  try {
    return await fn();
  } finally {
    retry(() => fs.rmSync(lock, { force: true }));
  }
}

const stamp = (d = new Date()) =>
  d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15) + String(d.getMilliseconds()).padStart(3, '0');
export const HISTORY_MAX = 400;
// dragging on the plan saves on every gesture: one browser version after another keeps at most one every 2 minutes
const BROWSER_PAUSE = 120000;

const ORIGIN = /^[a-z]+$/;
/**
 * History of one file: history/<name>/<stamp>[-v<version>][-<origin>].json, where version and origin are those of the
 * version kept (who wrote it). The oldest version is never pruned, so the first state of a file can always come back.
 */
export function historyOf(dir) {
  const list = () =>
    fs.existsSync(dir)
      ? fs
          .readdirSync(dir)
          .filter(f => f.endsWith('.json'))
          .sort()
          .reverse()
      : [];
  return {
    dir,
    list,
    /** The file of a version: its file name, or v20 (or 20) for version 20. */
    find(which) {
      const w = String(which || ''),
        m = w.match(/^v?(\d+)$/);
      if (!m) return path.basename(w);
      const f = list().find(x => x.includes(`-v${Number(m[1])}-`) || x.endsWith(`-v${Number(m[1])}.json`));
      if (!f) throw fail(`no version ${Number(m[1])} in the history (see history)`, 404);
      return f;
    },
    read(which) {
      if (!which) throw fail('say which version: a file name or v<number> (see history)');
      const f = path.join(dir, this.find(which));
      if (!fs.existsSync(f)) throw fail(`no ${which} in the history (see history)`, 404);
      return readJson(f);
    },
    /** [{ file, at, version, origin, note }] of the newest `limit` versions. */
    entries(limit = Infinity) {
      return list()
        .slice(0, limit)
        .map(file => {
          const m = file.match(/^(\d{8})-(\d{6})\d*(?:-v(\d+))?(?:-([a-z]+))?\.json$/);
          let note = null;
          try {
            note = readJson(path.join(dir, file)).note || null;
          } catch {
            note = null;
          }
          return {
            file,
            at: m
              ? `${m[1].slice(0, 4)}-${m[1].slice(4, 6)}-${m[1].slice(6)} ${m[2].slice(0, 2)}:${m[2].slice(2, 4)}`
              : null,
            version: m && m[3] ? Number(m[3]) : null,
            origin: (m && m[4]) || null,
            note,
          };
        });
    },
    /**
     * Keeps a version before it is replaced. `origin` is who wrote that version, `writer` who replaces it:
     * a browser replacing a browser version keeps at most one every 2 minutes (a drag saves on every gesture).
     */
    keep(data, { origin = null, writer = null, always = false, version = null } = {}) {
      const who = ORIGIN.test(String(origin)) ? origin : null;
      if (!always && writer === 'browser' && who === 'browser') {
        const last = list()[0];
        if (
          last &&
          last.endsWith('-browser.json') &&
          Date.now() - fs.statSync(path.join(dir, last)).mtimeMs < BROWSER_PAUSE
        )
          return;
      }
      const name = `${stamp()}${version != null ? `-v${version}` : ''}${who ? `-${who}` : ''}.json`;
      writeJson(path.join(dir, name), data);
      const all = list().reverse(),
        extra = all.length - HISTORY_MAX;
      for (const f of all.slice(1, 1 + Math.max(0, extra))) fs.rmSync(path.join(dir, f), { force: true });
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
     * `ifVersion` refuses if someone wrote first (409). The previous version goes to the history; `note` says
     * what this change was, and `history` shows it.
     */
    change: (id, change, opts = {}) => withLock(fileS(id), () => changeNow(id, change, opts)),
    /** The same, waiting for the lock without blocking (for the server). */
    changeAsync: (id, change, opts = {}) => withLockAsync(fileS(id), () => changeNow(id, change, opts)),
    history: (id = api.defaultScenario()) => scenarioHistory(id).list(),
    /** The newest stored versions, with when, who and the note: [{ file, at, version, origin, note }]. */
    historyEntries: (id = api.defaultScenario(), limit = Infinity) => scenarioHistory(id).entries(limit),
    /**
     * Brings the items back from a version in the history (a file name, or v20). Photo links come back too, unless
     * keepPhotos: the answer says how many items had their links changed. A removed scenario comes back whole.
     */
    restore(id, file, { keepPhotos = false } = {}) {
      if (!file) throw fail('restore <version>: say which, a file name or v<number> (see history)');
      const old = scenarioHistory(id).read(file);
      if (!fs.existsSync(fileS(id)))
        return withLock(fileS(id), () => {
          if (fs.existsSync(fileS(id))) throw fail(`scenario ${id} came back meanwhile: try again`, 409);
          const version = (old.version || 0) + 1;
          writeJson(fileS(id), { ...old, version, updated: new Date().toISOString(), origin: 'restore' });
          return { version, changed: true, relinked: 0 };
        });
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
        { origin: 'restore', always: true, note: `back to version ${old.version ?? '?'}` },
      );
      return { ...r, relinked };
    },
    /** Copy of a scenario, to try a renovation without touching the original. */
    copy: (from, to, name) => withLock(fileS(checkNew(to)), () => copyNow(from, to, name)),
    copyAsync: (from, to, name) => withLockAsync(fileS(checkNew(to)), () => copyNow(from, to, name)),
    /** Changes the name the pages show for a scenario. */
    renameScenario(id, name) {
      const t = String(name || '').trim();
      if (!t || t.length > 80) throw fail('the name: some text, up to 80 characters');
      return api.change(id, c => void (c.name = t));
    },
    /** Takes a scenario away; it stays in its history, and `restore --scenario <id> v<n>` brings it back. */
    removeScenario(id) {
      if (id === api.defaultScenario())
        throw fail(
          `${id} is the default scenario: make another one the default first (house-set defaultScenario=<id>)`,
        );
      return withLock(fileS(id), () => {
        const { id: _id, ...data } = api.scenario(id);
        scenarioHistory(id).keep(data, { origin: data.origin, always: true, version: data.version });
        fs.rmSync(fileS(id));
        return { version: data.version, changed: true };
      });
    },
    /** Changes house.json in a synchronous function, with the same lock and history as a scenario. */
    changeHouse(change) {
      return withLock(houseFile, () => {
        const h = readHouse(),
          before = JSON.stringify(h);
        const r = change(h);
        if (JSON.stringify(h) === before) return { changed: false, r };
        if (h.format !== FORMAT) throw fail('format cannot change');
        houseHistory.keep(JSON.parse(before), { always: true });
        writeJson(houseFile, h);
        api.house = h;
        return { changed: true, r };
      });
    },
    houseHistory: () => houseHistory.list(),
    houseHistoryEntries: (limit = Infinity) => houseHistory.entries(limit),
    restoreHouse(file) {
      if (!file) throw fail('restore house <file>: say which version (see history house)');
      const old = houseHistory.read(file);
      return api.changeHouse(h => {
        for (const k of Object.keys(h)) delete h[k];
        Object.assign(h, old);
      });
    },
  };
  function changeNow(id, change, { ifVersion = null, origin = 'cli', always = false, note = null } = {}) {
    const c = api.scenario(id);
    if (ifVersion != null && c.version !== ifVersion)
      throw fail(`the scenario changed (version ${c.version}, you had ${ifVersion})`, 409);
    const before = JSON.stringify(c);
    const r = change(c);
    if (JSON.stringify(c) === before) return { version: c.version, changed: false, r };
    const { id: _id, ...old } = JSON.parse(before);
    scenarioHistory(id).keep(old, { origin: old.origin, writer: origin, always, version: old.version });
    c.version += 1;
    c.updated = new Date().toISOString();
    c.origin = origin;
    if (note) c.note = String(note).slice(0, 200);
    else delete c.note;
    const { id: _id2, ...data } = c;
    writeJson(fileS(id), data);
    return { version: c.version, changed: true, r };
  }
  function checkNew(to) {
    if (!isId(to)) throw fail('the new scenario id: lowercase letters, digits and hyphens');
    return to;
  }
  function copyNow(from, to, name) {
    if (fs.existsSync(fileS(to))) throw fail(`scenario ${to} already exists`);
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
  }
  return api;
}

/**
 * The config entry of a house: the id asked for, then FLOORPLAN3D_HOUSE, then the config's "default", then the only
 * house in it. With several houses and none of these, it is an error rather than a guess.
 */
export function pickHouse(cfg, id = null) {
  const ids = cfg.houses.map(x => x.id),
    want = id || process.env.FLOORPLAN3D_HOUSE || cfg.default || (ids.length === 1 ? ids[0] : null);
  if (!want)
    throw ids.length
      ? fail(`${ids.length} houses in ${cfg.file}: say which with --house (${ids.join(', ')}) or set "default" in it`)
      : fail(`no house in the config (${cfg.file}); use --folder or new-house`, 404);
  const c = cfg.houses.find(x => x.id === want);
  if (!c) {
    const near = suggest(String(want), ids);
    throw fail(`house ${want} is not in the config (${cfg.file})${near ? `; did you mean ${near}?` : ''}`, 404);
  }
  return c;
}

/** Opens from the config (see pickHouse), or the folder given. `configId` is the house's id in the config. */
export function openFromConfig({ folder, house, config } = {}) {
  if (folder) return Object.assign(open(path.resolve(folder)), { configId: null });
  const c = pickHouse(config || readConfig(), house);
  return Object.assign(open(c.folder), { configId: c.id });
}

// ---------- item operations (the CLI and the server share them) ----------

/** Turns a CLI "field=value" into the right type. Lists are comma separated; an empty value removes the field. */
export const valueOf = parseValue;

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

/** A window belongs to a room with walls that is in the scenario. */
function checkWindowRoom(c, item) {
  if (!item || item.type !== 'window' || item.room === undefined) return;
  const room = byId(c, item.room);
  if (!room) {
    const near = suggest(
      String(item.room),
      c.items.filter(r => TYPES[r.type] && TYPES[r.type].room).map(r => r.id),
    );
    throw fail(`${item.id}: room ${item.room} does not exist${near ? ` (did you mean ${near}?)` : ''}`);
  }
  if (!(TYPES[room.type] && TYPES[room.type].room))
    throw fail(
      `${item.id}: ${item.room} is ${TYPES[room.type] ? `a ${room.type}` : 'not a room'}, and a window needs a room with walls`,
    );
}

/** Stores (creates or replaces) a whole item, after checking every field. */
export function putItem(c, item) {
  if (!item || typeof item !== 'object' || !ITEM_ID.test(item.id || '')) throw fail('item without a valid id');
  const next = { id: item.id, ...cleanItem(item) };
  problems(checkItem(next));
  checkWindowRoom(c, next);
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
      throw fail(`a ${type} has no field "${k}"${fieldHint(k, allowed)}; fields: ${allowed.join(', ')}`);
    }
  const next = { ...r };
  for (const [k, v] of Object.entries(fields)) {
    if (k === 'id') continue;
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  problems(checkItem(next), fields.type ? null : new Set([...Object.keys(fields), 'x', 'y', 'w', 'h', 'room']));
  if ('room' in fields || 'type' in fields) checkWindowRoom(c, next);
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

/**
 * Sets a dotted path in a house (or a scenario's house settings). A number in the path is a position in a list
 * (surroundings.2.color); `append` adds the value to the end of the list at the path (house-set fences+={...}).
 * An undefined value removes the key, or the list entry. checkHouseChange then says whether the result is valid.
 */
export function setHousePath(h, dotted, value, { append = false } = {}) {
  const keys = String(dotted).split('.');
  if (!keys.every(k => /^[A-Za-z0-9_-]+$/.test(k))) throw fail(`invalid path: ${dotted}`);
  if (!HOUSE_KEYS.includes(keys[0]))
    throw fail(`house.json has no "${keys[0]}"${fieldHint(keys[0], HOUSE_KEYS)}; keys: ${HOUSE_KEYS.join(', ')}`);
  if (value !== undefined && !append) {
    if (POSITIVE.has(dotted) && !(typeof value === 'number' && value > 0))
      throw fail(`${dotted} must be a number above 0`);
    if (NUMBER.test(dotted) && typeof value !== 'number') throw fail(`${dotted} must be a number`);
    if (dotted === 'locale' && !LOCALES.includes(value)) throw fail(`locale: ${LOCALES.join(' or ')}`);
    if (/\.color$/.test(dotted) && !COLOR.test(String(value))) throw fail(`${dotted} must be a colour like #8a5a35`);
  }
  const at = (list, k, end) => {
    const i = /^\d+$/.test(k) ? Number(k) : -1;
    if (i < 0 || i > list.length - (end ? 0 : 1))
      throw fail(`${k} in ${dotted}: that list has ${list.length} entries (0 to ${list.length - 1})`);
    return i;
  };
  let o = h;
  for (const k of keys.slice(0, -1)) {
    if (Array.isArray(o)) {
      o = o[at(o, k, false)];
      if (!o || typeof o !== 'object') throw fail(`${k} in ${dotted} is not an object`);
      continue;
    }
    if (o[k] == null) o[k] = {};
    else if (typeof o[k] !== 'object') throw fail(`${k} in ${dotted} is not an object or a list`);
    o = o[k];
  }
  const last = keys[keys.length - 1];
  if (append) {
    if (value === undefined) throw fail(`${dotted}+= needs a value`);
    const key = Array.isArray(o) ? at(o, last, false) : last;
    if (o[key] == null) o[key] = [];
    if (!Array.isArray(o[key])) throw fail(`${dotted} is not a list: += adds to a list`);
    o[key].push(value);
    return;
  }
  if (Array.isArray(o)) {
    const i = at(o, last, value !== undefined);
    if (value === undefined) o.splice(i, 1);
    else o[i] = value;
    return;
  }
  if (value === undefined) delete o[last];
  else o[last] = value;
}

/** Refuses a change to the house settings that adds an error (checkHouse); errors that were there before stay allowed. */
export function checkHouseChange(before, after) {
  const was = new Set(
    checkHouse(before)
      .filter(p => p.level === 'error')
      .map(p => p.msg),
  );
  const now = checkHouse(after).filter(p => p.level === 'error' && !was.has(p.msg));
  if (now.length) throw fail(now.map(p => p.msg).join('; '));
}
