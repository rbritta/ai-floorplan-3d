// Layers: the objects of a house come in layers (furniture, cameras, lights, electrical...) that the pages show or
// hide. This is the "Layers" menu both pages share; what is hidden is kept per house in the browser, and the address
// can set it: ?hide=furniture,garden or ?only=cameras, and ?night=1 for the lights on (3D).
import { LAYERS, layerOf } from './furniture.js';
import { esc } from './core.js';

const param = k => new URLSearchParams(location.search).get(k);
const list = v =>
  String(v || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

/** Name and colour of a layer: house.json `layers` first, then the page's words, then the key. */
export function layerInfo(key, house, T) {
  const own = (house && house.layers && house.layers[key]) || {};
  return {
    key,
    name: own.name || (T.layers && T.layers[key]) || key,
    color: own.color || (LAYERS[key] && LAYERS[key].color) || '#8b8f93',
  };
}

/**
 * The layers menu. `box` is an empty element in the header. `onChange()` runs after any change; read `hidden(item)`
 * and `night` from the returned object.
 */
export function layersMenu(box, { night: withNight = false, onChange }) {
  const st = { hide: new Set(), night: false, house: null, T: {}, keys: [] };
  let key = null;
  const save = () => {
    try {
      if (key) localStorage.setItem(key, JSON.stringify({ hide: [...st.hide], night: st.night }));
    } catch {
      /* private mode: the choice lasts until the page closes */
    }
  };
  function draw() {
    box.hidden = !st.keys.length;
    if (box.hidden) return;
    const shown = st.keys.filter(k => !st.hide.has(k)).length;
    box.innerHTML = `<details class="lyr"><summary>${esc(st.T.layersTitle || 'Layers')} <b>${shown}/${st.keys.length}</b></summary><div class="lyrb">${st.keys
      .map(k => {
        const l = layerInfo(k, st.house, st.T);
        return `<label><input type="checkbox" data-l="${esc(k)}"${st.hide.has(k) ? '' : ' checked'}><i style="background:${esc(l.color)}"></i>${esc(l.name)}</label>`;
      })
      .join(
        '',
      )}${withNight ? `<label class="nt"><input type="checkbox" data-night="1"${st.night ? ' checked' : ''}>${esc(st.T.night || 'Night: lights on')}</label>` : ''}</div></details>`;
    const d = box.querySelector('details');
    d.open = !!box.dataset.open;
    d.addEventListener('toggle', () => {
      if (d.open) box.dataset.open = '1';
      else delete box.dataset.open;
    });
  }
  box.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.l) {
      if (t.checked) st.hide.delete(t.dataset.l);
      else st.hide.add(t.dataset.l);
    } else if (t.dataset.night) st.night = t.checked;
    else return;
    save();
    draw();
    onChange();
  });
  return {
    /** Once the house is known: what was hidden here before, the house's defaults, or the address. */
    start(house, T) {
      st.house = house;
      st.T = T;
      key = 'floorplan3d-layers-' + (house.id || house.name || '');
      let saved = null;
      try {
        saved = JSON.parse(localStorage.getItem(key) || 'null');
      } catch {
        saved = null;
      }
      if (saved) {
        st.hide = new Set(saved.hide || []);
        st.night = !!saved.night;
      } else
        st.hide = new Set(
          Object.entries(house.layers || {})
            .filter(([, l]) => l && l.hidden)
            .map(([k]) => k),
        );
      if (param('hide') != null) st.hide = new Set(list(param('hide')));
      if (param('only') != null) st.only = new Set(list(param('only')));
      if (param('night') != null) st.night = param('night') === '1';
    },
    /** The layers the items use, in a steady order: the known ones first. */
    update(items, house, T) {
      if (house) st.house = house;
      if (T) st.T = T;
      const used = new Set(items.map(layerOf));
      st.keys = [...Object.keys(LAYERS).filter(k => used.has(k)), ...[...used].filter(k => !LAYERS[k]).sort()];
      if (st.only && st.keys.length) {
        st.hide = new Set(st.keys.filter(k => !st.only.has(k)));
        st.only = null;
      }
      draw();
    },
    hidden: item => st.hide.has(layerOf(item)),
    get night() {
      return st.night;
    },
  };
}
