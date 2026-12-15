// Plan: 2D editor in SVG. Rooms, outdoor areas and objects are rectangles (drag, resize, rotate);
// doors sit on a wall line; windows are attached to one wall of a room.
// Data: data.js (server, artifact or local). Rules and geometry: core.js. Words: strings.js.
import {
  TYPES,
  AREA_TYPES,
  DOOR_KINDS,
  WALLS,
  box,
  holes,
  netArea,
  areas,
  isDoor,
  isWindow,
  isObject,
  isRoom,
  isOpening,
  windowLine,
  r3,
  fmt,
  floorOf,
  ceilingOf,
} from './core.js';
import { connect } from './data.js';
import { pickLocale, stringsFor, applyStrings, fill } from './strings.js';

const $ = s => document.querySelector(s);
const U = 100; // 1 m = 100 SVG units
const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const cp = o => JSON.parse(JSON.stringify(o));
const snap = (v, st) => Math.round(v / st) * st;
const color = r => (r.color && isObject(r) ? r.color : (TYPES[r.type] || {}).color || '#a0a8b3');
const status = t => {
  $('#st').textContent = t;
};
const coarse = matchMedia('(pointer:coarse)').matches;
const svg = $('#svg');

let locale = pickLocale(null),
  T = stringsFor(locale);
const f2 = n => fmt(n, locale);
applyStrings(T);
let D = null,
  house = null,
  LOT = { width: 15, depth: 25 },
  FIT = null,
  PHOTOS = [],
  MAT = {};
let R = {},
  sel = null,
  drag = null,
  hist = [],
  vb = null,
  step = 0.1,
  editSnap = null,
  pkSnap = null,
  lbL = [],
  lbI = 0,
  delArm = 0,
  readOnly = false;
const pend = {},
  busy = {};

// ---------- background: aerial photo, grid, lot, streets ----------
function background() {
  const L = LOT;
  let g = '',
    n = '';
  for (let x = 0; x <= L.width; x++) {
    g += `<line x1="${x * U}" y1="0" x2="${x * U}" y2="${L.depth * U}" class="${x % 5 ? 'g1' : 'g5'}"/>`;
    n += `<text x="${x * U}" y="-30" class="ax">${x}</text>`;
  }
  for (let y = 0; y <= L.depth; y++) {
    g += `<line x1="0" y1="${y * U}" x2="${L.width * U}" y2="${y * U}" class="${y % 5 ? 'g1' : 'g5'}"/>`;
    n += `<text x="-28" y="${y * U + 14}" class="ax ay">${y}</text>`;
  }
  const im = house.baseImage,
    ref = house.references || {};
  const img = im
    ? `<image id="ortho" href="${esc(im.file)}" x="${im.x * U}" y="${im.y * U}" width="${im.width * U}" height="${im.height * U}" preserveAspectRatio="none" opacity="${im.opacity ?? 0.85}"/>`
    : '';
  const ct = (ref.outlines || [])
    .map(c =>
      c.points
        ? `<polygon points="${c.points.map(p => p[0] * U + ',' + p[1] * U).join(' ')}" class="ol${c.thin ? ' thin' : ''}"><title>${esc(c.name || '')}</title></polygon>`
        : c.rect
          ? `<rect x="${c.rect[0] * U}" y="${c.rect[1] * U}" width="${(c.rect[2] - c.rect[0]) * U}" height="${(c.rect[3] - c.rect[1]) * U}" class="ol${c.thin ? ' thin' : ''}"><title>${esc(c.name || '')}</title></rect>`
          : '',
    )
    .join('');
  const lab = (house.labels || [])
    .map(
      t =>
        `<text transform="translate(${t.x * U} ${t.y * U}) rotate(${t.angle || 0})" class="${t.style === 'street' ? 'street' : 'neighbor'}">${esc(t.text)}</text>`,
    )
    .join('');
  const no = house.north
    ? `<g transform="translate(${house.north.x * U} ${house.north.y * U}) rotate(${house.north.angle || 0})"><path d="M0 -100 L40 50 L0 25 L-40 50Z" class="north"/><text y="110" class="ax">N</text></g>`
    : '';
  $('#base').innerHTML =
    `${img}<g id="grid">${g}${n}</g><g id="outline">${ct}</g><rect x="0" y="0" width="${L.width * U}" height="${L.depth * U}" class="lot"/>${lab}${no}`;
  $('#b-ct').hidden = !ct;
  $('#op').parentElement.hidden = !img;
}

function pxm() {
  const b = svg.getBoundingClientRect();
  return Math.min(b.width / vb.w, b.height / vb.h) || 1;
}
function setVb() {
  svg.setAttribute('viewBox', `${vb.x * U} ${vb.y * U} ${vb.w * U} ${vb.h * U}`);
  drawRooms();
}
function zoomAt(px, py, f) {
  const nw = Math.min(60, Math.max(3, vb.w * f)),
    g = nw / vb.w;
  vb.x = px - (px - vb.x) * g;
  vb.y = py - (py - vb.y) * g;
  vb.w = nw;
  vb.h *= g;
  setVb();
}

// ---------- drawing ----------
function roomSvg(r, s, k, hs) {
  const c = color(r),
    fs = Math.max(0.24, Math.min(0.5, Math.min(r.w, r.h) * 0.2)) * U,
    rot = r.rot || 0;
  let mk = '',
    ma = '';
  if (hs && hs.length) {
    const t = (-rot * Math.PI) / 180,
      cs = Math.cos(t),
      sn = Math.sin(t),
      L = (X, Y) => {
        const dx = (X - r.x) * U,
          dy = (Y - r.y) * U;
        return [dx * cs - dy * sn, dx * sn + dy * cs];
      };
    const id = 'mk-' + String(r.id).replace(/[^\w-]/g, '_'),
      m = 200,
      hw = (r.w / 2) * U,
      hh = (r.h / 2) * U;
    mk = `<mask id="${id}" maskUnits="userSpaceOnUse" x="${-hw - m}" y="${-hh - m}" width="${2 * hw + 2 * m}" height="${2 * hh + 2 * m}"><rect x="${-hw - m}" y="${-hh - m}" width="${2 * hw + 2 * m}" height="${2 * hh + 2 * m}" fill="#fff"/>${hs
      .map(f => {
        const [a, b] = L(f[0], f[1]),
          [c2, d] = L(f[2], f[3]);
        return `<rect x="${Math.min(a, c2)}" y="${Math.min(b, d)}" width="${Math.abs(c2 - a)}" height="${Math.abs(d - b)}" fill="#000"/>`;
      })
      .join('')}</mask>`;
    ma = ` mask="url(#${id})"`;
  }
  let hd = '';
  if (s && !readOnly) {
    const q = ((coarse ? 18 : 10) / k) * U,
      hw = (r.w / 2) * U,
      hh = (r.h / 2) * U,
      ry = -hh - ((coarse ? 40 : 28) / k) * U;
    for (const [sx, sy] of [
      [-1, -1],
      [0, -1],
      [1, -1],
      [1, 0],
      [1, 1],
      [0, 1],
      [-1, 1],
      [-1, 0],
    ])
      hd += `<rect data-h="${sx},${sy}" x="${sx * hw - q / 2}" y="${sy * hh - q / 2}" width="${q}" height="${q}" class="hd"/>`;
    hd += `<line x1="0" y1="${-hh}" x2="0" y2="${ry}" class="hl"/><circle data-h="rot" cx="0" cy="${ry}" r="${q * 0.65}" class="hd hr"/>`;
  }
  return `<g class="room${isObject(r) ? ' obj' : ''}${s ? ' sel' : ''}" data-id="${esc(r.id)}" transform="translate(${r.x * U} ${r.y * U}) rotate(${rot})">${mk}<rect x="${(-r.w / 2) * U}" y="${(-r.h / 2) * U}" width="${r.w * U}" height="${r.h * U}" style="fill:${c};stroke:${c}" class="rb"${ma}/><g transform="rotate(${-rot})" class="rt"><text y="${-fs * 0.15}" style="font-size:${fs}px">${esc(r.name)}</text><text y="${fs * 0.95}" style="font-size:${fs * 0.78}px" class="dm">${f2(r.w)} × ${f2(r.h)}</text></g>${hd}</g>`;
}
function doorSvg(r, s, k) {
  const w = r.w * U,
    hw = w / 2,
    l = r.side === -1 ? -1 : 1,
    hx = r.flip ? hw : -hw,
    kind = r.opens || 'swing',
    rot = r.rot || 0,
    sw = !!r.flip !== l < 0 ? 0 : 1,
    t = Math.max(25, ((coarse ? 22 : 12) / k) * U);
  const thin = kind === 'slide' || kind === 'none';
  let g = '',
    hit = thin
      ? `<rect x="${-hw}" y="${-t}" width="${w}" height="${2 * t}" class="dh"/>`
      : `<rect x="${-hw}" y="${l > 0 ? -w : -t / 2}" width="${w}" height="${w + t / 2}" class="dh"/>`;
  if (kind === 'none') g = `<path d="M${-hw} ${-t}V${t}M${hw} ${-t}V${t}" class="dl"/>`;
  else if (kind === 'slide') {
    const d = r.flip ? 1 : -1;
    g = `<path d="M${-hw + d * w * 0.45} ${-l * 16}H${hw + d * w * 0.45}" class="dl"/>`;
  } else if (kind === 'pivot') {
    const pv = hx / 2,
      a = w * 0.75;
    g = `<path d="M${pv} ${-l * a}L${pv} ${l * w * 0.25}" class="dl"/><path d="M${pv} ${-l * a}A${a} ${a} 0 0 ${sw} ${-hx} 0" class="dl ar"/><circle cx="${pv}" cy="0" r="${Math.max(5, (4 / k) * U)}" fill="#f2cc60"/>`;
  } else
    g = `<path d="M${hx} 0L${hx} ${-l * w}" class="dl"/><path d="M${hx} ${-l * w}A${w} ${w} 0 0 ${sw} ${-hx} 0" class="dl ar"/>`;
  let hd = '';
  if (s) {
    const q = ((coarse ? 18 : 10) / k) * U,
      ry = ((l * (coarse ? 40 : 28)) / k) * U,
      fs = Math.max(18, (13 / k) * U);
    if (!readOnly) {
      for (const sx of [-1, 1])
        hd += `<rect data-h="${sx},0" x="${sx * (hw + q * 0.6) - q / 2}" y="${-q / 2}" width="${q}" height="${q}" class="hd"/>`;
      hd += `<line x1="0" y1="0" x2="0" y2="${ry}" class="hl"/><circle data-h="rot" cx="0" cy="${ry}" r="${q * 0.65}" class="hd hr"/>`;
    }
    hd += `<g transform="translate(0 ${-l * (thin ? t + fs : w / 2)}) rotate(${-rot})" class="rt"><text style="font-size:${fs}px">${esc(r.name)}</text></g>`;
  }
  return `<g class="room door${s ? ' sel' : ''}" data-id="${esc(r.id)}" transform="translate(${r.x * U} ${r.y * U}) rotate(${rot})">${hit}<line x1="${-hw}" y1="0" x2="${hw}" y2="0" class="dv"/>${g}${hd}</g>`;
}
function winSvg(j, s, k) {
  const l = windowLine(j, R[j.room]);
  if (!l) return '';
  const [x1, y1, x2, y2] = l.o === 'v' ? [l.c, l.a, l.c, l.b] : [l.a, l.c, l.b, l.c];
  const fs = Math.max(18, (13 / k) * U),
    lab = s
      ? `<text x="${((x1 + x2) / 2) * U}" y="${((y1 + y2) / 2) * U - fs}" style="font-size:${fs}px">${esc(j.name)}</text>`
      : '';
  return `<g class="room window${s ? ' sel' : ''}" data-id="${esc(j.id)}"><line x1="${x1 * U}" y1="${y1 * U}" x2="${x2 * U}" y2="${y2 * U}" class="whit"/><line x1="${x1 * U}" y1="${y1 * U}" x2="${x2 * U}" y2="${y2 * U}" class="win"/><g class="rt">${lab}</g></g>`;
}
const onP = r => r.onPlan !== false;
function drawRooms() {
  const k = pxm(),
    a = Object.values(R)
      .filter(onP)
      .sort((p, q) => q.w * q.h - p.w * p.h);
  const area = a.filter(r => !isOpening(r)),
    S = sel && R[sel] && onP(R[sel]) ? R[sel] : null;
  let h = '';
  for (const r of area) if (r !== S) h += roomSvg(r, false, k, holes(r, a));
  if (S && !isOpening(S)) h += roomSvg(S, true, k, holes(S, a));
  for (const r of a) if (r !== S && isDoor(r)) h += doorSvg(r, false, k);
  for (const r of a) if (r !== S && isWindow(r)) h += winSvg(r, false, k);
  if (S && isDoor(S)) h += doorSvg(S, true, k);
  if (S && isWindow(S)) h += winSvg(S, true, k);
  $('#rooms').innerHTML = h;
}
function totals() {
  const a = areas(Object.values(R)),
    ref = (house.references || {}).areas;
  $('#sub').innerHTML =
    `${esc(T.lot)} ${f2(LOT.width)} × ${f2(LOT.depth)} m · ${esc(T.rooms)} <b>${f2(a.rooms)}</b> m², ${esc(T.withGarage)} <b>${f2(a.withGarage)}</b>` +
    (ref
      ? ` · ${esc(ref.source || T.reference)}: ${ref.usable ? f2(ref.usable) + ' ' + esc(T.usable) : ''}${ref.usable && ref.built ? ', ' : ''}${ref.built ? f2(ref.built) + ' ' + esc(T.built) : ''}`
      : '');
}

// ---------- lists ----------
function list() {
  const a = Object.values(R).sort((p, q) => (p.order || 0) - (q.order || 0)),
    pl = Object.values(R).filter(onP);
  const row = r => {
    const nf = (r.photos || []).length,
      hs = onP(r) ? holes(r, pl) : [],
      l = onP(r) ? netArea(r, pl) : 0;
    return `<div class="row${r.id === sel ? ' on' : ''}" data-id="${esc(r.id)}"><i class="dot" style="background:${color(r)}"></i><span class="t">${esc(r.name)}<small>${onP(r) ? `${f2(r.w)} × ${f2(r.h)}${hs.length ? ' ' + esc(T.lShaped) : ''} · ${f2(l)} m²` : esc(T.types[r.type] || r.type)}${nf ? ` · ${nf} ${esc(nf > 1 ? T.photosN : T.photo)}` : ''}</small></span>${onP(r) || readOnly ? '' : `<button class="put" data-put="${esc(r.id)}">${esc(T.putOnPlan)}</button>`}</div>`;
  };
  const drow = r =>
    `<div class="row${r.id === sel ? ' on' : ''}" data-id="${esc(r.id)}"><i class="dot" style="background:${color(r)}"></i><span class="t">${esc(r.name)}<small>${esc(T.opens[r.opens] || T.opens.swing)} · ${f2(r.w)} m</small></span></div>`;
  const wrow = r =>
    `<div class="row${r.id === sel ? ' on' : ''}" data-id="${esc(r.id)}"><i class="dot" style="background:${color(r)}"></i><span class="t">${esc(r.name)}<small>${esc((R[r.room] || {}).name || r.room)} · ${r.full ? esc(T.wholeWall) : f2(r.w || 1.2) + ' m'}</small></span></div>`;
  const on = a.filter(r => onP(r) && !isOpening(r)),
    off = a.filter(r => !onP(r) && !isOpening(r)),
    dr = a.filter(isDoor),
    wn = a.filter(isWindow);
  const none = `<p class="vz">${esc(T.none)}</p>`;
  $('#l1').innerHTML = on.map(row).join('') || none;
  $('#l2').innerHTML = off.map(row).join('') || none;
  $('#l3').innerHTML = dr.map(drow).join('') || none;
  $('#l4').innerHTML = wn.map(wrow).join('') || none;
  $('#n1').textContent = on.length;
  $('#n2').textContent = off.length;
  $('#n3').textContent = dr.length;
  $('#n4').textContent = wn.length;
}

// ---------- item panel ----------
const num = (k, l, v, st) =>
  `<label>${esc(l)}<input id="f-${k}" data-k="${k}" type="number" inputmode="decimal" step="${st || step}" value="${v == null ? '' : r3(v)}"></label>`;
const pick = (k, l, op, v) =>
  `<label>${esc(l)}<select id="f-${k}" data-k="${k}">${op.map(([a, b]) => `<option value="${esc(a)}"${a === v ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select></label>`;
const chk = (k, l, v) =>
  `<label class="ck"><input type="checkbox" id="f-${k}" data-k="${k}"${v ? ' checked' : ''}>${esc(l)}</label>`;
const th = f =>
  `<button class="th" data-f="${esc(f)}"><img src="photos/thumbs/${esc(f)}.jpg" alt="${esc(f)}" loading="lazy"><span>${esc(f)}</span></button>`;
function editor() {
  const r = sel && R[sel],
    el = $('#ed');
  if (!r) {
    el.innerHTML = `<p class="vz">${esc(T.nothingSelected)}</p>`;
    return;
  }
  const bts = (extra = '') =>
    `<div class="bts">${extra}<button id="b-dup">${esc(T.duplicate)}</button>${isOpening(r) ? '' : `<button id="b-pl">${esc(onP(r) ? T.takeOffPlan : T.putOnPlan)}</button>`}<button id="b-del" class="dng">${esc(T.delete)}</button></div>`;
  let fields;
  if (isDoor(r))
    fields =
      `<div class="fs">${pick(
        'opens',
        T.opening,
        DOOR_KINDS.map(k => [k, T.opens[k]]),
        r.opens || 'swing',
      )}${num('x', 'X', r.x)}${num('y', 'Y', r.y)}${num('w', T.width, r.w)}${num('rot', T.rotation, r.rot || 0, 1)}${num('height', T.height, r.height)}</div>` +
      bts(
        `<button id="b-90">${esc(T.rotate90)}</button>${r.opens === 'none' ? '' : `<button id="b-side">${esc(T.flipSide)}</button><button id="b-flip">${esc(r.opens === 'slide' ? T.slideOther : T.swapHinge)}</button>`}`,
      );
  else if (isWindow(r)) {
    const rooms = Object.values(R)
      .filter(isRoom)
      .sort((p, q) => p.name.localeCompare(q.name))
      .map(c => [c.id, c.name]);
    fields =
      `<div class="fs">${pick('room', T.room, rooms, r.room)}${pick(
        'wall',
        T.wall,
        WALLS.map(w => [w, T.walls[w]]),
        r.wall || 'x+',
      )}${num('w', T.width, r.w ?? 1.2)}${num('center', T.center, r.center)}${num('sill', T.sill, r.sill ?? 0.9)}${num('top', T.topEdge, r.top ?? 2.2)}</div>
    <div class="bts">${chk('full', T.fullWall, r.full)}${chk('open', T.noGlassBelow, r.open)}</div>` + bts();
  } else {
    const ms = Object.entries(MAT).map(([k, m]) => [k, m.name || k]);
    fields =
      `<div class="fs">${pick(
        'type',
        T.type,
        AREA_TYPES.map(t => [t, T.types[t] || t]),
        r.type,
      )}${num('x', 'X', r.x)}${num('y', 'Y', r.y)}${num('w', T.width, r.w)}${num('h', T.length, r.h)}${num('rot', T.rotation, r.rot || 0, 1)}
    ${isObject(r) ? num('height', T.height, r.height ?? 0.8) : pick('floor', T.floor, ms, floorOf(r, house))}${isRoom(r) ? num('ceilingHeight', T.ceilingHeight, ceilingOf(r, house)) : ''}</div>` +
      bts(`<button id="b-90">${esc(T.rotate90)}</button>`);
  }
  el.innerHTML = `<div class="edh"><i class="dot" style="background:${color(r)}"></i><input id="f-name" data-k="name" value="${esc(r.name)}" aria-label="${esc(T.name)}"></div>${fields}
  <div class="lbl" style="margin:14px 0 6px">${esc(T.photos)}${readOnly ? '' : `<button id="b-ph" class="lk">${esc(T.editPhotos)}</button>`}</div>
  <div class="ths">${(r.photos || []).map(th).join('') || `<span class="vz">${esc(T.none)}</span>`}</div>
  <label class="notes">${esc(T.notes)}<textarea id="f-notes" data-k="notes" rows="2">${esc(r.notes || '')}</textarea></label>`;
  if (readOnly) for (const i of el.querySelectorAll('input,select,textarea,.bts button')) i.disabled = true;
}
function edSync() {
  const r = sel && R[sel];
  if (!r) return;
  for (const k of ['x', 'y', 'w', 'h', 'rot', 'center']) {
    const i = $('#f-' + k);
    if (i && document.activeElement !== i && r[k] != null) i.value = r3(r[k]);
  }
}
function renderAll() {
  drawRooms();
  list();
  editor();
  totals();
}

// ---------- saving ----------
function push(id, prev) {
  hist.push({ id, prev: prev ? cp(prev) : null });
  if (hist.length > 200) hist.shift();
}
function undo() {
  const u = hist.pop();
  if (!u) return;
  if (u.prev) R[u.id] = cp(u.prev);
  else delete R[u.id];
  if (sel === u.id && !R[u.id]) sel = null;
  save(u.id);
  renderAll();
}
function save(id) {
  if (readOnly) return;
  clearTimeout(pend[id]);
  pend[id] = setTimeout(() => {
    pend[id] = 0;
    write(id);
  }, 300);
  status(T.saving);
}
async function write(id) {
  if (busy[id]) {
    busy[id] = 'again';
    return;
  }
  busy[id] = true;
  try {
    await D.save(id, R[id] ? cp(R[id]) : null);
  } catch (err) {
    console.error(err);
    status(T.saveError + err.message);
  }
  const again = busy[id] === 'again';
  busy[id] = false;
  if (again) return write(id);
  if (!Object.values(busy).some(Boolean) && !Object.values(pend).some(Boolean))
    status(D.mode === 'local' ? T.thisDeviceOnly : T.saved);
}

// ---------- actions ----------
function middle() {
  return {
    x: r3(Math.min(LOT.width, Math.max(0, vb.x + vb.w / 2))),
    y: r3(Math.min(LOT.depth, Math.max(0, vb.y + vb.h / 2))),
  };
}
function maxOrder() {
  return Math.max(0, ...Object.values(R).map(r => r.order || 0));
}
const newId = p => p + Date.now().toString(36);
function create(o) {
  const id = newId(o.type === 'door' ? 'd' : o.type === 'window' ? 'w' : 'r');
  R[id] = { id, onPlan: true, photos: [], notes: '', order: maxOrder() + 1, ...o };
  push(id, null);
  sel = id;
  save(id);
  renderAll();
  const i = $('#f-name');
  if (i) {
    i.focus();
    i.select();
  }
}
const addRoom = () => {
  const c = middle();
  create({ name: T.newRoom, type: 'living', x: c.x, y: c.y, w: 3, h: 3, rot: 0 });
};
const addDoor = () => {
  const c = middle();
  create({ name: T.door, type: 'door', opens: 'swing', x: c.x, y: c.y, w: 0.8, h: 0.15, rot: 0, side: 1, flip: false });
};
function addWindow() {
  const s = sel && R[sel],
    c = s && isRoom(s) ? s : Object.values(R).find(isRoom);
  if (!c) return;
  create({ name: fill(T.windowOf, c.name), type: 'window', room: c.id, wall: 'x+', w: 1.2, sill: 0.9, top: 2.2 });
}
function toggle(k) {
  const r = R[sel];
  if (!r) return;
  push(sel, r);
  if (k === 'side') r.side = r.side === -1 ? 1 : -1;
  else r.flip = !r.flip;
  save(sel);
  renderAll();
}
function rotate90() {
  const r = R[sel];
  if (!r || isWindow(r)) return;
  push(sel, r);
  r.rot = ((r.rot || 0) + 90) % 360;
  save(sel);
  renderAll();
}
function duplicate() {
  const r = R[sel];
  if (!r) return;
  const id = newId(isDoor(r) ? 'd' : isWindow(r) ? 'w' : 'r');
  R[id] = { ...cp(r), id, name: r.name + T.copySuffix, photos: [], order: maxOrder() + 1 };
  if (!isWindow(r)) {
    R[id].x = r3(r.x + 0.5);
    R[id].y = r3(r.y + 0.5);
  }
  push(id, null);
  sel = id;
  save(id);
  renderAll();
}
function putOnOff(id) {
  const r = R[id];
  if (!r) return;
  push(id, r);
  if (!onP(r)) {
    const c = middle();
    if (!(r.x >= 0 && r.x <= LOT.width && r.y >= 0 && r.y <= LOT.depth)) {
      r.x = c.x;
      r.y = c.y;
    }
  }
  r.onPlan = !onP(r);
  sel = id;
  save(id);
  renderAll();
}
function remove() {
  const r = R[sel];
  if (!r) return;
  push(sel, r);
  const id = sel;
  delete R[id];
  sel = null;
  save(id);
  renderAll();
}

// ---------- dragging ----------
function snapPos(r, x, y) {
  const rot = (((r.rot || 0) % 180) + 180) % 180;
  if (!isDoor(r) && (rot === 0 || rot === 90)) {
    const bw = rot ? r.h : r.w,
      bh = rot ? r.w : r.h;
    return [r3(snap(x - bw / 2, step) + bw / 2), r3(snap(y - bh / 2, step) + bh / 2)];
  }
  return [r3(snap(x, step)), r3(snap(y, step))];
}
function resize(r, d, p) {
  const o = d.o,
    t = ((o.rot || 0) * Math.PI) / 180,
    cs = Math.cos(t),
    sn = Math.sin(t);
  const lx = (p.x - o.x) * cs + (p.y - o.y) * sn - (d.ox || 0),
    ly = -(p.x - o.x) * sn + (p.y - o.y) * cs - (d.oy || 0);
  let w = o.w,
    h = o.h,
    cx = 0,
    cy = 0;
  if (d.sx) {
    const ax = (-d.sx * o.w) / 2;
    w = Math.max(0.3, snap(d.sx * (lx - ax), step));
    cx = ax + (d.sx * w) / 2;
  }
  if (d.sy) {
    const ay = (-d.sy * o.h) / 2;
    h = Math.max(0.3, snap(d.sy * (ly - ay), step));
    cy = ay + (d.sy * h) / 2;
  }
  r.w = r3(w);
  r.h = r3(h);
  r.x = r3(o.x + cx * cs - cy * sn);
  r.y = r3(o.y + cx * sn + cy * cs);
}
const P = e => {
  const p = svg.createSVGPoint();
  p.x = e.clientX;
  p.y = e.clientY;
  const q = p.matrixTransform(svg.getScreenCTM().inverse());
  return { x: q.x / U, y: q.y / U };
};

svg.addEventListener('pointerdown', e => {
  if (e.button > 0) return;
  const p = P(e),
    hEl = e.target.closest('[data-h]'),
    rEl = e.target.closest('.room');
  if (rEl) {
    const id = rEl.dataset.id,
      r = R[id];
    if (!r) return;
    if (sel !== id) {
      sel = id;
      renderAll();
    }
    if (readOnly || isWindow(r)) drag = { t: 'none' };
    else if (hEl && hEl.dataset.h === 'rot') drag = { t: 'rot', id };
    else if (hEl) {
      const [sx, sy] = hEl.dataset.h.split(',').map(Number),
        t = ((r.rot || 0) * Math.PI) / 180,
        cs = Math.cos(t),
        sn = Math.sin(t);
      const lx = (p.x - r.x) * cs + (p.y - r.y) * sn,
        ly = -(p.x - r.x) * sn + (p.y - r.y) * cs;
      drag = { t: 'rs', id, sx, sy, ox: sx ? lx - (sx * r.w) / 2 : 0, oy: sy ? ly - (sy * r.h) / 2 : 0 };
    } else drag = { t: 'mv', id, dx: p.x - r.x, dy: p.y - r.y };
    drag.o = cp(r);
  } else drag = { t: 'pan', cx: e.clientX, cy: e.clientY, v: { ...vb } };
  drag.moved = false;
  svg.setPointerCapture(e.pointerId);
  e.preventDefault();
});
svg.addEventListener('pointermove', e => {
  if (!drag || drag.t === 'none') return;
  if (drag.t === 'pan') {
    const k = pxm(),
      dx = (e.clientX - drag.cx) / k,
      dy = (e.clientY - drag.cy) / k;
    if (Math.abs(e.clientX - drag.cx) + Math.abs(e.clientY - drag.cy) > 4) drag.moved = true;
    vb.x = drag.v.x - dx;
    vb.y = drag.v.y - dy;
    setVb();
    return;
  }
  const r = R[drag.id];
  if (!r) return;
  const p = P(e);
  drag.moved = true;
  if (drag.t === 'mv') [r.x, r.y] = snapPos(r, p.x - drag.dx, p.y - drag.dy);
  else if (drag.t === 'rot') {
    let a = (Math.atan2(p.y - r.y, p.x - r.x) * 180) / Math.PI + 90;
    a = e.shiftKey ? Math.round(a) : Math.round(a / 5) * 5;
    r.rot = ((a % 360) + 360) % 360;
  } else resize(r, drag, p);
  drawRooms();
  edSync();
  totals();
});
const up = () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.t === 'pan') {
    if (!d.moved && sel) {
      sel = null;
      renderAll();
    }
    return;
  }
  if (d.t === 'none') return;
  if (d.moved) {
    push(d.id, d.o);
    save(d.id);
  }
  renderAll();
};
svg.addEventListener('pointerup', up);
svg.addEventListener('pointercancel', up);
svg.addEventListener(
  'wheel',
  e => {
    e.preventDefault();
    const p = P(e);
    zoomAt(p.x, p.y, e.deltaY > 0 ? 1.15 : 1 / 1.15);
  },
  { passive: false },
);
new ResizeObserver(() => {
  if (vb) drawRooms();
}).observe(svg);

// ---------- toolbar ----------
$('#op').addEventListener('input', e => {
  const o = $('#ortho');
  if (o) o.setAttribute('opacity', e.target.value);
});
$('#b-ct').onclick = e => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', on);
  $('#outline').style.display = on ? '' : 'none';
};
$('#b-grid').onclick = e => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', on);
  $('#grid').style.display = on ? '' : 'none';
};
$('#step').onchange = e => {
  step = parseFloat(e.target.value);
  editor();
};
$('#b-zp').onclick = () => zoomAt(vb.x + vb.w / 2, vb.y + vb.h / 2, 1 / 1.3);
$('#b-zm').onclick = () => zoomAt(vb.x + vb.w / 2, vb.y + vb.h / 2, 1.3);
$('#b-fit').onclick = () => {
  vb = { ...FIT };
  setVb();
};
$('#b-undo').onclick = undo;
$('#b-room').onclick = addRoom;
$('#b-door').onclick = addDoor;
$('#b-window').onclick = addWindow;
$('#b-copy').onclick = async () => {
  const txt = JSON.stringify(
    Object.values(R).sort((p, q) => (p.order || 0) - (q.order || 0)),
    null,
    1,
  );
  try {
    await navigator.clipboard.writeText(txt);
    const b = $('#b-copy');
    b.textContent = T.copied;
    setTimeout(() => (b.textContent = T.copy), 1500);
  } catch {
    $('#cpt').value = txt;
    $('#cp').hidden = false;
    $('#cpt').select();
  }
};
$('#cp-x').onclick = () => ($('#cp').hidden = true);
$('#scenario').onchange = async e => {
  sel = null;
  hist = [];
  R = {};
  renderAll();
  await D.switchTo(e.target.value);
  link3d();
};
$('#b-cen').onclick = async () => {
  const name = prompt(T.newScenarioPrompt, T.renovation);
  if (!name) return;
  const id =
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'scenario';
  try {
    sel = null;
    hist = [];
    await D.copy(id, name);
    scenarios();
    link3d();
  } catch (err) {
    alert(err.message);
  }
};
function scenarios() {
  $('#scn').hidden = D.mode !== 'server';
  $('#scenario').innerHTML = D.scenarios
    .map(c => `<option value="${esc(c.id)}"${c.id === D.scenario ? ' selected' : ''}>${esc(c.name)}</option>`)
    .join('');
  $('#b-cen').hidden = readOnly;
}
const link3d = () => {
  $('#to3d').href = '3d.html' + (D.mode === 'server' ? '?scenario=' + encodeURIComponent(D.scenario) : '');
};

const choose = e => {
  const row = e.target.closest('.row');
  if (!row) return;
  const put = e.target.closest('[data-put]');
  if (put) {
    putOnOff(put.dataset.put);
    return;
  }
  sel = row.dataset.id;
  renderAll();
  if (innerWidth <= 880) $('#ed').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
};
for (const l of ['#l1', '#l2', '#l3', '#l4']) $(l).addEventListener('click', choose);

const ed = $('#ed');
ed.addEventListener('focusin', e => {
  if (e.target.dataset.k && R[sel]) editSnap = cp(R[sel]);
});
ed.addEventListener('input', e => {
  const k = e.target.dataset.k,
    r = R[sel];
  if (!k || !r || e.target.tagName === 'SELECT' || e.target.type === 'checkbox') return;
  if (k === 'name' || k === 'notes') r[k] = e.target.value;
  else {
    const t = String(e.target.value).replace(',', '.');
    if (t === '' && !['x', 'y', 'w', 'h'].includes(k)) {
      delete r[k];
    } else {
      const v = parseFloat(t);
      if (isNaN(v)) return;
      r[k] = k === 'w' || k === 'h' ? Math.max(0.3, v) : k === 'rot' ? ((v % 360) + 360) % 360 : v;
    }
  }
  drawRooms();
  list();
  totals();
});
ed.addEventListener('change', e => {
  const k = e.target.dataset.k,
    r = R[sel];
  if (!k || !r) return;
  if (e.target.tagName === 'SELECT') r[k] = e.target.value;
  if (e.target.type === 'checkbox') {
    if (e.target.checked) r[k] = true;
    else delete r[k];
  }
  if (editSnap && JSON.stringify(editSnap) !== JSON.stringify(r)) {
    push(sel, editSnap);
    save(sel);
  }
  editSnap = cp(r);
  if (e.target.tagName === 'SELECT' || e.target.type === 'checkbox') renderAll();
});
ed.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'b-90') rotate90();
  else if (b.id === 'b-dup') duplicate();
  else if (b.id === 'b-pl') putOnOff(sel);
  else if (b.id === 'b-side') toggle('side');
  else if (b.id === 'b-flip') toggle('flip');
  else if (b.id === 'b-del') {
    if (Date.now() - delArm < 3000) remove();
    else {
      delArm = Date.now();
      b.textContent = T.confirmDelete;
      setTimeout(() => {
        if (b.isConnected) b.textContent = T.delete;
      }, 3000);
    }
  } else if (b.id === 'b-ph') picker();
  else if (b.dataset.f) {
    const l = R[sel].photos || [];
    lightbox(l, l.indexOf(b.dataset.f));
  }
});

// ---------- photos ----------
function who(f) {
  return Object.values(R)
    .filter(o => (o.photos || []).includes(f))
    .map(o => o.name);
}
function lightbox(l, i) {
  lbL = l;
  lbI = (i + l.length) % l.length;
  const f = lbL[lbI];
  $('#lbi').src = 'photos/' + f + '.jpg';
  const q = who(f);
  $('#lbc').textContent =
    f + (q.length ? ' · ' + q.join(', ') : '') + (l.length > 1 ? `  (${lbI + 1}/${l.length})` : '');
  $('#lb').hidden = false;
}
$('#lb-p').onclick = () => lightbox(lbL, lbI - 1);
$('#lb-n').onclick = () => lightbox(lbL, lbI + 1);
$('#lb-x').onclick = () => ($('#lb').hidden = true);
$('#lb').addEventListener('click', e => {
  if (e.target.id === 'lb') $('#lb').hidden = true;
});
const ZO = '<svg viewBox="0 0 16 16"><path d="M10 2h4v4M6 14H2v-4M14 2 9 7M2 14l5-5"/></svg>';
function picker() {
  const r = R[sel];
  if (!r) return;
  pkSnap = cp(r);
  $('#pkt').textContent = fill(T.photosOf, r.name);
  $('#pkg').innerHTML = PHOTOS.map(f => {
    const q = who(f);
    return `<button class="pt${(r.photos || []).includes(f) ? ' on' : ''}" data-f="${esc(f)}"><img src="photos/thumbs/${esc(f)}.jpg" alt="${esc(f)}" loading="lazy"><b>${esc(f)}</b><span>${esc(q.length ? q.join(', ') : T.noRoom)}</span><i class="zo" data-z="${esc(f)}">${ZO}</i></button>`;
  }).join('');
  $('#pk').hidden = false;
}
$('#pkg').addEventListener('click', e => {
  const z = e.target.closest('[data-z]');
  if (z) {
    e.stopPropagation();
    lightbox(PHOTOS, PHOTOS.indexOf(z.dataset.z));
    return;
  }
  const b = e.target.closest('.pt');
  const r = R[sel];
  if (!b || !r) return;
  const f = b.dataset.f,
    s = new Set(r.photos || []);
  s.has(f) ? s.delete(f) : s.add(f);
  r.photos = PHOTOS.filter(x => s.has(x));
  b.classList.toggle('on', s.has(f));
  const q = who(f);
  b.querySelector('span').textContent = q.length ? q.join(', ') : T.noRoom;
});
$('#pk-ok').onclick = () => {
  $('#pk').hidden = true;
  const r = R[sel];
  if (r && pkSnap && JSON.stringify(pkSnap.photos) !== JSON.stringify(r.photos)) {
    push(sel, pkSnap);
    save(sel);
  }
  renderAll();
};

document.addEventListener('keydown', e => {
  if (!$('#lb').hidden) {
    if (e.key === 'Escape') $('#lb').hidden = true;
    else if (e.key === 'ArrowLeft') lightbox(lbL, lbI - 1);
    else if (e.key === 'ArrowRight') lightbox(lbL, lbI + 1);
    return;
  }
  if (!$('#pk').hidden) {
    if (e.key === 'Escape') $('#pk-ok').click();
    return;
  }
  if (e.target.closest('input,textarea,select') || readOnly) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undo();
    return;
  }
  const r = sel && R[sel];
  if (!r) return;
  const st = step * (e.shiftKey ? 10 : 1),
    mv = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
  if (mv && isWindow(r)) {
    const l = windowLine(r, R[r.room]);
    if (!l || r.full) return;
    e.preventDefault();
    push(sel, r);
    r.center = r3((l.a + l.b) / 2 + (l.o === 'v' ? mv[1] : mv[0]));
    save(sel);
    drawRooms();
    edSync();
  } else if (mv && onP(r)) {
    e.preventDefault();
    push(sel, r);
    r.x = r3(r.x + mv[0]);
    r.y = r3(r.y + mv[1]);
    save(sel);
    drawRooms();
    edSync();
  } else if (e.key === 'Escape') {
    sel = null;
    renderAll();
  } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) rotate90();
});

// ---------- start ----------
async function boot() {
  try {
    D = await connect({
      onStatus: status,
      text: k => T[k],
      onChange: items => {
        const seen = new Set();
        for (const d of items) {
          seen.add(d.id);
          if (pend[d.id] || busy[d.id] || (drag && drag.id === d.id)) continue;
          R[d.id] = d;
        }
        for (const id of Object.keys(R)) if (!seen.has(id) && !pend[id] && !busy[id]) delete R[id];
        if (sel && !R[sel]) sel = null;
        if (!drag && !(document.activeElement && ed.contains(document.activeElement))) renderAll();
        else {
          drawRooms();
          list();
          totals();
        }
      },
    });
  } catch (e) {
    status(T.noData);
    console.error(e);
    return;
  }
  house = D.house;
  readOnly = !!D.readOnly;
  LOT = house.lot || LOT;
  PHOTOS = house._photos ? Object.keys(house._photos) : [];
  MAT = house.materials || {};
  locale = pickLocale(house);
  T = stringsFor(locale);
  applyStrings(T);
  document.documentElement.lang = locale;
  document.title = T.titlePlan + ' · ' + (house.name || 'ai-floorplan-3d');
  $('#title').textContent = house.name || T.titlePlan;
  const m = 4.5;
  FIT = { x: -m, y: -m, w: LOT.width + 2 * m, h: LOT.depth + 2 * m };
  vb = { ...FIT };
  $('#wrap').style.aspectRatio = `${FIT.w}/${FIT.h}`;
  document.body.classList.toggle('ro', readOnly);
  for (const b of ['#b-undo', '#b-room', '#b-door', '#b-window']) $(b).hidden = readOnly;
  background();
  setVb();
  scenarios();
  link3d();
  renderAll();
  await D.start();
}
window.floorplan3d = {
  get items() {
    return Object.values(R);
  },
  get house() {
    return house;
  },
  select: id => {
    sel = id;
    renderAll();
  },
};
boot();
