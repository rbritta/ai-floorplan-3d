// Roofs: the pitches of a roof of house.json and the walls that go up to them.
// Part of the core: no DOM and no disk access. It runs in the browser (plan editor and 3D) and in Node
// (CLI, server, tests); import it through core.js.

import { r6 } from './items.js';
import { ROOF_FALLS } from './house-settings.js';

/**
 * The pitches of a roof of house.json (`roofs`): each a rectangle of the plan whose underside is z0 high at the low
 * end of its `axis` (0: x, 1: y) and z1 high at the other end. A roof with no slope is one level pitch; one that
 * falls to a side is one pitch, `height` at that side; one that falls along an axis ("x", "y") is two, from a ridge in
 * the middle down to `height` on both sides.
 */
export function roofPitches(roof) {
  const { x0, x1, y0, y1 } = roof,
    h = Number(roof.height) || 0,
    falls = ROOF_FALLS.includes(roof.falls) ? roof.falls : null,
    k = falls ? Math.max(0, Number(roof.slope) || 0) / 100 : 0,
    axis = falls && falls[0] === 'y' ? 1 : 0,
    [a, b] = axis ? [y0, y1] : [x0, x1];
  const pitch = (a0, a1, z0, z1) => ({
    x0: axis ? x0 : a0,
    x1: axis ? x1 : a1,
    y0: axis ? a0 : y0,
    y1: axis ? a1 : y1,
    axis,
    z0: r6(z0),
    z1: r6(z1),
  });
  if (!k) return [pitch(a, b, h, h)];
  if (falls.length === 1) {
    const m = (a + b) / 2,
      top = h + k * (m - a);
    return [pitch(a, m, h, top), pitch(m, b, top, h)];
  }
  const rise = k * (b - a);
  return [falls[1] === '-' ? pitch(a, b, h, h + rise) : pitch(a, b, h + rise, h)];
}
/** The height of the underside of a pitch over a point of the plan. */
export const pitchAt = (p, x, y) => {
  const [a, b, t] = p.axis ? [p.y0, p.y1, y] : [p.x0, p.x1, x];
  return p.z0 + ((p.z1 - p.z0) * (t - a)) / (b - a);
};
/**
 * A wall under a roof goes up to it. For a wall seen from above ({ x0, x1, y0, y1 }) that ends `top` high: the
 * stretches of it under a pitch that is higher, each with the height of the pitch at its two ends (as roofPitches).
 * Where the pitch comes down through the top of the wall, only the stretch where it is above; where two roofs are
 * one over the other, the wall stops at the first.
 */
export function wallsUnderRoof(pitches, w, top) {
  const out = [],
    eps = 0.005,
    over = pitches.filter(
      p => Math.min(w.x1, p.x1) - Math.max(w.x0, p.x0) >= eps && Math.min(w.y1, p.y1) - Math.max(w.y0, p.y0) >= eps,
    );
  // the wall cut where a pitch begins or ends, so each cell is under the same pitches from end to end
  const cuts = (a, b, at) =>
    [a, ...at.filter(v => v > a + eps && v < b - eps), b].sort((p, q) => p - q).filter((v, i, l) => !i || v > l[i - 1]);
  const xs = cuts(
      w.x0,
      w.x1,
      over.flatMap(p => [p.x0, p.x1]),
    ),
    ys = cuts(
      w.y0,
      w.y1,
      over.flatMap(p => [p.y0, p.y1]),
    );
  const cell = (x0, x1, y0, y1) => {
    const cx = (x0 + x1) / 2,
      cy = (y0 + y1) / 2,
      on = over.filter(p => cx > p.x0 && cx < p.x1 && cy > p.y0 && cy < p.y1);
    if (on.length < 2) return on.forEach(p => piece(p, x0, x1, y0, y1));
    // under two roofs or more: cut again along the wall where one crosses another or the top of the wall, and each
    // stretch goes up to the lowest of those above it
    const alongY = y1 - y0 > x1 - x0,
      [a, b] = alongY ? [y0, y1] : [x0, x1],
      at = (p, t) => (alongY ? pitchAt(p, cx, t) : pitchAt(p, t, cy)),
      lines = [() => top, ...on.map(p => t => at(p, t))],
      cross = lines.flatMap((f, i) =>
        lines.slice(i + 1).flatMap(g => {
          const da = f(a) - g(a),
            db = f(b) - g(b);
          return da * db < 0 ? [a + ((b - a) * da) / (da - db)] : [];
        }),
      ),
      ts = cuts(a, b, cross);
    for (let i = 1; i < ts.length; i++) {
      const m = (ts[i - 1] + ts[i]) / 2,
        first = on.filter(p => at(p, m) > top + eps).sort((p, q) => at(p, m) - at(q, m))[0];
      if (first && alongY) piece(first, x0, x1, ts[i - 1], ts[i]);
      else if (first) piece(first, ts[i - 1], ts[i], y0, y1);
    }
  };
  const piece = (p, x0, x1, y0, y1) => {
    let [a, b] = p.axis ? [y0, y1] : [x0, x1],
      za = pitchAt(p, a, a),
      zb = pitchAt(p, b, b);
    if (za <= top + eps && zb <= top + eps) return;
    if (za < top) {
      a += ((top - za) / (zb - za)) * (b - a);
      za = top;
    } else if (zb < top) {
      b -= ((top - zb) / (za - zb)) * (b - a);
      zb = top;
    }
    out.push({
      x0: p.axis ? x0 : r6(a),
      x1: p.axis ? x1 : r6(b),
      y0: p.axis ? r6(a) : y0,
      y1: p.axis ? r6(b) : y1,
      axis: p.axis,
      z0: r6(za),
      z1: r6(zb),
    });
  };
  for (let i = 1; i < xs.length; i++) for (let j = 1; j < ys.length; j++) cell(xs[i - 1], xs[i], ys[j - 1], ys[j]);
  return out;
}
