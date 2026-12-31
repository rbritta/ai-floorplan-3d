// The guides of a picture for an image model: how far each point is (depth) and the edges of what is seen (lines).
// A model that draws from a guide (a ControlNet and the like) keeps the walls, the openings and the furniture where the
// house has them. Pure: the 3D page hands over the distances it drew (guides in app/3d.js) and takes back pictures of
// one byte a point.

/** The kinds of guide `render --guides` makes. */
export const GUIDES = ['depth', 'lines'];

/**
 * The distance of each point of the picture, in metres along the view, top row first: 0 where nothing was drawn.
 * `bytes` is what the page read back, four bytes a point and the bottom row first, each point written as
 * packDepthToRGBA(distance / far) of three.js.
 */
export function distances(bytes, width, height, far) {
  const z = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = (height - 1 - y) * width * 4;
    for (let x = 0; x < width; x++) {
      const i = row + x * 4;
      z[y * width + x] = ((bytes[i] / 16777216 + bytes[i + 1] / 65536 + bytes[i + 2] / 256 + bytes[i + 3]) / 256) * far;
    }
  }
  return z;
}

/**
 * Depth as an image model reads it: near is light and far is dark, in even steps of 1 / distance from the nearest
 * point to the farthest (a relative inverse depth, what MiDaS gives for a photo). Where there is nothing, the sky, it
 * is black. The nearest hundredth of the picture is all white: a door leaf beside the eye does not take the whole
 * range and leave the room behind it in a few greys.
 */
export function depthPicture(z) {
  const out = new Uint8Array(z.length),
    seen = Array.from(z).filter(d => d > 0);
  seen.sort((a, b) => a - b);
  const near = 1 / seen[Math.floor(seen.length / 100)],
    far = 1 / seen[seen.length - 1],
    span = near - far;
  for (let i = 0; i < z.length; i++)
    if (z[i] > 0) out[i] = span > 0 ? Math.round(255 * Math.min(1, (1 / z[i] - far) / span)) : 255;
  return out;
}

/**
 * The edges of what is seen: 255 on a line, 0 elsewhere, one point wide. A line is where one thing ends in front of
 * another (or of the sky), on the side of the nearer one, and where a surface turns by more than `turn` degrees.
 * `view` is { width, height, fov }: `fov` is the angle the picture takes from top to bottom, in degrees, as a camera
 * of three.js has it. Its points are square, and it is at least three of them each way.
 *
 * Each point is put back where it stands in front of the eye, and the way its surface faces is worked out from the
 * neighbours on its flat side: on one plane 1 / distance changes evenly from point to point, so of the two sides
 * along a row (or a column) the one where it does is the one that stays on the surface. Two neighbours are then of one
 * surface when neither stands off the other's plane: a floor seen almost edge-on, where the distance changes fast
 * from one point to the next, draws no line.
 */
export function linePicture(z, { width, height, fov }, { turn = 25 } = {}) {
  const n = width * height,
    // half the picture's height, a metre away
    tan = Math.tan((fov * Math.PI) / 360),
    out = new Uint8Array(n),
    X = new Float32Array(n),
    Y = new Float32Array(n),
    W = new Float64Array(n),
    // the way the surface at each point faces
    A = new Float32Array(n),
    B = new Float32Array(n),
    C = new Float32Array(n);
  for (let y = 0, i = 0; y < height; y++)
    for (let x = 0; x < width; x++, i++) {
      X[i] = (((x + 0.5) / width) * 2 - 1) * tan * (width / height) * z[i];
      Y[i] = (1 - ((y + 0.5) / height) * 2) * tan * z[i];
      W[i] = z[i] > 0 ? 1 / z[i] : 0;
    }
  const bend = (a, b, c) => Math.abs(W[a] - 2 * W[b] + W[c]);
  /**
   * The two points, in order, that say which way the surface runs at `i` along a line of `count` points `d` apart:
   * `i` and its neighbour on the flatter side. A side that runs into the sky is never the flatter one, since the sky
   * counts as 0 there; a thing one or two points wide has the sky on both sides, and is all line anyway.
   */
  const along = (i, at, count, d) => {
    const flatBefore = at > 1 ? bend(i - 2 * d, i - d, i) : Infinity,
      flatAfter = at < count - 2 ? bend(i, i + d, i + 2 * d) : Infinity;
    return flatAfter <= flatBefore ? [i, i + d] : [i - d, i];
  };
  for (let y = 0, i = 0; y < height; y++)
    for (let x = 0; x < width; x++, i++) {
      if (!(z[i] > 0)) continue;
      const h = along(i, x, width, 1),
        v = along(i, y, height, width);
      const hx = X[h[1]] - X[h[0]],
        hy = Y[h[1]] - Y[h[0]],
        hz = z[h[1]] - z[h[0]],
        vx = X[v[1]] - X[v[0]],
        vy = Y[v[1]] - Y[v[0]],
        vz = z[v[1]] - z[v[0]],
        a = hy * vz - hz * vy,
        b = hz * vx - hx * vz,
        c = hx * vy - hy * vx,
        l = Math.hypot(a, b, c) || 1;
      A[i] = a / l;
      B[i] = b / l;
      C[i] = c / l;
    }
  const cos = Math.cos((turn * Math.PI) / 180),
    // what one point of the picture covers, a metre away: a step of three of them is one thing in front of another
    step = (3 * 2 * tan) / height,
    off = (i, j) => Math.abs(A[i] * (X[j] - X[i]) + B[i] * (Y[j] - Y[i]) + C[i] * (z[j] - z[i]));
  const edge = (i, j) => {
    const a = z[i] > 0,
      b = z[j] > 0;
    if (!a && !b) return;
    if (!a || !b) {
      out[a ? i : j] = 255;
      return;
    }
    const nearer = z[i] <= z[j] ? i : j;
    if (Math.max(off(i, j), off(j, i)) > step * z[nearer]) out[nearer] = 255;
    else if (A[i] * A[j] + B[i] * B[j] + C[i] * C[j] < cos) out[i] = 255;
  };
  for (let y = 0, i = 0; y < height; y++)
    for (let x = 0; x < width; x++, i++) {
      if (x < width - 1) edge(i, i + 1);
      if (y < height - 1) edge(i, i + width);
    }
  return out;
}
