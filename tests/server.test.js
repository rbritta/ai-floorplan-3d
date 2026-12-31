// The server on a temporary copy of the example house, with a temporary config file.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createServer, withoutPaths } from '../src/server.js';
import { open, readConfig } from '../src/house.js';

let tmp, dir, cfg, srv, port, base;
before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-test-'));
  dir = path.join(tmp, 'example');
  fs.cpSync(new URL('./fixtures/small-house', import.meta.url), dir, { recursive: true });
  cfg = path.join(tmp, 'config.json');
  fs.writeFileSync(
    cfg,
    JSON.stringify({ houses: [{ id: 'example', folder: 'example' }], allowedHosts: ['plans.example.org'] }),
  );
  srv = createServer({ config: readConfig(cfg) });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  port = srv.address().port;
  base = `http://127.0.0.1:${port}/h/example/`;
});
after(async () => {
  await new Promise(ok => srv.close(ok));
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** A raw request: the path goes as written (fetch would clean "../") and the Host header can be anything. */
const raw = (p, headers = {}) =>
  new Promise((ok, ko) => {
    const r = http.request({ host: '127.0.0.1', port, path: p, headers }, res => {
      let b = '';
      res.on('data', t => (b += t));
      res.on('end', () => ok({ status: res.statusCode, body: b }));
    });
    r.on('error', ko);
    r.end();
  });
const send = (method, p, body, h = {}) =>
  fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json', ...h },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const current = () => open(dir).scenario('current');
const item = id => current().items.find(i => i.id === id);

test('serves the pages, the core and the house', async () => {
  for (const f of [
    'plan.html',
    '3d.html',
    'plan.js',
    '3d.js',
    'data.js',
    'strings.js',
    'core.js',
    'furniture.js',
    'drawing.js',
    'layers.js',
    'vendor/three.min.js',
  ]) {
    const r = await fetch(base + f);
    assert.equal(r.status, 200, f);
    await r.arrayBuffer();
  }
  const c = await (await fetch(base + 'api/house')).json();
  assert.equal(c.house.id, 'example');
  assert.equal(c.defaultScenario, 'current');
});

test('every module a page imports is served, and so on down', async () => {
  const reached = new Set(),
    queue = ['plan.js', '3d.js'];
  while (queue.length) {
    const f = queue.pop();
    if (reached.has(f)) continue;
    reached.add(f);
    const r = await fetch(base + f);
    assert.equal(r.status, 200, `${f} is imported and not served`);
    for (const [, dep] of (await r.text()).matchAll(/from '\.\/([\w.-]+\.js)(?:\?v=[0-9a-f]+)?'/g)) queue.push(dep);
  }
  // the core is several files, gathered by core.js
  assert.ok(reached.has('validate.js') && reached.has('wall-grid.js'), [...reached].join(' '));
});

test('a proxy in front keeps no copy of the house, and new code has a new address', async () => {
  const get = async f => {
    const r = await fetch(base + f);
    return { cache: r.headers.get('cache-control'), body: await r.text() };
  };
  fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'photos', 'p.jpg'), 'x');
  for (const f of ['photos/p.jpg', '3d.html', 'plan.html', '3d.js', 'core.js', 'vendor/three.min.js', 'api/house'])
    assert.match((await get(f)).cache, /^(private|no-store)\b/, f);
  const page = (await get('3d.html')).body,
    v = page.match(/src="3d\.js\?v=([0-9a-f]{12})"/)?.[1];
  assert.ok(v, 'the page asks for its script by version');
  for (const f of ['3d.js', 'plan.js', 'drawing.js', 'core.js', 'validate.js']) {
    const froms = [...(await get(`${f}?v=${v}`)).body.matchAll(/^(?:import|export|\}).*\bfrom '(\.[^']+)'/gm)].map(
      m => m[1],
    );
    assert.ok(froms.length, `${f} imports`);
    for (const a of froms) assert.ok(a.endsWith(`.js?v=${v}`), `${f}: ${a}`);
  }
});

test('only known hosts get an answer', async () => {
  assert.equal((await raw('/h/example/plan.html', { host: 'evil.example.com' })).status, 421);
  assert.equal((await raw('/h/example/plan.html', { host: 'plans.example.org' })).status, 200);
  assert.equal((await raw('/h/example/plan.html', { host: `localhost:${port}` })).status, 200);
});

test('a bad address is 400, a path out of the folder is 404', async () => {
  assert.equal((await raw('/h/example/%E0%A4%A')).status, 400);
  // an address no URL can be made of is a bad address too, not an error of the server
  assert.equal((await raw('//')).status, 400);
  // a real image next to the house folder, and an image name: only the folder guard stands between them
  fs.writeFileSync(path.join(tmp, 'outside.jpg'), 'not of this house');
  fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'photos', 'inside.jpg'), 'of this house');
  assert.equal((await raw('/h/example/photos/inside.jpg')).status, 200);
  for (const p of [
    '/h/example/../../etc/passwd',
    '/h/example/photos/../../../config.json',
    '/h/example/photos/..%2foutside.jpg',
    '/h/example/photos/..%2f..%2foutside.jpg',
    '/h/example/photos/%2e%2e/%2e%2e/outside.jpg',
    '/h/example/photos/%2e%2e%2f%2e%2e%2foutside.jpg',
    '/h/example/base/..\\..\\outside.jpg',
  ]) {
    const r = await raw(p);
    assert.equal(r.status, 404, p);
    assert.doesNotMatch(r.body, /not of this house/, p);
  }
});

test('saves only what the page changed; a change to the same field meanwhile is a conflict', async () => {
  const seen = item('table');
  // someone else (the CLI) changes the name meanwhile
  open(dir).change('current', c => {
    c.items.find(i => i.id === 'table').name = 'Dining table';
  });
  // the page moved it: the name stays
  let r = await send('PUT', 'api/scenarios/current/items/table', { item: { ...seen, x: 7 }, base: seen });
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.item.x, 7);
  assert.equal(item('table').name, 'Dining table');
  // the page renames it from its old copy: conflict, nothing written
  r = await send('PUT', 'api/scenarios/current/items/table', { item: { ...seen, name: 'Desk' }, base: seen });
  assert.equal(r.status, 409);
  assert.equal(item('table').name, 'Dining table');
});

test('checks the origin, the read-only header and the body', async () => {
  const t = item('table');
  assert.equal(
    (await send('PUT', 'api/scenarios/current/items/table', { item: t }, { origin: 'https://other.site' })).status,
    403,
  );
  // read-only is any value but "0": a header sent twice or as "true" never opens writing
  for (const v of ['1', 'true', '0, 1', ''])
    assert.equal(
      (await send('PUT', 'api/scenarios/current/items/table', { item: t }, { 'x-floorplan-readonly': v })).status,
      403,
      JSON.stringify(v),
    );
  assert.equal(
    (await send('PUT', 'api/scenarios/current/items/table', { item: t, base: t }, { 'x-floorplan-readonly': '0' }))
      .status,
    200,
  );
  // a save says which version of the item it changes (null creates it): without it, nothing is overwritten
  const blind = await send('PUT', 'api/scenarios/current/items/table', { item: t });
  assert.equal(blind.status, 409);
  assert.match((await blind.json()).error, /say which version you change/);
  assert.equal((await send('PUT', 'api/scenarios/current/items/table', [1, 2])).status, 400);
  assert.equal(
    (await send('PUT', 'api/scenarios/current/items/table', { item: { ...t, w: 'wide' }, base: t })).status,
    400,
  );
  const win = { type: 'window', name: 'W', room: 'nowhere', wall: 'x+' };
  const bad = await send('PUT', 'api/scenarios/current/items/w-x', { item: win, base: null });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /room nowhere does not exist/);
  const r = await fetch(base + 'api/scenarios/current/items/table', { method: 'PUT', body: '{}' });
  assert.equal(r.status, 415);
  // too large is an answer the page can read, every time: whether the size is said up front or not
  const big = JSON.stringify({ item: t, base: t, pad: 'x'.repeat(2 * 1024 * 1024) });
  for (let i = 0; i < 3; i++) {
    const said = await fetch(base + 'api/scenarios/current/items/table', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: big,
    });
    assert.equal(said.status, 413, 'with its size');
    const stream = await new Promise((ok, ko) => {
      const q = http.request(
        {
          host: '127.0.0.1',
          port,
          path: '/h/example/api/scenarios/current/items/table',
          method: 'PUT',
          headers: { 'content-type': 'application/json', 'transfer-encoding': 'chunked' },
        },
        res => {
          res.resume();
          res.on('end', () => ok(res.statusCode));
        },
      );
      q.on('error', ko);
      for (let k = 0; k < 16; k++) q.write(big.slice(k * 131072, (k + 1) * 131072));
      q.end();
    });
    assert.equal(stream, 413, 'in pieces, without its size');
  }
});

test('an error sent to the page holds no folder of this machine, also one with a space in its name', () => {
  const house = path.join('C:', 'Users', 'Jane Doe', 'My Houses', 'beach'),
    at = path.join(house, 'videos', 'v1.mp4');
  const said = withoutPaths(`ffmpeg failed: ${at}: Permission denied`, [house]);
  assert.doesNotMatch(said, /Jane|Doe|My Houses|beach/);
  assert.match(said, /^ffmpeg failed: videos.v1\.mp4: Permission denied$/);
  // the same folder written with the other slashes, and the home and temporary folders of whoever runs it
  assert.doesNotMatch(withoutPaths(`no ${at.replace(/\\/g, '/')}`, [house]), /Jane|beach/);
  assert.doesNotMatch(
    withoutPaths(`no ${path.join(os.homedir(), 'x y', 'f.json')}`),
    new RegExp(path.basename(os.homedir())),
  );
  // a folder whose name begins with the name of a known one is another folder: none of its name is cut away, and
  // its parents go like those of any path
  const old = path.join(path.dirname(house), 'beach old', 'x.json');
  assert.equal(withoutPaths(`no house.json in ${old}`, [house]), `no house.json in beach old${path.sep}x.json`);
  assert.equal(withoutPaths('no /srv/homes and/or /srv/h2/x.json', ['/srv/h']), 'no homes and/or h2/x.json');
  assert.equal(withoutPaths(`no ${house}.bak${path.sep}x.json`, [house]), `no beach.bak${path.sep}x.json`);
  // the known folder itself, whatever comes after it, goes whole
  for (const [after, left] of [
    ['', ''],
    [' is not empty', ' is not empty'],
    ["' was not found", "' was not found"],
    [': not a folder', ': not a folder'],
    ['. Try again', '. Try again'],
    [path.sep, ''],
  ])
    assert.equal(withoutPaths(`at ${house}${after}`, [house]), `at ${left}`, after);
  // a folder given with a slash at its end is the same folder
  assert.equal(withoutPaths(`at ${house}`, [house + path.sep]), 'at ');
  // what is not a path stays as it was
  assert.equal(withoutPaths('room nowhere does not exist (1/2)'), 'room nowhere does not exist (1/2)');
});

test('live updates go on when the scenarios folder is deleted and put back, and when the house moves in the config', async () => {
  const d = path.join(tmp, 'moves'),
    d2 = path.join(tmp, 'moved-to'),
    cf = path.join(tmp, 'moves.json');
  fs.cpSync(new URL('./fixtures/small-house', import.meta.url), d, { recursive: true });
  fs.cpSync(new URL('./fixtures/small-house', import.meta.url), d2, { recursive: true });
  const put = folder => fs.writeFileSync(cf, JSON.stringify({ houses: [{ id: 'moves', folder }] }));
  put('moves');
  const s = createServer({ config: readConfig(cf), watchAgain: 150 });
  await new Promise(ok => s.listen(0, '127.0.0.1', ok));
  const ctl = new AbortController();
  try {
    const r = await fetch(`http://127.0.0.1:${s.address().port}/h/moves/api/events/current`, { signal: ctl.signal });
    const reader = r.body.getReader(),
      dec = new TextDecoder();
    let text = '',
      pending = null;
    // one read at a time: a read left waiting when the time is up takes the next piece, and is asked for it again
    const hears = async what => {
      const until = Date.now() + 6000;
      while (!text.includes(what) && Date.now() < until) {
        pending ||= reader.read();
        const got = await Promise.race([pending, new Promise(ok => setTimeout(() => ok(null), 200))]);
        if (!got) continue;
        pending = null;
        if (got.done) break;
        text += dec.decode(got.value);
      }
      return text.includes(what);
    };
    const change = (folder, note) =>
      open(folder).change('current', c => void (c.items.find(i => i.id === 'hall').notes = note)).version;
    assert.ok(await hears(`"version":${change(d, 'first')}`), 'a change reaches the page');
    // the folder goes and comes back, as a checkout or a restored backup does
    const keep = path.join(tmp, 'moves-scenarios');
    fs.cpSync(path.join(d, 'scenarios'), keep, { recursive: true });
    fs.rmSync(path.join(d, 'scenarios'), { recursive: true, force: true });
    await new Promise(ok => setTimeout(ok, 400));
    fs.cpSync(keep, path.join(d, 'scenarios'), { recursive: true });
    await new Promise(ok => setTimeout(ok, 600));
    assert.ok(await hears(`"version":${change(d, 'second')}`), 'and after its folder came back');
    // the same house id, another folder: the page follows it
    const later = new Date(Date.now() + 5000);
    put('moved-to');
    fs.utimesSync(cf, later, later);
    await fetch(`http://127.0.0.1:${s.address().port}/h/moves/house.json`);
    await new Promise(ok => setTimeout(ok, 600));
    change(d2, 'a');
    change(d2, 'b');
    assert.ok(await hears(`"version":${change(d2, 'third')}`), 'and in the folder the config names now');
  } finally {
    ctl.abort();
    await new Promise(ok => s.close(ok));
  }
});

test('a watcher that fails is replaced at the next look; a folder that cannot be watched is tried again, quietly', async () => {
  const d = path.join(tmp, 'watch-fails'),
    cf = path.join(tmp, 'watch-fails.json');
  fs.cpSync(new URL('./fixtures/small-house', import.meta.url), d, { recursive: true });
  fs.writeFileSync(cf, JSON.stringify({ houses: [{ id: 'wf', folder: 'watch-fails' }] }));
  // the watchers the server asks the system for, and a system that refuses them for a while
  const real = fs.watch,
    made = [];
  let refuse = false;
  fs.watch = (...a) => {
    if (refuse) throw Object.assign(new Error('EMFILE: too many open files, watch'), { code: 'EMFILE' });
    const w = real(...a);
    made.push(w);
    return w;
  };
  const s = createServer({ config: readConfig(cf), watchAgain: 100 });
  await new Promise(ok => s.listen(0, '127.0.0.1', ok));
  const ctl = new AbortController();
  try {
    const r = await fetch(`http://127.0.0.1:${s.address().port}/h/wf/api/events/current`, { signal: ctl.signal });
    const reader = r.body.getReader(),
      dec = new TextDecoder();
    let text = '',
      pending = null;
    // one read at a time: a read left waiting when the time is up takes the next piece, and is asked for it again
    const listen = async (ms, what) => {
      const until = Date.now() + ms;
      while (!(what && text.includes(what)) && Date.now() < until) {
        pending ||= reader.read();
        const got = await Promise.race([pending, new Promise(ok => setTimeout(() => ok(null), 100))]);
        if (!got) continue;
        pending = null;
        if (got.done) break;
        text += dec.decode(got.value);
      }
      return what ? text.includes(what) : text;
    };
    const until = async ok => {
      for (let i = 0; i < 60 && !ok(); i++) await new Promise(r => setTimeout(r, 50));
      return ok();
    };
    const change = note =>
      open(d).change('current', c => void (c.items.find(i => i.id === 'hall').notes = note)).version;
    assert.ok(await listen(6000, `"version":${change('first')}`), 'a change reaches the page');
    assert.equal(made.length, 2, 'one watcher for scenarios/, one for house.json');
    // the system takes a watcher away: its error stops here, and the next look puts new ones in its place
    made[0].emit('error', Object.assign(new Error('EPERM: operation not permitted, watch'), { code: 'EPERM' }));
    assert.ok(await until(() => made.length === 4), 'watched again');
    assert.ok(await listen(6000, `"version":${change('second')}`), 'and the page goes on hearing');
    // while the folder cannot be watched, each look tries again and tells the page nothing
    refuse = true;
    made[2].emit('error', new Error('gone'));
    await listen(300);
    const before = (await listen(500)).length;
    assert.equal((await listen(500)).length, before, 'no word to the page while nothing is watched');
    refuse = false;
    assert.ok(await until(() => made.length === 6), 'watched again once the system lets it');
    assert.ok(await listen(6000, `"version":${change('third')}`));
  } finally {
    fs.watch = real;
    ctl.abort();
    await new Promise(ok => s.close(ok));
  }
});

test('an error names no folder of a house, by the general door and by the list of videos', async () => {
  // a house outside the home and the temporary folder of whoever runs the server, in a folder with a space
  const where = path.join(tmp, 'Jane Doe', 'My Houses'),
    d = path.join(where, 'beach'),
    gone = path.join(where, 'lake'),
    cf = path.join(tmp, 'named.json'),
    id = 'v20260102-030409-leak';
  fs.cpSync(new URL('./fixtures/small-house', import.meta.url), d, { recursive: true });
  fs.mkdirSync(path.join(d, 'videos'), { recursive: true });
  fs.mkdirSync(gone, { recursive: true });
  fs.writeFileSync(
    path.join(d, 'videos', id + '.json'),
    JSON.stringify({
      id,
      created: new Date().toISOString(),
      duration: 1,
      state: 'failed',
      error: `ffmpeg failed: ${path.join(d, 'videos', id + '.mp4.part.mp4')}: Permission denied`,
    }),
  );
  fs.writeFileSync(
    cf,
    JSON.stringify({
      houses: [
        { id: 'beach', folder: d },
        { id: 'lake', folder: gone },
      ],
    }),
  );
  const s = createServer({ config: readConfig(cf) });
  await new Promise(ok => s.listen(0, '127.0.0.1', ok));
  const at = `http://127.0.0.1:${s.address().port}/h/`,
    names = ['TEMP', 'TMP', 'TMPDIR', 'USERPROFILE', 'HOME'],
    kept = Object.fromEntries(names.map(n => [n, process.env[n]]));
  const elsewhere = path.join(tmp, 'elsewhere');
  fs.mkdirSync(elsewhere, { recursive: true });
  try {
    for (const n of names) process.env[n] = elsewhere;
    assert.ok(!d.startsWith(os.homedir()) && !d.startsWith(os.tmpdir()), 'the house is not under home or temp here');
    const video = (await (await fetch(at + 'beach/api/videos')).json()).videos[0].error;
    assert.match(video, /^ffmpeg failed: videos.v20260102-030409-leak\.mp4\.part\.mp4: Permission denied$/);
    // a house whose folder has no house.json: the error says so without saying where the folder is
    const r = await fetch(at + 'lake/api/house');
    assert.equal(r.status, 404);
    const said = (await r.json()).error;
    assert.match(said, /no house\.json/);
    assert.doesNotMatch(said, /Jane|Doe|My Houses/);
  } finally {
    for (const n of names) {
      if (kept[n] === undefined) delete process.env[n];
      else process.env[n] = kept[n];
    }
    await new Promise(ok => s.close(ok));
  }
});

test('a delete keeps a copy in the history, and a stale delete is a conflict', async () => {
  const before = open(dir).history('current').length;
  const stale = { ...item('table'), x: 1 };
  assert.equal((await send('DELETE', 'api/scenarios/current/items/table', { base: stale })).status, 409);
  // a delete that does not say which version it removes is refused too
  assert.equal((await send('DELETE', 'api/scenarios/current/items/table', {})).status, 409);
  const r = await send('DELETE', 'api/scenarios/current/items/table', { base: item('table') });
  assert.equal(r.status, 200);
  assert.ok(!item('table'));
  assert.equal(open(dir).history('current').length, before + 1);
});

test('live updates: a change from the CLI reaches the page', async () => {
  const ctl = new AbortController();
  const r = await fetch(base + 'api/events/current', { signal: ctl.signal });
  const reader = r.body.getReader(),
    dec = new TextDecoder();
  let text = '';
  await reader.read();
  const v = open(dir).change('current', c => {
    c.items.find(i => i.id === 'hall').notes = 'live';
  }).version;
  const until = Date.now() + 5000;
  while (!text.includes(`"version":${v}`) && Date.now() < until) {
    const { value, done } = await Promise.race([
      reader.read(),
      new Promise(ok => setTimeout(() => ok({ value: undefined }), 500)),
    ]);
    if (done) break;
    if (value) text += dec.decode(value);
  }
  // a change to house.json reaches the pages of that house too
  const hv = open(dir).changeHouse(h => void (h.name = 'Example, renamed')).version;
  const until2 = Date.now() + 5000;
  while (!text.includes(`"house":${hv}`) && Date.now() < until2) {
    const { value, done } = await Promise.race([
      reader.read(),
      new Promise(ok => setTimeout(() => ok({ value: undefined }), 500)),
    ]);
    if (done) break;
    if (value) text += dec.decode(value);
  }
  ctl.abort();
  assert.match(text, new RegExp(`"version":${v}`));
  assert.match(text, new RegExp(`"house":${hv}`));
});

test('copies a scenario from the browser', async () => {
  const r = await send('POST', 'api/scenarios', { from: 'current', id: 'renovation-1', name: 'Renovation 1' });
  assert.equal(r.status, 201);
  assert.ok(
    open(dir)
      .scenarios()
      .some(c => c.id === 'renovation-1'),
  );
  assert.equal((await send('POST', 'api/scenarios', { from: 'current', id: 'Bad Id' })).status, 400);
});

test('a house added to the config shows up without a restart', async () => {
  assert.equal((await fetch(`http://127.0.0.1:${port}/h/second/api/house`)).status, 404);
  fs.cpSync(dir, path.join(tmp, 'second'), { recursive: true });
  const c = JSON.parse(fs.readFileSync(cfg, 'utf8'));
  c.houses.push({ id: 'second', folder: 'second' });
  // the mtime must change for the server to notice
  await new Promise(ok => setTimeout(ok, 20));
  fs.writeFileSync(cfg, JSON.stringify(c));
  fs.utimesSync(cfg, new Date(), new Date(Date.now() + 1000));
  assert.equal((await fetch(`http://127.0.0.1:${port}/h/second/api/house`)).status, 200);
});

test('a write waiting for a lock does not stop the other requests', async () => {
  const lock = path.join(dir, 'scenarios', 'current.json.lock');
  fs.writeFileSync(lock, '');
  const t = item('hall'),
    put = send('PUT', 'api/scenarios/current/items/hall', { item: { ...t, notes: 'after the lock' }, base: t });
  const start = Date.now();
  assert.equal((await fetch(base + 'api/house')).status, 200);
  assert.ok(Date.now() - start < 1000, 'the server answered while the write waited');
  fs.rmSync(lock);
  assert.equal((await put).status, 200);
  assert.equal(item('hall').notes, 'after the lock');
});

test('a write still waiting for a lock is dropped when the page goes away', async () => {
  const lock = path.join(dir, 'scenarios', 'current.json.lock');
  // held by a live process (this one): not stale
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, host: os.hostname(), token: 'held', at: Date.now() }));
  const t = item('hall'),
    gone = new AbortController();
  const put = send('PUT', 'api/scenarios/current/items/hall', { item: { ...t, notes: 'never' }, base: t });
  const req = fetch(base + 'api/scenarios/current/items/hall', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ item: { ...t, name: 'Left behind' }, base: t }),
    signal: gone.signal,
  }).catch(() => 'aborted');
  await new Promise(ok => setTimeout(ok, 150));
  gone.abort();
  assert.equal(await req, 'aborted');
  await new Promise(ok => setTimeout(ok, 150));
  fs.rmSync(lock);
  // the first request was still there and lands; the other one (another field, it would merge) never writes
  assert.equal((await put).status, 200);
  await new Promise(ok => setTimeout(ok, 100));
  assert.deepEqual([item('hall').notes, item('hall').name], ['never', t.name]);
});

test('several changes in one write, all or nothing; a room takes its windows; a server error hides its text', async () => {
  const bed = item('bedroom'),
    door = item('d-bedroom');
  // a stale base on one change: nothing of the write lands
  let r = await send('POST', 'api/scenarios/current/items', {
    changes: [
      { id: 'bedroom', item: { ...bed, notes: 'moved' }, base: bed },
      { id: 'd-bedroom', item: { ...door, x: 9 }, base: { ...door, x: 0.5 } },
    ],
  });
  assert.equal(r.status, 409);
  assert.equal(item('bedroom').notes, bed.notes);
  r = await send('POST', 'api/scenarios/current/items', {
    changes: [
      { id: 'bedroom', item: { ...bed, notes: 'moved' }, base: bed },
      { id: 'd-bedroom', item: { ...door, notes: 'with it' }, base: door },
    ],
  });
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.deepEqual(Object.keys(body.items).sort(), ['bedroom', 'd-bedroom']);
  assert.deepEqual([item('bedroom').notes, item('d-bedroom').notes], ['moved', 'with it']);
  assert.equal((await send('POST', 'api/scenarios/current/items', { changes: [] })).status, 400);
  assert.equal(
    (await send('POST', 'api/scenarios/current/items', { changes: [{ id: 'bedroom', item: bed }] })).status,
    409,
  );
  // removing a room removes the windows on its walls
  const living = item('living');
  r = await send('POST', 'api/scenarios/current/items', { changes: [{ id: 'living', item: null, base: living }] });
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).removed, ['living', 'w-living']);
  assert.ok(!item('w-living'));
  // a scenario file that does not read is a server error: the page gets no path of this machine
  const broken = path.join(dir, 'scenarios', 'broken.json');
  fs.writeFileSync(broken, '{ "items": ');
  const orig = console.error;
  console.error = () => {};
  try {
    r = await fetch(base + 'api/scenarios/broken');
    assert.equal(r.status, 500);
    assert.deepEqual(await r.json(), { error: 'server error (see the server log)' });
  } finally {
    console.error = orig;
    fs.rmSync(broken);
  }
});

test('the server refuses what the CLI refuses, and says what a save brought', async () => {
  const k = item('kitchen');
  const big = await send('PUT', 'api/scenarios/current/items/kitchen', { item: { ...k, w: 400 }, base: k });
  assert.equal(big.status, 400);
  assert.match((await big.json()).error, /bigger than the lot/);
  const d = item('d-back');
  const r = await send('PUT', 'api/scenarios/current/items/d-back', { item: { ...d, y: 15 }, base: d });
  assert.equal(r.status, 200);
  assert.deepEqual(
    (await r.json()).problems.map(p => [p.id, p.code]),
    [['d-back', 'door-not-on-wall']],
  );
});

test('a room off the plan takes its windows; a base with its keys in another order is the same item', async () => {
  open(dir).change('current', c => {
    c.items.find(i => i.id === 'bedroom').onPlan = false;
    c.items.push({ id: 'w-bed', name: 'W', type: 'window', room: 'bedroom', wall: 'x-', w: 1 });
  });
  const bed = item('bedroom'),
    reordered = Object.fromEntries(Object.entries(bed).reverse());
  const r = await send('DELETE', 'api/scenarios/current/items/bedroom', { base: reordered });
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).removed, ['bedroom', 'w-bed']);
  assert.ok(!item('w-bed'));
  // a refusal names no path of this machine
  const lock = path.join(dir, 'scenarios', 'current.json.lock');
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, host: os.hostname(), token: 'held', at: Date.now() }));
  process.env.FLOORPLAN3D_LOCK_WAIT = '0.3';
  try {
    const h = item('hall');
    const busy = await send('PUT', 'api/scenarios/current/items/hall', { item: { ...h, notes: 'b' }, base: h });
    assert.equal(busy.status, 423);
    const msg = (await busy.json()).error;
    assert.match(msg, /current\.json is busy/);
    assert.ok(!msg.includes(dir), msg);
  } finally {
    delete process.env.FLOORPLAN3D_LOCK_WAIT;
    fs.rmSync(lock);
  }
});

test('videos: the list keeps the machine to itself, the file streams by ranges, a delete says where it comes from', async () => {
  const vd = path.join(dir, 'videos'),
    now = new Date().toISOString(),
    done = 'v20260102-030405-abcd',
    bad = 'v20260102-030406-wxyz';
  fs.mkdirSync(vd, { recursive: true });
  const meta = { created: now, duration: 1, size: [640, 400], scenario: null, progress: 1 };
  fs.writeFileSync(path.join(vd, done + '.json'), JSON.stringify({ ...meta, id: done, state: 'done', pid: 4242 }));
  fs.writeFileSync(path.join(vd, done + '.mp4'), '0123456789');
  fs.writeFileSync(
    path.join(vd, bad + '.json'),
    JSON.stringify({
      ...meta,
      id: bad,
      state: 'failed',
      pid: 4243,
      error: `ffmpeg failed: ${path.join(vd, bad + '.mp4.part.mp4')}: Permission denied`,
    }),
  );
  const list = (await (await fetch(base + 'api/videos')).json()).videos;
  assert.deepEqual(list.map(v => v.id).sort(), [done, bad]);
  for (const v of list) assert.deepEqual([v.file, v.pid, v.take], [undefined, undefined, undefined], v.id);
  const error = list.find(v => v.id === bad).error;
  assert.ok(!error.includes(tmp) && /Permission denied/.test(error), error);
  // the whole file, a piece of it, its end, and a piece that is not there
  const get = async range => {
    const r = await fetch(base + `api/videos/${done}.mp4`, range ? { headers: { range } } : {});
    return [r.status, await r.text(), r.headers.get('content-range')];
  };
  assert.deepEqual(await get(), [200, '0123456789', null]);
  assert.deepEqual(await get('bytes=2-5'), [206, '2345', 'bytes 2-5/10']);
  assert.deepEqual(await get('bytes=7-'), [206, '789', 'bytes 7-9/10']);
  assert.deepEqual(await get('bytes=-3'), [206, '789', 'bytes 7-9/10']);
  assert.equal((await get('bytes=20-30'))[0], 416);
  assert.equal((await fetch(base + 'api/videos/v20260102-030405-none.mp4')).status, 404);
  assert.equal((await fetch(base + 'api/videos/..%2Fhouse.mp4')).status, 404);
  // a page that went away in the middle of a file lets go of it: the video can be deleted right after
  const big = 'v20260102-030407-bigg';
  fs.writeFileSync(path.join(vd, big + '.json'), JSON.stringify({ ...meta, id: big, state: 'done' }));
  fs.writeFileSync(path.join(vd, big + '.mp4'), Buffer.alloc(8 * 1024 * 1024));
  await new Promise((ok, ko) => {
    const r = http.get({ host: '127.0.0.1', port, path: `/h/example/api/videos/${big}.mp4` }, res => {
      res.once('data', () => {
        res.destroy();
        ok();
      });
    });
    r.on('error', ko);
  });
  // only the page itself deletes: another site, or a page told to read only, does not
  const del = (id, headers = {}) => fetch(base + `api/videos/${id}`, { method: 'DELETE', headers });
  assert.equal((await del(done, { origin: 'https://other.site' })).status, 403);
  assert.equal((await del(done, { 'x-floorplan-readonly': '1' })).status, 403);
  assert.ok(fs.existsSync(path.join(vd, done + '.mp4')));
  assert.equal((await del(done, { origin: `http://127.0.0.1:${port}` })).status, 200);
  assert.deepEqual(
    [fs.existsSync(path.join(vd, done + '.json')), fs.existsSync(path.join(vd, done + '.mp4'))],
    [false, false],
  );
  assert.equal((await del(done)).status, 404);
  for (let i = 0; i < 50 && fs.existsSync(path.join(vd, big + '.mp4')); i++) {
    await del(big).catch(() => {});
    await new Promise(r => setTimeout(r, 100));
  }
  assert.equal(fs.existsSync(path.join(vd, big + '.mp4')), false, 'the file was let go');
  // a take is checked before it is kept; a page told to read only keeps none
  const take = {
    w: 640,
    h: 400,
    duration: 1,
    start: { cam: { p: [1, 2, 3], q: [0, 0, 0], f: 50 } },
    events: [],
  };
  assert.equal((await send('POST', 'api/videos', { take }, { 'x-floorplan-readonly': '1' })).status, 403);
  assert.equal((await send('POST', 'api/videos', { take: { ...take, w: 1 } })).status, 400);
  const kept = await send('POST', 'api/videos', { take });
  assert.equal(kept.status, 201);
  const { id } = await kept.json();
  assert.equal(JSON.parse(fs.readFileSync(path.join(vd, id + '.json'), 'utf8')).state, 'queued');
  // more than a take can weigh
  const heavy = await fetch(base + 'api/videos', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ take: { ...take, pad: 'x'.repeat(9 * 1024 * 1024) } }),
  }).catch(e => ({ status: e.cause && e.cause.code }));
  assert.ok([413, 'ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET'].includes(heavy.status), String(heavy.status));
});
