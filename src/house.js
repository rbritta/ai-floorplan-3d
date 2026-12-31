// Disk side of ai-floorplan-3d: reads and writes a house (a folder with house.json, scenarios/*.json and photos/).
// Every write holds a lock on the file, is atomic (tmp + rename) and keeps the previous version in history/.
// Used by the CLI and the server; nothing here knows about HTTP.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  FORMAT,
  ITEM_ID,
  COLOR,
  TYPES,
  HOUSE_KEYS,
  HOUSE_STAMP,
  LOCALES,
  toNumber,
  isInnerPath,
  isRoom,
  levelOf,
  index,
  checkItem,
  checkValue,
  checkHouse,
  fromOutline,
  cleanItem,
  fieldsOf,
  fieldHint,
  suggest,
  houseFor,
  HOUSE_ID,
  validate,
  buildLevels,
} from './core.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ID = HOUSE_ID;
export { ITEM_ID, LOCALES };
const isId = v => typeof v === 'string' && ID.test(v);

export function fail(msg, status = 400) {
  const e = new Error(msg);
  e.status = status;
  return e;
}

/** Local config (kept out of git): { port, houses: [{ id, folder }], default, allowedHosts, playwright, ffmpeg }. */
export const configPath = () => process.env.FLOORPLAN3D_CONFIG || defaultConfig();
/**
 * Beside the code in a clone of the repository; in the user's own folder when it came from npm, because an update
 * replaces everything under node_modules and the list of houses would go with it.
 */
export const defaultConfig = (root = ROOT, home = os.homedir()) =>
  root.split(/[\\/]/).includes('node_modules')
    ? path.join(home, '.ai-floorplan-3d', 'config.local.json')
    : path.join(root, 'config.local.json');
/**
 * With `lenient`, a default that is not one of the houses is left out instead of stopping: the commands that repair
 * the config (houses --default, new-house) still run.
 */
export function readConfig(file = configPath(), { lenient = false } = {}) {
  if (!fs.existsSync(file)) return { port: 3127, houses: [], file };
  const raw = readJson(file),
    dir = path.dirname(path.resolve(file));
  const bad = msg => fail(`${file}: ${msg}`);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw bad('the config is an object { houses: [...] }');
  if (raw.houses != null && !Array.isArray(raw.houses)) throw bad('houses is a list of { id, folder }');
  const seen = new Set();
  for (const [i, x] of (raw.houses || []).entries()) {
    if (!x || typeof x !== 'object') throw bad(`houses.${i} is { id, folder }`);
    if (!isId(x.id)) throw bad(`houses.${i}: the id ${JSON.stringify(x.id)} is lowercase letters, digits and hyphens`);
    if (typeof x.folder !== 'string' || !x.folder) throw bad(`house ${x.id} needs a folder`);
    if (seen.has(x.id)) throw bad(`house ${x.id} is in it twice`);
    seen.add(x.id);
  }
  if (
    raw.allowedHosts != null &&
    !(Array.isArray(raw.allowedHosts) && raw.allowedHosts.every(x => typeof x === 'string'))
  )
    throw bad('allowedHosts is a list of host names, such as ["plans.example.org"]');
  let problem = null;
  if (raw.default != null && !seen.has(raw.default)) {
    problem = `default is ${JSON.stringify(raw.default)}, which is not one of its houses (${[...seen].join(', ')}): houses --default <id> sets it`;
    if (!lenient) throw bad(problem);
  }
  // a relative folder is relative to the config file itself, and so is a tool given as a path
  const houses = (raw.houses || []).map(x => ({ ...x, folder: path.resolve(dir, x.folder) }));
  for (const k of ['playwright', 'ffmpeg', 'chrome'])
    if (typeof raw[k] === 'string' && (raw[k].startsWith('.') || /[\\/]/.test(raw[k])))
      raw[k] = path.resolve(dir, raw[k]);
  if (problem) {
    const rest = { ...raw };
    delete rest.default;
    return { port: 3127, ...rest, houses, file, problem: `${file}: ${problem}` };
  }
  return { port: 3127, ...raw, houses, file };
}

// ---------- files ----------

/**
 * The file at a relative path inside a folder, or null when it is not inside: no "..", no drive, and a link
 * (junction, symlink) that leads out of the folder counts as outside. A file that does not exist comes back as its
 * path, for the caller to say "not found".
 */
export function insideFolder(folder, rel) {
  if (!isInnerPath(rel)) return null;
  const f = path.resolve(folder, rel);
  let root;
  try {
    root = fs.realpathSync(folder);
  } catch {
    return null;
  }
  try {
    const real = fs.realpathSync(f);
    return real.startsWith(root + path.sep) ? real : null;
  } catch {
    return f.startsWith(path.resolve(folder) + path.sep) ? f : null;
  }
}

const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/**
 * Windows refuses a rename or a read for a moment while another process (an antivirus, a backup) has the file open:
 * try again, for about a second at most. It blocks, so it stays short.
 */
export function retry(fn) {
  for (let i = 0; ; i++) {
    try {
      return fn();
    } catch (e) {
      if (!BUSY.has(e.code) || i >= 20) throw e;
      pause(5 + i * 4);
    }
  }
}
/**
 * JSON.parse for the text of a file: a byte order mark at its start (an editor on Windows writes one) is not part of
 * the JSON.
 */
export const parseJson = text => JSON.parse(String(text).replace(/^\uFEFF/, ''));
/** A JSON file; one that does not parse is an error that names the file. */
export const readJson = file =>
  retry(() => {
    const text = fs.readFileSync(file, 'utf8');
    try {
      return parseJson(text);
    } catch (e) {
      throw fail(`${file} is not valid JSON: ${e.message}`, 500);
    }
  });
/**
 * A file written whole or not at all, text or bytes: under another name, then renamed. Windows refuses the rename for
 * a moment while someone reads the old file (the server sending it, an antivirus): tried again, and the other name
 * never stays behind.
 */
export function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    fs.writeFileSync(tmp, data);
    retry(() => fs.renameSync(tmp, file));
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}
export const writeJson = (file, data) => writeAtomic(file, JSON.stringify(data, null, 1) + '\n');

const LOCK_WAIT = 20000,
  lockWait = () =>
    Number(process.env.FLOORPLAN3D_LOCK_WAIT) > 0 ? Number(process.env.FLOORPLAN3D_LOCK_WAIT) * 1000 : LOCK_WAIT,
  // a lock written on another machine (a shared folder), whose process cannot be asked, is left over after this
  LOCK_STALE_ELSEWHERE = 120000;
const HOST = os.hostname();
/** The tokens of the locks this process holds now. */
const holding = new Set();
const alive = pid => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM'; // it exists, it is just not ours to signal
  }
};
const readLock = lock => {
  try {
    return JSON.parse(fs.readFileSync(lock, 'utf8'));
  } catch {
    return null; // being written, or an old empty lock
  }
};
/**
 * A lock left by a process that is gone: on this machine its pid no longer runs, or it is 2 minutes old (a write
 * takes milliseconds, and Windows gives a dead process's pid to new ones); elsewhere, 2 minutes old.
 */
function stale(lock, held) {
  const age = Date.now() - fs.statSync(lock).mtimeMs;
  // our own pid on a lock we do not hold: an earlier process that had the same number (a container restarted)
  if (held && held.host === HOST && Number.isInteger(held.pid))
    return (held.pid !== process.pid && !alive(held.pid)) || (age > LOCK_STALE_ELSEWHERE && !holding.has(held.token));
  return held ? age > LOCK_STALE_ELSEWHERE : age > 10000; // no owner written: give the writer 10 s
}
/**
 * Removes a lock found stale; false when another process is at it. The holder that was read may have finished and
 * gone in the meantime, and the lock be somebody else's by now: one process at a time looks again and removes it, and
 * only the very lock that was found stale. So a lock somebody holds is never taken away, not even for a moment.
 */
function clearStale(lock, held) {
  const guard = `${lock}.takeover`;
  try {
    fs.writeFileSync(guard, '', { flag: 'wx' });
  } catch (e) {
    if (e.code !== 'EEXIST' && !BUSY.has(e.code)) throw e;
    // it is there for a millisecond: an old one was left by a process that died right then
    if (Date.now() - fs.statSync(guard).mtimeMs > 10000) fs.rmSync(guard, { force: true });
    return false;
  }
  try {
    const now = readLock(lock);
    if ((now && now.token) === (held && held.token) && stale(lock, now)) fs.rmSync(lock, { force: true });
    return true;
  } finally {
    retry(() => fs.rmSync(guard, { force: true }));
  }
}
/**
 * One try at taking `<file>.lock`; returns the token written in it when taken. The lock says which process holds it:
 * one that is gone loses it at once, and one that still runs keeps it for two minutes (see stale: a write takes
 * milliseconds, and a pid may be a new process by then). `why.refused` is the error of a try the folder refused
 * while nobody held the lock.
 */
function takeLock(lock, why = {}) {
  const token = randomBytes(8).toString('hex');
  for (let i = 0; i < 3; i++) {
    try {
      fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, host: HOST, token, at: new Date().toISOString() }), {
        flag: 'wx',
      });
      holding.add(token);
      return token;
    } catch (e) {
      if (e.code !== 'EEXIST' && !BUSY.has(e.code)) throw e;
      why.refused = e.code !== 'EEXIST' && !fs.existsSync(lock) ? e : null;
      try {
        const held = readLock(lock);
        if (!stale(lock, held) || !clearStale(lock, held)) return null;
      } catch {
        // released or taken over between the calls: try again
      }
    }
  }
  return null;
}
/** Takes the lock away, if it is still ours. */
function dropLock(lock, token) {
  holding.delete(token);
  const held = readLock(lock);
  if (held && held.token !== token) return;
  retry(() => fs.rmSync(lock, { force: true }));
}
// not a conflict (nothing changed under you): busy, try again later
const locked = (file, lock) => fail(`${file} is busy: another process holds ${lock}; try again in a moment`, 423);
/**
 * Says when to stop waiting for a lock: after the whole wait (busy), or, when nobody holds it and the folder has
 * refused the lock file for 2 seconds on end (no permission, a read-only disk), at once with that error: waiting
 * would not help, and "busy, try again" would send a person or an agent round in circles.
 */
function lockWaiter(file, lock) {
  const started = Date.now();
  let refusedSince = 0;
  return why => {
    if (!why.refused) refusedSince = 0;
    else if (!refusedSince) refusedSince = Date.now();
    else if (Date.now() - refusedSince > 2000)
      throw fail(`cannot write in ${path.dirname(file)}: ${why.refused.code} (${why.refused.message})`, 500);
    if (Date.now() - started > lockWait()) throw locked(file, lock);
  };
}

/**
 * Runs fn holding `<file>.lock`, so two processes (two CLI calls, the CLI and the server) never write the same file
 * at once. A lock left by a process that died is taken over (see stale). The CLI waits blocking;
 * the server uses withLockAsync, which waits without stopping its other requests.
 */
export function withLock(file, fn) {
  const lock = file + '.lock',
    wait = lockWaiter(file, lock),
    why = {};
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let token;
  while (!(token = takeLock(lock, why))) {
    wait(why);
    pause(5 + Math.random() * 20);
  }
  try {
    return fn();
  } finally {
    dropLock(lock, token);
  }
}
/** The same, waiting with timers. `signal` (an AbortSignal) gives up before the lock is taken: nothing is written. */
export async function withLockAsync(file, fn, { signal = null } = {}) {
  const lock = file + '.lock',
    wait = lockWaiter(file, lock),
    why = {};
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const gaveUp = () => signal && signal.aborted && fail('the request went away before it could be saved', 499);
  let token;
  for (;;) {
    if (gaveUp()) throw gaveUp();
    if ((token = takeLock(lock, why))) break;
    wait(why);
    await new Promise(ok => setTimeout(ok, 10 + Math.random() * 30));
  }
  try {
    if (gaveUp()) throw gaveUp();
    return await fn();
  } finally {
    dropLock(lock, token);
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
      // a file name as history lists it, nothing else (no "..", no folder)
      if (!m) {
        if (!/^\d{8}-\d{6}\d{0,3}(-v\d+)?(-[a-z]+)?\.json$/.test(w))
          throw fail(`${w}: say v<number> or a file name as history lists it`, 404);
        return w;
      }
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
    /**
     * [{ file, version, origin, note, written, replaced }] of the newest `limit` versions: `written` is when that
     * version was saved and `replaced` when the next one took its place, both ISO times in UTC (with the Z).
     */
    entries(limit = Infinity) {
      return list()
        .slice(0, limit)
        .map(file => {
          const m = file.match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(\d{3})?(?:-v(\d+))?(?:-([a-z]+))?\.json$/);
          let data = null;
          try {
            data = readJson(path.join(dir, file));
          } catch {
            data = null;
          }
          return {
            file,
            version: m && m[8] ? Number(m[8]) : null,
            origin: (m && m[9]) || null,
            // a removed scenario's last version carries why it was removed
            note: (data && (data.removedBecause || data.note)) || null,
            written: (data && data.updated) || null,
            replaced: m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.${m[7] || '000'}Z` : null,
          };
        });
    },
    /** The highest version number in the history (0 when there is none). */
    maxVersion() {
      let n = 0;
      for (const f of list()) {
        const m = f.match(/-v(\d+)(?:-[a-z]+)?\.json$/);
        if (m) n = Math.max(n, Number(m[1]));
      }
      return n;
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
/**
 * The items of an overlay scenario on top of its base's: { id, removed: true } takes an item away, { id, change }
 * changes some fields of one (null removes a field), and a whole item is added (or replaces the base's item).
 * A change to an item the base no longer has is left out of what shows; the file keeps it (see changeNow), so it
 * applies again if the item comes back to the base.
 */
export function applyOverlay(baseItems, overlay) {
  const out = baseItems.map(i => ({ ...i })),
    at = new Map(out.map((i, n) => [i.id, n])),
    gone = new Set();
  for (const o of overlay || []) {
    if (!o || typeof o.id !== 'string') continue;
    const n = at.get(o.id);
    if (o.removed === true && !o.type) {
      if (n != null) gone.add(o.id);
    } else if (o.change && typeof o.change === 'object' && !o.type) {
      if (n == null) continue;
      for (const [k, v] of Object.entries(o.change))
        if (k !== 'id') {
          if (v === null) delete out[n][k];
          else out[n][k] = v;
        }
    } else if (n != null) {
      gone.delete(o.id);
      out[n] = { ...o };
    } else {
      at.set(o.id, out.length);
      out.push({ ...o });
    }
  }
  return out.filter(i => !gone.has(i.id));
}
/** What an overlay keeps: the difference between its base's items and its own, in the forms applyOverlay reads. */
export function diffOverlay(baseItems, items) {
  const base = new Map(baseItems.map(i => [i.id, i])),
    seen = new Set(),
    out = [];
  for (const i of items) {
    seen.add(i.id);
    const b = base.get(i.id);
    if (!b) {
      out.push(i);
      continue;
    }
    const change = {};
    for (const k of new Set([...Object.keys(b), ...Object.keys(i)]))
      if (k !== 'id' && JSON.stringify(b[k]) !== JSON.stringify(i[k])) change[k] = i[k] === undefined ? null : i[k];
    if (Object.keys(change).length) out.push({ id: i.id, change });
  }
  for (const b of baseItems) if (!seen.has(b.id)) out.push({ id: b.id, removed: true });
  return out;
}
/** A scenario as its file keeps it: an overlay's own changes, without what reading it worked out. */
function rawOf(c) {
  if (!c.overlay) return c;
  const { overlayItems, removedItems: _r, baseVersion: _b, ...rest } = c;
  return { ...rest, items: overlayItems || [] };
}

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
            ...(c.overlay ? { overlay: true } : {}),
            updated: c.updated || null,
          });
        } catch (e) {
          out.push({ id, name: id, version: 0, base: null, updated: null, error: e.message });
        }
      }
      // an overlay stands on its base: when that one is gone or cannot be read (or the chain goes round), the
      // overlay cannot be read either, and says so here instead of failing whoever goes through the list
      const by = Object.fromEntries(out.map(s => [s.id, s]));
      for (const s of out) {
        if (!s.overlay || s.error) continue;
        const seen = [s.id];
        for (let b = s.base; ; b = by[b].base) {
          const why = !b
            ? 'it has no base'
            : seen.includes(b)
              ? `its base goes round (${[...seen, b].join(' → ')})`
              : !by[b]
                ? `its base ${b} does not exist`
                : by[b].error
                  ? `its base ${b} cannot be read`
                  : null;
          if (why) s.error = `scenario ${s.id} is an overlay and ${why}`;
          if (why || !by[b].overlay) break;
          seen.push(b);
        }
      }
      const first = api.defaultScenario();
      return out.sort((a, b) => (a.id === first ? -1 : b.id === first ? 1 : a.id.localeCompare(b.id)));
    },
    /** { id, name, version, items, house?, ... } */
    scenario(id = api.defaultScenario(), seen = []) {
      const f = fileS(id);
      if (!fs.existsSync(f)) throw fail(`scenario ${id} does not exist`, 404);
      const c = readJson(f);
      c.id = id;
      c.items = Array.isArray(c.items) ? c.items : [];
      c.version = c.version || 0;
      if (c.overlay) {
        // an overlay keeps only what it changes: its items are its base's, with its changes on top
        if (!c.base || c.base === id || seen.includes(c.base))
          throw fail(`scenario ${id} is an overlay with no base to go on (base: ${c.base || 'none'})`, 500);
        if (!fs.existsSync(fileS(c.base)))
          throw fail(`scenario ${id} is an overlay of ${c.base}, which does not exist`, 500);
        const b = api.scenario(c.base, [...seen, id]);
        c.overlayItems = c.items;
        c.items = applyOverlay(b.items, c.overlayItems);
        const now = new Set(c.items.map(i => i.id));
        c.removedItems = b.items.filter(i => !now.has(i.id));
        c.baseVersion = b.version;
        // the base as it was read for these items (not listed, so it stays out of what is sent and written): a write
        // works out what the overlay keeps against this very base, not against one read a moment later
        Object.defineProperty(c, 'baseJson', { value: JSON.stringify(b.items), enumerable: false });
      }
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
    /** The same, waiting for the lock without blocking (for the server); `signal` gives up before writing. */
    changeAsync: (id, change, opts = {}) => withLockAsync(fileS(id), () => changeNow(id, change, opts), opts),
    history: (id = api.defaultScenario()) => scenarioHistory(id).list(),
    /** Scenarios that were removed and whose history is still there: [{ id, version }]. */
    removedScenarios() {
      if (!fs.existsSync(dirH)) return [];
      return fs
        .readdirSync(dirH)
        .filter(id => isId(id) && !fs.existsSync(fileS(id)))
        .map(id => ({ id, version: scenarioHistory(id).maxVersion() }))
        .filter(x => x.version > 0);
    },
    /** The newest stored versions, with when, who and the note: [{ file, at, version, origin, note }]. */
    historyEntries: (id = api.defaultScenario(), limit = Infinity) => scenarioHistory(id).entries(limit),
    /**
     * Brings the items back from a version in the history (a file name, or v20). Photo links stay as they are now,
     * unless withPhotos: then they come back too, and the answer says how many items had them changed.
     * A removed scenario comes back whole, under a version number it never had.
     */
    restore(id, file, { withPhotos = false, ifVersion = null, note = null, origin = 'restore' } = {}) {
      if (!file) throw fail('restore <version>: say which, a file name or v<number> (see history)');
      const H = scenarioHistory(id),
        old = H.read(file),
        why = `back to version ${old.version ?? '?'}` + (note ? `: ${note}` : '');
      if (!fs.existsSync(fileS(id)))
        return withLock(fileS(id), () => {
          if (fs.existsSync(fileS(id))) throw fail(`scenario ${id} came back meanwhile: try again`, 409);
          // an overlay is only the changes on top of its base: without the base it would be a scenario nobody can open
          if (old.overlay && !(isId(old.base) && fs.existsSync(fileS(old.base))))
            throw fail(
              `scenario ${id} is an overlay on ${old.base || 'a base it does not name'}, which is not there: bring ${old.base || 'it'} back first (restore --scenario ${old.base || '<base>'} v<n>)`,
              409,
            );
          const last = H.maxVersion();
          if (ifVersion != null && ifVersion !== last)
            throw fail(`scenario ${id} was removed at version ${last}, not ${ifVersion}`, 409);
          const version = last + 1,
            { removedBecause: _why, ...kept } = old;
          writeJson(fileS(id), {
            ...kept,
            version,
            updated: new Date().toISOString(),
            origin,
            note: why.slice(0, 200),
          });
          return { version, changed: true, relinked: 0, keptLinks: 0 };
        });
      let relinked = 0,
        keptLinks = 0;
      const r = api.change(
        id,
        c => {
          const now = index(c.items);
          const back = old.overlay
            ? applyOverlay(api.scenario(old.base || c.base).items, old.items || [])
            : old.items || [];
          const items = back.map(item => {
            const cur = now[item.id];
            const same = JSON.stringify((cur && cur.photos) || []) === JSON.stringify(item.photos || []);
            if (cur && !same) {
              if (!withPhotos) {
                keptLinks++;
                return { ...item, photos: cur.photos };
              }
              relinked++;
            }
            return item;
          });
          c.items = items.map(item => {
            if (item.photos && !item.photos.length) delete item.photos;
            return item;
          });
          if (old.house) c.house = old.house;
          else delete c.house;
          // what that version kept about items its base does not have now comes back with it
          if (c.overlay && old.overlay) c.overlayItems = old.items || [];
        },
        { origin, always: true, note: why, ifVersion, check: false },
      );
      return { ...r, relinked, keptLinks };
    },
    /** Copy of a scenario, to try a renovation without touching the original. */
    copy: (from, to, name, opts = {}) => withLock(fileS(checkNew(to)), () => copyNow(from, to, name, opts)),
    copyAsync: (from, to, name, opts = {}) =>
      withLockAsync(fileS(checkNew(to)), () => copyNow(from, to, name, opts), opts),
    /** Changes the name the pages show for a scenario. */
    renameScenario(id, name, opts = {}) {
      const t = String(name || '').trim();
      if (!t || t.length > 80) throw fail('the name: some text, up to 80 characters');
      return api.change(id, c => void (c.name = t), opts);
    },
    /** Takes a scenario away; it stays in its history, and `restore --scenario <id> v<n>` brings it back. */
    removeScenario(id, { ifVersion = null, note = null } = {}) {
      if (id === api.defaultScenario())
        throw fail(
          `${id} is the default scenario: make another one the default first (house-set defaultScenario=<id>)`,
        );
      const on = api.scenarios().filter(s => s.overlay && s.base === id);
      if (on.length)
        throw fail(
          `${on.map(s => s.id).join(', ')} ${on.length > 1 ? 'are overlays' : 'is an overlay'} on ${id}: remove ${on.length > 1 ? 'them' : 'it'} first`,
          409,
        );
      return withLock(fileS(id), () => {
        const { id: _id, ...data } = rawOf(api.scenario(id));
        if (ifVersion != null && data.version !== ifVersion)
          throw fail(`the scenario changed (version ${data.version}, you had ${ifVersion})`, 409);
        scenarioHistory(id).keep(note ? { ...data, removedBecause: String(note).slice(0, 200) } : data, {
          origin: data.origin,
          always: true,
          version: data.version,
        });
        fs.rmSync(fileS(id));
        return { version: data.version, changed: true };
      });
    },
    /**
     * Changes house.json in a synchronous function, with the same lock, version and history as a scenario.
     * `ifVersion` and `note` work as in change().
     */
    changeHouse(change, { ifVersion = null, note = null, origin = 'cli', check = true } = {}) {
      return withLock(houseFile, () => {
        const h = readHouse(),
          before = JSON.stringify(h),
          version = h.version || 0;
        if (ifVersion != null && version !== ifVersion)
          throw fail(`house.json changed (version ${version}, you had ${ifVersion})`, 409);
        const r = change(h);
        if (JSON.stringify(h) === before) return { version, changed: false, r, problems: [] };
        if (h.format !== FORMAT) throw fail('format cannot change');
        const old = JSON.parse(before);
        let problems = [];
        if (check) {
          // the same rules as a scenario change: a house setting that is invalid now is refused, a room the new lot
          // is too small for is refused, and any other error it brings to a scenario is saved and named
          checkHouseChange(old, h);
          for (const s of api.scenarios()) {
            let c;
            try {
              c = api.scenario(s.id);
            } catch {
              continue; // a scenario that does not read is not this change's doing
            }
            const was = errorKeys(validate(houseFor(old, c), c.items));
            for (const p of validate(houseFor(h, c), c.items))
              if (p.level === 'error' && !was.has(`${p.id} ${p.code}`)) problems.push({ ...p, scenario: s.id });
          }
          const big = problems.find(p => p.code === 'bigger-than-lot');
          if (big) throw fail(`${big.id} (scenario ${big.scenario}): ${big.msg}`);
        }
        houseHistory.keep(old, { origin: old.origin, always: true, version: old.version || 0 });
        h.version = version + 1;
        h.updated = new Date().toISOString();
        h.origin = origin;
        if (note) h.note = String(note).slice(0, 200);
        else delete h.note;
        writeJson(houseFile, h);
        api.house = h;
        return { version: h.version, changed: true, r, problems };
      });
    },
    houseHistory: () => houseHistory.list(),
    houseHistoryEntries: (limit = Infinity) => houseHistory.entries(limit),
    restoreHouse(file, { ifVersion = null, note = null } = {}) {
      if (!file) throw fail('restore house <version>: a file name or v<number> (see history house)');
      const old = houseHistory.read(file),
        written = new Set(HOUSE_STAMP.filter(k => k !== 'format'));
      return api.changeHouse(
        h => {
          for (const k of Object.keys(h)) if (!written.has(k)) delete h[k];
          for (const [k, v] of Object.entries(old)) if (!written.has(k)) h[k] = v;
        },
        {
          ifVersion,
          origin: 'restore',
          note: `back to version ${old.version ?? '?'}` + (note ? `: ${note}` : ''),
          check: false,
        },
      );
    },
  };
  function changeNow(id, change, { ifVersion = null, origin = 'cli', always = false, note = null, check = true } = {}) {
    const c = api.scenario(id),
      baseItems = c.overlay ? JSON.parse(c.baseJson) : null;
    if (ifVersion != null && c.version !== ifVersion)
      throw fail(`the scenario changed (version ${c.version}, you had ${ifVersion})`, 409);
    const before = JSON.stringify(c);
    const g = check
        ? guarded(x => houseFor(api.house, x), c, change)
        : { r: change(c), problems: [], insideChanged: [] },
      { r } = g;
    if (JSON.stringify(c) === before) return { version: c.version, changed: false, r, problems: [], insideChanged: [] };
    const { id: _id, ...old } = rawOf(JSON.parse(before));
    scenarioHistory(id).keep(old, { origin: old.origin, writer: origin, always, version: old.version });
    c.version += 1;
    c.updated = new Date().toISOString();
    c.origin = origin;
    if (note) c.note = String(note).slice(0, 200);
    else delete c.note;
    if (c.overlay) {
      // what the overlay says about an item its base does not have right now (removed there, perhaps to come back
      // with a restore) and that this change did not make anew stays as it was written: it is not this change's to
      // throw away
      const has = new Set(baseItems.map(i => i.id)),
        mine = new Set(c.items.map(i => i.id)),
        waiting = (c.overlayItems || []).filter(
          o =>
            o &&
            typeof o.id === 'string' &&
            !o.type &&
            (o.removed === true || (o.change && typeof o.change === 'object')) &&
            !has.has(o.id) &&
            !mine.has(o.id),
        );
      c.overlayItems = [...diffOverlay(baseItems, c.items), ...waiting];
    }
    const { id: _id2, ...data } = rawOf(c);
    writeJson(fileS(id), data);
    return { version: c.version, changed: true, r, problems: g.problems, insideChanged: g.insideChanged };
  }
  function checkNew(to) {
    if (!isId(to)) throw fail('the new scenario id: lowercase letters, digits and hyphens');
    return to;
  }
  // a scenario id used before (and removed) keeps its history: the copy goes on from its last version number,
  // so a version number never means two different things
  function copyNow(from, to, name, { note = null, ifVersion = null, overlay = false } = {}) {
    if (fs.existsSync(fileS(to))) throw fail(`scenario ${to} already exists`, 409);
    const c = api.scenario(from),
      before = scenarioHistory(to).maxVersion();
    // checked on the very copy it makes: what is copied is the version asked for
    if (ifVersion != null && c.version !== ifVersion)
      throw fail(`the scenario changed (version ${c.version}, you had ${ifVersion})`, 409);
    const now = new Date().toISOString();
    writeJson(fileS(to), {
      name: name || to,
      base: from,
      copiedAt: now,
      updated: now,
      version: before + 1,
      origin: 'copy',
      note: (`${overlay ? 'overlay on' : 'copy of'} ${from} v${c.version}` + (note ? `: ${note}` : '')).slice(0, 200),
      ...(c.house ? { house: c.house } : {}),
      ...(overlay ? { overlay: true, items: [] } : { items: c.items }),
    });
    return Object.assign(api.scenario(to), { reused: before > 0 ? before : null });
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
    if (k === 'id' || k === '__proto__' || same(item[k], base[k])) continue;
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
    // field by field: the same item with its keys in another order is the same item
    const { id: _a, ...now } = cleanItem(c.items[i]),
      { id: _b, ...was } = cleanItem(base);
    const keys = new Set([...Object.keys(now), ...Object.keys(was)]);
    if ([...keys].some(k => JSON.stringify(now[k]) !== JSON.stringify(was[k])))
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
/** Removes an item, and a room's windows with it (on the plan or off it): the ids removed, the item's first. */
export function removeWithWindows(c, id, base = null) {
  const r = removeItem(c, id, base),
    gone = [id];
  if (TYPES[r.type] && TYPES[r.type].room)
    for (const w of c.items.filter(x => x.type === 'window' && x.room === id)) gone.push(removeItem(c, w.id).id);
  return gone;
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
  // a new outline brings its own size, unless one is given with it: then it is stretched to that
  if (fields.points && !checkValue('points', fields.points) && fields.w === undefined && fields.h === undefined) {
    const o = fromOutline(fields.points),
      a = ((Number(next.rot) || 0) * Math.PI) / 180;
    Object.assign(next, { w: o.w, h: o.h, points: o.points });
    next.x += o.x * Math.cos(a) - o.y * Math.sin(a);
    next.y += o.x * Math.sin(a) + o.y * Math.cos(a);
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

// keys whose value is always text, wherever they are (a name of "2024" stays "2024")
const TEXT_KEY =
  /(^|\.)(name|id|notes|note|file|text|source|material|locale|defaultScenario|scenario|style|type|wall|ceiling|beam|color|gateColor|floors\.[A-Za-z0-9_-]+)$/;
/**
 * Text from the command line as the value for a path in house.json: numbers (2, 2,5, .5, 2e-1), true/false, [..] and
 * {..} are parsed, except at keys that hold text; the rest stays text.
 */
export function looseValue(text, dotted = '') {
  if (text === '') return undefined;
  const t = String(text).trim();
  // a material or a layer may be called wall, ceiling, name or color: what sits right under materials or layers is
  // always the entry itself ({ name, color, ... }), never text
  if (TEXT_KEY.test(dotted) && !/^(materials|layers)\.[^.]+$/.test(dotted)) return String(text);
  if (Number.isFinite(toNumber(t))) return toNumber(t);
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
export function setHousePath(h, dotted, value, { append = false, overlay = false } = {}) {
  const keys = String(dotted).split('.');
  if (!keys.every(k => /^[A-Za-z0-9_-]+$/.test(k) && !['__proto__', 'constructor', 'prototype'].includes(k)))
    throw fail(`invalid path: ${dotted}`);
  if (!HOUSE_KEYS.includes(keys[0]))
    throw fail(`house.json has no "${keys[0]}"${fieldHint(keys[0], HOUSE_KEYS)}; keys: ${HOUSE_KEYS.join(', ')}`);
  if (HOUSE_STAMP.includes(keys[0])) throw fail(`${keys[0]} is written by the tool on every change, not by hand`);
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
  // in a scenario's settings, removing means "not in this scenario": null hides the house's value
  if (value === undefined) {
    if (overlay) o[last] = null;
    else delete o[last];
  } else o[last] = value;
}

/** Refuses a change to the house settings that adds an error (checkHouse); errors that were there before stay allowed. */
const errorKeys = list => new Set(list.filter(p => p.level === 'error').map(p => `${p.id} ${p.code}`));
/**
 * Runs a change on a scenario and says what it did beyond itself: every item it touched must pass checkItem; an
 * error it brings (not one there before) is returned in `problems`, except a room bigger than the lot, which is a
 * size given in centimetres and is refused; `insideChanged` lists the untouched rooms whose inside measure changed
 * (a wall they share moved). The CLI and the server both write through here.
 */
function guarded(houseOf, c, change) {
  const insideOf = () => Object.assign({}, ...buildLevels(houseOf(c), c.items).map(b => b.inside));
  const was = errorKeys(validate(houseOf(c), c.items)),
    items = new Map(c.items.map(i => [i.id, JSON.stringify(i)])),
    before = JSON.stringify(c),
    inside = insideOf(),
    r = change(c);
  if (JSON.stringify(c) === before) return { r, problems: [], insideChanged: [] };
  const touched = c.items.filter(i => items.get(i.id) !== JSON.stringify(i));
  for (const i of touched) {
    const p = checkItem(i);
    if (p.length) throw fail(`${i.id}: ${p.map(q => q.msg).join('; ')}`);
  }
  const problems = validate(houseOf(c), c.items).filter(p => p.level === 'error' && !was.has(`${p.id} ${p.code}`));
  const big = problems.find(p => p.code === 'bigger-than-lot');
  if (big) throw fail(`${big.id}: ${big.msg}`);
  const now = insideOf(),
    mine = new Set(touched.map(i => i.id)),
    same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const insideChanged = Object.keys(now)
    .filter(id => !mine.has(id) && inside[id] && now[id] && !same(inside[id], now[id]))
    .map(id => ({ id, was: inside[id], now: now[id] }));
  return { r, problems, insideChanged };
}

export function checkHouseChange(before, after) {
  const was = new Set(
    checkHouse(before)
      .filter(p => p.level === 'error')
      .map(p => p.msg),
  );
  const now = checkHouse(after).filter(p => p.level === 'error' && !was.has(p.msg));
  if (now.length) throw fail(now.map(p => p.msg).join('; '));
}
