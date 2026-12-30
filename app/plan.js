// Plan: 2D editor in SVG. Rooms, outdoor areas and objects are rectangles (drag, resize, rotate);
// doors sit on a wall line; windows are attached to one wall of a room.
// Data: data.js (server, artifact or local). Rules and geometry: core.js. Words: strings.js.
import {
  TYPES,
  AREA_TYPES,
  DOOR_KINDS,
  WALLS,
  COLOR,
  holes,
  netArea,
  areas,
  unionArea,
  build,
  buildLevels,
  levels,
  levelOf,
  houseFor,
  carryOpenings,
  wallThickness,
  isDoor,
  isWindow,
  isObject,
  isRoom,
  isOpening,
  isArea,
  isWall,
  isFreeWindow,
  box,
  innerBox,
  outlineOf,
  fromOutline,
  openingPlace,
  nearestDrawnWall,
  wallPath,
  windowLine,
  r3,
  fmt,
  floorOf,
  ceilingOf,
  esc,
  turnObjects,
  fieldsOf,
  lotBox,
} from './core.js';
import { heightOf, KINDS, layerOf, turnOf, variantsOf } from './furniture.js';
import { doorShape, drawnWallPaths, labelSvg, outlinePath, pieceSvg, placeLabels, roughWidth } from './drawing.js';
import { layersMenu, layerInfo, overlaySwitch } from './layers.js';
import { connect } from './data.js';
import { pickLocale, stringsFor, applyStrings, fill } from './strings.js';

const $ = s => document.querySelector(s);
// the layers menu (app/layers.js): objects in a hidden layer are not drawn
// seen from above, a mezzanine covers what is under it: its button shows one of the two floors at a time
const LY = layersMenu(document.querySelector('#layers'), {
  onChange: () => drawSoon(),
  mezzanine: document.querySelector('#b-mez'),
  fromAbove: true,
});
const U = 100; // 1 m = 100 SVG units
const cp = o => JSON.parse(JSON.stringify(o));
const snap = (v, st) => Math.round(v / st) * st;
const color = r => (r.color && isObject(r) && COLOR.test(r.color) ? r.color : (TYPES[r.type] || {}).color || '#a0a8b3');
/** A number for an SVG attribute: whatever is stored, never text. */
const n = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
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
  H = null, // the house with the open scenario's own settings on top
  LEVEL = 0,
  showWalls = true,
  LOT = { width: 15, depth: 25 },
  FIT = null,
  PHOTOS = [];
let R = {},
  sel = null,
  drag = null,
  hist = [],
  vb = null,
  step = 0.1,
  // the item the editor shows: its fields write to it, even when `sel` is already another one (a click on the plan
  // selects first, and only then does the field being typed in lose its focus)
  edId = null,
  editSnap = null,
  editCarry = null, // the doors and windows around the room being edited, as they were
  pkSnap = null,
  lbL = [],
  lbI = 0,
  delArm = { id: null, at: 0 }, // the item whose Delete was clicked once, and when
  readOnly = false;
// each item as the server last sent it: a save says which fields the page changed (see data.js)
const BASE = {};

// ---------- background: aerial photo, grid, lot, streets ----------
function background() {
  // the grid is on the whole metres of the plan, inside the lot, wherever the lot's corner is (lot.x, lot.y)
  const [X0, Y0, X1, Y1] = lotBox(house);
  let g = '',
    t = '';
  for (let x = Math.ceil(X0 - 1e-9); x <= X1 + 1e-9; x++) {
    g += `<line x1="${x * U}" y1="${Y0 * U}" x2="${x * U}" y2="${Y1 * U}" class="${x % 5 ? 'g1' : 'g5'}"/>`;
    t += `<text x="${x * U}" y="${Y0 * U - 30}" class="ax">${x}</text>`;
  }
  for (let y = Math.ceil(Y0 - 1e-9); y <= Y1 + 1e-9; y++) {
    g += `<line x1="${X0 * U}" y1="${y * U}" x2="${X1 * U}" y2="${y * U}" class="${y % 5 ? 'g1' : 'g5'}"/>`;
    t += `<text x="${X0 * U - 28}" y="${y * U + 14}" class="ax ay">${y}</text>`;
  }
  const im = H.baseImage,
    ref = H.references || {};
  // the aerial photo, in metres; `angle` turns it around its centre
  const img = im
    ? `<image id="ortho" href="${esc(im.file)}" x="${n(im.x) * U}" y="${n(im.y) * U}" width="${n(im.width) * U}" height="${n(im.height) * U}" preserveAspectRatio="none" opacity="${n(im.opacity ?? 0.85)}"${
        n(im.angle)
          ? ` transform="rotate(${n(im.angle)} ${(n(im.x) + n(im.width) / 2) * U} ${(n(im.y) + n(im.height) / 2) * U})"`
          : ''
      }/>`
    : '';
  const ct = (ref.outlines || [])
    .map(c =>
      c.points
        ? `<polygon points="${c.points.map(p => n(p[0]) * U + ',' + n(p[1]) * U).join(' ')}" class="ol${c.thin ? ' thin' : ''}"><title>${esc(c.name || '')}</title></polygon>`
        : c.rect
          ? `<rect x="${n(c.rect[0]) * U}" y="${n(c.rect[1]) * U}" width="${(n(c.rect[2]) - n(c.rect[0])) * U}" height="${(n(c.rect[3]) - n(c.rect[1])) * U}" class="ol${c.thin ? ' thin' : ''}"><title>${esc(c.name || '')}</title></rect>`
          : '',
    )
    .join('');
  const lab = (H.labels || [])
    .map(
      l =>
        `<text transform="translate(${n(l.x) * U} ${n(l.y) * U}) rotate(${n(l.angle)})" class="${l.style === 'street' ? 'street' : 'neighbor'}">${esc(l.text)}</text>`,
    )
    .join('');
  const no = H.north
    ? `<g transform="translate(${n(H.north.x) * U} ${n(H.north.y) * U}) rotate(${n(H.north.angle)})"><path d="M0 -100 L40 50 L0 25 L-40 50Z" class="north"/><text y="110" class="ax">N</text></g>`
    : '';
  $('#base').innerHTML =
    `${img}<g id="grid">${g}${t}</g><g id="outline">${ct}</g><rect x="${X0 * U}" y="${Y0 * U}" width="${(X1 - X0) * U}" height="${(Y1 - Y0) * U}" class="lot"/>${lab}${no}`;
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
/** A piece of furniture in the group of its item, which is already turned: only one off the grid turns with it. */
const pieces = (r, rot) =>
  `<g transform="${turnOf(r) ? '' : `rotate(${-rot}) `}translate(${-n(r.x) * U} ${-n(r.y) * U})" class="fp">${pieceSvg(r, U)}</g>`;
/** An overlay scenario: which items it added or changed, and the items of its base it took away. */
let OV = null;
function overlayMarks(c) {
  if (!c || !c.overlay) return null;
  const mark = new Map();
  for (const o of c.overlayItems || []) if (o && !o.removed) mark.set(o.id, o.change && !o.type ? 'chg' : 'add');
  return { mark, removed: c.removedItems || [] };
}
const ovClass = r => (OV && OV.mark.has(r.id) ? ' ov-' + OV.mark.get(r.id) : '');
/** What the overlay took away, as a dashed outline where it was. */
function goneSvg() {
  if (!OV) return '';
  return OV.removed
    .filter(r => (isRoom(r) || isObject(r) || isWall(r)) && onP(r) && levelOf(r, R) === LEVEL)
    .map(r =>
      isWall(r)
        ? `<path d="M${wallPath(r)
            .pts.map(p => p.map(v => r3(v * U)).join(' '))
            .join('L')}" class="ov-gone"/>`
        : `<rect x="${(-r.w / 2) * U}" y="${(-r.h / 2) * U}" width="${r.w * U}" height="${r.h * U}" class="ov-gone" transform="translate(${r.x * U} ${r.y * U}) rotate(${n(r.rot)})"/>`,
    )
    .join('');
}
const CORNERS = 60; // an outline with more points than this (a curve) has no corners to drag
function roomSvg(r, s, k, hs) {
  const c = color(r),
    rot = n(r.rot);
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
      .map(({ box: f, points }) => {
        if (points)
          return `<path d="${outlinePath(
            points.map(p => L(...p)),
            1,
          )}" fill="#000"/>`;
        const [a, b] = L(f[0], f[1]),
          [c2, d] = L(f[2], f[3]);
        return `<rect x="${Math.min(a, c2)}" y="${Math.min(b, d)}" width="${Math.abs(c2 - a)}" height="${Math.abs(d - b)}" fill="#000"/>`;
      })
      .join('')}</mask>`;
    ma = ` mask="url(#${id})"`;
  }
  let hd = '';
  // the outline of a room that is not a rectangle, before its turn; its corners are what is dragged
  const own = Array.isArray(r.points) ? outlineOf({ ...r, x: 0, y: 0, rot: 0 }) : null;
  if (s && !readOnly && own) {
    const q = ((coarse ? 18 : 10) / k) * U;
    if (own.length <= CORNERS)
      own.forEach(([x, y], i) => {
        hd += `<rect data-h="p${i}" x="${x * U - q / 2}" y="${y * U - q / 2}" width="${q}" height="${q}" class="hd"/>`;
      });
  } else if (s && !readOnly) {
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
  if (hd)
    grips = `<g class="room sel" data-id="${esc(r.id)}" transform="translate(${r.x * U} ${r.y * U}) rotate(${rot})">${hd}</g>`;
  return `<g class="room${isObject(r) ? ' obj' : ''}${s ? ' sel' : ''}${!s && mateOfSel(r) ? ' mate' : ''}${ovClass(r)}" data-id="${esc(r.id)}" transform="translate(${r.x * U} ${r.y * U}) rotate(${rot})">${mk}${own ? `<path d="${outlinePath(own, U)}"` : `<rect x="${(-r.w / 2) * U}" y="${(-r.h / 2) * U}" width="${r.w * U}" height="${r.h * U}"`} style="fill:${c};stroke:${c}" class="rb"${ma}/>${isObject(r) && r.kind && r.kind !== 'box' ? pieces(r, rot) : ''}<title>${esc(r.name)} · ${f2(r.w)} × ${f2(r.h)}</title></g>`;
}
const pen = document.createElement('canvas').getContext('2d'),
  widths = new Map(); // text -> its width, 1 pixel high (a drag asks for the same names at every move)
/** How wide a name is on the page, `size` pixels high. */
function textWidth(t, size) {
  if (!pen) return roughWidth(t, size);
  if (!widths.has(t)) {
    if (!widths.size) pen.font = `700 100px ${getComputedStyle(document.body).fontFamily}`;
    widths.set(t, pen.measureText(t).width / 100);
  }
  return widths.get(t) * size;
}
/** The names of the rooms and of the pieces they fit on (drawing.js), over everything else: k pixels a metre. */
function labelsSvg(area, all, S, k) {
  const list = area.map(r => ({
    id: r.id,
    name: r.name,
    sub: `${f2(r.w)} × ${f2(r.h)}`,
    box: r.points || (!isObject(r) && n(r.rot) % 90) ? innerBox(r) : box(r),
    cuts: isObject(r) ? [] : holes(r, all).map(h => h.box),
    area: !isObject(r),
    always: r === S,
  }));
  const u = U / k; // one pixel, in the drawing's units
  return `<g class="rt" style="--halo:${r3(3 * u)}px">${placeLabels(list, { px: k, width: textWidth })
    .map(l => labelSvg(l, U, u, 'class="dm"'))
    .join('')}</g>`;
}
function doorSvg(r, s, k) {
  const w = r.w * U,
    hw = w / 2,
    l = r.side === -1 ? -1 : 1,
    kind = r.opens || 'swing',
    rot = n(r.rot),
    t = Math.max(25, ((coarse ? 22 : 12) / k) * U);
  const thin = kind === 'slide' || kind === 'none' || kind === 'fold';
  const hit = thin
      ? `<rect x="${-hw}" y="${-t}" width="${w}" height="${2 * t}" class="dh"/>`
      : `<rect x="${-hw}" y="${l > 0 ? -w : -t / 2}" width="${w}" height="${w + t / 2}" class="dh"/>`,
    { leaf, arc, pivot } = doorShape(r, U),
    g =
      `<path d="${leaf || `M${-hw} ${-t}V${t}M${hw} ${-t}V${t}`}" class="dl"/>` +
      (arc ? `<path d="${arc}" class="dl ar"/>` : '') +
      (pivot == null ? '' : `<circle cx="${pivot}" cy="0" r="${Math.max(5, (4 / k) * U)}" fill="#f2cc60"/>`);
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
  return `<g class="room door${s ? ' sel' : ''}${ovClass(r)}" data-id="${esc(r.id)}" transform="translate(${r.x * U} ${r.y * U}) rotate(${rot})">${hit}<line x1="${-hw}" y1="0" x2="${hw}" y2="0" class="dv"/>${g}${hd}</g>`;
}
function winSvg(j, s, k) {
  const at = openingPlace(j, R[j.room]);
  if (!at) return '';
  const t = (at.rot * Math.PI) / 180,
    [dx, dy] = [(Math.cos(t) * at.w) / 2, (Math.sin(t) * at.w) / 2],
    [x1, y1, x2, y2] = [at.x - dx, at.y - dy, at.x + dx, at.y + dy].map(r3);
  // one on no room is moved, turned and made wider like a door
  let hd = '';
  if (s && !readOnly && isFreeWindow(j)) {
    const q = ((coarse ? 18 : 10) / k) * U,
      hw = (at.w / 2) * U,
      ry = ((coarse ? 40 : 28) / k) * U;
    for (const sx of [-1, 1])
      hd += `<rect data-h="${sx},0" x="${sx * (hw + q * 0.6) - q / 2}" y="${-q / 2}" width="${q}" height="${q}" class="hd"/>`;
    hd = `<g transform="translate(${at.x * U} ${at.y * U}) rotate(${at.rot})">${hd}<line x1="0" y1="0" x2="0" y2="${ry}" class="hl"/><circle data-h="rot" cx="0" cy="${ry}" r="${q * 0.65}" class="hd hr"/></g>`;
  }
  const fs = Math.max(18, (13 / k) * U),
    lab = s
      ? `<text x="${((x1 + x2) / 2) * U}" y="${((y1 + y2) / 2) * U - fs}" style="font-size:${fs}px">${esc(j.name)}</text>`
      : '';
  return `<g class="room window${s ? ' sel' : ''}${ovClass(j)}" data-id="${esc(j.id)}"><line x1="${x1 * U}" y1="${y1 * U}" x2="${x2 * U}" y2="${y2 * U}" class="whit"/><line x1="${x1 * U}" y1="${y1 * U}" x2="${x2 * U}" y2="${y2 * U}" class="win"/>${hd}<g class="rt">${lab}</g></g>`;
}
/** A drawn wall, to be picked and dragged: its outline; the one selected has a handle on each end and one that bends it. */
function wallSvg(w, s, k) {
  const it = lastBuild.drawn && lastBuild.drawn.walls.find(x => x.id === w.id);
  if (!it) return '';
  let hd = '';
  if (s && !readOnly) {
    const q = ((coarse ? 18 : 10) / k) * U,
      { pts } = it.path,
      n2 = pts.length >> 1,
      mid = pts.length % 2 ? pts[n2] : [0, 1].map(i => (pts[n2 - 1][i] + pts[n2][i]) / 2);
    for (const [h, p] of [
      ['from', pts[0]],
      ['to', pts[pts.length - 1]],
    ])
      hd += `<rect data-h="${h}" x="${p[0] * U - q / 2}" y="${p[1] * U - q / 2}" width="${q}" height="${q}" class="hd"/>`;
    hd += `<circle data-h="arc" cx="${mid[0] * U}" cy="${mid[1] * U}" r="${q * 0.65}" class="hd hr"/>`;
  }
  return `<g class="room wall${s ? ' sel' : ''}${ovClass(w)}" data-id="${esc(w.id)}"><path d="${outlinePath(it.outline, U)}" class="wh"/><title>${esc(w.name || w.id)} · ${f2(it.path.length)} m</title>${hd}</g>`;
}
const onP = r => r.onPlan !== false;
/** Items on the level being edited (windows go with their room). */
const here = r => levelOf(r, R) === LEVEL;
const plan = () => Object.values(R).filter(r => onP(r) && here(r));
/** Walls of the level, as the 3D view builds them. */
function wallsSvg(b) {
  if (!showWalls) return '';
  const own = drawnWallPaths(b, U);
  return (
    (own.wall && `<path d="${own.wall}" class="wl"/>`) +
    (own.window && `<path d="${own.window}" class="wl wn"/>`) +
    b.walls
      .filter(w => !w.op || w.op.kind !== 'door')
      .map(
        w =>
          `<rect x="${w.x0 * U}" y="${w.y0 * U}" width="${r3((w.x1 - w.x0) * U)}" height="${r3((w.y1 - w.y0) * U)}" class="wl${w.op ? ' wn' : ''}"/>`,
      )
      .join('')
  );
}
// the handles of the item selected, drawn last: a corner of a room is right beside the walls around it
let grips = '';
let lastBuild = null,
  lastKey = '',
  frame = 0;
function drawRooms() {
  const k = pxm(),
    a = plan()
      .filter(r => !(isObject(r) && LY.hidden(r)))
      .sort((p, q) => q.w * q.h - p.w * p.h);
  const area = a.filter(r => !isOpening(r) && !isWall(r)),
    S = sel && R[sel] && onP(R[sel]) && here(R[sel]) ? R[sel] : null;
  // panning and zooming redraw too: the walls are built again only when something they depend on changed
  const key =
    LEVEL + JSON.stringify(H.defaults || {}) + JSON.stringify(a.filter(r => isRoom(r) || isOpening(r) || isWall(r)));
  if (key !== lastKey) {
    lastBuild = build(H, Object.values(R), LEVEL);
    lastKey = key;
  }
  let h = '';
  grips = '';
  for (const r of area) if (r !== S) h += roomSvg(r, false, k, holes(r, a));
  h += wallsSvg(lastBuild);
  h += goneSvg();
  if (S && !isOpening(S) && !isWall(S)) h += roomSvg(S, true, k, holes(S, a));
  for (const r of a) if (r !== S && isWall(r)) h += wallSvg(r, false, k);
  if (S && isWall(S)) h += wallSvg(S, true, k);
  for (const r of a) if (isObject(r) && r.target) h += viewSvg(r);
  for (const r of a) if (r !== S && isDoor(r)) h += doorSvg(r, false, k);
  for (const r of a) if (r !== S && isWindow(r)) h += winSvg(r, false, k);
  h += labelsSvg(area, a, S, k);
  h += grips;
  if (S && isDoor(S)) h += doorSvg(S, true, k);
  if (S && isWindow(S)) h += winSvg(S, true, k);
  $('#rooms').innerHTML = h;
}
/** What a camera (or floodlight) with a target covers: a fan in its layer's colour, fov degrees wide, range long. */
function viewSvg(r) {
  const [x0, y0, x1, y1] = box(r),
    cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2,
    a = Math.atan2(n(r.target[1]) - cy, n(r.target[0]) - cx),
    cam = r.kind === 'camera',
    f = ((r.fov || (cam ? 90 : 60)) * Math.PI) / 180,
    R2 = r.range || (cam ? 12 : 10),
    pt = t => `${(cx + Math.cos(t) * R2) * U} ${(cy + Math.sin(t) * R2) * U}`;
  return `<path class="view" d="M${cx * U} ${cy * U} L${pt(a - f / 2)} A${R2 * U} ${R2 * U} 0 ${f > Math.PI ? 1 : 0} 1 ${pt(a + f / 2)} Z" style="fill:${esc(layerInfo(layerOf(r), H, T).color)}"/>`;
}
/** Draws on the next frame: dragging asks many times a frame, building the walls once is enough. */
function drawSoon() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    drawRooms();
    edSync();
    totals(false);
  });
}
/** Floor of each room without its walls, from the last full count of the areas. */
let USABLE = {};
function totals(full = true) {
  const all = Object.values(R),
    ref = (H.references || {}).areas;
  // while dragging only the exact rectangle areas; usable and built need every level's walls
  let a;
  if (full) {
    const builds = buildLevels(H, all);
    USABLE = Object.assign({}, ...builds.map(b => b.usable));
    a = totals.last = areas(all, H, builds);
  } else
    a = {
      rooms: unionArea(all, isRoom),
      roomsAndGarage: unionArea(all, r => isRoom(r) || r.type === 'garage'),
      usable: totals.last?.usable,
      built: totals.last?.built,
    };
  $('#sub').innerHTML =
    `${esc(T.lot)} ${f2(LOT.width)} × ${f2(LOT.depth)} m · ${esc(T.rooms)} <b>${f2(a.rooms)}</b> m²` +
    (a.usable != null
      ? `, ${esc(T.usableArea)} <b>${f2(a.usable)}</b>, ${esc(T.builtArea)} <b>${f2(a.built)}</b>`
      : '') +
    `, ${esc(T.roomsAndGarage)} <b>${f2(a.roomsAndGarage)}</b>` +
    (ref
      ? ` · ${esc(ref.source || T.reference)}: ${ref.usable ? f2(ref.usable) + ' ' + esc(T.usable) : ''}${ref.usable && ref.built ? ', ' : ''}${ref.built ? f2(ref.built) + ' ' + esc(T.built) : ''}`
      : '');
}

// ---------- lists ----------
function list() {
  const a = Object.values(R)
      .filter(here)
      .sort((p, q) => (p.order || 0) - (q.order || 0)),
    pl = plan();
  const row = r => {
    const nf = Array.isArray(r.photos) ? r.photos.length : 0,
      hs = onP(r) ? holes(r, pl) : [],
      l = onP(r) ? netArea(r, pl) : 0;
    return `<div class="row${r.id === sel ? ' on' : ''}" data-id="${esc(r.id)}"><i class="dot" style="background:${color(r)}"></i><span class="t">${esc(r.name)}<small>${onP(r) ? `${f2(r.w)} × ${f2(r.h)}${hs.length ? ' ' + esc(T.lShaped) : ''} · ${f2(l)} m²${USABLE[r.id] != null ? ` (${f2(USABLE[r.id])} ${esc(T.usableArea)})` : ''}` : esc(T.types[r.type] || r.type)}${nf ? ` · ${nf} ${esc(nf > 1 ? T.photosN : T.photo)}` : ''}</small></span>${onP(r) || readOnly ? '' : `<button class="put" data-put="${esc(r.id)}">${esc(T.putOnPlan)}</button>`}</div>`;
  };
  const drow = r =>
    `<div class="row${r.id === sel ? ' on' : ''}" data-id="${esc(r.id)}"><i class="dot" style="background:${color(r)}"></i><span class="t">${esc(r.name)}<small>${esc(T.opens[r.opens] || T.opens.swing)} · ${f2(r.w)} m</small></span></div>`;
  const lrow = r =>
    `<div class="row${r.id === sel ? ' on' : ''}" data-id="${esc(r.id)}"><i class="dot" style="background:${color(r)}"></i><span class="t">${esc(r.name || r.id)}<small>${f2(wallPath(r).length)} m</small></span></div>`;
  const wrow = r =>
    `<div class="row${r.id === sel ? ' on' : ''}" data-id="${esc(r.id)}"><i class="dot" style="background:${color(r)}"></i><span class="t">${esc(r.name)}<small>${isFreeWindow(r) ? '' : `${esc((R[r.room] || {}).name || r.room)} · `}${r.full ? esc(T.wholeWall) : f2(r.w || 1.2) + ' m'}</small></span></div>`;
  const on = a.filter(r => onP(r) && !isOpening(r) && !isWall(r)),
    off = a.filter(r => !onP(r) && !isOpening(r)),
    wl = a.filter(r => isWall(r) && onP(r)),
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
  // drawn walls have a list only where there are some
  $('#l5').innerHTML = wl.map(lrow).join('');
  $('#n5').textContent = wl.length;
  $('#w5').hidden = !wl.length;
}

// ---------- item panel ----------
const num = (k, l, v, st) =>
  `<label>${esc(l)}<input id="f-${k}" data-k="${k}" type="number" inputmode="decimal" step="${st || step}" value="${v == null ? '' : r3(v)}"></label>`;
/** The fields of the ends of a wall: which end, and which of its two numbers. */
const ENDS = { fromX: ['from', 0], fromY: ['from', 1], toX: ['to', 0], toY: ['to', 1] };
const pick = (k, l, op, v) =>
  `<label>${esc(l)}<select id="f-${k}" data-k="${k}">${op.map(([a, b]) => `<option value="${esc(a)}"${a === v ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select></label>`;
const chk = (k, l, v) =>
  `<label class="ck"><input type="checkbox" id="f-${k}" data-k="${k}"${v ? ' checked' : ''}>${esc(l)}</label>`;
const th = f =>
  `<button class="th" data-f="${esc(f)}"><img src="photos/thumbs/${esc(f)}.jpg" alt="${esc(f)}" loading="lazy"><span>${esc(f)}</span></button>`;
/** The full-size photo: its file in the catalog (older catalogs: <id>.jpg). */
const photoSrc = f => 'photos/' + encodeURIComponent(((house && house._photos) || {})[f]?.file || f + '.jpg');
function editor() {
  const r = sel && R[sel],
    el = $('#ed');
  // a field still being typed in is written to its own item before the editor shows anything else: some browsers
  // tell a field taken off the page that it changed, others do not
  const a = document.activeElement;
  if (a && a.dataset && a.dataset.k && el.contains(a)) applyField(a);
  if (!r) {
    el.innerHTML = `<p class="vz">${esc(T.nothingSelected)}</p>`;
    edId = editSnap = editCarry = null;
    return;
  }
  const bts = (extra = '') =>
    `<div class="bts">${extra}<button id="b-dup">${esc(T.duplicate)}</button>${isOpening(r) ? '' : `<button id="b-pl">${esc(onP(r) ? T.takeOffPlan : T.putOnPlan)}</button>`}<button id="b-del" class="dng">${esc(T.delete)}</button></div>`;
  let fields;
  const ms = Object.entries(H.materials || {}).map(([k, m]) => [k, m.name || k]);
  if (isWall(r)) {
    const side = k => pick(k, T.wallSides[k], [['', T.none], ...ms], r[k] || '');
    fields =
      `<div class="fs">${num('fromX', T.startX, r.from[0])}${num('fromY', T.startY, r.from[1])}${num('toX', T.endX, r.to[0])}${num('toY', T.endY, r.to[1])}${num('thickness', T.thickness, r.thickness ?? wallThickness(H), 0.01)}${num('height', T.height, r.height)}${num('heightTo', T.heightTo, r.heightTo)}${num('arc', T.arc, r.arc, 5)}${side('left')}${side('right')}${num('level', T.level, r.level || 0, 0.1)}</div>` +
      bts(`<button id="b-90">${esc(T.rotate90)}</button>`);
  } else if (isDoor(r))
    fields =
      `<div class="fs">${pick(
        'opens',
        T.opening,
        DOOR_KINDS.map(k => [k, T.opens[k]]),
        r.opens || 'swing',
      )}${num('x', 'X', r.x)}${num('y', 'Y', r.y)}${num('w', T.width, r.w)}${num('rot', T.rotation, r.rot || 0, 1)}${num('height', T.height, r.height)}${num('level', T.level, r.level || 0, 0.1)}</div>` +
      bts(
        `<button id="b-90">${esc(T.rotate90)}</button>${r.opens === 'none' ? '' : `<button id="b-side">${esc(T.flipSide)}</button><button id="b-flip">${esc(r.opens === 'slide' ? T.slideOther : T.swapHinge)}</button>`}`,
      );
  else if (isWindow(r)) {
    const rooms = Object.values(R)
      .filter(isRoom)
      .sort((p, q) => String(p.name || p.id).localeCompare(String(q.name || q.id)))
      .map(c => [c.id, c.name]);
    const free = isFreeWindow(r),
      where = free
        ? num('x', 'X', r.x) + num('y', 'Y', r.y) + num('rot', T.rotation, r.rot || 0, 1)
        : pick(
            'wall',
            T.wall,
            WALLS.map(w => [w, T.walls[w]]),
            r.wall || 'x+',
          ) + num('center', T.center, r.center);
    fields =
      `<div class="fs">${pick('room', T.room, [['', T.byItself], ...rooms], r.room || '')}${where}${num('w', T.width, r.w ?? 1.2)}${num('sill', T.sill, r.sill ?? 0.9)}${num('top', T.topEdge, r.top ?? 2.2)}${free ? num('level', T.level, r.level || 0, 0.1) : ''}</div>
    <div class="bts">${free ? '' : chk('full', T.fullWall, r.full)}${chk('open', T.noGlassBelow, r.open)}${r.open ? chk('glass', T.glassBelow, r.glass) : ''}</div>` +
      bts();
  } else {
    fields =
      `<div class="fs">${pick(
        'type',
        T.type,
        AREA_TYPES.map(t => [t, T.types[t] || t]),
        r.type,
      )}${num('x', 'X', r.x)}${num('y', 'Y', r.y)}${num('w', T.width, r.w)}${num('h', T.length, r.h)}${num('rot', T.rotation, r.rot || 0, 1)}
    ${isObject(r) ? num('height', T.height, heightOf(r)) : pick('floor', T.floor, ms, floorOf(r, H))}${isRoom(r) ? num('ceilingHeight', T.ceilingHeight, ceilingOf(r, H)) : ''}${num('level', T.level, r.level || 0, 0.1)}</div>` +
      (isObject(r)
        ? `<div class="fs">${pick(
            'kind',
            T.kind,
            [['', T.kinds.box], ...KINDS.filter(k => k !== 'box').map(k => [k, T.kinds[k] || k])],
            r.kind && r.kind !== 'box' ? r.kind : '',
          )}${pick(
            'facing',
            T.facing,
            WALLS.map(w => [w, T.walls[w]]),
            r.facing || 'y+',
          )}${num('z', T.above, r.z || 0, 0.05)}${Object.keys((house && house._models) || {}).length ? pick('model', T.model, [['', T.noModel], ...Object.entries(house._models).map(([k, e]) => [k, e.name || k])], r.model || '') : ''}<label>${esc(T.group)}<input id="f-group" data-k="group" list="f-groups" value="${esc(r.group || '')}" placeholder="${esc(T.noGroup)}"></label><datalist id="f-groups">${groupNames()
            .map(g => `<option value="${esc(g)}">`)
            .join(
              '',
            )}</datalist></div>${r.group ? `<p class="gh">${esc(fill(T.groupHint, matesOf(r).length + 1))}</p>` : ''}${
            variantsOf(r).length
              ? `<div class="bts">${variantsOf(r)
                  .map(k => chk(k, T['variant_' + k] || k, r[k]))
                  .join('')}</div>`
              : ''
          }`
        : '') +
      (isRoom(r) && !r.points ? `<div class="bts">${chk('walls', T.drawnWalls, r.walls === 'drawn')}</div>` : '') +
      bts(
        `<button id="b-90">${esc(T.rotate90)}</button>${isObject(r) && r.group ? `<button id="b-g90">${esc(T.turnGroup)}</button>` : ''}`,
      );
  }
  el.innerHTML = `<div class="edh"><i class="dot" style="background:${color(r)}"></i><input id="f-name" data-k="name" value="${esc(r.name || '')}" placeholder="${esc(r.id)}" aria-label="${esc(T.name)}"></div>${fields}
  <div class="lbl" style="margin:14px 0 6px">${esc(T.photos)}${readOnly ? '' : `<button id="b-ph" class="lk">${esc(T.editPhotos)}</button>`}</div>
  <div class="ths">${(r.photos || []).map(th).join('') || `<span class="vz">${esc(T.none)}</span>`}</div>
  <label class="notes">${esc(T.notes)}<textarea id="f-notes" data-k="notes" rows="2">${esc(r.notes || '')}</textarea></label>`;
  if (readOnly) for (const i of el.querySelectorAll('input,select,textarea,.bts button')) i.disabled = true;
  // the item as the editor shows it: what a field changes is told apart from this (a browser that does not focus a
  // checkbox or a list on a click never says the field was entered)
  edId = r.id;
  editSnap = cp(r);
  editCarry = isRoom(r) ? openingsHere() : null;
}
function edSync() {
  const r = sel && R[sel];
  if (!r) return;
  for (const k of ['x', 'y', 'w', 'h', 'rot', 'center']) {
    const i = $('#f-' + k);
    if (i && document.activeElement !== i && r[k] != null) i.value = r3(r[k]);
  }
  if (isWall(r))
    for (const [k, [end, n]] of Object.entries(ENDS)) {
      const i = $('#f-' + k);
      if (i && document.activeElement !== i) i.value = r3(r[end][n]);
    }
  const arc = isWall(r) && $('#f-arc');
  if (arc && document.activeElement !== arc) arc.value = r.arc ?? '';
}
function renderAll() {
  drawRooms();
  totals();
  list();
  editor();
}

// ---------- saving ----------
let groupSeq = 0;
/**
 * Keeps the version before a change for undo; changes with the same group undo together. The save that follows
 * adds what the change made of the item (`next`), so undo knows which fields it touched.
 */
function push(id, prev, group = ++groupSeq) {
  hist.push({ id, prev: prev ? cp(prev) : null, group });
  if (hist.length > 300) hist.shift();
  return group;
}
function undo() {
  const last = hist[hist.length - 1];
  if (!last) return;
  while (hist.length && hist[hist.length - 1].group === last.group) {
    const u = hist.pop(),
      now = R[u.id];
    if (!u.prev) delete R[u.id];
    else if (!now || !u.next) R[u.id] = cp(u.prev);
    // only the fields that change touched go back: what someone else wrote to the others meanwhile (the notes an
    // agent added, a photo) stays
    else
      for (const k of new Set([...Object.keys(u.prev), ...Object.keys(u.next)])) {
        if (k === 'id' || JSON.stringify(u.prev[k]) === JSON.stringify(u.next[k])) continue;
        if (u.prev[k] === undefined) delete now[k];
        else now[k] = cp(u.prev[k]);
      }
    if (sel === u.id && !R[u.id]) sel = null;
    save(u.id);
  }
  renderAll();
}
/**
 * Doors and windows follow a room that moved or changed size (core carryOpenings).
 * `originals` are the openings as they were before; returns the ids that moved.
 */
function carry(before, after, originals) {
  if (!isRoom(before)) return [];
  const changes = carryOpenings(before, after, originals, wallThickness(H));
  for (const o of originals) if (R[o.id]) R[o.id] = changes[o.id] ? { ...o, ...changes[o.id] } : cp(o);
  return Object.keys(changes);
}
/** Saves the openings a room carried, in the room's undo group. */
function keepCarried(originals, group) {
  for (const o of originals)
    if (R[o.id] && JSON.stringify(R[o.id]) !== JSON.stringify(o)) {
      push(o.id, o, group);
      save(o.id);
    }
}
const openingsHere = () => plan().filter(isOpening).map(cp);
/** What the drag under way moves: the item itself and those that go along (a corner's other walls, a group, doors). */
const dragged = id =>
  !!drag && (drag.id === id || [...(drag.mates || []), ...(drag.carry || [])].some(m => m.id === id));
// ---------- saving ----------
// A change waits 300 ms (a drag saves once), and what is waiting goes in one request, all or nothing: a room and
// the doors it carried are written together, so a conflict on one never leaves the others half saved.
const waiting = new Set(),
  inFlight = new Set();
let waitT = 0,
  sending = null,
  conflictShown = false;
/** An item the page is still saving: the server's copy does not replace it yet. */
const pending = id => waiting.has(id) || inFlight.has(id) || unsent.has(id);
function save(id) {
  if (readOnly) return;
  // the change just pushed for undo: what it made of the item
  for (let i = hist.length - 1; i >= 0; i--)
    if (hist[i].id === id) {
      if (hist[i].next === undefined) hist[i].next = R[id] ? cp(R[id]) : null;
      break;
    }
  waiting.add(id);
  conflictShown = false;
  clearTimeout(waitT);
  waitT = setTimeout(sendWaiting, 300);
  status(T.saving);
}
/** Sends what is waiting now (not 300 ms later); one request at a time, the next one right after. */
function sendWaiting() {
  clearTimeout(waitT);
  waitT = 0;
  if (sending || !waiting.size) return;
  const ids = [...waiting];
  waiting.clear();
  sending = write(ids).finally(() => {
    sending = null;
    if (waiting.size) sendWaiting();
  });
}
/** Sends what is waiting and waits for it: before the page shows another scenario or copies one. */
async function flush() {
  for (let i = 0; i < 400 && (waiting.size || sending); i++) {
    sendWaiting();
    await (sending || new Promise(ok => setTimeout(ok, 25)));
  }
}
// leaving the page: what is still waiting goes now (data.js sends it with keepalive, so it outlives the page),
// and the browser asks first while a save is under way or did not get through
addEventListener('pagehide', sendWaiting);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') sendWaiting();
});
addEventListener('beforeunload', e => {
  if (waiting.size || inFlight.size || unsent.size) e.preventDefault();
});
/**
 * Saves that did not reach the server (no network, the server restarting): the page keeps them, does not take the
 * server's copy over them, and sends them again: after 1, 2, 4... s (30 s at most), and at once when the live
 * connection comes back. While any is left the page stays on this scenario.
 */
const unsent = new Set();
let retryT = 0,
  tries = 0;
function keepUnsent(ids) {
  for (const id of ids) unsent.add(id);
  clearTimeout(retryT);
  tries++;
  retryT = setTimeout(sendUnsent, Math.min(30000, 1000 * 2 ** (tries - 1)));
}
function sendUnsent() {
  clearTimeout(retryT);
  for (const id of unsent) waiting.add(id);
  sendWaiting();
}
/** Items to take from the server even while the page is changing them: the ones that clashed. */
const forced = new Set();
const saveMany = changes =>
  D.saveMany
    ? D.saveMany(changes)
    : (async () => {
        for (const c of changes) await D.save(c.id, c.item, c.base);
        return { items: {}, removed: [] };
      })();
async function write(ids) {
  const changes = [];
  for (const id of ids) {
    const item = R[id] ? cp(R[id]) : null;
    // made and removed here before it ever reached the server: there is nothing to remove there
    if (!item && BASE[id] === undefined) {
      unsent.delete(id);
      continue;
    }
    changes.push({ id, item, base: BASE[id] ?? null });
  }
  if (!changes.length) return;
  for (const c of changes) inFlight.add(c.id);
  let failed = false,
    conflict = false,
    problems = [];
  try {
    const r = (await saveMany(changes)) || {};
    problems = r.problems || [];
    for (const ch of changes) {
      const saved = r.items && r.items[ch.id];
      if (saved && R[ch.id]) {
        // fields someone else changed meanwhile come back merged: take them, keep what the page changed since
        for (const k of new Set([...Object.keys(saved), ...Object.keys(ch.item)])) {
          if (k === 'id' || JSON.stringify(saved[k]) === JSON.stringify(ch.item[k])) continue;
          if (saved[k] === undefined) delete R[ch.id][k];
          else R[ch.id][k] = saved[k];
        }
      }
      if (ch.item) BASE[ch.id] = cp(saved || ch.item);
      else delete BASE[ch.id];
      unsent.delete(ch.id);
    }
    // a room removed takes its windows with it on the server: the page drops them too, unless it changed one again
    // while this save was on its way (an undo brought it back): that one stays, and its own save follows
    for (const id of r.removed || []) {
      if (!waiting.has(id)) delete R[id];
      delete BASE[id];
    }
    if (!unsent.size) tries = 0;
    drawSoon();
  } catch (err) {
    failed = true;
    if (err.status === 409) conflict = true;
    else {
      console.error(err);
      status(T.saveError + err.message);
      // refused (an invalid field): sending it again would not help; anything else (busy, too many, a timeout,
      // no answer) is tried again
      if (err.status >= 400 && err.status < 500 && ![408, 423, 429].includes(err.status))
        for (const c of changes) unsent.delete(c.id);
      else keepUnsent(changes.map(c => c.id));
    }
  } finally {
    for (const c of changes) inFlight.delete(c.id);
  }
  if (conflict) {
    // the same thing changed elsewhere: the page takes what is saved, for every item of that save, and says so
    // until the next change
    for (const c of changes) {
      forced.add(c.id);
      unsent.delete(c.id);
      waiting.delete(c.id);
    }
    conflictShown = true;
    status(T.conflict);
    if (D.reload) await D.reload().catch(e => status(T.saveError + e.message));
    forced.clear();
    renderAll();
    return;
  }
  if (!failed && !conflictShown && !unsent.size && !waiting.size && !inFlight.size)
    status(
      D.mode === 'local'
        ? T.thisDeviceOnly
        : problems.length
          ? T.savedWith + problems.map(p => `${p.id}: ${p.msg}`).join('; ')
          : T.saved,
    );
}

// ---------- actions ----------
function middle() {
  const [X0, Y0, X1, Y1] = lotBox(house);
  return {
    x: r3(Math.min(X1, Math.max(X0, vb.x + vb.w / 2))),
    y: r3(Math.min(Y1, Math.max(Y0, vb.y + vb.h / 2))),
  };
}
function maxOrder() {
  return Math.max(0, ...Object.values(R).map(r => r.order || 0));
}
// a readable id (room-3, door-2), as a person or an agent would write it: the first number free here
const kindOf = t => (['door', 'window', 'object', 'wall'].includes(t) ? t : 'room');
// ids deleted on this page: not given to a new item (undo may bring the old one back, and in an overlay the base
// still has it)
const dropped = new Set();
function newId(type) {
  const p = kindOf(type);
  let n = 1;
  // an id the overlay took away from its base is taken too: a new item under it would be that item, changed
  const gone = new Set(((OV && OV.removed) || []).map(o => o.id));
  const taken = id => R[id] || BASE[id] !== undefined || gone.has(id) || dropped.has(id);
  while (taken(`${p}-${n}`)) n++;
  return `${p}-${n}`;
}
function create(o) {
  const id = newId(o.type);
  R[id] = {
    id,
    onPlan: true,
    photos: [],
    notes: '',
    order: maxOrder() + 1,
    ...(LEVEL && o.type !== 'window' ? { level: LEVEL } : {}),
    ...o,
  };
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
  create({ name: T.door, type: 'door', opens: 'swing', x: c.x, y: c.y, w: 0.8, rot: 0, side: 1, flip: false });
};
const addWall = () => {
  const c = middle();
  create({ name: T.newWall, type: 'wall', from: [r3(c.x - 1.5), c.y], to: [r3(c.x + 1.5), c.y] });
};
function addWindow() {
  const s = sel && R[sel];
  // on the drawn wall that is selected, or the first one of a level where all of them are drawn
  const w =
    s && isWall(s) && here(s)
      ? s
      : plan().some(r => isRoom(r) && !r.points && r.walls !== 'drawn')
        ? null
        : plan().find(isWall);
  if (w && !(s && isRoom(s) && !r3(s.rot || 0) && !s.points && s.walls !== 'drawn')) {
    const { pts, angle } = wallPath(w),
      i = pts.length >> 1,
      at = pts.length % 2 ? pts[i] : [0, 1].map(k => r3((pts[i - 1][k] + pts[i][k]) / 2));
    return create({
      name: T.types.window,
      type: 'window',
      ...{ x: r3(at[0]), y: r3(at[1]), rot: r3((angle[i] * 180) / Math.PI), w: 1.2, sill: 0.9, top: 2.2 },
    });
  }
  const c = s && isRoom(s) && here(s) ? s : plan().find(isRoom);
  if (!c) return status(T.noRoomForWindow);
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
/** The objects in the same group as the selected one (not itself). */
const matesOf = r =>
  r && isObject(r) && r.group ? plan().filter(o => isObject(o) && o.group === r.group && o.id !== r.id) : [];
const mateOfSel = r => {
  const s = sel && R[sel];
  return !!(s && isObject(r) && isObject(s) && s.group && r.group === s.group);
};
/** Existing group names, for the editor's list. */
const groupNames = () =>
  [
    ...new Set(
      Object.values(R)
        .filter(o => isObject(o) && o.group)
        .map(o => o.group),
    ),
  ].sort();
/** A group name as the file keeps it: lowercase letters, digits and hyphens. */
const groupKey = v =>
  String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
function rotate90() {
  const r = R[sel];
  if (!r || (isWindow(r) && !isFreeWindow(r))) return;
  push(sel, r);
  if (isWall(r)) {
    // around its middle
    const [mx, my] = [0, 1].map(i => (r.from[i] + r.to[i]) / 2);
    for (const e of ['from', 'to']) r[e] = [r3(mx - (r[e][1] - my)), r3(my + (r[e][0] - mx))];
    save(sel);
    return renderAll();
  }
  // a piece drawn by kind turns its front with it, so it does not stand sideways in its box
  if (isObject(r) && r.kind && r.kind !== 'box') R[sel] = turnObjects([r], 1)[0];
  else r.rot = ((r.rot || 0) + 90) % 360;
  save(sel);
  renderAll();
}
/** The selected object's whole group, a quarter turn clockwise about its centre, as one undo step and one save. */
function turnGroup() {
  const r = R[sel];
  if (!r || !r.group) return;
  const list = [r, ...matesOf(r)],
    turned = turnObjects(list, 1);
  let g;
  list.forEach((o, i) => {
    g = push(o.id, o, g);
    R[o.id] = turned[i];
    save(o.id);
  });
  renderAll();
}
function duplicate() {
  const r = R[sel];
  if (!r) return;
  const id = newId(r.type);
  R[id] = { ...cp(r), id, ...(r.name ? { name: r.name + T.copySuffix } : {}), photos: [], order: maxOrder() + 1 };
  if (isWall(r)) for (const e of ['from', 'to']) R[id][e] = r[e].map(v => r3(v + 0.5));
  else if (!isWindow(r) || isFreeWindow(r)) {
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
  if (!onP(r) && !isWall(r)) {
    const c = middle();
    const [X0, Y0, X1, Y1] = lotBox(house);
    if (!(r.x >= X0 && r.x <= X1 && r.y >= Y0 && r.y <= Y1)) {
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
  const id = sel;
  // a room takes its windows with it, as the server does: they go first, in the room's undo step, so undo brings
  // them back with it
  let group;
  if (isRoom(r))
    for (const w of Object.values(R).filter(w => isWindow(w) && w.room === id)) {
      group = push(w.id, w, group);
      delete R[w.id];
      dropped.add(w.id);
      save(w.id);
    }
  push(id, r, group);
  delete R[id];
  dropped.add(id);
  sel = null;
  save(id);
  renderAll();
}

// ---------- dragging ----------
/**
 * Where a dragged item lands: on the grid step, and a room or area at 0° or 90° also onto the edge of another one
 * on the same level when its own edge comes within a few pixels (rooms side by side share that edge: the wall
 * stands on it).
 */
function snapPos(r, x, y) {
  const rot = (((r.rot || 0) % 180) + 180) % 180;
  if (!isOpening(r) && (rot === 0 || rot === 90)) {
    const bw = rot ? r.h : r.w,
      bh = rot ? r.w : r.h;
    let sx = r3(snap(x - bw / 2, step) + bw / 2),
      sy = r3(snap(y - bh / 2, step) + bh / 2);
    if (isArea(r) && !isObject(r)) {
      const reach = Math.min(0.3, 10 / pxm()),
        best = [null, null];
      for (const o of plan()) {
        if (o.id === r.id || !isArea(o) || isObject(o) || ![0, 90].includes((((o.rot || 0) % 180) + 180) % 180))
          continue;
        const [ox0, oy0, ox1, oy1] = box(o);
        // only an item beside this one counts: overlapping along the other axis, or close to it
        const nearY = y - bh / 2 < oy1 + reach && y + bh / 2 > oy0 - reach,
          nearX = x - bw / 2 < ox1 + reach && x + bw / 2 > ox0 - reach;
        for (const [k, at, half, lines, near] of [
          [0, x, bw / 2, [ox0, ox1], nearY],
          [1, y, bh / 2, [oy0, oy1], nearX],
        ]) {
          if (!near) continue;
          for (const line of lines)
            for (const side of [-1, 1]) {
              const d = line - (at + side * half);
              if (Math.abs(d) <= reach && (best[k] == null || Math.abs(d) < Math.abs(best[k]))) best[k] = d;
            }
        }
      }
      if (best[0] != null) sx = r3(x + best[0]);
      if (best[1] != null) sy = r3(y + best[1]);
    }
    return [sx, sy];
  }
  return [r3(snap(x, step)), r3(snap(y, step))];
}
/**
 * A door or a window dragged near a drawn wall stands on it and goes its way, whatever the angle; elsewhere it follows
 * the grid.
 */
function putOpening(r, x, y) {
  const w = nearestDrawnWall(plan(), { x, y, level: LEVEL });
  if (!w || w.d > Math.max(0.15, Math.min(0.4, 14 / pxm()))) return ([r.x, r.y] = snapPos(r, x, y));
  // along a straight wall it goes by the grid step from the wall's start
  const it = R[w.wall];
  let [px, py] = [w.x, w.y];
  if (!it.arc) {
    const l = Math.hypot(it.to[0] - it.from[0], it.to[1] - it.from[1]),
      t = Math.min(l, snap(Math.hypot(px - it.from[0], py - it.from[1]), step)) / l;
    [px, py] = [0, 1].map(i => it.from[i] + (it.to[i] - it.from[i]) * t);
  }
  [r.x, r.y] = [r3(px), r3(py)];
  // which side it opens to stays the closest to what it was
  const was = r.rot || 0,
    off = Math.abs(((((was - w.rot) % 360) + 540) % 360) - 180);
  r.rot = off > 90 ? w.rot + 180 : w.rot;
}
/** Where the end of a wall lands: on the end of another one close by, in line with its own other end, or on the grid. */
function snapEnd(id, x, y, other, skip) {
  const reach = Math.min(0.3, 10 / pxm());
  let best = null,
    least = reach;
  for (const w of plan())
    if (isWall(w) && w.id !== id)
      for (const e of ['from', 'to']) {
        if (skip.some(q => q.id === w.id && q.end === e)) continue;
        const d = Math.hypot(w[e][0] - x, w[e][1] - y);
        if (d < least) [best, least] = [w[e], d];
      }
  if (best) return [...best];
  return [x, y].map((v, i) => r3(Math.abs(v - other[i]) < reach / 2 ? other[i] : snap(v, step)));
}
/** The ends of other walls that stand on a point: a corner is dragged with all of them. */
const joinedTo = (id, p) =>
  plan()
    .filter(w => isWall(w) && w.id !== id)
    .flatMap(w =>
      ['from', 'to'].filter(e => Math.hypot(w[e][0] - p[0], w[e][1] - p[1]) < 0.006).map(end => ({ id: w.id, end })),
    );
/** The doors and windows that stand on a drawn wall. */
const openingsOn = id =>
  plan().filter(
    o => (isDoor(o) || isFreeWindow(o)) && (lastBuild[isDoor(o) ? 'doors' : 'windows'][o.id]?.drawn || []).includes(id),
  );
/** A wall moved by dx, dy, with the corners it makes (`joined`) and what stands on it, all as they were in `before`. */
function moveWall(r, o, joined, before, dx, dy) {
  const by = p => [r3(p[0] + dx), r3(p[1] + dy)];
  r.from = by(o.from);
  r.to = by(o.to);
  for (const m of before) {
    if (!R[m.id]) continue;
    if (isWall(m)) for (const j of joined) j.id === m.id && (R[m.id][j.end] = by(m[j.end]));
    else [R[m.id].x, R[m.id].y] = by([m.x, m.y]);
  }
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
  if (h != null) r.h = r3(h);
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
    if (readOnly || (isWindow(r) && !isFreeWindow(r))) drag = { t: 'none' };
    else if (isWall(r)) {
      const end = hEl && hEl.dataset.h;
      // a corner goes with every wall that makes it; Alt takes only this one
      const joined = e.altKey || end === 'arc' ? [] : (end ? [end] : ['from', 'to']).flatMap(k => joinedTo(id, r[k]));
      drag = { t: end === 'arc' ? 'bend' : end ? 'end' : 'wall', id, end, joined, dx: p.x, dy: p.y };
      drag.mates = [...new Set(joined.map(j => j.id))].map(k => cp(R[k]));
      if (!end) drag.mates.push(...openingsOn(id).map(cp));
    } else if (hEl && hEl.dataset.h[0] === 'p') drag = { t: 'pt', id, i: Number(hEl.dataset.h.slice(1)) };
    else if (hEl && hEl.dataset.h === 'rot') drag = { t: 'rot', id };
    else if (hEl) {
      const [sx, sy] = hEl.dataset.h.split(',').map(Number),
        t = ((r.rot || 0) * Math.PI) / 180,
        cs = Math.cos(t),
        sn = Math.sin(t);
      const lx = (p.x - r.x) * cs + (p.y - r.y) * sn,
        ly = -(p.x - r.x) * sn + (p.y - r.y) * cs;
      drag = { t: 'rs', id, sx, sy, ox: sx ? lx - (sx * r.w) / 2 : 0, oy: sy ? ly - (sy * r.h) / 2 : 0 };
    } else {
      drag = { t: 'mv', id, dx: p.x - r.x, dy: p.y - r.y };
      // an object in a group drags its group along; Alt drags only this one
      if (!e.altKey && matesOf(r).length) drag.mates = matesOf(r).map(cp);
    }
    drag.o = cp(r);
    if (isRoom(r) && drag.t !== 'none') drag.carry = openingsHere();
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
  if (drag.t === 'wall') {
    // its start stays on the grid it was on: what moves is a whole number of steps
    moveWall(r, drag.o, drag.joined, drag.mates, snap(p.x - drag.dx, step), snap(p.y - drag.dy, step));
  } else if (drag.t === 'end') {
    const at = snapEnd(r.id, p.x, p.y, r[drag.end === 'from' ? 'to' : 'from'], drag.joined);
    if (
      Math.hypot(at[0] - r[drag.end === 'from' ? 'to' : 'from'][0], at[1] - r[drag.end === 'from' ? 'to' : 'from'][1]) <
      0.05
    )
      return;
    r[drag.end] = at;
    for (const j of drag.joined) if (R[j.id]) R[j.id][j.end] = [...at];
  } else if (drag.t === 'bend') {
    // how far the middle is from the straight line, to the left of the wall, makes the curve
    const [ax, ay] = r.from,
      [bx, by] = r.to,
      l = Math.hypot(bx - ax, by - ay),
      off = ((p.x - (ax + bx) / 2) * (by - ay) - (p.y - (ay + by) / 2) * (bx - ax)) / l,
      arc = Math.round((4 * Math.atan((2 * off) / l) * 180) / Math.PI);
    if (Math.abs(off) < Math.min(0.1, 6 / pxm())) delete r.arc;
    else r.arc = Math.max(-350, Math.min(350, arc));
  } else if (drag.t === 'pt') {
    const pts = outlineOf(drag.o);
    pts[drag.i] = [snap(p.x, step), snap(p.y, step)];
    const next = fromOutline(pts);
    if (next.w < 0.1 || next.h < 0.1) return;
    Object.assign(r, next);
    delete r.rot;
  } else if (drag.t === 'mv') {
    if (isOpening(r)) putOpening(r, p.x - drag.dx, p.y - drag.dy);
    else [r.x, r.y] = snapPos(r, p.x - drag.dx, p.y - drag.dy);
    for (const m of drag.mates || [])
      if (R[m.id]) {
        R[m.id].x = r3(m.x + r.x - drag.o.x);
        R[m.id].y = r3(m.y + r.y - drag.o.y);
      }
  } else if (drag.t === 'rot') {
    let a = (Math.atan2(p.y - r.y, p.x - r.x) * 180) / Math.PI + 90;
    a = e.shiftKey ? Math.round(a) : Math.round(a / 5) * 5;
    r.rot = ((a % 360) + 360) % 360;
  } else resize(r, drag, p);
  if (drag.carry) carry(drag.o, r, drag.carry);
  drawSoon();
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
    const group = push(d.id, d.o);
    save(d.id);
    if (d.carry) keepCarried(d.carry, group);
    if (d.mates) keepCarried(d.mates, group);
  }
  renderAll();
  // what came from elsewhere during the drag was left for now: read it, for all the drag did not change
  if (d.late && D.reload) D.reload().catch(e => status(T.error + e.message));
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
$('#b-wall').onclick = addWall;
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
$('#scenario').onchange = e => goScenario(e.target.value);
/** Shows another scenario: what this one still has to save goes to it first, not to the next one. */
async function goScenario(to) {
  const s = $('#scenario');
  s.disabled = true;
  try {
    await flush();
    if (unsent.size) {
      s.value = D.scenario;
      status(T.unsentWait);
      return;
    }
    sel = null;
    hist = [];
    R = {};
    for (const k of Object.keys(BASE)) delete BASE[k];
    renderAll();
    await D.switchTo(to);
    scenarios();
    link3d();
  } finally {
    s.disabled = false;
  }
}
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
    await flush();
    if (unsent.size) return status(T.unsentWait);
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
  $('#scn').hidden = !(D.mode === 'server' || (D.mode === 'static' && D.scenarios.length > 1));
  $('#scenario').innerHTML = D.scenarios
    .map(c => `<option value="${esc(c.id)}"${c.id === D.scenario ? ' selected' : ''}>${esc(c.name)}</option>`)
    .join('');
  $('#b-cen').hidden = readOnly || D.mode !== 'server';
  overlaySwitch($('#b-ovl'), D, goScenario);
}
const link3d = () => {
  const q = new URLSearchParams(location.search);
  if (D.mode === 'server' || D.mode === 'static') q.set('scenario', D.scenario);
  q.delete('level');
  $('#to3d').href = '3d.html' + (q.size ? '?' + q : '');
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
for (const l of ['#l1', '#l2', '#l3', '#l4', '#l5']) $(l).addEventListener('click', choose);

const ed = $('#ed');
ed.addEventListener('focusin', e => {
  if (!e.target.dataset.k || !R[edId]) return;
  editSnap = cp(R[edId]);
  editCarry = isRoom(R[edId]) ? openingsHere() : null;
});
ed.addEventListener('input', e => {
  const k = e.target.dataset.k,
    r = R[edId];
  if (!k || !r || e.target.tagName === 'SELECT' || e.target.type === 'checkbox') return;
  if (k === 'name' || k === 'notes') r[k] = e.target.value;
  else if (k === 'group') return;
  else {
    const t = String(e.target.value).replace(',', '.');
    if (t === '' && !['x', 'y', 'w', 'h', ...Object.keys(ENDS)].includes(k)) {
      delete r[k];
    } else {
      const v = parseFloat(t);
      if (isNaN(v)) return;
      if (ENDS[k]) {
        const [end, i] = ENDS[k],
          to = [...r[end]];
        to[i] = v;
        // both ends on one point would leave no wall
        if (Math.hypot(...[0, 1].map(n => to[n] - r[end === 'from' ? 'to' : 'from'][n])) > 0.01) r[end] = to;
      } else r[k] = k === 'w' || k === 'h' ? Math.max(0.3, v) : k === 'rot' ? ((v % 360) + 360) % 360 : v;
    }
  }
  if (editCarry && editSnap && k !== 'level') carry(editSnap, r, editCarry);
  drawSoon();
  list();
});
/**
 * Writes what a field of the editor holds to the item the editor shows, as one undo step, and saves it. Returns the
 * item, or null when there is none (it was removed meanwhile).
 */
function applyField(t) {
  const k = t.dataset.k,
    id = edId,
    r = R[id];
  if (!k || !r) return null;
  if (t.tagName === 'SELECT' || k === 'name' || k === 'notes') r[k] = t.value;
  if (t.tagName === 'SELECT' && t.value === '') delete r[k];
  // another type keeps only the fields it has: a piece made a room leaves its kind, height and model behind, or
  // the save would be refused whole
  if (k === 'type') {
    const has = new Set(fieldsOf(r.type));
    if (has.size) for (const f of Object.keys(r)) if (!has.has(f)) delete r[f];
  }
  // a window with no room stands where it was; one given a room goes on its wall
  if (k === 'room' && isWindow(r)) {
    const at = openingPlace(editSnap || {}, R[(editSnap || {}).room]);
    if (!t.value) {
      for (const f of ['wall', 'center', 'full']) delete r[f];
      if (at) Object.assign(r, { x: r3(at.x), y: r3(at.y), rot: at.rot, w: r3(at.w) }, LEVEL ? { level: LEVEL } : {});
    } else for (const f of ['x', 'y', 'rot', 'level']) delete r[f];
  }
  // a model chosen here brings its real size (across × deep × height), turned to the piece's front
  if (k === 'model' && r.model && house._models && house._models[r.model]) {
    const [a, d, hh] = house._models[r.model].size,
      side = (r.facing || 'y+')[0] === 'x';
    r.w = side ? d : a;
    r.h = side ? a : d;
    r.height = hh;
    r.rot = 0;
  }
  if (k === 'group') {
    const g = groupKey(t.value);
    if (g) r.group = g;
    else delete r.group;
  }
  if (t.type === 'checkbox') {
    if (t.checked) r[k] = k === 'walls' ? 'drawn' : true;
    else delete r[k];
  }
  if (k === 'level' && !r.level) delete r.level;
  if (editSnap && editSnap.id === id && JSON.stringify(editSnap) !== JSON.stringify(r)) {
    const group = push(id, editSnap);
    save(id);
    if (editCarry) keepCarried(editCarry, group);
  }
  editSnap = cp(r);
  editCarry = isRoom(r) ? openingsHere() : null;
  return r;
}
ed.addEventListener('change', e => {
  const k = e.target.dataset.k,
    r = applyField(e.target);
  // the editor is already on its way to another item: that one is drawn, this one is saved
  if (!r || sel !== r.id) return;
  if (k === 'level' && levelOf(r, R) !== LEVEL) {
    // the item went to another level: follow it there
    LEVEL = levelOf(r, R);
    levelPicker();
    renderAll();
  } else if (e.target.tagName === 'SELECT' || e.target.type === 'checkbox' || k === 'group') renderAll();
});
ed.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'b-90') rotate90();
  else if (b.id === 'b-g90') turnGroup();
  else if (b.id === 'b-dup') duplicate();
  else if (b.id === 'b-pl') putOnOff(sel);
  else if (b.id === 'b-side') toggle('side');
  else if (b.id === 'b-flip') toggle('flip');
  else if (b.id === 'b-del') {
    // the second click deletes only the item the first one was about
    if (delArm.id === sel && Date.now() - delArm.at < 3000) {
      delArm = { id: null, at: 0 };
      remove();
    } else {
      delArm = { id: sel, at: Date.now() };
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
  $('#lbi').src = photoSrc(f);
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
  if (mv && isWall(r) && onP(r)) {
    e.preventDefault();
    const o = cp(r),
      joined = ['from', 'to'].flatMap(k => joinedTo(r.id, r[k])),
      mates = [...[...new Set(joined.map(j => j.id))].map(k => R[k]), ...openingsOn(r.id)].map(cp),
      group = push(sel, r);
    moveWall(r, o, joined, mates, ...mv);
    save(sel);
    keepCarried(mates, group);
    drawRooms();
    edSync();
  } else if (mv && isWindow(r) && !isFreeWindow(r)) {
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
    const before = cp(r),
      originals = isRoom(r) ? openingsHere() : [];
    const group = push(sel, r);
    r.x = r3(r.x + mv[0]);
    r.y = r3(r.y + mv[1]);
    save(sel);
    carry(before, r, originals);
    keepCarried(originals, group);
    drawRooms();
    edSync();
  } else if (e.key === 'Escape') {
    sel = null;
    renderAll();
  } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) rotate90();
});

// ---------- start ----------
let ready = 0;
/** The level picker shows only when the house has more than one level. */
function levelPicker() {
  const all = levels(Object.values(R));
  if (!all.includes(LEVEL)) all.push(LEVEL);
  all.sort((p, q) => p - q);
  const el = $('#level');
  el.hidden = all.length < 2;
  el.innerHTML = all
    .map(l => `<option value="${l}"${l === LEVEL ? ' selected' : ''}>${esc(fill(T.levelN, f2(l)))}</option>`)
    .join('');
}
$('#level').onchange = e => {
  LEVEL = Number(e.target.value) || 0;
  sel = null;
  renderAll();
};
$('#b-walls').onclick = e => {
  showWalls = !showWalls;
  e.currentTarget.setAttribute('aria-pressed', showWalls);
  drawRooms();
};
async function boot() {
  const askedLevel = new URLSearchParams(location.search).get('level');
  try {
    D = await connect({
      onStatus: status,
      onBack: sendUnsent,
      text: k => T[k],
      onChange: (items, meta) => {
        const seen = new Set(),
          editing = document.activeElement && ed.contains(document.activeElement) ? edId : null;
        for (const d of items) {
          seen.add(d.id);
          // what the page is still changing stays as it is: saving it later finds out whether it clashes
          if (!forced.has(d.id) && (pending(d.id) || dragged(d.id) || d.id === editing)) {
            if (dragged(d.id)) drag.late = true;
            continue;
          }
          R[d.id] = d;
          BASE[d.id] = cp(d);
        }
        for (const id of Object.keys(R))
          if (!seen.has(id) && !pending(id) && id !== editing) {
            delete R[id];
            delete BASE[id];
          }
        OV = overlayMarks(meta);
        const next = houseFor(house, meta);
        if (JSON.stringify(next) !== JSON.stringify(H)) {
          H = next;
          background();
        }
        if (!ready) LEVEL = askedLevel != null ? Number(askedLevel) || 0 : levels(items)[0];
        if (sel && !R[sel]) sel = null;
        LY.update(Object.values(R).filter(isObject), H, T);
        levelPicker();
        if (!drag && !(document.activeElement && ed.contains(document.activeElement))) renderAll();
        else {
          drawRooms();
          list();
          totals();
        }
        ready++;
      },
    });
  } catch (e) {
    status(T.noData + (e.message ? ': ' + e.message : ''));
    console.error(e);
    return;
  }
  house = H = D.house;
  readOnly = !!D.readOnly;
  LOT = house.lot || LOT;
  PHOTOS = house._photos ? Object.keys(house._photos) : [];
  locale = pickLocale(house);
  T = stringsFor(locale);
  applyStrings(T);
  document.documentElement.lang = locale;
  LY.start(house, T);
  LY.update(Object.values(R).filter(isObject), house, T);
  document.title = T.titlePlan + ' · ' + (house.name || 'ai-floorplan-3d');
  $('#title').textContent = house.name || T.titlePlan;
  const m = 4.5;
  const [OX, OY] = lotBox(house);
  FIT = { x: OX - m, y: OY - m, w: LOT.width + 2 * m, h: LOT.depth + 2 * m };
  vb = { ...FIT };
  $('#wrap').style.aspectRatio = `${FIT.w}/${FIT.h}`;
  document.body.classList.toggle('ro', readOnly);
  for (const b of ['#b-undo', '#b-room', '#b-wall', '#b-door', '#b-window']) $(b).hidden = readOnly;
  background();
  setVb();
  scenarios();
  link3d();
  renderAll();
  await D.start();
}
window.floorplan3d = {
  get ready() {
    return ready;
  },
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
