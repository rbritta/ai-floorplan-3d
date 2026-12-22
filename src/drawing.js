// What the plan editor and the SVG export draw alike: furniture from above, how a door opens, and where the names go so
// that they can be read. Pure functions, no DOM: they return SVG markup, paths and positions.
import { box, esc, r3 } from './core.js';
import { furnitureParts, partsBox } from './furniture.js';

/**
 * A piece of furniture seen from above, `U` units a metre: its parts, lowest first, so what stands on top covers what
 * is under it. One turned off the grid is drawn before its turn: the caller turns it by `rot` around its centre.
 */
export const pieceSvg = (r, U) =>
  furnitureParts(r, partsBox(r, box(r)))
    .sort((p, q) => p.z1 - q.z1)
    .map(p => {
      const w = (p.x1 - p.x0) * U,
        h = (p.y1 - p.y0) * U,
        fill = `style="fill:${esc(p.color)}"`;
      return p.shape === 'box' || p.axis === 'x' || p.axis === 'y'
        ? `<rect x="${r3(p.x0 * U)}" y="${r3(p.y0 * U)}" width="${r3(w)}" height="${r3(h)}" ${fill}/>`
        : `<ellipse cx="${r3(p.x0 * U + w / 2)}" cy="${r3(p.y0 * U + h / 2)}" rx="${r3(w / 2)}" ry="${r3(h / 2)}" ${fill}/>`;
    })
    .join('');

/** Points on the plan as a closed SVG path, `U` units a metre. */
export const outlinePath = (pts, U) => `M${pts.map(([x, y]) => `${r3(x * U)} ${r3(y * U)}`).join('L')}Z`;
/** The drawn walls of a level (core's build) from above, as SVG paths: what is wall, and what has a window in it. */
export function drawnWallPaths(b, U) {
  const out = { wall: '', window: '' };
  for (const w of b.drawn ? b.drawn.walls : [])
    for (const c of w.cells) {
      const kinds = c.gaps.map(g => b.openings[g.op].kind);
      if (!kinds.includes('door')) out[kinds.includes('window') ? 'window' : 'wall'] += outlinePath(c.pts, U);
    }
  return out;
}

/**
 * How a door opens, as paths around its middle, along x, `U` units a metre: { leaf, arc, pivot }. `leaf` is the leaf
 * open (a sliding or folding one, its leaves), `arc` what it sweeps, `pivot` where a pivot door turns. A passage with
 * no door has none of them.
 */
export function doorShape(r, U) {
  const w = r.w * U,
    hw = w / 2,
    l = r.side === -1 ? -1 : 1,
    hx = r.flip ? hw : -hw,
    kind = r.opens || 'swing',
    sw = !!r.flip !== l < 0 ? 0 : 1;
  if (kind === 'none') return {};
  if (kind === 'fold') {
    // the leaves half folded, stacked towards the low end (the high end with flip), on the side they open to
    const nl = Math.max(2, Math.min(8, Math.round(Number(r.leaves) || 3))),
      seg = (w * 0.6) / nl,
      dep = Math.sqrt(Math.max(0, (w / nl) ** 2 - seg ** 2)) * 0.5,
      dir = r.flip ? -1 : 1;
    let p = `M${hx} 0`;
    for (let i = 1; i <= nl; i++) p += `L${hx + dir * seg * i} ${i % 2 ? -l * dep : 0}`;
    return { leaf: p };
  }
  if (kind === 'slide' && Number(r.leaves) > 1) {
    // the leaves closed, each on its own track
    const nl = Math.min(8, Math.round(Number(r.leaves))),
      seg = w / nl;
    let p = '';
    for (let i = 0; i < nl; i++)
      p += `M${-hw + seg * i} ${-l * (10 + 10 * (r.flip ? nl - 1 - i : i))}H${-hw + seg * (i + 1)}`;
    return { leaf: p };
  }
  if (kind === 'slide') {
    const d = r.flip ? 1 : -1;
    return { leaf: `M${-hw + d * w * 0.45} ${-l * 16}H${hw + d * w * 0.45}` };
  }
  if (kind === 'pivot') {
    const pv = hx / 2,
      a = w * 0.75;
    return {
      leaf: `M${pv} ${-l * a}L${pv} ${l * w * 0.25}`,
      arc: `M${pv} ${-l * a}A${a} ${a} 0 0 ${sw} ${-hx} 0`,
      pivot: pv,
    };
  }
  return { leaf: `M${hx} 0L${hx} ${-l * w}`, arc: `M${hx} ${-l * w}A${w} ${w} 0 0 ${sw} ${-hx} 0` };
}

// ---------- names: none over another, a room's in the part of the room it still has, a piece of furniture named only
// when its name fits on it (zooming in names more of them) ----------

/** About how wide a text is, for where nothing can measure it: a bold sans-serif, in the units of `size`. */
export const roughWidth = (text, size) =>
  [...String(text)].reduce((s, c) => s + (/[ilj.,;:'|!()[\] ]/.test(c) ? 0.32 : /[mwMW@%]/.test(c) ? 0.9 : 0.58), 0) *
  size;

const LINE = 1.15; // from one line to the next, in letter sizes
const SUB = 0.8; // the measure under a name, against the name
const OVER = 5; // how far past its room a name that does not fit may go, both sides together, in letter sizes
// where in its room a name is tried: the middle first, then up and down, then to the sides
const SPOTS = [
  [0, 0],
  [0, -0.5],
  [0, 0.5],
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
];

/** The ways to break a name into up to `most` lines, the fewest lines first, each as even as it gets. */
export function breaks(text, most, width) {
  const words = String(text).trim().split(/\s+/),
    out = [[words.join(' ')]];
  const split = (from, n) => {
    if (n === 1) return [[words.slice(from).join(' ')]];
    const all = [];
    for (let to = from + 1; to <= words.length - (n - 1); to++)
      for (const rest of split(to, n - 1)) all.push([words.slice(from, to).join(' '), ...rest]);
    return all;
  };
  for (let n = 2; n <= Math.min(most, words.length, 4); n++) {
    const wide = l => Math.max(...l.map(t => width(t, 1)));
    out.push(split(0, n).reduce((a, b) => (wide(b) < wide(a) ? b : a)));
  }
  return out;
}

/** The parts of a box the `cuts` leave, as rectangles (they may overlap), the biggest first. */
export function freeParts(box, cuts) {
  let parts = [box];
  for (const [c0, d0, c1, d1] of cuts)
    parts = parts.flatMap(([a0, b0, a1, b1]) =>
      c0 >= a1 || c1 <= a0 || d0 >= b1 || d1 <= b0
        ? [[a0, b0, a1, b1]]
        : [
            [a0, b0, c0, b1],
            [c1, b0, a1, b1],
            [a0, b0, a1, d0],
            [a0, d1, a1, b1],
          ].filter(([x0, y0, x1, y1]) => x1 - x0 > 0.05 && y1 - y0 > 0.05),
    );
  const size = p => (p[2] - p[0]) * (p[3] - p[1]);
  return parts.sort((p, q) => size(q) - size(p)).slice(0, 6);
}

/**
 * Places the names. `list` is what may be named: { id, name, sub, box: [x0, y0, x1, y1], cuts, area, always }, in
 * metres; `cuts` are boxes that take a part of it (an L), `area` a room or an outdoor area (the rest is furniture),
 * `always` the item that keeps its name whatever is around it (the one selected). `px` is how many pixels a metre
 * has now and `width(text, size)` how wide a text is in them. Rooms choose first, the biggest first, then furniture.
 * `measures`: a smaller name with its measure is better than a bigger one without (a drawing to print).
 * Returns [{ id, x, y, size, lines, sub }]: the middle of the name in metres, the size of its letters in pixels, its
 * lines, and the measure under them when there is room for it.
 */
export function placeLabels(
  list,
  { px, width = roughWidth, room = [14, 12.5, 11, 10, 9], piece = [10.5, 9], measures = false } = {},
) {
  const taken = [],
    out = [];
  const clear = b => !taken.some(t => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]);
  const put = (it, size, lines, sub, x, y, [w, h]) => {
    taken.push([x - w / 2 - 2, y - h / 2 - 1, x + w / 2 + 2, y + h / 2 + 1]);
    out.push({ id: it.id, x: x / px, y: y / px, size, lines, ...(sub ? { sub } : {}) });
    return true;
  };
  const sizeOf = (size, lines, sub) => [
    Math.max(...lines.map(t => width(t, size)), sub ? width(sub, size * SUB) : 0),
    (lines.length + (sub ? SUB : 0)) * size * LINE,
  ];
  const place = (it, sizes, most, loose) => {
    const parts = freeParts(it.box, it.cuts || []).map(b => b.map(v => v * px)),
      names = breaks(it.name, most, width);
    if (loose) names.reverse(); // the narrowest first: it goes the least over the walls
    const subs = it.sub ? [it.sub, null] : [null],
      tries = measures
        ? subs.flatMap(sub => sizes.map(size => [size, sub]))
        : sizes.flatMap(size => subs.map(sub => [size, sub]));
    for (const [size, sub] of tries)
      for (const lines of names) {
        const [w, h] = sizeOf(size, lines, sub);
        for (const [x0, y0, x1, y1] of parts) {
          const slackX = x1 - x0 - w - 4,
            slackY = y1 - y0 - h - 2;
          if (loose ? -slackX > size * OVER : slackX < 0 || slackY < 0) continue;
          for (const [fx, fy] of SPOTS) {
            const x = (x0 + x1) / 2 + (fx * Math.max(loose ? w * 0.25 : 0, slackX)) / 2,
              y = (y0 + y1) / 2 + (fy * Math.max(0, slackY)) / 2;
            if (clear([x - w / 2, y - h / 2, x + w / 2, y + h / 2])) return put(it, size, lines, sub, x, y, [w, h]);
          }
        }
      }
    return false;
  };
  const big = (a, b) => (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]) - (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]);
  for (const it of list.filter(i => i.always)) {
    const [x0, y0, x1, y1] = it.box.map(v => v * px),
      lines = [it.name];
    put(it, room[1], lines, it.sub, (x0 + x1) / 2, (y0 + y1) / 2, sizeOf(room[1], lines, it.sub));
  }
  const rest = list.filter(i => !i.always && String(i.name || '').trim()).sort(big);
  // a room too small for its name may let it out a little over its walls, as long as it covers no other name
  const left = rest.filter(i => i.area && !place(i, room, 3, false));
  for (const it of left) place(measures ? it : { ...it, sub: null }, room.slice(-1), 3, true);
  for (const it of rest.filter(i => !i.area)) place(it, piece, 2, false);
  return out;
}

/** A name placed by placeLabels as <text> lines, `U` units a metre and `u` units a pixel; `sub` is what the measure's
 * line carries (a class, a colour). */
export function labelSvg(l, U, u, sub = '') {
  const lh = l.size * LINE,
    // the baseline of the first line, so that name and measure stand around the middle
    y0 = l.y * U + (l.size * 0.8 - ((l.lines.length + (l.sub ? SUB : 0)) * lh) / 2) * u,
    line = (t, y, size, more = '') =>
      `<text x="${r3(l.x * U)}" y="${r3(y)}" style="font-size:${r3(size * u)}px"${more}>${esc(t)}</text>`;
  return (
    l.lines.map((t, i) => line(t, y0 + i * lh * u, l.size)).join('') +
    (l.sub ? line(l.sub, y0 + (l.lines.length - 0.12) * lh * u, l.size * SUB, sub && ' ' + sub) : '')
  );
}
