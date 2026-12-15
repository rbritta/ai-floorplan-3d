// Server of ai-floorplan-3d: serves the plan editor and the 3D view of each house in the config and stores what the browser changes.
// Listens on 127.0.0.1 only. Everything of a house lives under /h/<house>/ with relative URLs, so it works behind a
// reverse proxy under any prefix.
// The header `x-floorplan-readonly: 1` (set by the proxy) makes the house view-only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, open, readConfig, fail, ID, ITEM_ID, putItem, removeItem } from './house.js';
import { readCatalog } from './photos.js';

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
};
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";
const APP = path.join(ROOT, 'app'),
  SRC = path.join(ROOT, 'src');
// app files the browser may ask for (the core comes from src/)
const FROM_APP = /^(plan\.html|3d\.html|plan\.js|3d\.js|data\.js|strings\.js|vendor\/[A-Za-z0-9_.-]+\.(js|txt))$/;
// house folders that may be served
const FROM_HOUSE = /^(photos|base|models)\/[A-Za-z0-9_ .\/-]+\.(jpg|jpeg|png|webp|glb)$/i;

export function createServer({ config = readConfig() } = {}) {
  // reads the house again on every request: the CLI may have changed house.json
  const house = id => {
    if (!ID.test(id)) throw fail('invalid house', 404);
    const c = config.houses.find(x => x.id === id);
    if (!c) throw fail('house not found', 404);
    return open(c.folder);
  };
  // live updates: each scenario has its listening browsers; fs.watch also catches what the CLI writes
  const listeners = new Map(),
    watching = new Map();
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
  const watch = hid => {
    if (watching.has(hid)) return;
    const dir = path.join(house(hid).folder, 'scenarios'),
      t = {};
    try {
      watching.set(
        hid,
        fs.watch(dir, (ev, f) => {
          if (!f || !f.endsWith('.json')) return;
          const sid = f.slice(0, -5);
          clearTimeout(t[sid]);
          t[sid] = setTimeout(() => notify(hid, sid), 80);
        }),
      );
    } catch {
      watching.set(hid, null);
    }
  };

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
  const file = (res, f, cache = 'no-cache') => {
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) throw fail('not found', 404);
    reply(res, 200, fs.readFileSync(f), MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', {
      'cache-control': cache,
    });
  };
  const body = async req => {
    const host = String(req.headers.host || ''),
      origin = String(req.headers.origin || '');
    if (origin && origin !== `https://${host}` && origin !== `http://${host}`) {
      req.resume();
      throw fail('origin not allowed', 403);
    }
    if (!/^application\/json(?:;|$)/i.test(String(req.headers['content-type'] || ''))) {
      req.resume();
      throw fail('send JSON', 415);
    }
    let size = 0;
    const parts = [];
    for await (const t of req) {
      size += t.length;
      if (size > 512 * 1024) throw fail('request too large', 413);
      parts.push(t);
    }
    try {
      return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
    } catch {
      throw fail('invalid JSON');
    }
  };

  const srv = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost'),
        p = decodeURIComponent(url.pathname);
      const readOnly = req.headers['x-floorplan-readonly'] === '1';
      if (p === '/' && req.method === 'GET') {
        const l = config.houses.map(c => `<li><a href="h/${c.id}/">${c.id}</a></li>`).join('');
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
        if (rest === 'core.js') return file(res, path.join(SRC, 'core.js'));
        if (FROM_APP.test(rest)) return file(res, path.join(APP, rest));
        if (rest === 'house.json') return reply(res, 200, H.house);
        if (FROM_HOUSE.test(rest) && !rest.includes('..')) return file(res, path.join(H.folder, rest), 'max-age=86400');
        if (rest === 'photos/photos.json') return reply(res, 200, readCatalog(H.folder));
        if (rest === 'api/house')
          return reply(res, 200, {
            house: H.house,
            photos: readCatalog(H.folder).photos,
            scenarios: H.scenarios(),
            defaultScenario: H.defaultScenario(),
            readOnly,
          });
        let q;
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
          res.write(': ok\n\n');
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
        if ((q = rest.match(/^api\/scenarios\/([a-z0-9-]+)\/items\/([A-Za-z0-9_-]+)$/)) && ITEM_ID.test(q[2])) {
          const o = await body(req),
            iv = Number.isInteger(o.ifVersion) ? o.ifVersion : null;
          const r = H.change(
            q[1],
            c => {
              if (req.method === 'DELETE') {
                if (c.items.some(x => x.id === q[2])) removeItem(c, q[2]);
              } else putItem(c, { ...(o.item || {}), id: q[2] });
            },
            { ifVersion: iv, origin: 'browser' },
          );
          return reply(res, 200, { ok: true, version: r.version });
        }
        if (req.method === 'POST' && (q = rest.match(/^api\/scenarios$/))) {
          const o = await body(req);
          const c = H.copy(
            String(o.from || H.defaultScenario()),
            String(o.id || ''),
            o.name ? String(o.name).slice(0, 80) : '',
          );
          return reply(res, 201, { ok: true, id: c.id, version: c.version });
        }
        throw fail('not found', 404);
      }
      throw fail('method not allowed', 405);
    } catch (e) {
      const st = e.status || 500;
      if (st >= 500) console.error('[ai-floorplan-3d]', e.stack || e.message);
      if (!res.headersSent) reply(res, st, { error: st >= 500 ? 'internal error' : e.message });
      else res.end();
    }
  });
  // closing the server releases what keeps the process alive: the fs.watch handles and the live connections
  srv.on('close', () => {
    for (const w of watching.values()) if (w) w.close();
    watching.clear();
    for (const l of listeners.values()) for (const r of l) r.end();
  });
  const close = srv.close.bind(srv);
  srv.close = cb => {
    for (const l of listeners.values()) for (const r of l) r.end();
    srv.closeAllConnections?.();
    return close(cb);
  };
  return srv;
}

export function serve({ config = readConfig(), port } = {}) {
  const pt = port ?? config.port ?? 3127;
  const s = createServer({ config });
  return new Promise(ok =>
    s.listen(pt, '127.0.0.1', () => {
      console.log(
        `[ai-floorplan-3d] listening on http://127.0.0.1:${s.address().port} (${config.houses.map(c => c.id).join(', ') || 'no houses'})`,
      );
      ok(s);
    }),
  );
}
