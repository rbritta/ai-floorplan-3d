// Videos made after the fact: what a take must hold, where it is kept, how long, and (with Chrome and ffmpeg)
// the video the server makes of it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
  takeProblem,
  addTake,
  beingMade,
  listVideos,
  sweep,
  tidyTake,
  frameSize,
  renderVideo,
  feed,
  removeVideo,
  videoQueue,
  KEEP_DAYS,
  MAX_SECONDS,
} from '../src/videos.js';
import { no3d } from './webgl.js';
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
  // the mezzanine hidden or shown goes with the layers
  const layers = (mezzanine, fences) => ({ hide: [], night: false, labels: true, mezzanine, fences });
  assert.equal(takeProblem(take({ start: { cam: cam(4), layers: layers(false) } })), null);
  assert.equal(takeProblem(take({ events: [{ t: 0.3, act: 'layers', state: layers(true) }] })), null);
  assert.match(takeProblem(take({ start: { cam: cam(4), layers: layers('no') } })), /take\.start\.layers/);
  assert.match(takeProblem(take({ events: [{ t: 0.3, act: 'layers', state: layers(0) }] })), /layers event/);
  // and so do the fences of the lot
  assert.equal(takeProblem(take({ start: { cam: cam(4), layers: layers(true, false) } })), null);
  assert.match(takeProblem(take({ start: { cam: cam(4), layers: layers(true, 'no') } })), /take\.start\.layers/);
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
  assert.match(takeProblem(take({ events: [{ t: 0.1, act: 'view', cap: 'x'.repeat(200) }] })), /caption/);
  assert.match(takeProblem(take({ events: [{ t: 0.1, act: 'view', v: 'x'.repeat(40) }] })), /wrong field/);
  // a camera with a caption, and a take written by hand that moves the camera and switches something at once
  assert.equal(takeProblem(take({ events: [{ t: 0.1, cam: cam(1), cap: 'Front' }] })), null);
  assert.match(takeProblem(take({ events: [{ t: 0.1, cam: cam(1), cap: { text: 'x' } }] })), /caption/);
  assert.equal(takeProblem(take({ events: [{ t: 0.1, cam: cam(1), act: 'scenario', id: 'reno' }] })), null);
  assert.match(takeProblem(take({ events: [{ t: 0.1, cam: cam(1), act: 'script' }] })), /camera or an act/);
  assert.match(
    takeProblem(take({ events: [{ t: 0.1, cam: cam(1), act: 'variant', id: 'dw', k: '__proto__', v: true }] })),
    /variant/,
  );
  assert.match(takeProblem(take({ start: { cam: cam(4), narrow: 'yes' } })), /narrow/);
  assert.equal(takeProblem(take({ start: { cam: cam(4), narrow: true } })), null);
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

test('a take is kept with the fields the replay reads and no other; a file left half made is swept too', () => {
  const sent = take({
    junk: 'x',
    start: { scenario: 'current', cam: { ...cam(4), more: 1 }, extra: { deep: true }, inside: 'kitchen', level: 3 },
    events: [
      { t: 0.3, act: 'layers', state: { hide: ['furniture'], night: 1, other: 'y' }, cap: 'Layer Furniture off', z: 9 },
      { t: 0.5, cam: cam(5), note: 'n' },
    ],
  });
  assert.equal(takeProblem(sent), null);
  assert.deepEqual(tidyTake(sent), {
    v: 1,
    w: 640,
    h: 400,
    duration: 1,
    start: { scenario: 'current', inside: 'kitchen', level: 3, cam: cam(4) },
    events: [
      {
        t: 0.3,
        cap: 'Layer Furniture off',
        act: 'layers',
        state: { hide: ['furniture'], night: true, labels: true },
      },
      { t: 0.5, cam: cam(5) },
    ],
  });
  // every field the replay reads stays: a take that lost one would make another video, without a word
  const full = take({
    glide: true,
    start: {
      cam: cam(4),
      view: 'top',
      sel: 'kitchen',
      narrow: true,
      layers: { hide: [], night: false, labels: false, mezzanine: false, fences: false, more: 1 },
    },
    events: [{ t: 0.5, cam: cam(5), act: 'variant', id: 'dw', k: 'open', v: true, cap: 'Open' }],
  });
  assert.equal(takeProblem(full), null);
  assert.deepEqual(tidyTake(full), {
    v: 1,
    w: 640,
    h: 400,
    duration: 1,
    glide: true,
    start: {
      view: 'top',
      sel: 'kitchen',
      narrow: true,
      layers: { mezzanine: false, fences: false, hide: [], night: false, labels: false },
      cam: cam(4),
    },
    events: [{ t: 0.5, cam: cam(5), cap: 'Open', act: 'variant', id: 'dw', k: 'open', v: true }],
  });
  // what the replay reads from the start is checked like the rest
  assert.match(takeProblem(take({ start: { cam: cam(4), level: 'up' } })), /take\.start\.level/);
  assert.match(takeProblem(take({ start: { cam: cam(4), sel: { id: 1 } } })), /take\.start\.view, inside and sel/);
  // and the record holds the tidy take
  const id = addTake(dir, sent),
    vd = path.join(dir, 'videos');
  assert.equal(JSON.parse(fs.readFileSync(path.join(vd, id + '.json'), 'utf8')).take.junk, undefined);
  // a render that was killed leaves <id>.mp4.part.mp4: it goes with the rest after 7 days
  const part = path.join(vd, 'v20200101-000000-dead.mp4.part.mp4'),
    old = new Date(Date.now() - (KEEP_DAYS + 1) * 86400000);
  fs.writeFileSync(part, 'half');
  sweep(dir);
  assert.equal(fs.existsSync(part), true, 'not yet');
  fs.utimesSync(part, old, old);
  sweep(dir);
  assert.equal(fs.existsSync(part), false);
  removeVideo(dir, id);
});

test('the video is drawn 1920 pixels on its long side, in even sizes', () => {
  assert.deepEqual(frameSize({ w: 1160, h: 841 }).pixels, [1920, 1392]);
  assert.deepEqual(frameSize({ w: 473, h: 840 }).pixels, [1082, 1920], 'portrait');
  assert.deepEqual(frameSize({ w: 2560, h: 1300 }).pixels, [2560, 1300]);
  assert.equal(frameSize({ w: 300, h: 300 }).scale, 3, 'at most three times the pixels');
});

test('the server plays a take back and makes an H.264 video of it', { timeout: 300000 }, async t => {
  const why = await no3d();
  if (why) return t.skip(why);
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

test('video makes a video of a take written by hand, gliding between cameras', { timeout: 300000 }, async t => {
  const why = await no3d();
  if (why) return t.skip(why);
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

test('video reads a take file saved with a byte order mark, and says what is wrong in one it cannot use', async () => {
  const file = path.join(tmp, 'marked.json'),
    { main } = await import('../bin/cli.js'),
    before = listVideos(dir).map(v => v.id);
  fs.writeFileSync(file, '\uFEFF' + JSON.stringify({ w: 1280, h: 720, duration: 0 }));
  await assert.rejects(
    main(['video', file, '--folder', dir], () => {}),
    /^Error: take\.duration: 0\.2 to 900 seconds$/,
  );
  fs.writeFileSync(file, '{ "w": 1280,');
  await assert.rejects(
    main(['video', file, '--folder', dir], () => {}),
    /marked\.json: /,
  );
  assert.deepEqual(
    listVideos(dir).map(v => v.id),
    before,
    'no take was kept',
  );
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
  { timeout: 300000 },
  async t => {
    const why = await no3d();
    if (why) return t.skip(why);
    const ff = process.env.FLOORPLAN3D_FFMPEG || readConfig().ffmpeg || 'ffmpeg';
    if (spawnSync(ff, ['-version'], { windowsHide: true }).status !== 0) return t.skip('ffmpeg is missing');
    const config = { ...readConfig(), houses: [{ id: 'example', folder: dir }] };
    for (const v of listVideos(dir)) removeVideo(dir, v.id);
    // a take left "rendering" by a server that is gone (its process number runs nothing): the queue takes it again
    const id = addTake(dir, take({ duration: 30, events: [{ t: 30, cam: cam(6) }] })),
      file = path.join(dir, 'videos', id + '.json'),
      q = videoQueue({ config: () => config });
    fs.writeFileSync(
      file,
      JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), state: 'rendering', pid: 0x7ffffff0 }),
    );
    q.add('example');
    const until = async ok => {
      for (let i = 0; i < 600 && !ok(); i++) await new Promise(r => setTimeout(r, 100));
      return ok();
    };
    try {
      assert.ok(await until(() => listVideos(dir).find(v => v.id === id)?.progress > 0), 'it started');
      await q.cancel(id);
      assert.equal(removeVideo(dir, id), true);
      assert.deepEqual(fs.readdirSync(path.join(dir, 'videos')), [], 'nothing left behind');
    } finally {
      q.stop();
    }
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

test('a file in videos/ that is not a record shows as failed, and a take that cannot be made is tried once', async () => {
  const until = async ok => {
    for (let i = 0; i < 100; i++) {
      if (ok()) return true;
      await new Promise(r => setTimeout(r, 50));
    }
    return false;
  };
  for (const v of listVideos(dir)) removeVideo(dir, v.id);
  const config = { ...readConfig(), houses: [{ id: 'example', folder: dir }] },
    at = id => path.join(dir, 'videos', id + '.json'),
    put = (id, o) => fs.writeFileSync(at(id), typeof o === 'string' ? o : JSON.stringify(o));
  fs.mkdirSync(path.join(dir, 'videos'), { recursive: true });
  // an empty record, text that is not JSON, and a record whose id says something else than its file
  put('v20260101-000000-aaaa', {});
  put('v20260101-000001-bbbb', 'not json');
  put('v20260101-000002-cccc', {
    id: 'x"><h1>in</h1>',
    created: new Date().toISOString(),
    state: 'done',
    duration: '<b>',
    progress: 'all',
  });
  const seen = Object.fromEntries(listVideos(dir).map(v => [v.id, v]));
  assert.deepEqual(Object.keys(seen).sort(), [
    'v20260101-000000-aaaa',
    'v20260101-000001-bbbb',
    'v20260101-000002-cccc',
  ]);
  assert.equal(seen['v20260101-000000-aaaa'].state, 'failed');
  assert.match(seen['v20260101-000000-aaaa'].error, /not the record of a video/);
  assert.equal(seen['v20260101-000001-bbbb'].state, 'failed');
  assert.ok(!Number.isNaN(Date.parse(seen['v20260101-000000-aaaa'].expires)));
  // the id is the name of the file, and what the page writes as a number is one
  assert.deepEqual([seen['v20260101-000002-cccc'].duration, seen['v20260101-000002-cccc'].progress], [0, 0]);
  // each of them can be deleted
  for (const id of Object.keys(seen)) assert.equal(removeVideo(dir, id), true);
  assert.equal(listVideos(dir).length, 0);
  // a record needs both: a state the list knows and a date of the calendar. One at the end of time, to which the
  // days it is kept cannot be added, does not stop the list either
  const day = new Date().toISOString();
  for (const [n, o] of [
    { created: day, state: 'paused' },
    { created: 'yesterday', state: 'done' },
    { created: 2026, state: 'done' },
    { created: '+275760-09-13T00:00:00Z', state: 'done' },
    { created: '-000001-01-01T00:00:00Z', state: 'queued' },
  ].entries())
    put(`v20260101-00001${n}-zzzz`, o);
  const odd = listVideos(dir);
  assert.deepEqual(
    odd.map(v => [v.state, v.error]),
    Array(5).fill(['failed', 'this file is not the record of a video']),
  );
  // a record saved with a byte order mark (opened in an editor on Windows) is still that record
  put('v20260101-000020-zzzz', '\uFEFF' + JSON.stringify({ created: day, state: 'done', duration: 2 }));
  assert.deepEqual(
    listVideos(dir)
      .filter(v => v.id === 'v20260101-000020-zzzz')
      .map(v => [v.state, v.duration, v.error]),
    [['done', 2, undefined]],
  );
  removeVideo(dir, 'v20260101-000020-zzzz');
  for (const v of odd) assert.ok(!Number.isNaN(Date.parse(v.expires)), v.id);
  for (const v of odd) assert.equal(removeVideo(dir, v.id), true);

  // two records that wait with no take: the queue gives each one turn, both end as failed, and it stops there
  const now = new Date().toISOString();
  put('v20260101-000003-dddd', { id: 'v20260101-000003-dddd', created: now, state: 'queued', duration: 1 });
  put('v20260101-000004-eeee', { id: 'v20260101-000004-eeee', created: now, state: 'queued', duration: 1 });
  const said = [],
    error = console.error;
  console.error = (...a) => said.push(a.join(' '));
  const q = videoQueue({ config: () => config });
  try {
    q.add('example');
    assert.ok(await until(() => listVideos(dir).every(v => v.state === 'failed')), 'both ended as failed');
    await new Promise(r => setTimeout(r, 300));
  } finally {
    q.stop();
    console.error = error;
  }
  assert.equal(said.length, 2, said.join(' | '));
  assert.deepEqual(
    listVideos(dir).map(v => v.error),
    ['its take is missing', 'its take is missing'],
  );
  await assert.rejects(renderVideo({ house: 'example', id: 'v20260101-000003-dddd', config }), /no take/);
  for (const v of listVideos(dir)) removeVideo(dir, v.id);

  // a video that fails and leaves its record waiting (whatever the reason) has had its turn: it ends as failed and
  // the next one is made, where the queue took the first again and again
  put('v20260101-000005-ffff', { id: 'v20260101-000005-ffff', created: now, state: 'queued', duration: 1 });
  put('v20260101-000006-gggg', {
    id: 'v20260101-000006-gggg',
    created: new Date(Date.now() + 1000).toISOString(),
    state: 'queued',
    duration: 1,
  });
  const turns = [];
  console.error = () => {};
  const q2 = videoQueue({
    config: () => config,
    make: async ({ id }) => {
      turns.push(id);
      throw new Error('the browser went away');
    },
  });
  try {
    q2.add('example');
    assert.ok(await until(() => listVideos(dir).every(v => v.state === 'failed')), 'both ended as failed');
    await new Promise(r => setTimeout(r, 200));
  } finally {
    q2.stop();
    console.error = error;
  }
  assert.deepEqual(turns, ['v20260101-000005-ffff', 'v20260101-000006-gggg']);
  assert.deepEqual(
    listVideos(dir).map(v => v.error),
    ['it could not be made', 'it could not be made'],
  );
  for (const v of listVideos(dir)) removeVideo(dir, v.id);

  // a turn that breaks before any video (the videos folder cannot be listed) is said, and takes nothing down with it
  const broken = path.join(tmp, 'house-no-videos');
  fs.cpSync(dir, broken, { recursive: true });
  fs.rmSync(path.join(broken, 'videos'), { recursive: true, force: true });
  fs.writeFileSync(path.join(broken, 'videos'), 'a file where the folder goes');
  const heard = [];
  console.error = (...a) => heard.push(a.join(' '));
  const q3 = videoQueue({ config: () => ({ ...config, houses: [{ id: 'example', folder: broken }] }) });
  try {
    q3.add('example');
    assert.ok(await until(() => heard.length > 0), 'the error of the turn is said');
  } finally {
    q3.stop();
    console.error = error;
  }
  assert.match(heard[0], /video queue:/);

  // and the takes that wait in another house are still made: the broken turn comes while the first video is made
  for (const n of [7, 8, 9])
    put(`v20260101-00000${n}-hhhh`, {
      id: `v20260101-00000${n}-hhhh`,
      created: new Date(Date.now() + n * 1000).toISOString(),
      state: 'queued',
      duration: 1,
    });
  const made = [],
    both = {
      ...config,
      houses: [
        { id: 'example', folder: dir },
        { id: 'broken', folder: broken },
      ],
    };
  let q4;
  heard.length = 0;
  console.error = (...a) => heard.push(a.join(' '));
  q4 = videoQueue({
    config: () => both,
    make: async ({ id }) => {
      if (!made.length) q4.add('broken');
      made.push(id);
      await new Promise(r => setTimeout(r, 20));
      fs.writeFileSync(
        path.join(dir, 'videos', id + '.json'),
        JSON.stringify({
          ...JSON.parse(fs.readFileSync(path.join(dir, 'videos', id + '.json'), 'utf8')),
          state: 'done',
        }),
      );
    },
  });
  try {
    q4.add('example');
    assert.ok(await until(() => made.length === 3), `the three were made, not just ${made.length}`);
  } finally {
    q4.stop();
    console.error = error;
  }
  assert.ok(
    heard.some(h => /video queue:/.test(h)),
    'the turn of the broken house was said',
  );
  for (const v of listVideos(dir)) removeVideo(dir, v.id);
});

test('a stop is heard while ffmpeg takes no more frames, and an ffmpeg that does not end by itself is ended', async () => {
  // a stand-in for ffmpeg: it takes a frame and asks to wait, never says "go on", and ends only when ended
  const child = () => {
    const ff = new EventEmitter();
    ff.stdin = Object.assign(new EventEmitter(), {
      wrote: 0,
      write() {
        this.wrote++;
        return false;
      },
      end() {
        this.ended = true;
      },
    });
    ff.stderr = new EventEmitter();
    ff.killed = [];
    ff.kill = how => {
      ff.killed.push(how);
      setImmediate(() => ff.emit('close', null));
    };
    return ff;
  };
  // one that takes every frame and ends when its input closes, with this exit code
  const good = (code = 0, last = '') => {
    const ff = child();
    ff.stdin.write = function () {
      this.wrote++;
      return true;
    };
    ff.stdin.end = () => {
      if (last) ff.stderr.emit('data', last);
      setImmediate(() => ff.emit('close', code));
    };
    return ff;
  };
  const jpg = async () => Buffer.from('a frame'),
    pause = ms => new Promise(r => setTimeout(r, ms)),
    // how it ended: 'ended', the error it threw, or 'hung' when it is still waiting after 2 s
    ending = run =>
      Promise.race([
        run.then(
          () => 'ended',
          e => e,
        ),
        pause(2000).then(() => 'hung'),
      ]);

  // stopped in the middle, while it waits for ffmpeg to take a frame
  let ff = child(),
    ctl = new AbortController(),
    run = ending(feed(ff, { frames: 100, frame: jpg, signal: ctl.signal, wait: 50 }));
  await pause(30);
  assert.equal(ff.stdin.wrote, 1, 'it waits for ffmpeg before the next frame');
  ctl.abort();
  let e = await run;
  assert.deepEqual([e.status, e.message], [499, 'stopped']);
  assert.equal(ff.stdin.ended, true, 'its input is closed');
  assert.deepEqual(ff.killed, ['SIGKILL'], 'and, as it did not end by itself, it was ended');

  // stopped with the last frame: a stop all the same, not a video to wait for
  ff = child();
  ctl = new AbortController();
  run = ending(feed(ff, { frames: 1, frame: jpg, signal: ctl.signal, wait: 50 }));
  await pause(30);
  ctl.abort();
  e = await run;
  assert.deepEqual([e.status, e.message], [499, 'stopped']);
  assert.deepEqual(ff.killed, ['SIGKILL']);

  // stopped after the last frame, while ffmpeg writes the end of the file and never ends
  ff = child();
  ff.stdin.write = function () {
    this.wrote++;
    return true;
  };
  ctl = new AbortController();
  run = ending(feed(ff, { frames: 3, frame: jpg, signal: ctl.signal, wait: 50 }));
  await pause(30);
  assert.deepEqual([ff.stdin.wrote, ff.stdin.ended, ff.killed], [3, true, []], 'every frame given, ffmpeg awaited');
  ctl.abort();
  e = await run;
  assert.deepEqual([e.status, e.message], [499, 'stopped']);
  assert.deepEqual(ff.killed, ['SIGKILL']);

  // the take removed meanwhile: the stop is the error `progress` gives; an ffmpeg that ends by itself is left to
  ff = good(1);
  const removed = Object.assign(new Error('the take was removed'), { status: 499 });
  e = await ending(feed(ff, { frames: 100, frame: jpg, progress: i => (i === 15 ? removed : null), wait: 50 }));
  assert.equal(e, removed);
  assert.equal(ff.stdin.wrote, 16);
  await pause(80);
  assert.deepEqual(ff.killed, [], 'no kill after it ended');

  // every frame, and ffmpeg ends well; one that fails says its last words
  ff = good();
  const seen = [];
  assert.equal(await ending(feed(ff, { frames: 31, frame: jpg, progress: i => void seen.push(i) })), 'ended');
  assert.deepEqual([ff.stdin.wrote, seen], [31, [0, 15, 30]]);
  e = await ending(feed(good(1, 'first line\nUnknown encoder\nbad build\n'), { frames: 2, frame: jpg }));
  assert.deepEqual([e.status, e.message], [500, 'ffmpeg failed: Unknown encoder / bad build']);
  // it failed before the frames ended: the frames stop there
  ff = good();
  let drawn = 0;
  e = await ending(
    feed(ff, {
      frames: 100,
      frame: async () => {
        if (++drawn === 3) ff.emit('error', new Error('spawn ENOENT'));
        await pause(1);
        return Buffer.from('a frame');
      },
    }),
  );
  assert.match(e.message, /ffmpeg did not run \(spawn ENOENT\)/);
  assert.deepEqual([drawn, ff.stdin.wrote], [3, 2], 'the frame drawn while it failed is not sent');
});

test('a take another process is making is left to it, until that process is gone', async () => {
  for (const v of listVideos(dir)) removeVideo(dir, v.id);
  const config = { ...readConfig(), houses: [{ id: 'example', folder: dir }] };
  // the video command keeps its take as its own: no queue takes it for a take that waits
  const id = addTake(dir, take(), new Date(), { mine: true }),
    file = path.join(dir, 'videos', id + '.json'),
    meta = () => JSON.parse(fs.readFileSync(file, 'utf8')),
    mine = () => listVideos(dir).find(v => v.id === id);
  assert.deepEqual([meta().state, meta().pid], ['rendering', process.pid]);
  // another process, alive
  const other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  try {
    await new Promise(ok => other.once('spawn', ok));
    fs.writeFileSync(file, JSON.stringify({ ...meta(), pid: other.pid }));
    assert.equal(beingMade(dir, mine()), true);
    const q = videoQueue({ config: () => config });
    q.add('example');
    await new Promise(r => setTimeout(r, 400));
    q.stop();
    assert.deepEqual([meta().state, meta().pid, meta().progress], ['rendering', other.pid, 0], 'the queue left it');
    // it said nothing for more than ten minutes: whatever runs under that number is not making it
    const old = new Date(Date.now() - 11 * 60000);
    fs.utimesSync(file, old, old);
    assert.equal(beingMade(dir, mine()), false);
    fs.utimesSync(file, new Date(), new Date());
    assert.equal(beingMade(dir, mine()), true);
  } finally {
    other.kill();
    await new Promise(ok => other.once('exit', ok));
  }
  assert.equal(beingMade(dir, mine()), false, 'its process is gone');
  assert.equal(beingMade(dir, { ...mine(), state: 'queued' }), false);
  removeVideo(dir, id);
});

test(
  'without ffmpeg the video ends as failed and says why; a take deleted meanwhile stops',
  { timeout: 300000 },
  async t => {
    const why = await no3d();
    if (why) return t.skip(why);
    const was = process.env.FLOORPLAN3D_FFMPEG;
    delete process.env.FLOORPLAN3D_FFMPEG;
    try {
      const config = { ...readConfig(), houses: [{ id: 'example', folder: dir }], ffmpeg: path.join(tmp, 'no-ffmpeg') };
      const id = addTake(dir, take());
      // the failure comes while frames are drawn, long before anyone waits for ffmpeg: it must not go unheard
      const unheard = [],
        hear = e => unheard.push(e);
      process.on('unhandledRejection', hear);
      try {
        await assert.rejects(renderVideo({ house: 'example', id, config }), /ffmpeg did not run/);
        await new Promise(r => setTimeout(r, 200));
      } finally {
        process.off('unhandledRejection', hear);
      }
      assert.deepEqual(unheard, []);
      const v = listVideos(dir).find(x => x.id === id);
      assert.equal(v.state, 'failed');
      assert.match(v.error, /ffmpeg did not run/);
      assert.deepEqual(
        fs.readdirSync(path.join(dir, 'videos')).filter(f => f.startsWith(id)),
        [id + '.json'],
        'no half made file',
      );
      removeVideo(dir, id);
    } finally {
      if (was !== undefined) process.env.FLOORPLAN3D_FFMPEG = was;
    }
    const ff = process.env.FLOORPLAN3D_FFMPEG || readConfig().ffmpeg || 'ffmpeg';
    if (spawnSync(ff, ['-version'], { windowsHide: true }).status !== 0) return;
    // deleted while it is made (video-remove from another terminal): it stops, and nothing is left of it
    const config = { ...readConfig(), houses: [{ id: 'example', folder: dir }] };
    const id = addTake(dir, take({ duration: 30, events: [{ t: 30, cam: cam(6) }] }));
    let asked = false;
    await assert.rejects(
      renderVideo({
        house: 'example',
        id,
        config,
        onProgress: () => {
          if (!asked) removeVideo(dir, id);
          asked = true;
        },
      }),
      /was removed/,
    );
    assert.deepEqual(
      fs.readdirSync(path.join(dir, 'videos')).filter(f => f.startsWith(id)),
      [],
    );
    // two at once for the same take: the second is refused, the first goes on
    const twice = addTake(dir, take({ duration: 0.2, events: [{ t: 0.2, cam: cam(5) }] }));
    const first = renderVideo({ house: 'example', id: twice, config });
    await assert.rejects(renderVideo({ house: 'example', id: twice, config }), /is being made already/);
    await first;
    assert.equal(listVideos(dir).find(x => x.id === twice).state, 'done');
  },
);
