// Whether the 3D page can be drawn here: it needs playwright-core, Chrome and WebGL in that Chrome. The tests that
// open the 3D page skip without it, except in CI on a runner that must draw 3D (FLOORPLAN3D_REQUIRE_WEBGL=1), where
// they fail instead of skipping without a word.
/* global document -- the WebGL check runs in the page */
import { browser } from '../src/render.js';

const must = why => {
  if (why && process.env.FLOORPLAN3D_REQUIRE_WEBGL === '1') throw new Error(`FLOORPLAN3D_REQUIRE_WEBGL: ${why}`);
  return why;
};
/** '' when the browser `b` draws WebGL, else why not. */
export async function noWebglIn(b) {
  const p = await b.newPage();
  try {
    const gl = await p.evaluate(() => {
      const c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl'));
    });
    return must(gl ? '' : 'this Chrome has no WebGL');
  } finally {
    await p.close();
  }
}
let known;
/** Why the 3D page cannot be drawn by this process ('' when it can): no browser, or no WebGL in it. Asked once. */
export function no3d() {
  return (known ??= (async () => {
    let b;
    try {
      b = await browser();
    } catch (e) {
      return must(e.message.split('\n')[0]);
    }
    try {
      return await noWebglIn(b);
    } finally {
      await b.close();
    }
  })());
}
