// Where the plan comes from and where it goes. The page does not know which of these is in use:
//  - server: the local ai-floorplan-3d server (src/server.js), with scenarios and live updates from the CLI or other tabs;
//  - artifact: the page published as a claude.ai artifact, with the artifact database (collection `items`, one scenario);
//  - local: this browser only (localStorage), when neither of the two is there.
// `text(key)` gives the page's words for the status messages.

const param = k => new URLSearchParams(location.search).get(k);

export async function connect({ onChange, onStatus = () => {}, text = k => k }) {
  // 1. the ai-floorplan-3d server
  try {
    const r = await fetch('api/house', { cache: 'no-store' });
    if (r.ok && (r.headers.get('content-type') || '').includes('json'))
      return server(await r.json(), onChange, onStatus, text);
  } catch {
    /* next */
  }
  const house = await fetch('house.json')
    .then(r => (r.ok ? r.json() : null))
    .catch(() => null);
  if (!house) throw new Error('no house.json');
  house._photos = await fetch('photos/photos.json')
    .then(r => (r.ok ? r.json() : null))
    .then(c => c && c.photos)
    .catch(() => null);
  // 2. claude.ai artifact
  let db = null;
  try {
    db = window.claude ? await window.claude.use('db') : null;
  } catch {
    db = null;
  }
  if (db) return artifact(house, db, onChange, onStatus, text);
  // 3. this browser only
  return local(house, onChange, onStatus, text);
}

function server(info, onChange, onStatus, text) {
  const { house, readOnly } = info;
  house._photos = info.photos;
  let scenarios = info.scenarios,
    sid = param('scenario') || info.defaultScenario,
    es = null,
    t = 0;
  const load = async () => {
    const r = await fetch('api/scenarios/' + sid, { cache: 'no-store' });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
    const c = await r.json();
    onChange(c.items, c);
  };
  const listen = () => {
    if (es) es.close();
    es = new EventSource('api/events/' + sid);
    es.onmessage = () => {
      clearTimeout(t);
      t = setTimeout(() => load().catch(e => onStatus(text('error') + e.message)), 60);
    };
    es.onerror = () => onStatus(text('reconnecting'));
    es.onopen = () => onStatus(text(readOnly ? 'viewOnly' : 'live'));
  };
  const send = async (method, url, body) => {
    const r = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    const o = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(o.error || 'HTTP ' + r.status);
    return o;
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
    async save(id, item) {
      const url = `api/scenarios/${sid}/items/${encodeURIComponent(id)}`;
      return item ? send('PUT', url, { item }) : send('DELETE', url, {});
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
      scenarios = (await (await fetch('api/house', { cache: 'no-store' })).json()).scenarios;
      await api.switchTo(id);
    },
  };
  return api;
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
