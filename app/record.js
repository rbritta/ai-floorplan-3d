// Videos of the 3D view, made after the fact. While *Record* is on, the page keeps a take: where the camera is at each
// frame and what is switched (a scenario, a layer, the night, a room walked into, a piece tapped). On *Stop* the take
// goes to the server, which plays it back frame by frame in a headless browser and makes the video (src/videos.js):
// smooth and sharp whatever this machine did meanwhile. The side panel lists the videos, made or on their way, to
// watch and download; they are kept 7 days. Captions say only the actions: a scenario switched on, a layer on or off.
// The pure part (changes, cameraAt, captionsAt) has no imports, so the tests run it in Node.

const json = v => JSON.stringify(v === undefined ? null : v);

/** What changed from one list of items to another: { added, removed, changed: [{ item, fields }] }. */
export function changes(before, after) {
  const A = new Map(before.map(i => [i.id, i])),
    B = new Map(after.map(i => [i.id, i]));
  const added = after.filter(i => !A.has(i.id)),
    removed = before.filter(i => !B.has(i.id)),
    changed = [];
  for (const b of after) {
    const a = A.get(b.id);
    if (!a) continue;
    const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
      k => k !== 'order' && json(a[k]) !== json(b[k]),
    );
    if (fields.length) changed.push({ item: b, fields });
  }
  return { added, removed, changed };
}

const lerp = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);
/** The camera of a take at time t: between the two samples around it, or the last one before. */
export function cameraAt(take, t) {
  let a = { t: 0, cam: take.start.cam },
    b = null;
  for (const e of take.events) {
    if (!e.cam) continue;
    if (e.t <= t) a = e;
    else {
      b = e;
      break;
    }
  }
  // a gap of more than a quarter second is a pause, not a slow move: the camera waits, then goes (a take written
  // by hand with glide: true glides from one camera to the next instead)
  if (!b || (!take.glide && b.t - a.t > 0.25)) return a.cam;
  const k = (t - a.t) / Math.max(1e-6, b.t - a.t);
  return { p: lerp(a.cam.p, b.cam.p, k), q: lerp(a.cam.q, b.cam.q, k), f: a.cam.f + (b.cam.f - a.cam.f) * k };
}

/** The shapes a video can have: the whole view (0), or a width-to-height ratio cut out of its middle. */
export const FORMATS = { screen: 0, wide: 16 / 9, tall: 9 / 16, square: 1 };
/** The part of a W × H view a format keeps: the biggest rectangle of that ratio in its middle. */
export function frameRect(W, H, ratio) {
  if (!ratio) return { x: 0, y: 0, w: W, h: H };
  const [w, h] = W / H > ratio ? [Math.round(H * ratio), H] : [W, Math.round(W / ratio)];
  return { x: Math.round((W - w) / 2), y: Math.round((H - h) / 2), w, h };
}
/** The vertical field of view (degrees) that shows only the middle h of a view H high seen with fov f. */
export const cropFov = (f, H, h) =>
  h >= H ? f : (2 * Math.atan(Math.tan((f * Math.PI) / 360) * (h / H)) * 180) / Math.PI;

export const CAPTION_SECONDS = 3.2;
/** The longest take (src/videos.js MAX_SECONDS): recording stops by itself there. */
export const MAX_SECONDS = 900;
/** The captions on screen at time t: the last three actions said in the last 3.2 s, each fading in and out. */
export function captionsAt(take, t) {
  return take.events
    .filter(e => e.cap && e.t <= t && t < e.t + CAPTION_SECONDS)
    .slice(-3)
    .map(e => ({
      text: e.cap,
      opacity: Math.round(Math.min(1, (t - e.t) / 0.25, (e.t + CAPTION_SECONDS - t) / 0.5) * 100) / 100,
    }));
}

const fill = (s, ...a) => String(s).replace(/\{(\d)\}/g, (_, i) => a[i]);
const two = n => String(n).padStart(2, '0');
const r4 = v => Math.round(v * 1e4) / 1e4;
const CSS = `
#rec-frame{position:absolute;z-index:40;pointer-events:none;box-shadow:0 0 0 200vmax rgba(28,31,36,.78);outline:1px dashed rgba(255,255,255,.7)}
#rec-frame[hidden]{display:none}
select.recf{font:inherit;background-color:var(--in);border:1px solid var(--bo);border-radius:9px;min-height:38px;padding:0 30px 0 10px;color:var(--ink);margin-right:6px}
#rec-cap{position:absolute;left:50%;bottom:5%;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:8px;z-index:60;pointer-events:none;width:max-content;max-width:90%}
#rec-cap div{background:rgba(13,17,23,.85);color:#fff;font:600 22px/1.3 Inter,system-ui,-apple-system,'Segoe UI',sans-serif;padding:9px 20px;border-radius:12px;box-shadow:0 4px 18px rgba(0,0,0,.3);text-align:center}
button.rec .rd{width:10px;height:10px;border-radius:50%;background:#d1242f;display:inline-block}
button.rec.off{opacity:.55}
button.rec.on{background:#d1242f;border-color:#d1242f;color:#fff;font-variant-numeric:tabular-nums}
button.rec.on .rd{background:#fff;border-radius:2px;animation:rec-blink 1s steps(2) infinite}
@keyframes rec-blink{50%{opacity:.25}}
.vids .vr{display:flex;align-items:center;gap:8px;font-size:13px;padding:5px 0}
.vids .vr+.vr{border-top:1px solid var(--bo,#d0d7de)}
.vids .vr span{flex:1;min-width:0}
.vids .vr small{color:var(--mu,#59636e)}
.vids .vr button,.vids .vr a{font-size:12px;min-height:28px;padding:0 9px;border-radius:7px}
.vids .vr a{display:inline-flex;align-items:center;border:1px solid var(--bo,#d0d7de);color:inherit;text-decoration:none}
.vids .vr .del{display:inline-flex;align-items:center;justify-content:center;background:none;border:none;color:#cf222e;padding:4px;min-height:0;line-height:0;cursor:pointer}
.vids .vh{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.vids .vr .del:hover{color:#a40e26}
.vids .vr .del:active{opacity:.6}
#vdel,#recfail,#recoff{border:1px solid var(--bo,#d0d7de);border-radius:12px;padding:18px 20px;max-width:320px;font:inherit;color:inherit;background:var(--bg,#fff)}
#vdel::backdrop,#recfail::backdrop,#recoff::backdrop{background:rgba(0,0,0,.45)}
#vdel p,#recfail p,#recoff p{margin:0 0 14px;font-size:14px;overflow-wrap:anywhere}
#vdel .dbt,#recfail .dbt,#recoff .dbt{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px}
#vdel button,#recfail button,#recoff button,#recfail a{min-height:32px;padding:0 14px;border-radius:7px;border:1px solid var(--bo,#d0d7de);background:transparent;color:inherit;font:inherit;cursor:pointer}
#recfail a{display:inline-flex;align-items:center;text-decoration:none}
#vdel button.dno{background:#cf222e;border-color:#cf222e;color:#fff}
#recfail button.dgo{background:var(--ac,#0969da);border-color:var(--ac,#0969da);color:#fff}
.vids .bar{height:4px;border-radius:2px;background:var(--bo,#d0d7de);margin-top:3px;overflow:hidden}
.vids .bar i{display:block;height:100%;background:var(--ac,#0969da)}
.vids p{font-size:12px;color:var(--mu,#59636e);margin:6px 0 0}
#vplay{position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;flex-direction:column;gap:10px}
#vplay[hidden]{display:none}
#vplay video{max-width:92vw;max-height:84vh;border-radius:8px;background:#000}
#vplay button{min-height:36px}
body.replay header,body.replay aside,body.replay #hint,body.replay #pn{display:none!important}
body.replay #stage{position:fixed!important;inset:0;width:100vw;height:100vh;z-index:1}
`;
let styled = false;
const style = () => {
  if (styled) return;
  styled = true;
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.append(st);
};

/**
 * The Record button where nothing can be recorded: it stays in its place, dimmed, and says why when pressed. `why` is
 * the key of the text: a copy of the pages has no server to make the video (`recOffNoServer`), and a page that may
 * only look sends nothing (`recOffReadOnly`).
 */
export function recordOff({ box, text, why }) {
  style();
  const btn = document.createElement('button');
  btn.id = 'b-rec';
  // dimmed, yet a button that works: pressing it is how one learns why
  btn.className = 'rec off';
  box.append(btn);
  const paint = () => {
    const T = text();
    btn.innerHTML = '<i class="rd"></i><span></span>';
    btn.lastChild.textContent = T.rec;
    btn.title = T[why] || '';
  };
  btn.onclick = () => {
    const T = text();
    let d = document.querySelector('#recoff');
    if (!d) {
      d = document.createElement('dialog');
      d.id = 'recoff';
      document.body.append(d);
    }
    d.innerHTML = '<p></p><div class="dbt"><button></button></div>';
    d.querySelector('p').textContent = T[why] || '';
    const ok = d.querySelector('button');
    ok.textContent = T.close;
    ok.onclick = () => d.close();
    d.showModal();
  };
  paint();
  return { retext: paint };
}

/**
 * The Record button and the format of the video. `box`: an empty element in the header; `frame`: the view, where a
 * format other than the whole view darkens what stays out. `snapshot()`: the page as it is when recording starts
 * ({ scenario, view, inside, level, sel, layers }); `camera()`: { p, q, f } now; `size()`: [w, h] of the view.
 * The page calls `tick()` each frame and `act({ act, ..., cap })` for each thing switched. `onSent(id)` after a take
 * went to the server. The take keeps the part of the view the format keeps: its size, and a narrower field of view.
 */
export function takeRecorder({ box, frame, text, snapshot, camera, size, onSent }) {
  style();
  let take = null,
    t0 = 0,
    last = '',
    lastT = 0, // when the last camera sample was written
    held = null, // a sample not written yet: the camera moved again within a video frame of the last one
    clock = 0,
    sending = false,
    fmt = 'screen';
  try {
    const v = localStorage.getItem('floorplan3d-video-format');
    if (v in FORMATS) fmt = v;
  } catch {
    /* private mode */
  }
  const now = () => (performance.now() - t0) / 1000;
  // the time of an event: never past the longest take, even when the clock that stops it ran late (a hidden tab)
  const at = () => Math.min(MAX_SECONDS, Math.round(now() * 1000) / 1000);
  const flush = () => {
    if (!held) return;
    take.events.push(held);
    lastT = held.t;
    held = null;
  };
  const pick = document.createElement('select');
  pick.className = 'recf';
  pick.id = 'rec-format';
  const btn = document.createElement('button');
  btn.id = 'b-rec';
  btn.className = 'rec';
  box.append(pick, btn);
  const mask = document.createElement('div');
  mask.id = 'rec-frame';
  frame.append(mask);
  const rect = () => {
    const [W, H] = size();
    return frameRect(W, H, FORMATS[fmt]);
  };
  function place() {
    const r = rect();
    mask.hidden = !FORMATS[fmt];
    Object.assign(mask.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
  }
  new ResizeObserver(place).observe(frame);
  pick.onchange = () => {
    fmt = pick.value;
    try {
      localStorage.setItem('floorplan3d-video-format', fmt);
    } catch {
      /* private mode */
    }
    place();
  };
  function paint() {
    const T = text(),
      s = take ? Math.floor(now()) : 0;
    pick.innerHTML = Object.keys(FORMATS)
      .map(
        k =>
          `<option value="${k}"${k === fmt ? ' selected' : ''}>${T['fmt' + k[0].toUpperCase() + k.slice(1)] || k}</option>`,
      )
      .join('');
    pick.setAttribute('aria-label', T.recFormat || '');
    pick.title = T.recFormat || '';
    pick.disabled = !!take || sending;
    btn.classList.toggle('on', !!take);
    btn.disabled = sending;
    btn.innerHTML = '<i class="rd"></i><span></span>';
    btn.lastChild.textContent = sending
      ? T.recSending
      : take
        ? `${T.recStop} ${Math.floor(s / 60)}:${two(s % 60)}`
        : T.rec;
    btn.title = take ? '' : T.recHint || '';
  }
  const cam = () => {
    const c = camera(),
      [, H] = size();
    return { p: c.p.map(r4), q: c.q.map(r4), f: r4(cropFov(c.f, H, rect().h)) };
  };
  function start() {
    const { w, h } = rect();
    t0 = performance.now();
    take = { v: 1, w, h, start: { ...snapshot(), cam: cam() }, events: [] };
    last = JSON.stringify(take.start.cam);
    lastT = 0;
    held = null;
    document.documentElement.dataset.recording = '1';
    clock = setInterval(() => (now() >= MAX_SECONDS - 0.5 ? stop() : paint()), 500);
    paint();
  }
  async function send(t) {
    const r = await fetch('api/videos', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ take: t }),
    });
    const o = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(o.error || r.status);
    return o.id;
  }
  /**
   * The take did not reach the server. It is not thrown away: send it again, keep it as a file (the `video` command
   * makes the video of it), or let it go. Resolves true for "send again".
   */
  const failed = (t, why) =>
    new Promise(ok => {
      const T = text();
      let d = document.querySelector('#recfail');
      if (!d) {
        d = document.createElement('dialog');
        d.id = 'recfail';
        document.body.append(d);
      }
      d.innerHTML =
        '<p></p><div class="dbt"><button value="drop"></button><a download="take.json"></a><button value="again" class="dgo"></button></div>';
      d.querySelector('p').textContent = fill(T.recFailed, why);
      const [drop, again] = d.querySelectorAll('button'),
        a = d.querySelector('a');
      drop.textContent = T.recDiscard;
      again.textContent = T.recRetry;
      a.textContent = T.recSave;
      a.href = URL.createObjectURL(new Blob([JSON.stringify(t)], { type: 'application/json' }));
      // Esc does not close it: closing would let the take go without anyone choosing that
      d.oncancel = e => e.preventDefault();
      for (const b of [drop, again]) b.onclick = () => d.close(b.value);
      d.onclose = () => {
        URL.revokeObjectURL(a.href);
        ok(d.returnValue === 'again');
      };
      d.returnValue = '';
      d.showModal();
    });
  async function stop() {
    if (!take) return;
    flush();
    const t = take;
    take = null;
    clearInterval(clock);
    delete document.documentElement.dataset.recording;
    t.duration = Math.max(0.2, at());
    // the camera where it ended, so the video holds the last frame to the end
    t.events.push({ t: t.duration, cam: cam() });
    sending = true;
    paint();
    try {
      for (;;)
        try {
          onSent(await send(t));
          break;
        } catch (e) {
          if (!(await failed(t, e.message))) break;
        }
    } finally {
      sending = false;
      paint();
    }
  }
  btn.onclick = () => (take ? stop() : start());
  addEventListener('beforeunload', e => {
    if (take || sending) e.preventDefault();
  });
  paint();
  place();
  return {
    /**
     * Each frame: the camera, when it moved. The video has 30 frames a second, so that is as often as a sample is
     * written (a 144 Hz screen would only make the take five times heavier); where the camera came to rest is always
     * written, with its own time.
     */
    tick() {
      if (!take) return;
      const c = cam(),
        k = JSON.stringify(c);
      if (k === last) return flush();
      last = k;
      const t = at();
      if (t - lastT < 1 / 31) held = { t, cam: c };
      else {
        held = null;
        lastT = t;
        take.events.push({ t, cam: c });
      }
    },
    /** Something switched: { act: 'scenario' | 'layers' | 'view' | 'enter' | 'select' | 'level' | 'variant', ..., cap }. */
    act(a) {
      if (!take) return;
      flush();
      take.events.push({ t: at(), ...a });
    },
    retext: paint,
    get recording() {
      return !!take;
    },
  };
}

/** The captions of a replay, drawn over the view. */
export function captionBox(frame) {
  style();
  const cap = document.createElement('div');
  cap.id = 'rec-cap';
  frame.append(cap);
  return list => {
    cap.innerHTML = '';
    for (const c of list) {
      const d = document.createElement('div');
      d.textContent = c.text;
      d.style.opacity = c.opacity;
      cap.append(d);
    }
  };
}

const when = iso => {
  const d = new Date(iso);
  return `${two(d.getDate())}/${two(d.getMonth() + 1)} ${two(d.getHours())}:${two(d.getMinutes())}`;
};
const mmss = s => `${Math.floor(s / 60)}:${two(Math.round(s) % 60)}`;
/**
 * The videos of the house, for the side panel: made ones to watch and download, the others with how far they are.
 * `el` keeps itself up to date while a video is being made; `refresh()` asks the server again. `fold(details, name)`
 * makes its section remember whether it was left open.
 */
export function videoList({ text, name, fold = () => {} }) {
  style();
  const el = document.createElement('div');
  el.className = 'vids';
  let list = [],
    timer = 0,
    drawn = null;
  const player = () => {
    let o = document.querySelector('#vplay');
    if (!o) {
      o = document.createElement('div');
      o.id = 'vplay';
      o.hidden = true;
      o.innerHTML = '<video controls playsinline></video><button></button>';
      o.querySelector('button').onclick = () => {
        o.querySelector('video').pause();
        o.hidden = true;
      };
      o.addEventListener('click', e => {
        if (e.target === o) o.querySelector('button').click();
      });
      document.body.append(o);
    }
    o.querySelector('button').textContent = text().close;
    return o;
  };
  /** Asks before a video goes: resolves true for Delete. */
  const ask = T =>
    new Promise(ok => {
      let d = document.querySelector('#vdel');
      if (!d) {
        d = document.createElement('dialog');
        d.id = 'vdel';
        document.body.append(d);
      }
      d.innerHTML = `<p>${T.videoDeleteAsk}</p><div class="dbt"><button value="no">${T.videoKeep}</button><button value="yes" class="dno">${T.videoDelete}</button></div>`;
      for (const b of d.querySelectorAll('button')) b.onclick = () => d.close(b.value);
      d.onclose = () => ok(d.returnValue === 'yes');
      d.returnValue = '';
      d.showModal();
    });
  const trash = T =>
    `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/></svg><span class="vh">${T.videoDelete}</span>`;
  function draw() {
    const T = text();
    const html = !list.length
      ? ''
      : `<details class="sec"><summary>${T.videos} <b>${list.length}</b></summary><div class="sb">${list
          .map(v => {
            const what = `${when(v.created)} · ${mmss(v.duration)}`,
              del = `<button class="del" data-del="${v.id}" title="${T.videoDelete}">${trash(T)}</button>`,
              pc = Math.round((v.progress || 0) * 100);
            if (v.state === 'done')
              return `<div class="vr"><span>${what}</span><button data-play="${v.id}">${T.videoWatch}</button><a href="api/videos/${v.id}.mp4" download="${name()}-${v.id}.mp4">${T.videoDownload}</a>${del}</div>`;
            if (v.state === 'failed')
              return `<div class="vr"><span>${what}<br><small>${T.videoFailed}</small></span>${del}</div>`;
            return `<div class="vr"><span>${what}<br><small>${v.state === 'rendering' ? fill(T.videoMaking, pc) : T.videoQueued}</small><div class="bar"><i style="width:${pc}%"></i></div></span>${del}</div>`;
          })
          .join('')}<p>${T.videoKept}</p></div></details>`;
    // drawn again only when something changed: while a video waits the list is read every 2 s, and a list made
    // anew each time would take a button away from under the finger and fold the section back
    if (html === drawn) return;
    drawn = html;
    el.innerHTML = html;
    if (!list.length) return;
    fold(el.querySelector('details'), 'videos');
    for (const b of el.querySelectorAll('[data-del]'))
      b.onclick = async () => {
        if (!(await ask(text()))) return;
        b.disabled = true;
        await fetch(`api/videos/${b.dataset.del}`, { method: 'DELETE' }).catch(() => {});
        // drawn again even if the video is still there (the delete did not get through): the button works again
        drawn = null;
        refresh();
      };
    for (const b of el.querySelectorAll('[data-play]'))
      b.onclick = () => {
        const o = player(),
          v = o.querySelector('video');
        v.src = `api/videos/${b.dataset.play}.mp4`;
        o.hidden = false;
        v.play().catch(() => {});
      };
  }
  async function refresh() {
    clearTimeout(timer);
    try {
      const r = await fetch('api/videos');
      if (!r.ok) return;
      // an id goes into the page's markup: only the ones the server gives its videos are listed
      list = ((await r.json()).videos || []).filter(v => /^v[0-9]{8}-[0-9]{6}-[a-z0-9]{4}$/.test(v.id));
    } catch {
      return;
    }
    draw();
    // while one is on its way, look again every 2 s
    if (list.some(v => v.state === 'queued' || v.state === 'rendering')) timer = setTimeout(refresh, 2000);
  }
  return { el, refresh, draw };
}

/** Where each item is in a three.js group: one box around the meshes that carry its id. */
export function meshBoxes(THREE, group) {
  const out = new Map();
  group.updateMatrixWorld(true);
  group.traverse(o => {
    if (!o.isMesh || !o.userData.id) return;
    const b = new THREE.Box3().setFromObject(o);
    if (b.isEmpty()) return;
    if (out.has(o.userData.id)) out.get(o.userData.id).union(b);
    else out.set(o.userData.id, b);
  });
  return out;
}
const FX = { add: 0x3fb950, chg: 0xe3b341, del: 0xf85149 };
/**
 * Flashes in a three.js scene: a see-through box with bright edges over each box, pulsing twice and gone after
 * 1.8 s of `clock()` (milliseconds: the replay's time in a video). The page calls `step()` before each frame.
 */
export function threeFlash(THREE, scene, clock) {
  const live = [];
  const flash = list => {
    const t0 = clock();
    for (const { kind, box } of list) {
      const size = box.getSize(new THREE.Vector3()).addScalar(0.06),
        g = new THREE.BoxGeometry(size.x, Math.max(size.y, 0.05), size.z),
        fill = new THREE.Mesh(
          g,
          new THREE.MeshBasicMaterial({
            color: FX[kind],
            transparent: true,
            opacity: 0,
            depthTest: false,
            depthWrite: false,
          }),
        ),
        edge = new THREE.LineSegments(
          new THREE.EdgesGeometry(g),
          new THREE.LineBasicMaterial({ color: FX[kind], transparent: true, opacity: 0, depthTest: false }),
        );
      const o = new THREE.Group();
      o.add(fill, edge);
      o.position.copy(box.getCenter(new THREE.Vector3()));
      o.renderOrder = fill.renderOrder = edge.renderOrder = 999;
      o.name = 'flash';
      scene.add(o);
      live.push({ o, fill, edge, g, t0 });
    }
  };
  /** Moves the flashes on; true while there is one, so the page draws the frame. */
  flash.step = () => {
    const now = clock(),
      busy = live.length > 0;
    for (let i = live.length - 1; i >= 0; i--) {
      const m = live[i],
        t = Math.min(1, Math.max(0, (now - m.t0) / 1800)),
        k = t < 0.12 ? t / 0.12 : (1 - t) * (0.6 + 0.4 * Math.cos((t - 0.12) * Math.PI * 4.5));
      m.fill.material.opacity = 0.42 * k;
      m.edge.material.opacity = k;
      if (t >= 1) {
        scene.remove(m.o);
        m.g.dispose();
        m.edge.geometry.dispose();
        m.fill.material.dispose();
        m.edge.material.dispose();
        live.splice(i, 1);
      }
    }
    return busy;
  };
  return flash;
}

// ---------- the pace of the 3D page ----------

/**
 * The share of its full resolution (1 = all of it) the page draws with while the camera moves. A machine that takes
 * long over a frame gets fewer points to draw, so turning the house stays smooth; when the camera stops, the page draws
 * one whole picture. Nothing changes on a machine that keeps up.
 *
 * `frame(now, moving)` is called for every frame drawn (`now` in ms; `moving`: the camera moved since the frame before)
 * and answers the share to draw it with. `skip()` is called when a turn of the loop draws nothing: the time until the
 * next frame is then no measure of what a frame costs. A frame within `rest` ms of the camera's last move keeps the
 * fewer points, so a short pause costs nothing; `owes(now)` says a whole picture is due: the camera stopped `rest` ms
 * ago on a frame drawn with fewer points.
 *
 * Two frames in a row slower than `slow` ms bring the share down, towards `aim` ms a frame and never under `least`;
 * forty in a row faster than `fast` ms bring it back up a step.
 */
export function pacer({ least = 0.5, slow = 50, fast = 20, aim = 33, rest = 250 } = {}) {
  let share = 1, // while the camera moves
    used = 1, // what the last frame was drawn with
    last = 0, // when the last moving frame was drawn
    chained = false, // the turn of the loop before this one drew a moving frame too
    slows = 0,
    fasts = 0;
  return {
    frame(now, moving) {
      if (!moving) {
        chained = false;
        return (used = now - last < rest ? share : 1);
      }
      const dt = now - last;
      if (chained) {
        if (dt > slow) {
          fasts = 0;
          if (++slows >= 2) {
            share = Math.max(least, share * Math.min(0.85, Math.max(0.5, Math.sqrt(aim / dt))));
            slows = 0;
          }
        } else if (dt < fast) {
          slows = 0;
          if (++fasts >= 40) {
            share = Math.min(1, share * 1.25);
            fasts = 0;
          }
        } else slows = fasts = 0;
      } else slows = fasts = 0;
      last = now;
      chained = true;
      return (used = share);
    },
    skip() {
      chained = false;
    },
    owes: now => used < 1 && now - last >= rest,
    get share() {
      return share;
    },
  };
}
