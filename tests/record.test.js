// How a recorded take is played back: the pure part of app/record.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changes, cameraAt, captionsAt, CAPTION_SECONDS, frameRect, cropFov, FORMATS } from '../app/record.js';

const sofa = { id: 'sofa', name: 'Sofa', type: 'object', x: 2, y: 2, w: 2, h: 1, order: 1 },
  rug = { id: 'rug', name: 'Rug', type: 'object', x: 2, y: 3, w: 2, h: 1.5 },
  tv = { id: 'tv', name: 'TV', type: 'object', x: 2, y: 5, w: 1.6, h: 0.1 };

test('changes says what was added, taken away and changed, field by field', () => {
  const ch = changes([sofa, rug], [{ ...sofa, x: 3, color: '#eee', order: 9 }, tv]);
  assert.deepEqual(
    ch.added.map(i => i.id),
    ['tv'],
  );
  assert.deepEqual(
    ch.removed.map(i => i.id),
    ['rug'],
  );
  assert.deepEqual(ch.changed, [{ item: { ...sofa, x: 3, color: '#eee', order: 9 }, fields: ['x', 'color'] }]);
  assert.deepEqual(changes([sofa], [{ ...sofa }]), { added: [], removed: [], changed: [] });
});

const cam = x => ({ p: [x, 10, 0], q: [0, 0, 0], f: 50 });
const take = {
  w: 800,
  h: 600,
  duration: 4,
  start: { cam: cam(0) },
  events: [
    { t: 0.1, cam: cam(1) },
    { t: 0.2, cam: cam(2) },
    { t: 1, act: 'scenario', id: 'after', cap: 'View: After' },
    { t: 1.5, act: 'layers', state: { hide: ['cameras'] }, cap: 'Layer Cameras off' },
    { t: 3, cam: cam(3) },
  ],
};

test('the camera of a take moves between its samples, and waits through a pause', () => {
  assert.deepEqual(cameraAt(take, 0).p, [0, 10, 0]);
  assert.deepEqual(cameraAt(take, 0.15).p, [1.5, 10, 0]);
  // from 0.2 to 3 nothing was sampled: the camera stood still, then moved; it does not drift across the gap
  assert.deepEqual(cameraAt(take, 2).p, [2, 10, 0]);
  assert.deepEqual(cameraAt(take, 3.5).p, [3, 10, 0]);
  // a take written by hand glides between cameras however far apart
  assert.deepEqual(cameraAt({ ...take, glide: true }, 1.6).p, [2.5, 10, 0]);
});

test('captions say only the actions, fade in and out, and stay a few seconds', () => {
  assert.deepEqual(captionsAt(take, 0.9), []);
  assert.deepEqual(captionsAt(take, 1.1), [{ text: 'View: After', opacity: 0.4 }]);
  assert.deepEqual(
    captionsAt(take, 2).map(c => c.text),
    ['View: After', 'Layer Cameras off'],
  );
  const late = captionsAt(take, 1 + CAPTION_SECONDS - 0.25);
  assert.equal(late[0].opacity, 0.5);
  assert.deepEqual(
    captionsAt(take, 1.5 + CAPTION_SECONDS).map(c => c.text),
    [],
  );
});

test('a video format keeps the biggest rectangle of its shape in the middle of the view, seen narrower', () => {
  assert.deepEqual(frameRect(1400, 840, FORMATS.screen), { x: 0, y: 0, w: 1400, h: 840 });
  assert.deepEqual(frameRect(1400, 840, FORMATS.tall), { x: 464, y: 0, w: 473, h: 840 });
  assert.deepEqual(frameRect(1400, 840, FORMATS.square), { x: 280, y: 0, w: 840, h: 840 });
  assert.deepEqual(frameRect(800, 900, FORMATS.wide), { x: 0, y: 225, w: 800, h: 450 });
  // the same height: the same field of view; half the height: tan(fov/2) halves
  assert.equal(cropFov(50, 840, 840), 50);
  const f = cropFov(50, 900, 450);
  assert.ok(Math.abs(Math.tan((f * Math.PI) / 360) - Math.tan((50 * Math.PI) / 360) / 2) < 1e-9);
});

test('the pace of the 3D page: a machine that keeps up draws everything; a slow one fewer points while the camera moves', async () => {
  const { pacer } = await import('../app/record.js');
  let p = pacer(),
    t = 0;
  // 60 frames a second: nothing changes
  for (let i = 0; i < 200; i++) assert.equal(p.frame((t += 16), true), 1);
  assert.equal(p.owes(t + 1000), false);
  // 200 ms a frame: after two slow frames in a row it draws fewer points, never under the least
  p = pacer({ least: 0.5 });
  t = 0;
  assert.equal(p.frame((t += 200), true), 1, 'the first frame has nothing to compare with');
  assert.equal(p.frame((t += 200), true), 1);
  const less = p.frame((t += 200), true);
  assert.equal(less, 0.5);
  for (let i = 0; i < 20; i++) assert.equal(p.frame((t += 200), true), 0.5);
  // the camera pauses: the frame right after keeps the fewer points, and a whole picture is owed a moment later
  assert.equal(p.frame((t += 60), false), 0.5);
  assert.equal(p.owes(t + 100), false);
  assert.equal(p.owes(t + 400), true);
  assert.equal(p.frame((t += 400), false), 1);
  assert.equal(p.owes(t + 1000), false);
  // it starts moving again with what it learned, and fast frames bring the points back a step at a time
  assert.equal(p.frame((t += 5000), true), 0.5);
  for (let i = 0; i < 45; i++) p.frame((t += 16), true);
  assert.equal(p.share, 0.625);
  // one slow frame alone (a hiccup) changes nothing, and neither does the time across a turn that drew nothing
  p = pacer();
  t = 0;
  p.frame((t += 16), true);
  p.frame((t += 300), true);
  p.frame((t += 16), true);
  p.skip();
  p.frame((t += 900), true);
  p.frame((t += 16), true);
  assert.equal(p.share, 1);
});
