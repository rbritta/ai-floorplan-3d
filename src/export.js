// Exports with no browser: the plan as SVG or DXF, and a static copy of the pages that any web server can host.
// The glTF export needs the 3D page, so it lives in render.js.
import fs from 'node:fs';
import path from 'node:path';
import {
  TYPES,
  build,
  levels,
  index,
  levelOf,
  isRoom,
  isOutdoor,
  isObject,
  isDoor,
  isWindow,
  onPlan,
  box,
  innerBox,
  outlineOf,
  openingPlace,
  DRAWN as DRAWN_WALL,
  r3,
  fmt,
  esc,
  isInnerPath,
  lotBox,
  holes,
  netArea,
} from './core.js';
import { heightOf, layerOf, turnOf } from './furniture.js';
import { doorShape, drawnWallPaths, labelSvg, outlinePath, pieceSvg, placeLabels } from './drawing.js';
import { ROOT, fail, insideFolder, retry } from './house.js';
import { readCatalog } from './photos.js';
import { modelFile, readModels } from './models.js';
import { withoutMetadata } from './image.js';

/** The level asked for (the lowest when none), or an error listing the levels there are. */
export const pickLevel = (items, level) => {
  const all = levels(items);
  if (level == null) return all[0];
  if (!all.includes(level)) throw fail(`no level ${level}; levels: ${all.join(', ')}`, 404);
  return level;
};
const onLevel = (items, level) => {
  const byId = index(items);
  return items.filter(r => onPlan(r) && levelOf(r, byId) === level);
};

/**
 * The measure written on a room: what a tape reads inside it (wall face to wall face), as on an architect's plan,
 * with its usable floor. Where there is no single inside measure (an L, an outline, a turned room, drawn walls) it
 * is the box the room fits in, marked "max." so that nobody takes it for the clear width, with the floor it really
 * has. An area outside or an object with a plain rectangle has just that rectangle.
 */
function measure(b, r, w, h, by, items) {
  const m = b.inside && b.inside[r.id],
    size = `${fmt(w)}${by}${fmt(h)}`;
  if (m) return `${fmt(m[0])}${by}${fmt(m[1])} (${fmt(b.usable[r.id])} m²)`;
  if (isObject(r) || (!isRoom(r) && !r.points && !holes(r, items).length)) return size;
  return `max. ${size} (${fmt(b.usable[r.id] ?? netArea(r, items))} m²)`;
}

/** Both ends of the opening of a door or a window: [x1, y1, x2, y2]; null for one with no place. */
function ends(item, room) {
  const at = openingPlace(item, room),
    t = at && (at.rot * Math.PI) / 180;
  if (!at) return null;
  const [dx, dy] = [(Math.cos(t) * at.w) / 2, (Math.sin(t) * at.w) / 2];
  return [at.x - dx, at.y - dy, at.x + dx, at.y + dy];
}

/** The layers whose objects take room on the floor: a camera or a lamp over a room is not part of its drawing. */
const DRAWN = ['furniture', 'garden', 'structure', 'climate', 'plumbing'];

/**
 * The plan of one level as an SVG drawing, 100 units per metre, y growing towards the back as on the editor: rooms,
 * furniture from above, walls, doors, windows and the names of the rooms with their measures.
 */
export function toSvg(house, items, { level = null } = {}) {
  const lv = pickLevel(items, level),
    here = onLevel(items, lv),
    b = build(house, items, lv),
    U = 100,
    lot = house.lot || { width: 10, depth: 20 },
    byId = index(items);
  const m = 1.5,
    [LX0, LY0, LX1, LY1] = lotBox({ lot }),
    vb = [LX0 - m, LY0 - m, lot.width + 2 * m, lot.depth + 2 * m].map(v => v * U);
  const rect = (x0, y0, x1, y1, attrs) =>
    `<rect x="${r3(x0 * U)}" y="${r3(y0 * U)}" width="${r3((x1 - x0) * U)}" height="${r3((y1 - y0) * U)}" ${attrs}/>`;
  const parts = [];
  parts.push(rect(LX0, LY0, LX1, LY1, 'fill="none" stroke="#999" stroke-dasharray="20 10" stroke-width="3"'));
  for (const r of here.filter(isOutdoor)) {
    parts.push(
      `<path d="${outlinePath(outlineOf(r), U)}" fill="${TYPES[r.type].color}" fill-opacity="0.15" stroke="none"/>`,
    );
  }
  for (const f of b.floors)
    parts.push(
      rect(f.x0, f.y0, f.x1, f.y1, `fill="${TYPES[b.rooms[f.o].type].color}" fill-opacity="0.18" stroke="none"`),
    );
  for (const s of b.shapes)
    if (!s.under)
      parts.push(
        `<path d="${outlinePath(s.points, U)}" fill="${TYPES[b.rooms[s.o].type].color}" fill-opacity="0.18" stroke="none"/>`,
      );
  // the lowest first: a rug goes under the sofa
  const top = r => (Number(r.z) || 0) + heightOf(r);
  parts.push('<g id="furniture" fill-opacity="0.45" stroke="#57606a" stroke-opacity="0.7" stroke-width="1.5">');
  for (const r of here.filter(r => isObject(r) && DRAWN.includes(layerOf(r))).sort((p, q) => top(p) - top(q))) {
    const turn = turnOf(r);
    parts.push(
      `<g${turn ? ` transform="rotate(${r3(turn)} ${r3(r.x * U)} ${r3(r.y * U)})"` : ''}><title>${esc(r.name)}</title>${pieceSvg(r, U)}</g>`,
    );
  }
  parts.push('</g>');
  for (const w of b.walls) {
    if (w.op && w.op.kind === 'door') continue;
    parts.push(rect(w.x0, w.y0, w.x1, w.y1, `fill="${w.op ? '#9cc7de' : '#30363d'}" stroke="none"`));
  }
  const own = drawnWallPaths(b, U);
  if (own.wall) parts.push(`<path d="${own.wall}" fill="#30363d" stroke="none"/>`);
  if (own.window) parts.push(`<path d="${own.window}" fill="#9cc7de" stroke="none"/>`);
  for (const d of here.filter(isDoor)) {
    const { leaf, arc } = doorShape(d, U);
    if (leaf)
      parts.push(
        `<g transform="translate(${r3(d.x * U)} ${r3(d.y * U)}) rotate(${r3(Number(d.rot) || 0)})" fill="none" stroke="#b08800" stroke-width="3"><path d="${leaf}"/>${arc ? `<path d="${arc}" stroke-width="2" stroke-dasharray="8 5"/>` : ''}</g>`,
      );
  }
  for (const j of here.filter(isWindow)) {
    const l = ends(j, byId[j.room]);
    if (!l) continue;
    const [x1, y1, x2, y2] = l;
    parts.push(
      `<line x1="${r3(x1 * U)}" y1="${r3(y1 * U)}" x2="${r3(x2 * U)}" y2="${r3(y2 * U)}" stroke="#1f6feb" stroke-width="5"/>`,
    );
  }
  const names = placeLabels(
    here
      .filter(r => isRoom(r) || isOutdoor(r))
      .map(r => {
        const [x0, y0, x1, y1] = box(r);
        return {
          id: r.id,
          name: r.name,
          sub: measure(b, r, x1 - x0, y1 - y0, ' × ', here),
          box: innerBox(r),
          cuts: holes(r, here).map(h => h.box),
          area: true,
        };
      }),
    { px: U, room: [36, 32, 28, 24, 21, 18], measures: true },
  );
  // the light edge that lifts a name off the furniture is a text of its own: not every program that opens an SVG
  // knows paint-order, and there the edge would cover the letters
  const text = names.map(l => labelSvg(l, U, 1, 'opacity="0.8"')).join('\n');
  parts.push(
    `<g text-anchor="middle" fill="#fff" stroke="#fff" stroke-width="7" stroke-opacity="0.8" stroke-linejoin="round">${text}</g>`,
    `<g id="names" text-anchor="middle" fill="#1f2328">${text}</g>`,
  );
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(' ')}" width="${r3(vb[2] / 2)}" height="${r3(vb[3] / 2)}" font-family="system-ui, sans-serif">\n` +
    `<title>${esc(house.name || house.id)}${levels(items).length > 1 ? ` · level ${lv}` : ''}</title>\n` +
    `<rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" fill="#fff"/>\n` +
    parts.join('\n') +
    '\n</svg>\n'
  );
}

/**
 * DXF R12 text: ASCII only, anything else as \U+XXXX (which every reader shows as the letter). \U+ takes exactly four
 * digits, so a character beyond them (an emoji) becomes "?".
 */
const dxfText = t =>
  String(t)
    .replace(/[\r\n]+/g, ' ')
    .replace(/[^\x20-\x7e]/gu, c => {
      const n = c.codePointAt(0);
      return n > 0xffff ? '?' : '\\U+' + n.toString(16).toUpperCase().padStart(4, '0');
    });

/**
 * The plan as a DXF (R12, metres, with $INSUNITS saying so): wall outlines, rooms, doors, windows and names on their
 * own layers, one level above the other (each level is drawn shifted by the lot depth plus 5 m).
 * DXF's y points up: the plan's y (which points down, from the street) is flipped, so the drawing reads like the plan
 * (street at the top) and is not a mirror image of it.
 */
export function toDxf(house, items) {
  const out = [
      ...['0', 'SECTION', '2', 'HEADER'],
      ...['9', '$ACADVER', '1', 'AC1009'],
      ...['9', '$INSUNITS', '70', '6'],
      ...['9', '$DWGCODEPAGE', '3', 'ANSI_1252'],
      ...['0', 'ENDSEC'],
      ...['0', 'SECTION', '2', 'ENTITIES'],
    ],
    lot = house.lot || { width: 10, depth: 20 },
    LOT = lotBox({ lot }),
    byId = index(items);
  const num = v => String(r3(v));
  const line = (layer, x1, y1, x2, y2) =>
    out.push('0', 'LINE', '8', layer, '10', num(x1), '20', num(y1), '11', num(x2), '21', num(y2));
  const text = (layer, x, y, h, t) =>
    out.push('0', 'TEXT', '8', layer, '10', num(x), '20', num(y), '40', num(h), '1', dxfText(t));
  const closed = (layer, pts, Y) =>
    pts.forEach(([x, y], i) => {
      const [x2, y2] = pts[(i + 1) % pts.length];
      line(layer, x, Y(y), x2, Y(y2));
    });
  const outline = (layer, [x0, y0, x1, y1], Y) =>
    closed(
      layer,
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ],
      Y,
    );
  levels(items).forEach((lv, n) => {
    const up = n * (lot.depth + 5),
      Y = v => up + LOT[3] - v,
      here = onLevel(items, lv),
      b = build(house, items, lv),
      { g, kind, op, ops } = b;
    outline('LOT', LOT, Y);
    if (levels(items).length > 1) text('NAMES', LOT[0], Y(LOT[1]) + 0.5, 0.4, `level ${lv}`);
    // wall outlines: the borders between wall cells and the rest (a door's cells are not wall)
    const wall = (i, j) => {
      if (i < 0 || j < 0 || i >= g.NX || j >= g.NY) return false;
      const p = j * g.NX + i;
      return kind[p] === 2 && op[p] !== DRAWN_WALL && !(op[p] >= 0 && ops[op[p]].kind === 'door');
    };
    for (let j = 0; j <= g.NY; j++) {
      let start = -1;
      for (let i = 0; i <= g.NX; i++) {
        const edge = i < g.NX && wall(i, j) !== wall(i, j - 1);
        if (edge && start < 0) start = i;
        if (!edge && start >= 0) {
          line('WALLS', g.wx(start), Y(g.wy(j)), g.wx(i), Y(g.wy(j)));
          start = -1;
        }
      }
    }
    for (let i = 0; i <= g.NX; i++) {
      let start = -1;
      for (let j = 0; j <= g.NY; j++) {
        const edge = j < g.NY && wall(i, j) !== wall(i - 1, j);
        if (edge && start < 0) start = j;
        if (!edge && start >= 0) {
          line('WALLS', g.wx(i), Y(g.wy(start)), g.wx(i), Y(g.wy(j)));
          start = -1;
        }
      }
    }
    // the drawn walls: their faces, with the openings of the doors left out
    for (const w of b.drawn ? b.drawn.walls : [])
      for (const c of w.cells) {
        const kinds = c.gaps.map(g => b.openings[g.op].kind);
        if (kinds.includes('door')) continue;
        c.pts.forEach(([x, y], i) => {
          const tag = c.tags[i],
            [x2, y2] = c.pts[(i + 1) % c.pts.length],
            far = (c.u[i] + c.u[(i + 1) % c.u.length]) / 2 > w.path.length / 2 ? 1 : 0;
          if (tag === 'in' || (tag === 'end' && !w.capped[far]) || (tag === 'cut' && kinds.length)) return;
          line('WALLS', x, Y(y), x2, Y(y2));
        });
      }
    for (const r of here.filter(r => isRoom(r) || isOutdoor(r) || isObject(r))) {
      const bx = box(r),
        layer = isRoom(r) ? 'ROOMS' : isObject(r) ? 'OBJECTS' : 'OUTDOOR';
      if (r.points) closed(layer, outlineOf(r), Y);
      else outline(layer, bx, Y);
      text(
        'NAMES',
        bx[0] + 0.15,
        Y((bx[1] + bx[3]) / 2),
        0.25,
        `${r.name} ${measure(b, r, bx[2] - bx[0], bx[3] - bx[1], ' x ', here)}`,
      );
    }
    for (const d of here.filter(isDoor)) {
      const [x1, y1, x2, y2] = ends(d);
      line('DOORS', x1, Y(y1), x2, Y(y2));
    }
    for (const j of here.filter(isWindow)) {
      const l = ends(j, byId[j.room]);
      if (l) line('WINDOWS', l[0], Y(l[1]), l[2], Y(l[3]));
    }
  });
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n') + '\n';
}

/**
 * What a page may load and run: files of its own site and nothing else. The server sends it as a header; the pages of
 * a static copy carry it themselves.
 */
export const PAGE_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'";

/** Files of src/ the pages load too: the server gives them out next to the pages, a static copy takes them along. */
export const SHARED_FILES = [
  'core.js',
  // the core by subject, gathered by core.js
  'items.js',
  'fields.js',
  'house-settings.js',
  'shapes.js',
  'wall-grid.js',
  'roofs.js',
  'edges.js',
  'validate.js',
  'summary.js',
  'geo.js',
  'walls.js',
  'furniture.js',
  'drawing.js',
];
const APP_FILES = [
  'plan.html',
  '3d.html',
  'plan.js',
  '3d.js',
  'data.js',
  'strings.js',
  'layers.js',
  'record.js',
  'guides.js',
];
// what a page of the copy says until its script runs, which it never does when opened from disk (file://)
const NEEDS_HTTP =
  'This copy needs a web server: run "npx serve" in its folder and open the address it shows (opening the file from disk does not work).';

// where a copy is made, inside its folder, before its files take their places
const STAGE = '.floorplan3d-copy';
/** Whether two names are one file on this disk (it may not tell upper case from lower). */
const sameFile = (a, b) => {
  try {
    const [x, y] = [a, b].map(f => fs.statSync(f, { bigint: true }));
    return x.dev === y.dev && x.ino === y.ino;
  } catch {
    return false;
  }
};
/** Takes away the folders under `dir`, itself included, that hold no file. */
function pruneEmpty(dir) {
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }))
      if (e.isDirectory()) pruneEmpty(path.join(dir, e.name));
    fs.rmdirSync(dir);
  } catch {
    // something is in it, or it is not there: it stays as it is
  }
}

/**
 * A folder with the pages, the house and its scenarios, for any static web host (GitHub Pages, a folder served by
 * `npx serve`). It opens read-only; ?edit=1 lets a visitor change their own copy, kept in their browser.
 * Only files inside the house folder are read (a link that leads out of it counts as outside), and only files inside
 * `dir` are written: a photo or an aerial photo whose path leaves its folder is left out and reported.
 * It is meant to be shared: by default only the photos shown on some item go, without the ones tagged "discard", and
 * notes, photo sources and change notes stay out. `allPhotos` and `notes` put them in.
 * The copy is made whole in a folder of its own inside `dir` and only then put in place: one that cannot be made
 * leaves `dir` as it was, the earlier copy with it.
 */
export function staticCopy(H, dir, options = {}) {
  const to = path.resolve(dir),
    stage = path.join(to, STAGE);
  // an earlier copy lists its own files (static.json): those are written over or go, and nothing else in the folder
  // is touched. What a copy that was cut short left of its making is not something else
  let old = null;
  if (fs.existsSync(to) && fs.readdirSync(to).some(n => n !== STAGE)) {
    old = earlierCopy(to);
    if (!old)
      throw fail(
        `${to} is not empty: export to a new folder (only a copy that lists its own files, one made by this command from 0.5.0 on, is written over)`,
        409,
      );
  }
  fs.rmSync(stage, { recursive: true, force: true });
  const had = fs.existsSync(to);
  let done = false;
  try {
    const made = makeCopy(H, stage, options);
    putInPlace(stage, to, made.files, old || []);
    done = true;
    return { dir: to, ...made.report, replaced: !!old };
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
    // a folder made for a copy that did not come to be does not stay behind, empty
    if (!done && !had) pruneEmpty(to);
  }
}

/**
 * The files made in `stage` take their places in `to`, static.json (the list of them) last; then what the earlier
 * copy had and this one does not goes. A file in `to` that the earlier copy does not list is somebody's: nothing is
 * moved, and the error names it.
 */
function putInPlace(stage, to, files, old) {
  const was = new Set(old),
    ofOld = rel =>
      was.has(rel) ||
      old.some(o => o.toLowerCase() === rel.toLowerCase() && sameFile(path.join(to, o), path.join(to, rel))),
    theirs = files.filter(rel => fs.existsSync(path.join(to, rel)) && !ofOld(rel));
  if (theirs.length)
    throw fail(
      `${to} has ${theirs.length > 1 ? 'files' : 'a file'} that ${old.length ? 'the copy in it does not list' : 'no copy put there'}, where this copy puts one of its own (${theirs.join(', ')}): move ${theirs.length > 1 ? 'them' : 'it'} away, or export to a new folder`,
      409,
    );
  const moved = [];
  try {
    for (const rel of [...files.filter(f => f !== 'static.json'), 'static.json']) {
      const at = path.join(to, rel);
      fs.mkdirSync(path.dirname(at), { recursive: true });
      // Windows refuses for a moment while the file there is being read (a web server showing the earlier copy)
      retry(() => fs.renameSync(path.join(stage, rel), at));
      moved.push(rel);
    }
  } catch (e) {
    // the list of the earlier copy is still the one in the folder: what is new and not on it goes, or the next
    // export would take it for somebody's file and stop
    for (const rel of moved) if (!ofOld(rel)) fs.rmSync(path.join(to, rel), { force: true });
    for (const d of new Set(moved.map(rel => rel.split('/')[0]))) pruneEmpty(path.join(to, d));
    throw e;
  }
  const now = new Set(files);
  for (const rel of old)
    if (
      !now.has(rel) &&
      !files.some(f => f.toLowerCase() === rel.toLowerCase() && sameFile(path.join(to, f), path.join(to, rel)))
    )
      fs.rmSync(path.join(to, rel), { force: true });
}

/** Makes the files of a static copy in `to`, an empty folder of its own: { files, report }. */
function makeCopy(H, to, { photos = true, allPhotos = false, notes = false }) {
  const skipped = [],
    written = [];
  const fromHouse = rel => insideFolder(H.folder, rel);
  // the keys of these maps are names the person chose (a layer called "notes", a material called "source"): all stay
  const NAMED = new Set(['materials', 'layers', 'photos']);
  const clean = (o, names = false) => {
    if (notes || !o || typeof o !== 'object') return o;
    if (Array.isArray(o)) return o.map(v => clean(v));
    const out = {};
    for (const [k, v] of Object.entries(o))
      // geo is where the house is: private, like the notes
      if (names || !['notes', 'note', 'origin', 'source', 'sha1', 'removedBecause', 'geo'].includes(k))
        out[k] = clean(v, !names && NAMED.has(k));
    return out;
  };
  const write = (rel, data) => {
    const f = path.resolve(to, rel);
    if (!f.startsWith(to + path.sep)) throw fail(`${rel} would land outside ${to}`);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, data);
    const name = path.relative(to, f).split(path.sep).join('/');
    if (!written.includes(name)) written.push(name);
  };
  const copy = (from, rel) => write(rel, fs.readFileSync(from));
  // a file of the house lands where the house says, and the house is a folder anyone may have edited: never where
  // the copy keeps a file of its own (a page, a script, the catalogs)
  const own = new Set(
    [
      ...APP_FILES,
      ...SHARED_FILES,
      'house.json',
      'static.json',
      'index.html',
      'photos/photos.json',
      'models/models.json',
    ].map(f => f.toLowerCase()),
  );
  // the files of the copy that are written after the ones of the house are there from the start, empty: a name of
  // the house that the disk takes for one of them (see below) finds it taken
  for (const f of ['index.html', 'static.json', 'models/models.json', ...(photos ? ['photos/photos.json'] : [])])
    write(f, '');
  const fromHouseTo = (rel, data, what) => {
    const parts = rel.replace(/\\/g, '/').split('/'),
      k = parts.join('/').toLowerCase();
    if (own.has(k) || /^(vendor|scenarios)\//.test(k)) {
      skipped.push(`${what}: ${rel} is the name of a file of the copy itself`);
      return false;
    }
    // nor where the disk has another file of the copy under that name: Windows takes "plan.html." and
    // "plan.html::$DATA" for plan.html, and an upper case for a lower one. The same bytes under the same name are
    // one file named twice (a photo that is also the picture of a finish)
    const at = path.resolve(to, rel),
      inTheWay = parts
        .slice(0, -1)
        .some((_, i) => fs.statSync(path.resolve(to, ...parts.slice(0, i + 1)), { throwIfNoEntry: false })?.isFile());
    if (!inTheWay && written.includes(parts.join('/')) && fs.readFileSync(at).equals(data)) return true;
    if (inTheWay || fs.existsSync(at) || (process.platform === 'win32' && rel.includes(':'))) {
      skipped.push(`${what}: ${rel} is taken on this disk for another file of the copy`);
      return false;
    }
    write(rel, data);
    return true;
  };
  const NOT_AN_IMAGE = 'not a JPEG, PNG or WebP whose metadata can be taken off';
  for (const f of APP_FILES) {
    const text = fs.readFileSync(path.join(ROOT, 'app', f), 'utf8');
    write(
      f,
      f.endsWith('.html')
        ? text
            .replace(/(<span class="pill" id="st"[^>]*>)(<\/span>)/, `$1${esc(NEEDS_HTTP)}$2`)
            // the pages read static.json straight away, without asking a server that is not there
            // and they carry what the server says in a header: a page loads and runs only files of its own site,
            // so nothing in a house (a model, a name) can make a visitor's browser call anyone else
            .replace(
              '<meta charset="utf-8" />',
              `<meta charset="utf-8" />\n    <meta name="floorplan3d" content="static" />\n    <meta http-equiv="Content-Security-Policy" content="${PAGE_CSP}" />`,
            )
        : text,
    );
  }
  for (const f of fs.readdirSync(path.join(ROOT, 'app', 'vendor')))
    copy(path.join(ROOT, 'app', 'vendor', f), 'vendor/' + f);
  for (const f of SHARED_FILES) copy(path.join(ROOT, 'src', f), f);
  write('house.json', JSON.stringify(clean(H.house), null, 1) + '\n');
  // a scenario that cannot be read stays out, and is said; the copy opens on the default one, or on the first it has
  const every = H.scenarios(),
    list = every.filter(s => !s.error),
    shown = new Set(),
    models = new Set();
  for (const s of every) if (s.error) skipped.push(`scenario ${s.id} (it cannot be read)`);
  if (!list.length) throw fail('no scenario of this house can be read: there is nothing to make a copy of', 409);
  // photos of the streets and sidewalks (house.json surroundings) go too
  for (const g of H.house.surroundings || []) for (const f of g.photos || []) shown.add(f);
  for (const s of list) {
    // an overlay goes out with its base's items worked in: the static pages read one file per scenario
    const { id: _id, ...c } = H.scenario(s.id);
    for (const it of c.items || []) {
      for (const f of it.photos || []) shown.add(f);
      if (it.model) models.add(it.model);
    }
    write(`scenarios/${s.id}.json`, JSON.stringify(clean(c), null, 1) + '\n');
  }
  let n = 0,
    left = 0;
  if (photos) {
    const cat = readCatalog(H.folder),
      out = {};
    for (const [id, f] of Object.entries(cat.photos))
      if (allPhotos || (shown.has(id) && !(f.tags || []).includes('discard'))) out[id] = f;
      else left++;
    for (const [id, f] of Object.entries(out)) {
      const name = f.file || id + '.jpg',
        big = fromHouse('photos/' + name),
        small = fromHouse(`photos/thumbs/${id}.jpg`);
      if (!big || !isInnerPath(name)) {
        skipped.push(`photo ${id} (${name})`);
        delete out[id];
        continue;
      }
      // a photo says where and when it was taken (EXIF): only the picture goes out, as with the aerial photo. One
      // that import or frames brought has none already; one put in photos/ by hand may
      if (fs.existsSync(big)) {
        const bytes = withoutMetadata(fs.readFileSync(big));
        if (!bytes) skipped.push(`photo ${id} (${name}): ${NOT_AN_IMAGE}`);
        if (!bytes || !fromHouseTo('photos/' + name, bytes, `photo ${id}`)) {
          delete out[id];
          continue;
        }
        n++;
      }
      const thumb = small && fs.existsSync(small) ? withoutMetadata(fs.readFileSync(small)) : null;
      if (thumb) fromHouseTo(`photos/thumbs/${id}.jpg`, thumb, `thumbnail of ${id}`);
    }
    write('photos/photos.json', JSON.stringify(clean({ format: cat.format, photos: out }), null, 1) + '\n');
  }
  // the models the scenarios use, with their catalog (where each came from and its licence)
  const mc = readModels(H.folder).models,
    mout = {};
  for (const k of models) {
    // only a .glb in models/ is a model, whatever the catalog names as its file
    const at = mc[k] && modelFile(H.folder, k, mc[k]);
    if (!at || !at.file || !fs.existsSync(at.file) || !fromHouseTo(at.rel, fs.readFileSync(at.file), `model ${k}`)) {
      if (!skipped.some(s => s.startsWith(`model ${k}:`))) skipped.push(`model ${k}`);
      continue;
    }
    mout[k] = mc[k];
  }
  // written also when empty: the pages ask for it
  write('models/models.json', JSON.stringify({ format: 1, models: mout }, null, 1) + '\n');
  // the pictures of the finishes, of the house and of its scenarios, with what they say of who took them left out
  const finishes = [H.house, ...list.map(s => H.scenario(s.id).house || {})].flatMap(h =>
    Object.values(h.materials || {}),
  );
  for (const rel of new Set(finishes.map(m => m && m.image).filter(Boolean))) {
    const f = isInnerPath(rel) ? fromHouse(rel) : null,
      bytes = f && fs.existsSync(f) ? withoutMetadata(fs.readFileSync(f)) : null;
    if (!bytes) skipped.push(`texture ${rel}`);
    else fromHouseTo(rel, bytes, 'texture');
  }
  const img = H.house.baseImage && H.house.baseImage.file;
  if (img) {
    const f = fromHouse(img);
    if (!f) skipped.push(`baseImage (${img})`);
    else if (fs.existsSync(f)) {
      // an aerial photo says where it was taken (EXIF GPS): only the picture goes out, with or without the notes
      const bytes = withoutMetadata(fs.readFileSync(f));
      if (!bytes) skipped.push(`baseImage (${img}): ${NOT_AN_IMAGE}`);
      else fromHouseTo(img, bytes, 'baseImage');
    }
  }
  write(
    'index.html',
    `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=plan.html"><a href="plan.html">Plan</a><p>${esc(NEEDS_HTTP)}</p>\n`,
  );
  // last, with the list of every file of the copy: the next copy into this folder takes those away and no other
  write(
    'static.json',
    JSON.stringify(
      {
        scenarios: list.map(s => ({ id: s.id, name: s.name, ...(s.overlay ? { base: s.base, overlay: true } : {}) })),
        defaultScenario: (list.find(s => s.id === H.defaultScenario()) || list[0]).id,
        files: [...written].sort(),
      },
      null,
      1,
    ) + '\n',
  );
  return {
    files: written,
    report: { scenarios: list.length, photos: n, photosLeftOut: left, notes: !!notes, skipped },
  };
}

/** The files an earlier static copy in `dir` says are its own, or null when `dir` is not such a copy. */
function earlierCopy(dir) {
  let files;
  try {
    files = JSON.parse(fs.readFileSync(path.join(dir, 'static.json'), 'utf8')).files;
  } catch {
    return null;
  }
  return Array.isArray(files) && files.length && files.every(f => typeof f === 'string' && isInnerPath(f))
    ? files
    : null;
}
