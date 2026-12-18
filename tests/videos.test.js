// Videos made after the fact: what a take must hold, where it is kept, how long, and (with Chrome and ffmpeg)
// the video the server makes of it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  takeProblem,
  addTake,
  listVideos,
  sweep,
  frameSize,
  renderVideo,
  removeVideo,
  videoQueue,
  KEEP_DAYS,
  MAX_SECONDS,
} from '../src/videos.js';
import { browser } from '../src/render.js';
import { readConfig } from '../src/house.js';

let tmp, dir;
before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-videos-'));
  dir = path.join(tmp, 'example');
  fs.cpSync(new URL('./fixtures/small-house', import.meta.url), dir, { recursive: true });
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const cam = x => ({ p: [x, 12, 22], q: [5, 0, 7], f: 50 });
const take = (more = {}) => ({
  v: 1,
  w: 640,
  h: 400,
  duration: 1,
  start: { scenario: 'current', cam: cam(4) },
  events: [
    { t: 0.3, act: 'layers', state: { hide: ['furniture'] }, cap: 'Layer Furniture off' },
    { t: 0.5, cam: cam(5) },
    { t: 1, cam: cam(6) },
  ],
  ...more,
});

test('a take says where the camera was and what was switched; anything else is refused', () => {
  assert.equal(takeProblem(take()), null);
  assert.match(takeProblem(take({ w: 10 })), /take\.w/);
  assert.match(takeProblem(take({ duration: 5000 })), /duration/);
  assert.match(takeProblem(take({ start: { cam: { p: [0, 0], q: [0, 0, 0], f: 50 } } })), /cam/);
  assert.match(
    takeProblem(
      take({
        events: [
          { t: 0.5, cam: cam(1) },
          { t: 0.2, cam: cam(2) },
        ],
      }),
    ),
    /time order/,
  );
  assert.match(takeProblem(take({ events: [{ t: 0.1, act: 'script', cap: 'x' }] })), /camera or an act/);
  assert.match(takeProblem(take({ events: [{ t: 0.1, act: 'view', cap: 'x'.repeat(200) }] })), /wrong field/);
});

test('takes wait in videos/ in the house folder, and go away after 7 days', () => {
  const now = new Date();
  const id = addTake(dir, take(), now);
  assert.match(id, /^v\d{8}-\d{6}-[a-z0-9]{4}$/);
  assert.ok(fs.existsSync(path.join(dir, 'videos', id + '.json')));
  const [v] = listVideos(dir).filter(x => x.id === id);
  assert.equal(v.state, 'queued');
  assert.equal(v.take, undefined, 'the list leaves the take out');
  assert.equal(v.expires, new Date(now.getTime() + KEEP_DAYS * 86400000).toISOString());
  assert.equal(sweep(dir, now.getTime() + 6 * 86400000), 0);
  assert.equal(sweep(dir, now.getTime() + 8 * 86400000), 1);
  assert.equal(fs.existsSync(path.join(dir, 'videos', id + '.json')), false);
  assert.throws(() => addTake(dir, { w: 1 }), /take/);
});

test('the video is drawn 1920 pixels on its long side, in even sizes', () => {
  assert.deepEqual(frameSize({ w: 1160, h: 841 }).pixels, [1920, 1392]);
  assert.deepEqual(frameSize({ w: 473, h: 840 }).pixels, [1082, 1920], 'portrait');
  assert.deepEqual(frameSize({ w: 2560, h: 1300 }).pixels, [2560, 1300]);
  assert.equal(frameSize({ w: 300, h: 300 }).scale, 3, 'at most three times the pixels');
});

test('the server plays a take back and makes an H.264 video of it', { timeout: 180000 }, async t => {
  let b;
  try {
    b = await browser();
  } catch (e) {
    return t.skip(e.message.split('\n')[0]);
  }
  await b.close();
  const ff = process.env.FLOORPLAN3D_FFMPEG || readConfig().ffmpeg || 'ffmpeg';
  if (spawnSync(ff, ['-version'], { windowsHide: true }).status !== 0) return t.skip('ffmpeg is missing');
  const config = { ...readConfig(), houses: [{ id: 'example', folder: dir }] };
  const id = addTake(dir, take());
  const seen = [];
  const out = await renderVideo({ house: 'example', id, config, onProgress: p => seen.push(p) });
  const [v] = listVideos(dir).filter(x => x.id === id);
  assert.equal(v.state, 'done');
  assert.deepEqual(v.pixels, [1920, 1200]);
  assert.ok(seen.length >= 2, 'progress was told');
  const probe = spawnSync(
    ff.replace(/ffmpeg(\.exe)?$/i, m => m.replace('ffmpeg', 'ffprobe')),
    ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,nb_frames', '-of', 'csv=p=0', out],
    { encoding: 'utf8', windowsHide: true },
  );
  if (probe.status === 0) assert.match(probe.stdout.trim(), /^h264,1920,1200,30\b/);
  assert.equal(fs.existsSync(out + '.part.mp4'), false);
});

test('video makes a video of a take written by hand, gliding between cameras', { timeout: 180000 }, async t => {
  let b;
  try {
    b = await browser();
  } catch (e) {
    return t.skip(e.message.split('\n')[0]);
  }
  await b.close();
  const ff = process.env.FLOORPLAN3D_FFMPEG || readConfig().ffmpeg || 'ffmpeg';
  if (spawnSync(ff, ['-version'], { windowsHide: true }).status !== 0) return t.skip('ffmpeg is missing');
  const file = path.join(tmp, 'fly.json');
  fs.writeFileSync(
    file,
    JSON.stringify({
      w: 1280,
      h: 720,
      duration: 0.5,
      glide: true,
      start: { cam: cam(2) },
      events: [{ t: 0.5, cam: cam(8) }],
    }),
  );
  const { main } = await import('../bin/cli.js');
  let said = '';
  await main(['video', file, '--folder', dir, '--json'], s => (said += s));
  const o = JSON.parse(said);
  assert.ok(fs.existsSync(o.file) && o.file.endsWith(o.id + '.mp4'));
});

test('a video can be taken away: its take and its file', () => {
  const id = addTake(dir, take());
  fs.writeFileSync(path.join(dir, 'videos', id + '.mp4'), 'x');
  assert.equal(removeVideo(dir, id), true);
  assert.equal(fs.existsSync(path.join(dir, 'videos', id + '.json')), false);
  assert.equal(fs.existsSync(path.join(dir, 'videos', id + '.mp4')), false);
  assert.equal(removeVideo(dir, id), false, 'gone already');
  assert.throws(() => removeVideo(dir, '../house'), /no video/);
});

test(
  'the queue stops the video being made when asked, and lets go of the half made file',
  { timeout: 180000 },
  async t => {
    let b;
    try {
      b = await browser();
    } catch (e) {
      return t.skip(e.message.split('\n')[0]);
    }
    await b.close();
    const ff = process.env.FLOORPLAN3D_FFMPEG || readConfig().ffmpeg || 'ffmpeg';
    if (spawnSync(ff, ['-version'], { windowsHide: true }).status !== 0) return t.skip('ffmpeg is missing');
    const config = { ...readConfig(), houses: [{ id: 'example', folder: dir }] };
    for (const v of listVideos(dir)) removeVideo(dir, v.id);
    const id = addTake(dir, take({ duration: 30, events: [{ t: 30, cam: cam(6) }] })),
      q = videoQueue({ config: () => config });
    q.add('example');
    const until = async ok => {
      for (let i = 0; i < 600 && !ok(); i++) await new Promise(r => setTimeout(r, 100));
      return ok();
    };
    assert.ok(await until(() => listVideos(dir).find(v => v.id === id)?.progress > 0), 'it started');
    await q.cancel(id);
    assert.equal(removeVideo(dir, id), true);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'videos')), [], 'nothing left behind');
    q.stop();
  },
);

test('a take may switch a piece between its states (variant), and is as long as the page lets it be', async () => {
  const ok = take({ events: [{ t: 0.4, act: 'variant', id: 'dw', k: 'open', v: true, cap: 'Dishwasher: door open' }] });
  assert.equal(takeProblem(ok), null);
  assert.match(takeProblem(take({ events: [{ t: 0.4, act: 'variant', id: 'dw', k: 'open', v: 'yes' }] })), /variant/);
  assert.match(takeProblem(take({ events: [{ t: 0.4, act: 'variant', id: 'dw', k: 'Open!', v: true }] })), /variant/);
  const { MAX_SECONDS: page } = await import('../app/record.js');
  assert.equal(page, MAX_SECONDS, 'the page stops where the server stops taking');
});
