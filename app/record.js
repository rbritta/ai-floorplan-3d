/* global MediaRecorder, DOMPoint, CropTarget -- browser APIs */
// Recording the page as a video, with captions of what changes: the "Record" button both pages share.
// While it records (or with ?captions=1 in the address), each button pressed is captioned, and when the items settle
// after a change (a drag, an edit, a scenario switched on, an update from the CLI) a caption says what changed and the
// pieces that changed flash for a moment: green added, amber changed, red taken away.
// The pure part (changes, captionLines) has no imports, so the tests run it in Node.

const IGNORE = new Set(['order']);
/** The word a changed field is told by: x and y are "position", w and h "size"... */
const WORD = {
  x: 'position',
  y: 'position',
  center: 'position',
  wall: 'position',
  room: 'position',
  w: 'size',
  h: 'size',
  rot: 'turn',
  facing: 'turn',
  target: 'turn',
  color: 'color',
  accent: 'color',
  kind: 'kind',
  corner: 'kind',
  basins: 'kind',
  model: 'kind',
  height: 'height',
  z: 'height',
  sill: 'height',
  top: 'height',
  ceilingHeight: 'height',
  name: 'name',
  opens: 'opening',
  leaves: 'opening',
  glass: 'opening',
  side: 'opening',
  flip: 'opening',
  open: 'opening',
  full: 'opening',
  level: 'level',
  layer: 'layer',
  group: 'group',
  photos: 'photos',
  notes: 'notes',
  onPlan: 'plan',
  openTo: 'opening',
  label: 'name',
  floor: 'finish',
  ceilingFinish: 'finish',
};
const fill = (s, ...a) => String(s).replace(/\{(\d)\}/g, (_, i) => a[i]);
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
      k => !IGNORE.has(k) && json(a[k]) !== json(b[k]),
    );
    if (fields.length) changed.push({ item: b, fields });
  }
  return { added, removed, changed };
}

/** The changes as a few caption lines, in the page's words: alike changes share a line. */
export function captionLines(ch, T, max = 5) {
  const name = i => i.name || i.id,
    names = list => (list.length > 2 ? fill(T.capMore, name(list[0]), list.length - 1) : list.map(name).join(', '));
  const lines = [],
    count = [];
  const words = new Map();
  for (const c of ch.changed) {
    const w = [...new Set(c.fields.map(f => WORD[f] || f))].map(k => (T.capFields && T.capFields[k]) || k),
      key = w.join(', ');
    if (!words.has(key)) words.set(key, []);
    words.get(key).push(c.item);
  }
  if (ch.added.length) {
    lines.push(fill(T.capNew, names(ch.added)));
    count.push(ch.added.length);
  }
  if (ch.removed.length) {
    lines.push(fill(T.capGone, names(ch.removed)));
    count.push(ch.removed.length);
  }
  for (const [w, list] of words) {
    lines.push(`${names(list)}: ${w}`);
    count.push(list.length);
  }
  if (lines.length <= max) return lines;
  const rest = count.slice(max - 1).reduce((s, n) => s + n, 0);
  return [...lines.slice(0, max - 1), fill(T.capOthers, rest)];
}

const CSS = `
#rec-cap{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;z-index:60;pointer-events:none;width:max-content;max-width:min(92vw,900px)}
#rec-cap div{background:rgba(13,17,23,.88);color:#fff;font:600 18px/1.35 Inter,system-ui,-apple-system,'Segoe UI',sans-serif;padding:8px 16px;border-radius:10px;box-shadow:0 4px 18px rgba(0,0,0,.35);text-align:center;animation:rec-in .25s ease-out;transition:opacity .5s}
#rec-cap div.out{opacity:0}
@keyframes rec-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
#rec:not(:empty){margin-left:auto}
#rec:not(:empty)+.bt3{margin-left:0}
button.rec .rd{width:10px;height:10px;border-radius:50%;background:#d1242f;display:inline-block}
button.rec.on{background:#d1242f;border-color:#d1242f;color:#fff;font-variant-numeric:tabular-nums}
button.rec.on .rd{background:#fff;border-radius:2px;animation:rec-blink 1s steps(2) infinite}
@keyframes rec-blink{50%{opacity:.25}}
.fx{vector-effect:non-scaling-stroke;stroke-width:3px;pointer-events:none;animation:rec-fx 1.8s ease-out forwards}
.fx-add{fill:rgba(63,185,80,.25);stroke:#3fb950}
.fx-chg{fill:rgba(242,204,96,.3);stroke:#e3b341}
.fx-del{fill:rgba(248,81,73,.18);stroke:#f85149;stroke-dasharray:6 4}
@keyframes rec-fx{0%{opacity:0}12%{opacity:1}35%{opacity:.4}55%{opacity:1}100%{opacity:0}}
`;
// avc3 first: it lets the size change during the video (a cropped tab that scrolls)
const TYPES = [
  'video/mp4;codecs=avc3.640033',
  'video/mp4;codecs=avc3',
  'video/mp4;codecs=avc1.640033',
  'video/mp4;codecs=avc1.640028',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm',
];
const slug = s =>
  String(s || 'house')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase() || 'house';
const two = n => String(n).padStart(2, '0');

/**
 * The Record button and the captions. `box`: an empty element in the header for the button. `frame`: the element
 * the video shows, where the captions go. `source()`: where the video comes from, `{ stream, stop }` (canvasSource);
 * without it, the tab, cropped to `frame` where the browser can (it asks for permission). `text()`: the page's
 * words. `items()`: the items shown. `boxes()`: a Map from item id to where it is drawn, in whatever `flash` takes.
 * `flash([{ id, kind, box }])`: makes them flash. `layerOf(item)`: its layer. `name()`: the house, for the file.
 * The page calls `note()` after each time it draws the items.
 */
export function recorder({ box, frame, source, sharp, page, text, items, boxes, flash, layerOf, name }) {
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.append(st);
  const cap = document.createElement('div');
  cap.id = 'rec-cap';
  cap.setAttribute('aria-live', 'polite');
  (frame || document.body).append(cap);
  const always = new URLSearchParams(location.search).get('captions') === '1';
  let rec = null,
    t0 = 0,
    clock = 0,
    base = null,
    baseBoxes = new Map(),
    settle = 0;
  const active = () => always || !!rec;

  function say(lines) {
    for (const l of lines) {
      const d = document.createElement('div');
      d.textContent = l;
      cap.append(d);
      setTimeout(() => d.classList.add('out'), 4000);
      setTimeout(() => d.remove(), 4600);
    }
    while (cap.children.length > 6) cap.firstChild.remove();
  }
  const snapshot = () => items().map(i => JSON.parse(JSON.stringify(i)));
  function begin() {
    base = snapshot();
    baseBoxes = boxes();
  }
  function settled() {
    settle = 0;
    if (!active()) return;
    if (!base) return begin();
    const now = snapshot(),
      ch = changes(base, now);
    const lines = captionLines(ch, text());
    const at = boxes();
    if (lines.length) {
      say(lines);
      flash(
        [
          ...ch.added.map(i => ({ id: i.id, kind: 'add', box: at.get(i.id) })),
          ...ch.changed.map(c => ({ id: c.item.id, kind: 'chg', box: at.get(c.item.id) })),
          ...ch.removed.map(i => ({ id: i.id, kind: 'del', box: baseBoxes.get(i.id) })),
        ].filter(e => e.box),
      );
    }
    base = now;
    baseBoxes = at;
  }

  // a caption for each button pressed, switch turned or option picked
  const label = el => (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
  document.addEventListener(
    'click',
    e => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (rec && a && !a.download && a.target !== '_blank') {
        // going to the other page ends this one's video: save it first
        e.preventDefault();
        stop().then(() => (location.href = a.href));
        return;
      }
      const b = e.target.closest && e.target.closest('button');
      if (!active() || !b || b.closest('[data-nocap]') || b.closest('.ov') || b.disabled) return;
      const T = text(),
        l = label(b);
      if (!l) return;
      const p = b.getAttribute('aria-pressed');
      say([p == null ? l : fill(p === 'true' ? T.capOff : T.capOn, l)]);
    },
    true,
  );
  document.addEventListener(
    'change',
    e => {
      const t = e.target;
      if (!active() || t.closest('[data-nocap]')) return;
      const T = text();
      if (t.type === 'checkbox') {
        const l = label(t.closest('label') || t);
        if (l) say([fill(t.checked ? T.capOn : T.capOff, l)]);
        if (t.checked && t.dataset.l)
          setTimeout(() => {
            const at = boxes();
            flash(
              items()
                .filter(i => layerOf(i) === t.dataset.l)
                .map(i => ({ id: i.id, kind: 'add', box: at.get(i.id) }))
                .filter(x => x.box),
            );
          }, 350);
      } else if (t.tagName === 'SELECT' && t.selectedOptions[0]) {
        const l = t.getAttribute('aria-label'),
          o = t.selectedOptions[0].textContent.trim();
        say([l ? `${l}: ${o}` : o]);
      }
    },
    true,
  );
  addEventListener('beforeunload', e => {
    if (rec) e.preventDefault();
  });

  // the button
  const can = !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia && window.MediaRecorder);
  let btn = null;
  function paint() {
    if (!btn) return;
    const T = text(),
      s = Math.floor((Date.now() - t0) / 1000);
    btn.classList.toggle('on', !!rec);
    btn.innerHTML = `<i class="rd"></i><span></span>`;
    btn.lastChild.textContent = rec ? `${T.recStop} ${Math.floor(s / 60)}:${two(s % 60)}` : T.rec;
    btn.title = rec ? '' : T.recHint || '';
  }
  /** The tab, cropped to the frame: only the content, without the header and panels. */
  async function tabSource() {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 30 },
      audio: false,
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
      surfaceSwitching: 'exclude',
    });
    if (frame && window.CropTarget)
      try {
        await stream.getVideoTracks()[0].cropTo(await CropTarget.fromElement(frame));
      } catch {
        /* the whole tab, then */
      }
    return { stream, stop() {} };
  }
  async function start() {
    let src;
    try {
      if (sharp) sharp(true);
      src = source ? source() : await tabSource();
    } catch {
      if (sharp) sharp(false);
      return; // not allowed, or the picker was closed
    }
    const stream = src.stream;
    const type = TYPES.find(t => MediaRecorder.isTypeSupported(t)) || '';
    // a steady, high bitrate: the encoder's own choice blurs a calm picture
    const r = new MediaRecorder(stream, {
        ...(type ? { mimeType: type } : {}),
        videoBitsPerSecond: 20e6,
        videoBitrateMode: 'constant',
      }),
      parts = [];
    r.ondataavailable = e => e.data && e.data.size && parts.push(e.data);
    r.done = new Promise(ok => {
      r.onstop = () => {
        src.stop();
        if (sharp) sharp(false);
        for (const tr of stream.getTracks()) tr.stop();
        const kind = r.mimeType || type || 'video/webm',
          d = new Date(),
          file = `${slug(name())}-${page}-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.${kind.includes('mp4') ? 'mp4' : 'webm'}`;
        const url = URL.createObjectURL(new Blob(parts, { type: kind })),
          a = document.createElement('a');
        a.href = url;
        a.download = file;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        say([fill(text().recSaved, file)]);
        ok();
      };
    });
    stream.getVideoTracks()[0].addEventListener('ended', () => stop());
    rec = r;
    t0 = Date.now();
    document.documentElement.dataset.recording = '1';
    begin();
    r.start(1000);
    clock = setInterval(paint, 500);
    paint();
  }
  async function stop() {
    if (!rec) return;
    const r = rec;
    rec = null;
    clearInterval(clock);
    delete document.documentElement.dataset.recording;
    if (r.state !== 'inactive') r.stop();
    paint();
    await r.done;
  }
  if (can && box) {
    btn = document.createElement('button');
    btn.id = 'b-rec';
    btn.className = 'rec';
    btn.dataset.nocap = '1';
    btn.onclick = () => (rec ? stop() : start());
    box.append(btn);
    paint();
  }
  return {
    /** After the page drew its items: when they stop changing, say what changed. */
    note() {
      if (!active()) return;
      clearTimeout(settle);
      settle = setTimeout(settled, 400);
    },
    /** The words changed (the house's language is known only once it loads). */
    retext: paint,
    get recording() {
      return !!rec;
    },
    say,
  };
}

/**
 * A video of a canvas (the 3D view) with what floats over it drawn in: `over()` lists the elements to draw (the
 * names over the rooms, the captions), each as its box with its text, in its own colours. No permission is asked,
 * and the video has only the view. At most 2560 pixels wide, an even size.
 */
export function canvasSource(src, over) {
  const k = Math.min(1, 2560 / src.width),
    c = document.createElement('canvas');
  c.width = Math.round((src.width * k) / 2) * 2;
  c.height = Math.round((src.height * k) / 2) * 2;
  const g = c.getContext('2d');
  let on = true;
  const draw = () => {
    if (!on) return;
    g.drawImage(src, 0, 0, c.width, c.height);
    const at = src.getBoundingClientRect(),
      s = c.width / Math.max(1, at.width);
    for (const el of over()) paintBox(g, el, at, s);
    requestAnimationFrame(draw);
  };
  draw();
  return {
    stream: c.captureStream(30),
    stop() {
      on = false;
    },
  };
}
/** An element as a box with its text: its background, corners, colour and font, scaled by s. */
function paintBox(g, el, at, s) {
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height || !el.textContent) return;
  const cs = getComputedStyle(el);
  let a = Number(cs.opacity);
  for (let p = el.parentElement; p && a > 0; p = p.parentElement) {
    const ps = getComputedStyle(p);
    if (ps.display === 'none' || ps.visibility === 'hidden') return;
    a *= Number(ps.opacity);
  }
  if (!(a > 0)) return;
  const x = (r.left - at.left) * s,
    y = (r.top - at.top) * s,
    w = r.width * s,
    h = r.height * s;
  g.save();
  g.globalAlpha = a;
  g.fillStyle = cs.backgroundColor;
  g.beginPath();
  g.roundRect(x, y, w, h, (parseFloat(cs.borderTopLeftRadius) || 0) * s);
  g.fill();
  g.fillStyle = cs.color;
  g.font = `${cs.fontWeight} ${parseFloat(cs.fontSize) * s}px ${cs.fontFamily}`;
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.fillText(el.textContent, x + w / 2, y + h / 2, w - (parseFloat(cs.paddingLeft) || 0) * s);
  g.restore();
}

/** Where each item is drawn on an SVG plan, in the plan's units: `[data-id]` groups, their main shape when they have one. */
export function svgBoxes(svg, layer) {
  const out = new Map(),
    m = svg.getScreenCTM();
  if (!m) return out;
  const inv = m.inverse();
  for (const g of layer.querySelectorAll('[data-id]')) {
    const el = g.querySelector('.rb') || g,
      r = el.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    const a = new DOMPoint(r.left, r.top).matrixTransform(inv),
      b = new DOMPoint(r.right, r.bottom).matrixTransform(inv);
    out.set(g.dataset.id, [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)]);
  }
  return out;
}

/** Flashes on an SVG plan: a rectangle over each box, gone after the animation. */
export function svgFlash(svg) {
  return list => {
    let g = svg.querySelector('#fx');
    if (!g) {
      g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.id = 'fx';
      svg.append(g);
    }
    for (const { kind, box: b } of list) {
      const pad = 6,
        r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      r.setAttribute('class', `fx fx-${kind}`);
      r.setAttribute('x', b[0] - pad);
      r.setAttribute('y', b[1] - pad);
      r.setAttribute('width', b[2] - b[0] + 2 * pad);
      r.setAttribute('height', b[3] - b[1] + 2 * pad);
      r.setAttribute('rx', 6);
      g.append(r);
      setTimeout(() => r.remove(), 1900);
    }
  };
}

const FX = { add: 0x3fb950, chg: 0xe3b341, del: 0xf85149 };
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
/** Flashes in a three.js scene: a see-through box with bright edges over each box, pulsing twice and gone. */
export function threeFlash(THREE, scene) {
  return list => {
    const made = [];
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
      made.push({ o, fill, edge, g });
    }
    if (!made.length) return;
    const t0 = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - t0) / 1800),
        k = t < 0.12 ? t / 0.12 : (1 - t) * (0.6 + 0.4 * Math.cos((t - 0.12) * Math.PI * 4.5));
      for (const m of made) {
        m.fill.material.opacity = 0.42 * k;
        m.edge.material.opacity = k;
      }
      if (t < 1) return requestAnimationFrame(step);
      for (const m of made) {
        scene.remove(m.o);
        m.g.dispose();
        m.edge.geometry.dispose();
        m.fill.material.dispose();
        m.edge.material.dispose();
      }
    };
    requestAnimationFrame(step);
  };
}
