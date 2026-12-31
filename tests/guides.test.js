// The guides of a picture for an image model (app/guides.js): depth and lines worked out from how far each point is.
// The pictures here are made by sending a ray through each point: no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GUIDES, distances, depthPicture, linePicture } from '../app/guides.js';

const W = 160,
  H = 120,
  // a camera of 50° from top to bottom: half the picture's height is tan 25° of the distance
  VIEW = { width: W, height: H, fov: 50 },
  TAN = 0.4663077;
/** How far the first thing is, for each point of the picture: `hit(dx, dy)` takes the ray (dx, dy, 1), dy upwards. */
const seen = hit => {
  const z = new Float32Array(W * H);
  for (let y = 0, i = 0; y < H; y++)
    for (let x = 0; x < W; x++, i++)
      z[i] = hit((((x + 0.5) / W) * 2 - 1) * TAN * (W / H), (1 - ((y + 0.5) / H) * 2) * TAN) || 0;
  return z;
};
/** The row of the picture a ray going up by `dy` for each metre ahead lands on. */
const rowOf = dy => ((1 - dy / TAN) / 2) * H - 0.5;
const at = (x, y) => y * W + x;
const lit = (lines, keep = () => true) => {
  const out = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (lines[at(x, y)] && keep(x, y)) out.push([x, y]);
  return out;
};
// a room seen from inside: the floor 1.5 m under the eye, the ceiling 1.2 m over it, walls 2.5 m to each side and one
// 6 m ahead
const room = (dx, dy) =>
  Math.min(
    6,
    dy < 0 ? 1.5 / -dy : Infinity,
    dy > 0 ? 1.2 / dy : Infinity,
    dx < 0 ? 2.5 / -dx : Infinity,
    dx > 0 ? 2.5 / dx : Infinity,
  );

test('the kinds of guide, and distances read back from the four bytes of each point', () => {
  assert.deepEqual(GUIDES, ['depth', 'lines']);
  // as three.js writes a number from 0 to 1 in four bytes (packDepthToRGBA)
  const pack = v => {
    const f = x => x - Math.floor(x),
      r = [f(v * 16777216), f(v * 65536), f(v * 256), v];
    return [r[0], r[1] - r[0] / 256, r[2] - r[1] / 256, r[3] - r[2] / 256].map(c => Math.min(255, Math.round(c * 256)));
  };
  // two points, one above the other: the page reads the bottom row first
  const z = distances(Uint8Array.from([...pack(3.21 / 400), ...pack(0.75 / 400)]), 1, 2, 400);
  assert.ok(Math.abs(z[0] - 0.75) < 1e-4 && Math.abs(z[1] - 3.21) < 1e-4, `${z[0]} over ${z[1]}`);
  // nothing drawn is no distance
  assert.equal(distances(new Uint8Array(4), 1, 1, 400)[0], 0);
});

test('depth: near is light, far is dark, the sky is black, and one thing by the eye does not take the range', () => {
  const d = depthPicture(seen(room));
  const mid = W / 2,
    wall = d[at(mid, H / 2)],
    floor = d[at(mid, H - 1)];
  assert.ok(floor > wall + 100, `the floor at the feet (${floor}) is much lighter than the far wall (${wall})`);
  for (let y = Math.ceil(rowOf(-0.25)) + 1; y < H; y++)
    assert.ok(d[at(mid, y)] >= d[at(mid, y - 1)], `down the floor it only gets lighter (row ${y})`);
  assert.equal(Math.min(...d), 0, 'the farthest point is black');
  assert.equal(Math.max(...d), 255);
  // a wall with nothing above it
  const half = depthPicture(seen((dx, dy) => (dy < 0 ? 4 : 0)));
  assert.equal(half[at(mid, 0)], 0, 'the sky');
  assert.equal(half[at(mid, H - 1)], 255, 'all at one distance: white');
  assert.deepEqual([...depthPicture(new Float32Array(6))], [0, 0, 0, 0, 0, 0], 'nothing at all');
  // 300 points from 2 m to 4 m and one 20 cm from the eye: the nearest hundredth is white, the rest keeps its greys
  const z = Float32Array.from({ length: 301 }, (_, i) => (i ? 2 + (2 * (i - 1)) / 299 : 0.2)),
    g = depthPicture(z);
  assert.equal(g[0], 255);
  assert.ok(g[4] > 240 && g[300] === 0 && g[150] > 60 && g[150] < 120, `${g[4]}, ${g[150]}, ${g[300]}`);
});

test('lines: none on a wall, one where two things meet, on the nearer of the two, and along the sky', () => {
  assert.deepEqual(
    lit(
      linePicture(
        seen(() => 4),
        VIEW,
      ),
    ),
    [],
    'a wall facing the eye',
  );
  // a card 3 m away in front of a wall 6 m away: its outline, drawn on the card
  const card = (dx, dy) => (Math.abs(dx) < 0.2 && Math.abs(dy) < 0.15 ? 3 : 6),
    z = seen(card),
    on = lit(linePicture(z, VIEW));
  assert.ok(on.length > 100, `${on.length} points of outline`);
  for (const [x, y] of on) {
    assert.equal(z[at(x, y)], 3, `the line at ${x},${y} is on the card`);
    const around = [z[at(x - 1, y)], z[at(x + 1, y)], z[at(x, y - 1)], z[at(x, y + 1)]];
    assert.ok(around.includes(6), `the line at ${x},${y} is at the edge of the card`);
  }
  // a post one point wide against the sky is all line: too thin to tell which way it faces, and no need to
  const post = lit(
    linePicture(
      seen(dx => (Math.abs(dx - 0.003) < 0.003 ? 3 : 0)),
      VIEW,
    ),
  );
  assert.equal(post.length, H);
  assert.equal(new Set(post.map(([x]) => x)).size, 1);
  // a wall with the sky over it: one row of line, the top of the wall
  const top = lit(
    linePicture(
      seen((dx, dy) => (dy < 0 ? 4 : 0)),
      VIEW,
    ),
  );
  assert.equal(top.length, W);
  assert.ok(top.every(([, y]) => y === H / 2));
});

test('lines: the corners of a room, and none on a floor seen almost edge-on', () => {
  const lines = linePicture(seen(room), VIEW),
    mid = W / 2;
  // down the middle of the picture: the ceiling meets the far wall, then the far wall meets the floor
  const rows = lit(lines, x => x === mid).map(([, y]) => y),
    expected = [rowOf(1.2 / 6), rowOf(-1.5 / 6)];
  assert.ok(rows.length >= 2 && rows.length <= 4, `rows ${rows}`);
  for (const y of rows)
    assert.ok(
      expected.some(e => Math.abs(e - y) <= 1),
      `row ${y}, the corners are at ${expected}`,
    );
  for (const e of expected)
    assert.ok(
      rows.some(y => Math.abs(e - y) <= 1),
      `a line at row ${e}`,
    );
  // across the middle: the far wall meets the two side walls
  const cols = lit(lines, (x, y) => y === H / 2).map(([x]) => x),
    side = ((2.5 / 6 / (TAN * (W / H)) + 1) / 2) * W - 0.5;
  assert.ok(cols.length >= 2 && cols.length <= 4, `columns ${cols}`);
  for (const x of cols) assert.ok(Math.abs(Math.abs(x - (W - 1) / 2) - (side - (W - 1) / 2)) <= 1, `column ${x}`);
  // a floor that runs to the horizon under an empty sky: the distance grows without end from row to row, and the
  // only line is where the floor ends
  const plain = lit(
    linePicture(
      seen((dx, dy) => (dy < 0 ? 1.5 / -dy : 0)),
      VIEW,
    ),
  );
  assert.equal(plain.length, W);
  assert.ok(plain.every(([, y]) => y === H / 2));
});

test('lines: a surface that turns by more than 25 degrees draws one, a gentler turn does not', () => {
  // a wall 4 m away that, from the middle of the picture on, turns away by an angle
  const turned = deg => dx => (dx < 0 ? 4 : 4 / (1 - dx * Math.tan((deg * Math.PI) / 180))),
    mid = (W - 1) / 2;
  for (const deg of [40, 50, -40]) {
    const on = lit(linePicture(seen(turned(deg)), VIEW));
    assert.ok(on.length >= H && on.length <= 2 * H, `${deg}°: ${on.length} points for ${H} rows`);
    assert.ok(
      on.every(([x]) => Math.abs(x - mid) <= 1.5),
      `${deg}°: the line is down the middle`,
    );
  }
  for (const deg of [15, -15]) assert.deepEqual(lit(linePicture(seen(turned(deg)), VIEW)), [], `${deg}°`);
  // close to the angle, sideways and upwards: the picture is wider than it is tall, and neither way is stretched
  const up = deg => (dx, dy) => (dy < 0 ? 4 : 4 / (1 - dy * Math.tan((deg * Math.PI) / 180)));
  for (const way of [turned, up]) {
    assert.deepEqual(lit(linePicture(seen(way(24)), VIEW)), [], '24°');
    assert.ok(lit(linePicture(seen(way(26)), VIEW)).length >= Math.min(W, H), '26°');
  }
  // a floor seen from 30 cm above it, with a ramp that rises 35° from 6 m on: along the floor the distance grows
  // faster and faster, and the line is still where the ramp starts, not where the distance jumps the most
  const k = Math.tan((35 * Math.PI) / 180),
    ramp = (dx, dy) => {
      const floor = dy < 0 ? 0.3 / -dy : Infinity;
      return floor < 6 ? floor : Math.max(0, (-0.3 - 6 * k) / (dy - k));
    },
    foot = lit(linePicture(seen(ramp), VIEW));
  assert.equal(foot.length, W);
  assert.ok(
    foot.every(([, y]) => Math.abs(y - rowOf(-0.3 / 6)) <= 1),
    `row ${foot[0][1]}, the ramp starts at ${rowOf(-0.3 / 6)}`,
  );
  // the angle that counts can be given
  assert.ok(lit(linePicture(seen(turned(15)), VIEW, { turn: 10 })).length >= H);
});
