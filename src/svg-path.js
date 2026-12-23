// The outlines of an SVG path ("M0,0 v1 h1 v-1 z"), as polygons: curves and arcs become short straight pieces.

const SIZE = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const STEPS = 12; // straight pieces per curve

/** The points of an elliptic arc from p to q, without p (SVG's own rules, appendix B.2.4). */
function arc(p, [rx, ry, turn, large, sweep], q) {
  const same = Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9;
  [rx, ry] = [Math.abs(rx), Math.abs(ry)];
  if (same || !rx || !ry) return same ? [] : [q];
  const a = (turn * Math.PI) / 180,
    [c, s] = [Math.cos(a), Math.sin(a)],
    [dx, dy] = [(p[0] - q[0]) / 2, (p[1] - q[1]) / 2],
    [x, y] = [c * dx + s * dy, -s * dx + c * dy],
    grow = Math.sqrt(Math.max(1, (x * x) / (rx * rx) + (y * y) / (ry * ry)));
  [rx, ry] = [rx * grow, ry * grow];
  const under = rx * rx * y * y + ry * ry * x * x,
    k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - under) / under)),
    [mx, my] = [(k * rx * y) / ry, (-k * ry * x) / rx],
    [cx, cy] = [c * mx - s * my + (p[0] + q[0]) / 2, s * mx + c * my + (p[1] + q[1]) / 2],
    from = Math.atan2((y - my) / ry, (x - mx) / rx);
  let by = Math.atan2((-y - my) / ry, (-x - mx) / rx) - from;
  if (sweep && by < 0) by += 2 * Math.PI;
  if (!sweep && by > 0) by -= 2 * Math.PI;
  const n = Math.max(2, Math.ceil((Math.abs(by) / (Math.PI / 2)) * STEPS));
  return Array.from({ length: n }, (_, i) => {
    if (i === n - 1) return q;
    const t = from + (by * (i + 1)) / n,
      [u, v] = [rx * Math.cos(t), ry * Math.sin(t)];
    return [cx + c * u - s * v, cy + s * u + c * v];
  });
}

/** The polygons of a path, or null when it is not one that can be read. */
export function pathPolygons(d) {
  const parts = String(d).match(/[a-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [],
    out = [];
  let at = [0, 0],
    start = [0, 0],
    line = null,
    bend = null, // the last control point, which S and T mirror
    was = '',
    cmd = '',
    i = 0;
  while (i < parts.length) {
    if (/[a-z]/i.test(parts[i])) cmd = parts[i++];
    const K = cmd.toUpperCase(),
      n = SIZE[K];
    if (n === undefined || (!line && K !== 'M')) return null;
    if (K === 'Z') {
      at = start;
      was = K;
      // a number may not follow it
      if (i < parts.length && !/[a-z]/i.test(parts[i])) return null;
      continue;
    }
    const v = parts.slice(i, i + n).map(Number);
    i += n;
    if (v.length < n || v.some(x => !Number.isFinite(x))) return null;
    const own = cmd !== K ? at : [0, 0],
      point = k => [v[k] + own[0], v[k + 1] + own[1]];
    if (K === 'M') {
      at = start = point(0);
      out.push((line = [at]));
      cmd = cmd === 'M' ? 'L' : 'l'; // what follows is a line
      was = K;
      continue;
    }
    let to = null;
    if (K === 'H') to = [v[0] + own[0], at[1]];
    else if (K === 'V') to = [at[0], v[0] + own[1]];
    else to = point(n - 2);
    // after a close, the next line starts where that one did
    if (was === 'Z') out.push((line = [at]));
    const mirrored = kinds => (kinds.includes(was) && bend ? [2 * at[0] - bend[0], 2 * at[1] - bend[1]] : at);
    if (K === 'A') line.push(...arc(at, v.slice(0, 5), to));
    else if ('CSQT'.includes(K)) {
      const cubic = 'CS'.includes(K),
        a = K === 'C' || K === 'Q' ? point(0) : mirrored(cubic ? 'CS' : 'QT'),
        b = cubic ? point(K === 'C' ? 2 : 0) : null,
        p = at;
      for (let k = 1; k <= STEPS; k++) {
        const t = k / STEPS,
          w = 1 - t;
        line.push(
          [0, 1].map(d =>
            cubic
              ? w * w * w * p[d] + 3 * w * w * t * a[d] + 3 * w * t * t * b[d] + t * t * t * to[d]
              : w * w * p[d] + 2 * w * t * a[d] + t * t * to[d],
          ),
        );
      }
      bend = cubic ? b : a;
    } else line.push(to);
    at = to;
    was = K;
  }
  return out.filter(l => l.length > 2);
}
