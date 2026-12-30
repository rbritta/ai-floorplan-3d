// Where the plan comes from and where it goes. The page does not know which of these is in use:
//  - server: the local ai-floorplan-3d server (src/server.js), with scenarios and live updates from the CLI or other tabs;
//  - static: a copy made by `export --static`, read-only (?edit=1 edits a copy kept in this browser);
//  - artifact: the page published as a claude.ai artifact, with the artifact database (collection `items`, one scenario);
//  - local: this browser only (localStorage), when none of these is there.
// `text(key)` gives the page's words for the status messages. onChange(items, scenario) gets the scenario too,
// with its own house settings (scenario.house), or null. `first(house)` may name the scenario the page opens on when
// the address names none (the 3D page, from the house's view3d); one the house does not have is left aside.

const param = k => new URLSearchParams(location.search).get(k);
const known = (id, list) => (typeof id === 'string' && (list || []).some(s => s.id === id) ? id : null);
const failed = async r => {
  const o = await r.json().catch(() => ({}));
  const e = new Error(o.error || 'HTTP ' + r.status);
  e.status = r.status;
  return e;
};

export async function connect({ onChange, onStatus = () => {}, onBack = () => {}, text = k => k, first = () => null }) {
  // 1. the ai-floorplan-3d server. Only "not here" (404, or a page that is not JSON) moves on to the next source;
  //    a server that answers with an error says so, instead of letting the page edit a copy nobody else sees.
  //    A page copied by `export --static` says so, and skips this.
  let r = null;
  const copied = document.querySelector('meta[name="floorplan3d"][content="static"]');
  try {
    r = copied ? null : await fetch('api/house', { cache: 'no-store' });
  } catch {
    r = null; // no server at all (a file opened from disk, an artifact)
  }
  if (r) {
    const json = (r.headers.get('content-type') || '').includes('json');
    if (r.ok && json) return server(await r.json(), onChange, onStatus, text, onBack, first);
    if (r.status !== 404 && (json || r.status >= 500)) throw await failed(r);
  }
  const get = f =>
    fetch(f, { cache: 'no-store' })
      .then(x => (x.ok ? x.json() : null))
      .catch(() => null);
  const house = await get('house.json');
  if (!house) throw new Error('no house.json');
  house._photos = ((await get('photos/photos.json')) || {}).photos || null;
  house._models = ((await get('models/models.json')) || {}).models || {};
  // 2. a static copy
  const site = await get('static.json');
  if (site) return staticCopy(house, site, onChange, onStatus, text, first);
  // 3. claude.ai artifact
  let db = null;
  try {
    db = window.claude ? await window.claude.use('db') : null;
  } catch {
    db = null;
  }
  if (db) return artifact(house, db, onChange, onStatus, text);
  // 4. this browser only
  return local(house, onChange, onStatus, text);
}

function server(info, onChange, onStatus, text, onBack, first) {
  const { house, readOnly } = info;
  house._photos = info.photos;
  house._models = info.models || {};
  let scenarios = info.scenarios,
    // a scenario the address names and the house no longer has (removed, renamed) opens the usual one, not an empty lot
    sid = known(param('scenario'), info.scenarios) || known(first(house), info.scenarios) || info.defaultScenario,
    es = null,
    t = 0;
  const load = async () => {
    const r = await fetch('api/scenarios/' + encodeURIComponent(sid), { cache: 'no-store' });
    if (!r.ok) throw await failed(r);
    const c = await r.json();
    onChange(c.items, c);
  };
  // house.json changed elsewhere (the CLI): the page reads it again, into the same object the page holds
  let houseStale = false;
  const reloadHouse = async () => {
    const r = await fetch('api/house', { cache: 'no-store' });
    if (!r.ok) throw await failed(r);
    const i = await r.json();
    for (const k of Object.keys(house)) delete house[k];
    Object.assign(house, i.house, { _photos: i.photos, _models: i.models || {} });
    houseStale = false;
  };
  let codeSeen = '';
  const listen = () => {
    if (es) es.close();
    es = new EventSource('api/events/' + encodeURIComponent(sid));
    let lost = false;
    const later = () => {
      clearTimeout(t);
      t = setTimeout(
        () =>
          (houseStale ? reloadHouse() : Promise.resolve()).then(load).catch(e => onStatus(text('error') + e.message)),
        60,
      );
    };
    es.onmessage = e => {
      let d = {};
      try {
        d = JSON.parse(e.data);
      } catch {
        // an event with no data: read the scenario again
      }
      if (d.house != null && d.house !== (house.version || 0)) houseStale = true;
      later();
    };
    // the server says which page code it serves: when that changes (it came back with new code), load again,
    // a moment later, so saves sent on the way back go first
    es.addEventListener('code', e => {
      if (!codeSeen) codeSeen = e.data;
      else if (e.data !== codeSeen) {
        // a recording in progress would be lost: the reload waits for it to end
        const reload = () =>
          document.documentElement.dataset.recording ? setTimeout(reload, 2000) : location.reload();
        setTimeout(reload, 1500);
      }
    });
    es.onerror = () => {
      lost = true;
      onStatus(text('reconnecting'));
    };
    es.onopen = () => {
      // back after a drop: saves that failed meanwhile go first, then what changed meanwhile (it sent no event to
      // this page) is read again
      if (lost) {
        onBack();
        houseStale = true;
        later();
      }
      lost = false;
      onStatus(text(readOnly ? 'viewOnly' : 'live'));
    };
  };
  // keepalive: a save sent while the page closes still reaches the server
  const send = async (method, url, body) => {
    const r = await fetch(url, {
      method,
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    if (!r.ok) throw await failed(r);
    return r.json().catch(() => ({}));
  };
  const api = {
    mode: 'server',
    house,
    readOnly,
    get scenario() {
      return sid;
    },
    get scenarios() {
      return scenarios;
    },
    async start() {
      await load();
      listen();
    },
    reload: load,
    /**
     * Saves one item (null removes it). `base` is the item as the page last got it from the server:
     * the server writes only the fields the page changed, and answers 409 if someone else changed the same one.
     */
    async save(id, item, base = null) {
      const url = `api/scenarios/${encodeURIComponent(sid)}/items/${encodeURIComponent(id)}`;
      return item ? send('PUT', url, { item, base }) : send('DELETE', url, { base });
    },
    /** Several items in one write, all or nothing: [{ id, item (null removes), base }]. */
    async saveMany(changes) {
      return send('POST', `api/scenarios/${encodeURIComponent(sid)}/items`, { changes });
    },
    async switchTo(id) {
      sid = id;
      const u = new URL(location.href);
      u.searchParams.set('scenario', id);
      history.replaceState(null, '', u);
      await load();
      listen();
    },
    async copy(id, name) {
      await send('POST', 'api/scenarios', { from: sid, id, name });
      const r = await fetch('api/house', { cache: 'no-store' });
      if (!r.ok) throw await failed(r);
      scenarios = (await r.json()).scenarios;
      await api.switchTo(id);
    },
  };
  return api;
}

function staticCopy(house, site, onChange, onStatus, text, first) {
  const edit = param('edit') === '1';
  let sid = known(param('scenario'), site.scenarios) || known(first(house), site.scenarios) || site.defaultScenario;
  const key = () => `floorplan3d:${house.id}:${sid}`;
  // the visitor's copy says which version of the file it started from: a newer file wins, and the page says so
  let version = null;
  const mine = () => {
    try {
      const o = JSON.parse(localStorage.getItem(key()) || 'null');
      return o && Array.isArray(o.items) && o.version === version ? o.items : null;
    } catch {
      return null; // broken: start again from the file
    }
  };
  const load = async () => {
    const r = await fetch(`scenarios/${encodeURIComponent(sid)}.json`, { cache: 'no-store' });
    if (!r.ok) throw await failed(r);
    const c = await r.json();
    version = c.version ?? null;
    let items = c.items || [],
      dropped = false;
    if (edit) {
      const own = mine();
      if (own) items = own;
      else if (localStorage.getItem(key()) != null) {
        localStorage.removeItem(key());
        dropped = true;
      }
    }
    onChange(items, { ...c, id: sid });
    onStatus(text(dropped ? 'copyOutdated' : edit ? 'yourCopy' : 'readOnlyCopy'));
  };
  return {
    mode: 'static',
    house,
    readOnly: !edit,
    get scenario() {
      return sid;
    },
    scenarios: site.scenarios,
    start: load,
    reload: load,
    async save(id, item) {
      if (!edit) return { ok: true };
      let l = mine();
      if (!l) l = (await (await fetch(`scenarios/${encodeURIComponent(sid)}.json`)).json()).items || [];
      l = l.filter(r => r.id !== id);
      if (item) l.push({ ...item, id });
      localStorage.setItem(key(), JSON.stringify({ version, items: l }));
      return { ok: true };
    },
    async switchTo(id) {
      sid = id;
      const u = new URL(location.href);
      u.searchParams.set('scenario', id);
      history.replaceState(null, '', u);
      await load();
    },
    async copy() {
      throw new Error(text('scenariosNeedServer'));
    },
  };
}

function artifact(house, db, onChange, onStatus, text) {
  return {
    mode: 'artifact',
    house,
    readOnly: false,
    scenario: 'current',
    scenarios: [{ id: 'current', name: text('asItIs') }],
    async start() {
      db.collection('items').onSnapshot(
        s => {
          onChange(
            s.docs.map(d => ({ ...d.data(), id: d.id })),
            null,
          );
          onStatus(text('live'));
        },
        e => {
          console.error(e);
          onStatus(text('dbError'));
        },
      );
    },
    async save(id, item) {
      if (item) {
        const { id: _i, ...o } = item;
        await db.doc('items/' + id).set(o);
      } else await db.doc('items/' + id).delete();
      return { ok: true };
    },
    async switchTo() {},
    async copy() {
      throw new Error(text('scenariosNeedServer'));
    },
  };
}

function local(house, onChange, onStatus, text) {
  const k = `floorplan3d:${house.id}:current`;
  const read = () => {
    try {
      return JSON.parse(localStorage.getItem(k) || '[]');
    } catch {
      return [];
    }
  };
  return {
    mode: 'local',
    house,
    readOnly: false,
    scenario: 'current',
    scenarios: [{ id: 'current', name: text('asItIs') }],
    async start() {
      onChange(read(), null);
      onStatus(text('thisDeviceOnly'));
    },
    async save(id, item) {
      const l = read().filter(r => r.id !== id);
      if (item) l.push({ ...item, id });
      localStorage.setItem(k, JSON.stringify(l));
      return { ok: true };
    },
    async switchTo() {},
    async copy() {
      throw new Error(text('scenariosNeedServer'));
    },
  };
}
