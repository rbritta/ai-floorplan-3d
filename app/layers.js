// Layers: the objects of a house come in layers (furniture, cameras, lights, electrical...) that the pages show or
// hide. This is the "Layers" menu both pages share; what is hidden is kept per house in the browser, and the address
// can set it: ?hide=furniture,garden or ?only=cameras, ?night=1 for the lights on (3D), ?labels=0 without the names.
// A mezzanine is not a layer: its button hides the slab and all that stands on it, whatever layer each piece is in,
// to show what is under it (?mezzanine=0). The fences of the lot (house.json `fences`) are no objects either: on the
// page that draws them they are one more line of the menu (?fences=0), and an object in the layer `fences` (a gate
// post, the electric fence on a wall) goes with them.
import { LAYERS, layerOf } from './furniture.js';
import { esc, LAYER_KEY, mezzanineTiers } from './core.js';

const param = k => new URLSearchParams(location.search).get(k);
const FENCES = 'fences';
// layer keys as the house writes them (lowercase letters, digits, hyphens): ?hide=Furniture means furniture, and what
// is no key at all is left out, so it never reaches a take, which the server would refuse whole
const keys = l => [...new Set(l.map(s => String(s).trim().toLowerCase()).filter(s => LAYER_KEY.test(s)))];
const list = v => keys(String(v || '').split(','));

/** Name and colour of a layer: house.json `layers` first, then the page's words, then the key. */
export function layerInfo(key, house, T) {
  const own = (house && house.layers && house.layers[key]) || {};
  return {
    key,
    name: own.name || (T.layers && T.layers[key]) || key,
    color: own.color || (LAYERS[key] && LAYERS[key].color) || '#8b8f93',
  };
}

/** A collapsible section that remembers, in this browser, whether it was left open. */
export function keepOpen(d, name, open = true) {
  const k = 'floorplan3d-open-' + name;
  let v = null;
  try {
    v = localStorage.getItem(k);
  } catch {
    /* private mode: open as it comes */
  }
  d.open = v == null ? open : v === '1';
  d.addEventListener('toggle', () => {
    try {
      localStorage.setItem(k, d.open ? '1' : '0');
    } catch {
      /* private mode */
    }
  });
}

/**
 * The button that turns an overlay scenario (a renovation kept as changes on top of another) on and off: on the
 * base it shows the overlay's name and opens it; on the overlay it is pressed and goes back to the base. Hidden when
 * the open scenario has neither. `go(id)` switches the page to that scenario.
 */
export function overlaySwitch(btn, D, go) {
  const list = D.scenarios || [],
    cur = list.find(s => s.id === D.scenario),
    on = cur && cur.overlay && list.some(s => s.id === cur.base) ? cur : null,
    to = on ? on.base : (list.find(s => s.overlay && s.base === D.scenario) || {}).id;
  btn.hidden = !to;
  if (!to) return;
  btn.textContent = (on || list.find(s => s.id === to)).name;
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  btn.onclick = () => go(to);
}

/**
 * The layers menu. `box` is an empty element: in the header, a menu that opens; with `inline`, a section that folds
 * (a side panel). Last comes the Labels layer: the names drawn over the rooms and pieces (body.nolabels when off).
 * `onChange()` runs after any change, with what changed: { layer, on }, { night }, { labels }, { fences } or
 * { mezzanine }; read `hidden(item)`, `night` and `fences` from the returned object, `setNight(on)` for a Night button,
 * and `state()` / `set(state)` to keep and bring back what shows (a video's replay). The browser keeps what was chosen
 * in it, a piece at a time (the layers hidden, the lights, the names, the fences, the mezzanine): a piece nobody chose
 * follows the house.
 *
 * `fences`: the page draws the fences of the lot (house.json `fences`: walls, railings, gates). While the house has
 * some, a Fences line before Labels takes them all out, to see the house from the street with nothing in front of it.
 * The objects in the layer `fences` go with that line (on a page that draws no fences, it is there for them alone).
 *
 * `mezzanine` is the page's Mezzanine button: there only while the house has a mezzanine (an object of that kind),
 * pressed while it shows. Released, the slab and what stands on it are hidden (core's mezzanineTiers says what). With
 * `fromAbove` (a plan, seen from above) what is under a mezzanine is hidden while it shows: each press shows one of
 * the two floors.
 */
export function layersMenu(box, { inline = false, onChange, mezzanine = null, fromAbove = false, fences = false }) {
  const st = {
    hide: new Set(),
    night: false,
    labels: true,
    mezzanine: true,
    fences: true,
    pieces: false, // some object is in the layer `fences`
    house: null,
    T: {},
    keys: [],
  };
  const fenced = () =>
    st.pieces || (fences && !!(st.house && Array.isArray(st.house.fences) && st.house.fences.length));
  let tiers = { on: new Map(), under: new Map() };
  const labels = () => document.body.classList.toggle('nolabels', !st.labels);
  const button = () => {
    if (!mezzanine) return;
    mezzanine.hidden = !tiers.on.size;
    mezzanine.textContent = st.T.mezzanineBtn || 'Mezzanine';
    mezzanine.title = st.T.mezzanineTip || '';
    mezzanine.setAttribute('aria-pressed', st.mezzanine ? 'true' : 'false');
  };
  let key = null,
    own = {}; // what was chosen in this browser: hide, night, labels, fences, mezzanine, each only once chosen
  const save = () => {
    try {
      if (key) localStorage.setItem(key, JSON.stringify({ v: 2, ...own }));
    } catch {
      /* private mode: the choice lasts until the page closes */
    }
  };
  function draw() {
    button();
    const lot = fenced() ? 1 : 0;
    box.hidden = !st.keys.length && !lot;
    if (box.hidden) return;
    // the names are one more layer of the list, and count as one; so are the fences of the lot
    const shown = st.keys.filter(k => !st.hide.has(k)).length + (st.labels ? 1 : 0) + (lot && st.fences ? 1 : 0),
      title = `${esc(st.T.layersTitle || 'Layers')} <b>${shown}/${st.keys.length + 1 + lot}</b>`,
      fenceLine = lot
        ? `<label><input type="checkbox" data-fences="1"${st.fences ? ' checked' : ''}><i style="background:${esc(layerInfo(FENCES, st.house, st.T).color)}"></i>${esc(layerInfo(FENCES, st.house, st.T).name)}</label>`
        : '';
    box.innerHTML = `<details class="${inline ? 'sec' : 'lyr'}"><summary>${title}</summary><div class="lyrb">${st.keys
      .map(k => {
        const l = layerInfo(k, st.house, st.T);
        return `<label><input type="checkbox" data-l="${esc(k)}"${st.hide.has(k) ? '' : ' checked'}><i style="background:${esc(l.color)}"></i>${esc(l.name)}</label>`;
      })
      .join(
        '',
      )}${fenceLine}<label><input type="checkbox" data-labels="1"${st.labels ? ' checked' : ''}><i style="background:#3d444d"></i>${esc(st.T.labelsLayer || 'Labels')}</label></div></details>`;
    const d = box.querySelector('details');
    if (inline) return keepOpen(d, 'layers');
    d.open = !!box.dataset.open;
    d.addEventListener('toggle', () => {
      if (d.open) box.dataset.open = '1';
      else delete box.dataset.open;
    });
  }
  box.addEventListener('change', e => {
    const t = e.target;
    let what;
    if (t.dataset.l) {
      if (t.checked) st.hide.delete(t.dataset.l);
      else st.hide.add(t.dataset.l);
      own.hide = [...st.hide];
      what = { layer: t.dataset.l, on: t.checked };
    } else if (t.dataset.labels) {
      st.labels = own.labels = t.checked;
      labels();
      what = { labels: t.checked };
    } else if (t.dataset.fences) {
      st.fences = own.fences = t.checked;
      what = { fences: t.checked };
    } else return;
    save();
    draw();
    onChange(what);
  });
  const setMezzanine = on => {
    st.mezzanine = own.mezzanine = !!on;
    save();
    button();
    onChange({ mezzanine: st.mezzanine });
  };
  if (mezzanine) mezzanine.addEventListener('click', () => setMezzanine(!st.mezzanine));
  return {
    /**
     * Once the house is known: what was chosen here before, else how the house starts (its layers marked hidden and,
     * from the page that has one, `open`: { night, labels }, the house's view3d), and over both what the address says.
     */
    start(house, T, open = null) {
      st.house = house;
      st.T = T;
      key = 'floorplan3d-layers-' + (house.id || house.name || '');
      let saved = null;
      try {
        saved = JSON.parse(localStorage.getItem(key) || 'null');
      } catch {
        saved = null;
      }
      // a record from before kept all three, chosen or not, and cannot say which: the house's start wins over it
      own = {};
      if (saved && saved.v === 2) {
        if (Array.isArray(saved.hide)) own.hide = keys(saved.hide);
        if (typeof saved.night === 'boolean') own.night = saved.night;
        if (typeof saved.labels === 'boolean') own.labels = saved.labels;
        if (typeof saved.mezzanine === 'boolean') own.mezzanine = saved.mezzanine;
        if (typeof saved.fences === 'boolean') own.fences = saved.fences;
      }
      st.hide = new Set(
        own.hide ||
          Object.entries(house.layers || {})
            .filter(([, l]) => l && l.hidden)
            .map(([k]) => k),
      );
      st.night = own.night ?? !!(open && open.night === true);
      st.labels = own.labels ?? !(open && open.labels === false);
      st.mezzanine = own.mezzanine ?? true;
      st.fences = own.fences ?? true;
      if (param('hide') != null) st.hide = new Set(list(param('hide')));
      if (param('only') != null) st.only = new Set(list(param('only')));
      if (param('night') != null) st.night = param('night') === '1';
      if (param('labels') != null) st.labels = param('labels') !== '0';
      if (param('mezzanine') != null) st.mezzanine = param('mezzanine') !== '0';
      if (param('fences') != null) st.fences = param('fences') !== '0';
      // hidden as a layer (?hide=fences) is the same as its line switched off
      if (st.hide.delete(FENCES)) st.fences = false;
      labels();
      button();
    },
    /** The layers the items use, in a steady order: the known ones first. */
    update(items, house, T) {
      if (house) st.house = house;
      if (T) st.T = T;
      const used = new Set(items.map(layerOf));
      // the layer `fences` is the Fences line, not one more of the list
      st.pieces = used.delete(FENCES);
      tiers = mezzanineTiers(items);
      st.keys = [...Object.keys(LAYERS).filter(k => used.has(k)), ...[...used].filter(k => !LAYERS[k]).sort()];
      if (st.only && st.keys.length) {
        st.hide = new Set(st.keys.filter(k => !st.only.has(k)));
        st.only = null;
      }
      draw();
    },
    hidden: item =>
      st.hide.has(layerOf(item)) ||
      (!st.fences && layerOf(item) === FENCES) ||
      (st.mezzanine ? fromAbove && tiers.under.has(item.id) : tiers.on.has(item.id)),
    state: () => ({
      hide: [...st.hide],
      night: st.night,
      labels: st.labels,
      mezzanine: st.mezzanine,
      fences: st.fences,
    }),
    /** What shows, as `state()` gave it; not kept in the browser. */
    set(s) {
      st.hide = new Set(keys(Array.isArray(s.hide) ? s.hide : []));
      st.night = !!s.night;
      st.labels = s.labels !== false;
      st.mezzanine = s.mezzanine !== false;
      st.fences = s.fences !== false && !st.hide.delete(FENCES);
      labels();
      draw();
    },
    get night() {
      return st.night;
    },
    /** The fences of the lot shown (the Fences line of the menu). */
    get fences() {
      return st.fences;
    },
    /** The mezzanine and what is on it shown or hidden (the page's Mezzanine button). */
    setMezzanine,
    /** The lights on or off (the page's Night button). */
    setNight(on) {
      st.night = own.night = !!on;
      save();
      onChange({ night: st.night });
    },
  };
}
