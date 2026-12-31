// Server of ai-floorplan-3d: serves the plan editor and the 3D view of each house in the config and stores what the browser changes.
// Listens on 127.0.0.1 only, and answers only to the host names it knows (loopback, plus `allowedHosts` in the config),
// so a web page elsewhere cannot reach it through DNS rebinding. Everything of a house lives under /h/<house>/ with
// relative URLs, so it works behind a reverse proxy under any prefix.
// The header `x-floorplan-readonly` (set by the proxy) makes the house view-only: any value but "0" counts, so a proxy
// that sends it twice ("0, 1") or as "true" never opens writing by mistake.
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, open, readConfig, fail, ID, ITEM_ID, mergeItem, removeWithWindows, insideFolder } from './house.js';
import { esc } from './core.js';
import { PAGE_CSP, SHARED_FILES } from './export.js';
import { readCatalog } from './photos.js';
import { readModels } from './models.js';
import { addTake, listVideos, removeVideo, videoFile, videoQueue, sweep } from './videos.js';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4',
};
// what a page may load and run: its own files. frame-ancestors only counts in a header, so it is added here
const CSP = `${PAGE_CSP}; frame-ancestors 'self'`;
const APP = path.join(ROOT, 'app'),
  SRC = path.join(ROOT, 'src');
// app files the browser may ask for (the core comes from src/)
/** A short stamp of the page code (app/ and the shared src files): it changes when any of them changes. */
function codeStamp() {
  const h = crypto.createHash('sha1');
  for (const dir of [APP, SRC])
    for (const f of fs.readdirSync(dir).sort())
      if (/\.(js|html)$/.test(f) && (dir === APP || SHARED_FILES.includes(f)))
        h.update(f).update(fs.readFileSync(path.join(dir, f)));
  return h.digest('hex').slice(0, 12);
}
/**
 * The code of the pages with that stamp in the address of each script (`3d.js?v=...`): a browser or a proxy that keeps
 * a script longer than told (Cloudflare turns `no-cache` into hours) still asks for the new one.
 */
function stampedCode(f) {
  const v = codeStamp(),
    text = fs.readFileSync(f, 'utf8');
  return f.endsWith('.html')
    ? text.replace(/(<script\b[^>]*\bsrc=")([\w-]+\.js)"/g, `$1$2?v=${v}"`)
    : text.replace(/(\bfrom\s*'\.\/[\w-]+\.js)'/g, `$1?v=${v}'`);
}
const FROM_APP =
  /^(plan\.html|3d\.html|plan\.js|3d\.js|data\.js|strings\.js|layers\.js|record\.js|guides\.js|vendor\/[A-Za-z0-9_.-]+\.(js|txt))$/;
// house folders that may be served: images and models, any file name without control characters
// eslint-disable-next-line no-control-regex -- the control characters are what it refuses
const FROM_HOUSE = /^(photos|base|models|textures)\/[^\0-\x1f\\]+\.(jpg|jpeg|png|webp|glb)$/i;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1']);

/** Host name of a Host header, without the port; IPv6 without brackets. */
export const hostName = h => {
  const t = String(h || '')
    .trim()
    .toLowerCase();
  if (t.startsWith('[')) return t.slice(1, t.indexOf(']'));
  return t.replace(/:\d+$/, '');
};

/** A message for the browser: a path of this machine goes as its last name only (current.json, not C:\\Users\\...). */
export const withoutPaths = (m, roots = []) => {
  let s = String(m);
  // the folders known here go first, whole and in either spelling of the slashes: a folder with a space in its name
  // (a user folder named "Jane Doe") is not one word, and what would be left of it is the person's name
  for (const r of [...roots, os.homedir(), os.tmpdir()]
    .filter(r => typeof r === 'string' && r.length > 3)
    .map(r => r.replace(/[\\/]+$/, ''))
    .sort((a, b) => b.length - a.length))
    s = s.replace(
      new RegExp(
        r
          .split(/[\\/]+/)
          .map(x => x.replace(/[.*+?^${}()|[\]]/g, '\\$&'))
          .join('[\\\\/]+') + '([\\\\/]+)?',
        'gi',
      ),
      (m, inside, at, all) => {
        const rest = all.slice(at + m.length);
        // what is in the folder, or the folder itself where the text goes on to something else: the folder goes.
        // Where its name only begins another (".../beach old/x.json" for the folder "beach", ".../homes" for "h")
        // it is that other folder that is named: its parents go, as for any path, and its own name stays whole
        const goesOn =
          !inside && (/^[^\s"'`)\]:,;.]/.test(rest) || /^\.[^\s]/.test(rest) || /^[^\S\n]+[^\s"']*[\\/]/.test(rest));
        return goesOn ? m.split(/[\\/]+/).pop() : '';
      },
    );
  return s.replace(/(?:[A-Za-z]:)?(?:[\\/][^\s"'\\/:]+)*[\\/]([^\s"'\\/:]+)/g, (p, last) =>
    /^(?:[A-Za-z]:)?[\\/]/.test(p) && /[\\/].*[\\/]/.test(p) ? last : p,
  );
};
/** The errors a write brought (saved all the same), for the page to say. */
const said = r =>
  r.problems && r.problems.length ? { problems: r.problems.map(p => ({ id: p.id, code: p.code, msg: p.msg })) } : {};
/** What a page sends to change an item: the id, and the item as it last saw it (null when it creates one). */
function checkChange(id, o) {
  if (typeof id !== 'string' || !ITEM_ID.test(id)) throw fail('an item id: letters, digits, "-" and "_"');
  if (o.item != null && (typeof o.item !== 'object' || Array.isArray(o.item))) throw fail(`${id}: item is an object`);
  if (o.base !== undefined && o.base !== null && (typeof o.base !== 'object' || Array.isArray(o.base)))
    throw fail('base is the item as the page last saw it');
  // the page always says what it saw: null to create, the item as it read it to change or remove
  if (o.base === undefined)
    throw fail(`${id}: say which version you change (base: the item as you read it, or null to create)`, 409);
}
/**
 * One change from a page, inside the scenario's lock: item null removes (a room takes its windows with it). The page
 * says which version it removes: one it never saw (changed or new elsewhere) stays. Only the fields the page changed
 * are written. { item, removed: [ids] }.
 */
function applyChange(c, id, item, base) {
  if (item == null) {
    if (!c.items.some(x => x.id === id)) {
      if (base) throw fail(`${id} was removed meanwhile`, 409);
      return { item: null, removed: [] };
    }
    if (!base) throw fail(`${id}: say which version you remove (base): reload`, 409);
    return { item: null, removed: removeWithWindows(c, id, base) };
  }
  return { item: mergeItem(c, id, { ...item, id }, base), removed: [] };
}

/**
 * `videos`: make the videos of the takes the pages send (the server that `serve` starts); a server without it keeps
 * the takes for later.
 */
export function createServer({ config = readConfig(), videos = false, watchAgain = 5000 } = {}) {
  // the config is read again when its file changes: a house created with new-house shows up without a restart
  let cfg = config,
    seen = 0;
  const current = () => {
    if (config.file && fs.existsSync(config.file)) {
      const m = fs.statSync(config.file).mtimeMs;
      if (m !== seen) {
        seen = m;
        try {
          cfg = readConfig(config.file);
        } catch (e) {
          console.error('[ai-floorplan-3d] config:', e.message);
        }
      }
    }
    return cfg;
  };
  if (config.file && fs.existsSync(config.file)) seen = fs.statSync(config.file).mtimeMs;
  const allowed = () => new Set([...LOOPBACK, ...(current().allowedHosts || []).map(hostName)]);
  // reads the house again on every request: the CLI may have changed house.json
  const house = id => {
    if (!ID.test(id)) throw fail('invalid house', 404);
    const c = current().houses.find(x => x.id === id);
    if (!c) throw fail('house not found', 404);
    return open(c.folder);
  };
  /** The folders an error may name: those of every house in the config, and the package's own. */
  const folders = () => {
    try {
      return [...current().houses.map(x => x.folder), ROOT];
    } catch {
      return [ROOT];
    }
  };
  // live updates: each scenario has its listening browsers; fs.watch also catches what the CLI writes
  const listeners = new Map(),
    watching = new Map(); // house id -> { folder, mark, ws, dead }
  const notify = (hid, sid) => {
    const k = hid + '/' + sid,
      l = listeners.get(k);
    if (!l || !l.size) return;
    let v = 0;
    try {
      v = house(hid).scenario(sid).version;
    } catch {
      return;
    }
    for (const res of l) res.write(`data: ${JSON.stringify({ version: v })}\n\n`);
  };
  // house.json changed (the CLI's house-set, base, material): every page of that house reads it again
  const notifyHouse = hid => {
    let v = 0;
    try {
      v = house(hid).house.version || 0;
    } catch {
      return;
    }
    for (const [k, l] of listeners)
      if (k.startsWith(hid + '/')) for (const res of l) res.write(`data: ${JSON.stringify({ house: v })}\n\n`);
  };
  // which folders are watched, as the disk tells them apart: one deleted and made again (a checkout, a backup put
  // back) is another folder, and the watcher of the old one has gone quiet without a word
  const markOf = folder => {
    try {
      return [folder, path.join(folder, 'scenarios')]
        .map(d => fs.statSync(d))
        .map(s => `${s.ino}:${s.birthtimeMs}`)
        .join(' ');
    } catch {
      return null;
    }
  };
  const unwatch = hid => {
    for (const w of (watching.get(hid) || { ws: [] }).ws)
      try {
        w.close();
      } catch {
        // gone already
      }
    watching.delete(hid);
  };
  /** Watches the folder of a house; true when it began to (again): the house moved in the config, or came back. */
  const watch = hid => {
    const folder = house(hid).folder,
      mark = markOf(folder),
      now = watching.get(hid);
    if (now && !now.dead && now.folder === folder && now.mark === mark) return false;
    unwatch(hid);
    const t = {},
      ws = [],
      entry = { folder, mark, ws, dead: mark == null };
    watching.set(hid, entry);
    if (entry.dead) return false;
    try {
      ws.push(
        fs.watch(path.join(folder, 'scenarios'), (ev, f) => {
          if (!f || !f.endsWith('.json')) return;
          const sid = f.slice(0, -5);
          clearTimeout(t[sid]);
          t[sid] = setTimeout(() => {
            notify(hid, sid);
            // an overlay shows its base's items: a change to the base is a change to it
            const on = (sc, seen) => {
              for (const s of sc)
                if (s.overlay && s.base === seen.at(-1) && !seen.includes(s.id)) {
                  notify(hid, s.id);
                  on(sc, [...seen, s.id]);
                }
            };
            try {
              on(house(hid).scenarios(), [sid]);
            } catch {
              // the scenarios folder cannot be read now: the next change tells them
            }
          }, 80);
        }),
      );
      ws.push(
        fs.watch(folder, (ev, f) => {
          if (f !== 'house.json') return;
          clearTimeout(t[' house']);
          t[' house'] = setTimeout(() => notifyHouse(hid), 80);
        }),
      );
      for (const w of ws) w.on('error', () => (entry.dead = true));
    } catch {
      // no live updates for this house (a folder that cannot be watched): the pages still load and save
      entry.dead = true;
    }
    return !entry.dead;
  };
  // a page stays open while the folder of its house goes and comes back, or moves in the config: every few seconds
  // the houses someone listens to are looked at, watched again when needed, and their pages told to read again
  const tend = setInterval(() => {
    const open = new Set([...listeners].filter(([, l]) => l.size).map(([k]) => k.slice(0, k.indexOf('/'))));
    for (const hid of open)
      try {
        if (!watch(hid)) continue;
        notifyHouse(hid);
        for (const k of listeners.keys()) if (k.startsWith(hid + '/')) notify(hid, k.slice(hid.length + 1));
      } catch {
        // the house is not in the config now
      }
  }, watchAgain);
  tend.unref();

  const reply = (res, st, body, type = MIME['.json'], extra = {}) => {
    res.writeHead(st, {
      'content-type': type,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin',
      'content-security-policy': CSP,
      ...extra,
    });
    res.end(Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body));
  };
  // private: a proxy in front (a tunnel, a CDN) must not keep a copy, which it would hand to who has not signed in
  const file = (res, f, cache = 'private, no-cache', read = fs.readFileSync) => {
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) throw fail('not found', 404);
    reply(res, 200, read(f), MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', {
      'cache-control': cache,
    });
  };
  const code = (res, f) => file(res, f, undefined, /[\\/]vendor[\\/]/.test(f) ? undefined : stampedCode);
  /** A write comes from a page of this server: another origin is refused. */
  const sameOrigin = req => {
    const host = String(req.headers.host || ''),
      origin = String(req.headers.origin || '');
    if (origin && origin !== `https://${host}` && origin !== `http://${host}`) {
      req.resume();
      throw fail('origin not allowed', 403);
    }
  };
  const body = async (req, limit = 512 * 1024) => {
    sameOrigin(req);
    if (!/^application\/json(?:;|$)/i.test(String(req.headers['content-type'] || ''))) {
      req.resume();
      throw fail('send JSON', 415);
    }
    // too large is said with a 413 the page can read: the rest of the body is let through unread instead of cutting
    // the connection, which a page takes for a bad network and sends again
    if (Number(req.headers['content-length']) > limit) {
      req.resume();
      throw fail('request too large', 413);
    }
    const bytes = await new Promise((ok, ko) => {
      const parts = [];
      let size = 0,
        over = false;
      req.on('data', t => {
        size += t.length;
        if (over) {
          // far past the limit and still coming: not worth reading to the end
          if (size > limit * 64) req.destroy();
        } else if (size > limit) {
          over = true;
          parts.length = 0;
          ko(fail('request too large', 413));
        } else parts.push(t);
      });
      req.on('end', () => over || ok(Buffer.concat(parts)));
      req.on('error', ko);
      req.on('close', () => ko(fail('the request went away', 499)));
    });
    let o;
    try {
      o = JSON.parse(bytes.toString('utf8') || '{}');
    } catch {
      throw fail('invalid JSON');
    }
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw fail('send a JSON object');
    return o;
  };

  // the videos: one made at a time; what was waiting when the server stopped starts again
  const VQ = videos ? videoQueue({ config: current }) : null;
  if (VQ) for (const c of current().houses) VQ.add(c.id);
  /** A video, in pieces when the player asks for a range (to seek). */
  const stream = (req, res, f) => {
    if (!f || !fs.existsSync(f)) throw fail('not found', 404);
    const size = fs.statSync(f).size,
      m = String(req.headers.range || '').match(/^bytes=(\d*)-(\d*)$/);
    const head = { 'content-type': MIME['.mp4'], 'accept-ranges': 'bytes', 'cache-control': 'private, no-cache' };
    // a player that goes away mid file (it seeks, the tab closes) lets go of the file: pipe alone would keep it open
    const send = range => {
      const s = fs.createReadStream(f, range);
      s.on('error', () => res.destroy());
      res.on('close', () => s.destroy());
      return s.pipe(res);
    };
    if (!m || (m[1] === '' && m[2] === '')) {
      res.writeHead(200, { ...head, 'content-length': size });
      return req.method === 'HEAD' ? res.end() : send();
    }
    let a = m[1] === '' ? size - Number(m[2]) : Number(m[1]),
      b = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
    a = Math.max(0, a);
    if (a > b || a >= size) {
      res.writeHead(416, { 'content-range': `bytes */${size}` });
      return res.end();
    }
    res.writeHead(206, { ...head, 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': b - a + 1 });
    return req.method === 'HEAD' ? res.end() : send({ start: a, end: b });
  };

  // writes still waiting for a lock give up when their client goes away or the server closes: nothing is written
  // after the page was told it failed
  const pending = new Set();
  const srv = http.createServer(async (req, res) => {
    const gone = new AbortController();
    pending.add(gone);
    res.on('close', () => {
      pending.delete(gone);
      if (!res.writableFinished) gone.abort();
    });
    try {
      if (!allowed().has(hostName(req.headers.host))) {
        req.resume();
        return reply(res, 421, {
          error: `unknown host ${hostName(req.headers.host) || '(none)'}: add it to allowedHosts in the config`,
        });
      }
      let p, url;
      try {
        url = new URL(req.url, 'http://localhost');
        p = decodeURIComponent(url.pathname);
      } catch {
        throw fail('bad address', 400);
      }
      const ro = req.headers['x-floorplan-readonly'],
        readOnly =
          ro !== undefined &&
          String(ro)
            .split(',')
            .some(v => v.trim() !== '0');
      if (p === '/' && req.method === 'GET') {
        const l = current()
          .houses.map(c => `<li><a href="h/${esc(c.id)}/">${esc(c.id)}</a></li>`)
          .join('');
        return reply(
          res,
          200,
          `<!DOCTYPE html><meta charset="utf-8"><title>ai-floorplan-3d</title><h1>ai-floorplan-3d</h1><ul>${l || '<li>No house in the config</li>'}</ul>`,
          MIME['.html'],
        );
      }
      const m = p.match(/^\/h\/([a-z0-9-]+)(\/.*)?$/);
      if (!m) throw fail('not found', 404);
      const hid = m[1],
        rest = (m[2] || '').replace(/^\//, ''),
        H = house(hid);
      if (!m[2]) {
        res.writeHead(308, { location: `${hid}/` });
        return res.end();
      }

      if (req.method === 'GET' || req.method === 'HEAD') {
        if (rest === '') {
          res.writeHead(303, { location: 'plan.html' });
          return res.end();
        }
        if (SHARED_FILES.includes(rest)) return code(res, path.join(SRC, rest));
        if (FROM_APP.test(rest)) return code(res, path.join(APP, rest));
        if (rest === 'house.json') return reply(res, 200, H.house);
        if (rest === 'photos/photos.json') return reply(res, 200, readCatalog(H.folder));
        if (rest === 'models/models.json') return reply(res, 200, readModels(H.folder));
        if (FROM_HOUSE.test(rest) && !rest.split('/').some(s => s === '..' || s === '.')) {
          const f = insideFolder(H.folder, rest);
          if (!f) throw fail('not found', 404);
          // the aerial photo can be replaced under the same name: always asked again; photos keep their names
          return file(res, f, rest.startsWith('base/') ? undefined : 'private, max-age=86400');
        }
        let q;
        // the page gets no path of this machine: not the file's, and not one inside the error of a video that failed
        if (rest === 'api/videos')
          return reply(res, 200, {
            videos: listVideos(H.folder).map(({ file: _, pid: __, ...v }) =>
              v.error ? { ...v, error: withoutPaths(v.error, folders()) } : v,
            ),
          });
        if ((q = rest.match(/^api\/videos\/([a-z0-9-]+)\.mp4$/))) return stream(req, res, videoFile(H.folder, q[1]));
        if (rest === 'api/house')
          return reply(res, 200, {
            house: H.house,
            photos: readCatalog(H.folder).photos,
            models: readModels(H.folder).models,
            scenarios: H.scenarios(),
            defaultScenario: H.defaultScenario(),
            readOnly,
          });
        if ((q = rest.match(/^api\/scenarios\/([a-z0-9-]+)$/))) return reply(res, 200, H.scenario(q[1]));
        if ((q = rest.match(/^api\/events\/([a-z0-9-]+)$/))) {
          H.scenario(q[1]);
          watch(hid);
          res.writeHead(200, {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-store',
            'x-accel-buffering': 'no',
            connection: 'keep-alive',
          });
          // the code of the pages as served now: an open page that sees it change (the server came back with new
          // code) loads itself again
          res.write(`: ok\n\nevent: code\ndata: ${codeStamp()}\n\n`);
          const k = hid + '/' + q[1];
          if (!listeners.has(k)) listeners.set(k, new Set());
          listeners.get(k).add(res);
          const alive = setInterval(() => res.write(': ping\n\n'), 25000);
          req.on('close', () => {
            clearInterval(alive);
            listeners.get(k).delete(res);
          });
          return;
        }
        throw fail('not found', 404);
      }

      if (['PUT', 'DELETE', 'POST'].includes(req.method)) {
        if (readOnly) {
          req.resume();
          throw fail('view only', 403);
        }
        let q;
        // several items in one write, all or nothing: a room and the doors it carried, so a conflict on one never
        // leaves the others half saved
        if ((q = rest.match(/^api\/scenarios\/([a-z0-9-]+)\/items$/)) && req.method === 'POST') {
          const o = await body(req);
          if (!Array.isArray(o.changes) || !o.changes.length || o.changes.length > 500)
            throw fail('send { changes: [{ id, item or null, base }] }');
          for (const ch of o.changes) checkChange(ch && ch.id, ch || {});
          const items = {},
            removed = [];
          const r = await H.changeAsync(
            q[1],
            c => {
              for (const ch of o.changes) {
                const x = applyChange(c, ch.id, ch.item ?? null, ch.base);
                if (x.item) items[ch.id] = x.item;
                removed.push(...x.removed);
              }
            },
            { origin: 'browser', always: o.changes.some(ch => ch.item == null), signal: gone.signal },
          );
          return reply(res, 200, { ok: true, version: r.version, items, removed, ...said(r) });
        }
        if ((q = rest.match(/^api\/scenarios\/([a-z0-9-]+)\/items\/([A-Za-z0-9_-]+)$/)) && ITEM_ID.test(q[2])) {
          if (req.method === 'POST') throw fail('method not allowed', 405);
          const o = await body(req),
            id = q[2];
          if (req.method === 'PUT' && (!o.item || typeof o.item !== 'object' || Array.isArray(o.item)))
            throw fail('send { item }');
          checkChange(id, o);
          let x = null;
          const r = await H.changeAsync(
            q[1],
            c => {
              x = applyChange(c, id, req.method === 'DELETE' ? null : o.item, o.base);
            },
            { origin: 'browser', always: req.method === 'DELETE', signal: gone.signal },
          );
          return reply(res, 200, { ok: true, version: r.version, item: x.item, removed: x.removed, ...said(r) });
        }
        if (req.method === 'DELETE' && (q = rest.match(/^api\/videos\/([a-z0-9-]+)$/))) {
          sameOrigin(req);
          req.resume();
          if (VQ) await VQ.cancel(q[1]);
          if (!removeVideo(H.folder, q[1])) throw fail('not found', 404);
          return reply(res, 200, { ok: true });
        }
        if (req.method === 'POST' && rest === 'api/videos') {
          const o = await body(req, 8 * 1024 * 1024);
          const id = addTake(H.folder, o.take);
          if (VQ) VQ.add(hid);
          return reply(res, 201, { ok: true, id });
        }
        if (req.method === 'POST' && rest === 'api/scenarios') {
          const o = await body(req);
          const c = await H.copyAsync(
            String(o.from || H.defaultScenario()),
            String(o.id || ''),
            o.name ? String(o.name).slice(0, 80) : '',
            { signal: gone.signal },
          );
          return reply(res, 201, { ok: true, id: c.id, version: c.version });
        }
        throw fail('not found', 404);
      }
      throw fail('method not allowed', 405);
    } catch (e) {
      const st = e.status || 500;
      if (st >= 500) console.error('[ai-floorplan-3d]', e.stack || e.message);
      // a server error stays in the log: its text can hold paths of this machine
      if (!res.headersSent)
        reply(res, st, {
          error: st >= 500 ? 'server error (see the server log)' : withoutPaths(e.message, folders()),
        });
      else res.end();
    }
  });
  // closing the server releases what keeps the process alive: the fs.watch handles and the live connections
  srv.on('close', () => {
    if (VQ) VQ.stop();
    for (const g of pending) g.abort();
    clearInterval(tend);
    for (const hid of [...watching.keys()]) unwatch(hid);
    for (const l of listeners.values()) for (const r of l) r.end();
  });
  const close = srv.close.bind(srv);
  srv.close = cb => {
    for (const g of pending) g.abort();
    for (const l of listeners.values()) for (const r of l) r.end();
    srv.closeAllConnections?.();
    return close(cb);
  };
  return srv;
}

export function serve({ config = readConfig(), port } = {}) {
  const pt = port ?? config.port ?? 3127;
  const s = createServer({ config, videos: true });
  // videos older than 7 days go away, also while the server keeps running
  const clean = () => {
    for (const c of config.houses)
      try {
        sweep(c.folder);
      } catch {
        /* a folder that went away */
      }
  };
  clean();
  setInterval(clean, 3600000).unref();
  return new Promise((ok, ko) => {
    s.on('error', e =>
      ko(
        e.code === 'EADDRINUSE' ? fail(`port ${pt} is in use (another serve?): stop it, or serve --port <another>`) : e,
      ),
    );
    s.listen(pt, '127.0.0.1', () => {
      console.log(
        `[ai-floorplan-3d] listening on http://127.0.0.1:${s.address().port} (${config.houses.map(c => c.id).join(', ') || 'no houses'})`,
      );
      ok(s);
    });
  });
}
