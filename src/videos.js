/* global window -- the replay runs in the page */
// Videos of the 3D view, made after the fact. The page records a take: where the camera was at each moment and what
// was switched (a scenario, a layer, the night, a room walked into). The server then plays the take back in a
// headless browser, one frame at a time at a steady 30 per second, and ffmpeg makes the video: smooth and sharp
// whatever the machine did while recording. Captions say only the actions (a scenario switched on, a layer on or off).
// Takes and videos live in videos/ in the house folder and are deleted after 7 days.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fail, parseJson, readConfig, pickHouse, writeAtomic } from './house.js';
import { withPage, ready } from './render.js';

export const KEEP_DAYS = 7;
/** How long ffmpeg has to end by itself once a video is stopped, in milliseconds. */
const STOP_WAIT = 3000;
export const FPS = 30;
const ACTS = new Set(['scenario', 'layers', 'view', 'enter', 'select', 'level', 'variant']);
/** The longest take, in seconds: the page stops recording there. */
export const MAX_SECONDS = 900;
const KEY = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ID = /^v[0-9]{8}-[0-9]{6}-[a-z0-9]{4}$/;

export const videosDir = folder => path.join(folder, 'videos');
const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const vec = v => Array.isArray(v) && v.length === 3 && v.every(x => num(x, -1e4, 1e4));
const cam = c => c && typeof c === 'object' && vec(c.p) && vec(c.q) && num(c.f, 5, 150);
const text = (v, n = 120) => v == null || (typeof v === 'string' && v.length <= n);
const layers = s =>
  s &&
  typeof s === 'object' &&
  Array.isArray(s.hide) &&
  s.hide.length <= 64 &&
  s.hide.every(k => typeof k === 'string' && KEY.test(k)) &&
  (s.mezzanine == null || typeof s.mezzanine === 'boolean') &&
  (s.fences == null || typeof s.fences === 'boolean');

/** What is wrong with a take, or null: { w, h, duration, start: { scenario, view, layers, cam, ... }, events }. */
export function takeProblem(t) {
  if (!t || typeof t !== 'object') return 'send { take }';
  if (!num(t.w, 100, 8000) || !num(t.h, 100, 8000)) return 'take.w and take.h: the size of the view, in pixels';
  if (!num(t.duration, 0.2, MAX_SECONDS)) return `take.duration: 0.2 to ${MAX_SECONDS} seconds`;
  if (t.glide != null && typeof t.glide !== 'boolean') return 'take.glide: true or false';
  const s = t.start;
  if (!s || typeof s !== 'object' || !cam(s.cam)) return 'take.start needs cam { p, q, f }';
  if (s.scenario != null && !KEY.test(String(s.scenario))) return 'take.start.scenario: a scenario id';
  if (s.layers != null && !layers(s.layers))
    return 'take.start.layers: { hide: [...], night, labels, mezzanine, fences }';
  if (s.narrow != null && typeof s.narrow !== 'boolean') return 'take.start.narrow: true or false';
  if (!text(s.view, 16) || !text(s.inside, 64) || !text(s.sel, 64))
    return 'take.start.view, inside and sel: a view, a room id and an item id';
  if (s.level != null && !num(s.level, -1000, 1000)) return 'take.start.level: a level in metres';
  if (!Array.isArray(t.events) || t.events.length > 100000) return 'take.events: a list of at most 100000';
  let last = 0;
  for (const e of t.events) {
    if (!e || typeof e !== 'object' || !num(e.t, 0, t.duration + 1) || e.t < last) return 'events go in time order';
    last = e.t;
    if (e.cam != null && !cam(e.cam)) return 'a camera event is { t, cam: { p, q, f } }';
    if (!text(e.cap)) return 'cap: a caption of at most 120 characters';
    // an event may be both (a take written by hand that moves the camera and switches something at once)
    if (e.act == null && e.cam) continue;
    if (!ACTS.has(e.act)) return `an event is a camera or an act: ${[...ACTS].join(', ')}`;
    if (
      !text(e.id, 64) ||
      (e.act === 'variant'
        ? !KEY.test(String(e.k)) || typeof e.v !== 'boolean'
        : !text(e.v, 16) || (e.act === 'layers' && !layers(e.state)))
    )
      return `a ${e.act} event has a wrong field`;
  }
  return null;
}

const metaFile = (dir, id) => path.join(dir, id + '.json');
/** A date a record may have: written as text, and of these centuries (the days it is kept are added to it). */
const isDate = d => typeof d === 'string' && Date.parse(d) > 0 && Date.parse(d) < Date.UTC(2200, 0, 1);
const read = f => {
  try {
    return parseJson(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};
const write = (dir, m) => writeAtomic(metaFile(dir, m.id), JSON.stringify(m));
const pad = n => String(n).padStart(2, '0');
const STATES = new Set(['queued', 'rendering', 'done', 'failed']);
/**
 * The record of the video `id` as the rest reads it. Its id is the name of its file, whatever the file says. A file
 * that is not a record (not JSON, no date or one out of the calendar, an unknown state) shows as a video that
 * failed, so the list still opens and the file can be deleted from it; nothing makes a video of it.
 */
const record = (dir, id) => {
  const f = metaFile(dir, id),
    m = read(f);
  if (m && typeof m === 'object' && !Array.isArray(m) && isDate(m.created) && STATES.has(m.state))
    return {
      ...m,
      id,
      duration: num(m.duration, 0, MAX_SECONDS) ? m.duration : 0,
      progress: num(m.progress, 0, 1) ? m.progress : 0,
    };
  try {
    return {
      id,
      created: fs.statSync(f).mtime.toISOString(),
      duration: m && num(m.duration, 0, MAX_SECONDS) ? m.duration : 0,
      state: 'failed',
      error: 'this file is not the record of a video',
    };
  } catch {
    return null;
  }
};

const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] != null).map(k => [k, o[k]]));
const camOf = c => ({ p: c.p, q: c.q, f: c.f });
const layersOf = s => ({
  ...pick(s, ['mezzanine', 'fences']),
  hide: s.hide,
  night: !!s.night,
  labels: s.labels !== false,
});
/** A take with the fields the replay reads and no other: what a page sent besides them is not kept. */
export function tidyTake(t) {
  const s = t.start;
  return {
    v: 1,
    w: t.w,
    h: t.h,
    duration: t.duration,
    ...pick(t, ['glide']),
    start: {
      ...pick(s, ['scenario', 'view', 'inside', 'level', 'sel', 'narrow']),
      ...(s.layers ? { layers: layersOf(s.layers) } : {}),
      cam: camOf(s.cam),
    },
    events: t.events.map(e => ({
      t: e.t,
      ...(e.cam ? { cam: camOf(e.cam) } : {}),
      ...pick(e, ['cap', 'act', 'id', 'k', 'v']),
      ...(e.act === 'layers' ? { state: layersOf(e.state) } : {}),
    })),
  };
}

/** Takes and videos older than 7 days go away, and so does a file left half made by a process that was killed. */
export function sweep(folder, now = Date.now()) {
  const dir = videosDir(folder);
  if (!fs.existsSync(dir)) return 0;
  let n = 0;
  for (const f of fs.readdirSync(dir)) {
    const m = f.match(/^(v[0-9]{8}-[0-9]{6}-[a-z0-9]{4})\.(json|mp4|mp4\.part\.mp4)$/);
    if (!m) continue;
    const meta = read(metaFile(dir, m[1])),
      // a file with no date of its own (not a record, or one out of the calendar) is as old as the file
      born = meta && isDate(meta.created) ? Date.parse(meta.created) : fs.statSync(path.join(dir, f)).mtimeMs;
    if (now - born > KEEP_DAYS * 86400000) {
      fs.rmSync(path.join(dir, f), { force: true });
      n++;
    }
  }
  return n;
}

/** The videos of a house, newest first, without their takes. */
export function listVideos(folder) {
  sweep(folder);
  const dir = videosDir(folder);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter(f => /^v[0-9]{8}-[0-9]{6}-[a-z0-9]{4}\.json$/.test(f))
    .map(f => record(dir, f.slice(0, -5)))
    .filter(Boolean)
    .map(({ take, ...m }) => ({
      ...m,
      expires: new Date(Date.parse(m.created) + KEEP_DAYS * 86400000).toISOString(),
      ...(m.state === 'done' ? { file: path.join(dir, m.id + '.mp4') } : {}),
    }))
    .sort((a, b) => (a.created < b.created ? 1 : -1));
}

/** Keeps a take to be made into a video: its id. `mine`: this process makes it now, the server's queue leaves it. */
export function addTake(folder, take, now = new Date(), { mine = false } = {}) {
  const bad = takeProblem(take);
  if (bad) throw fail(bad);
  take = tidyTake(take);
  const dir = videosDir(folder);
  fs.mkdirSync(dir, { recursive: true });
  const id = `v${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${Math.random().toString(36).slice(2, 6).padEnd(4, '0')}`;
  write(dir, {
    id,
    created: now.toISOString(),
    duration: take.duration,
    size: [take.w, take.h],
    scenario: take.start.scenario || null,
    state: mine ? 'rendering' : 'queued',
    ...(mine ? { pid: process.pid } : {}),
    progress: 0,
    take,
  });
  return id;
}

// the videos this process is making now
const making = new Set();
const pidRuns = pid => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};
/**
 * True while someone is making the video `v` (an entry of listVideos): this process, or another one (the server, or
 * the `video` command) that still runs and told its progress in the last 10 minutes. A take left `rendering` by a
 * process that died is not being made: the queue takes it again, and video-remove takes it away.
 */
export function beingMade(folder, v) {
  if (!v || v.state !== 'rendering') return false;
  if (making.has(v.id)) return true;
  if (v.pid === process.pid || !pidRuns(v.pid)) return false;
  try {
    return Date.now() - fs.statSync(metaFile(videosDir(folder), v.id)).mtimeMs < 600000;
  } catch {
    return false;
  }
}

/** Takes a video away: its take, its file and a file half made. False when there was none. */
export function removeVideo(folder, id) {
  if (!ID.test(id)) throw fail(`no video ${id}`, 404);
  const dir = videosDir(folder);
  let was = false;
  for (const f of [id + '.json', id + '.mp4', id + '.mp4.part.mp4']) {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) continue;
    was = true;
    try {
      fs.rmSync(p, { force: true });
    } catch (e) {
      // a file half made that ffmpeg still holds: whoever makes it sees the take gone, stops and takes it away
      if (!f.endsWith('.part.mp4')) throw e;
    }
  }
  return was;
}

export const videoFile = (folder, id) => (ID.test(id) ? path.join(videosDir(folder), id + '.mp4') : null);
const update = (folder, id, o) => {
  const dir = videosDir(folder),
    m = read(metaFile(dir, id));
  if (m) write(dir, { ...m, ...o });
  return !!m;
};

/** The page's viewport and pixel ratio for a take: its own size, drawn 1920 pixels on its long side (even sizes). */
export function frameSize(take, width = 1920) {
  const scale = Math.max(1, Math.min(3, width / Math.max(take.w, take.h)));
  return {
    viewport: { width: Math.round(take.w), height: Math.round(take.h) },
    scale,
    pixels: [Math.round((take.w * scale) / 2) * 2, Math.round((take.h * scale) / 2) * 2],
  };
}

/**
 * Gives ffmpeg the frames of a video, one at a time, and waits for it to end. `frame(i)` draws frame i and gives its
 * JPEG; `progress(i)`, every 15 frames, gives an error to stop with (the take was removed) or nothing. A stop (that
 * error, or the signal) closes ffmpeg's input and waits for it to let go of the half made file: one that does not
 * end by itself in `wait` milliseconds is ended. `ff` is the child process (the tests give one of their own).
 */
export async function feed(ff, { frames, frame, progress = () => null, signal, wait = STOP_WAIT }) {
  let said = '';
  ff.stderr.on('data', d => (said += d));
  const done = new Promise((ok, ko) => {
    ff.on('error', e => ko(fail(`ffmpeg did not run (${e.message}); install it or set FLOORPLAN3D_FFMPEG`, 500)));
    ff.on('close', c =>
      c === 0 ? ok() : ko(fail(`ffmpeg failed: ${said.trim().split('\n').slice(-2).join(' / ')}`, 500)),
    );
  });
  // ffmpeg may fail long before anyone waits for it (not installed, a bad build): the failure is kept, the frames
  // stop, and the video ends as failed instead of taking the process down
  let broke = false;
  done.catch(() => (broke = true));
  // a stop is heard also while the frames wait for ffmpeg to take the last one
  const aborted = () => !!(signal && signal.aborted),
    stopped = new Promise(ok => signal && signal.addEventListener('abort', ok, { once: true }));
  ff.stdin.on('error', () => {});
  let stop = null;
  try {
    for (let i = 0; i < frames && !broke && !stop; i++) {
      if (aborted()) break;
      const jpg = await frame(i);
      if (broke) break;
      if (!ff.stdin.write(jpg)) await Promise.race([once(ff.stdin, 'drain'), done.catch(() => {}), stopped]);
      if (i % 15 === 0) stop = progress(i) || null;
    }
  } finally {
    ff.stdin.end();
  }
  // also when the stop came with the last frame: it is a stop all the same, not a video to wait for
  if (!stop && !broke && aborted()) stop = fail('stopped', 499);
  // nor is one that comes after it, while ffmpeg writes the end of the file (a failure of ffmpeg is thrown here)
  if (!stop && (await Promise.race([done, stopped.then(() => true)]))) stop = fail('stopped', 499);
  // stopped: ffmpeg lets go of the half made file before it is taken away. It ends by itself when its input
  // closes; one that does not (stuck on a disk, a build that hangs) is ended, or the stop would never return
  // and no later video would be made
  if (stop) {
    const end = setTimeout(() => ff.kill('SIGKILL'), wait);
    await done.catch(() => {});
    clearTimeout(end);
    throw stop;
  }
}

/**
 * Makes the video of a take: plays it back in the 3D page frame by frame and pipes the frames into ffmpeg (H.264,
 * quality 18). `onProgress(0..1)`. A video that fails keeps its error in its record.
 */
export async function renderVideo({ house, id, config = readConfig(), onProgress = () => {}, signal } = {}) {
  const entry = pickHouse(config, house),
    dir = videosDir(entry.folder),
    meta = read(metaFile(dir, id));
  if (!meta || !meta.take) {
    // a record that waits with no take would wait for ever: it ends as failed
    if (meta && meta.state !== 'done') update(entry.folder, id, { state: 'failed', error: 'its take is missing' });
    throw fail(`no take ${id}`, 404);
  }
  if (making.has(id)) throw fail(`${id} is being made already`, 409);
  const take = meta.take,
    n = Math.max(1, Math.ceil(take.duration * FPS)),
    size = frameSize(take),
    out = path.join(dir, id + '.mp4'),
    tmp = out + '.part.mp4';
  making.add(id);
  update(entry.folder, id, { state: 'rendering', pid: process.pid, progress: 0, error: null });
  try {
    await withPage({ house: entry.id, config, size: size.viewport, scale: size.scale }, async (p, base) => {
      const q = new URLSearchParams({ replay: '1', ...(take.start.scenario ? { scenario: take.start.scenario } : {}) });
      await p.goto(`${base}3d.html?${q}`);
      await ready(p, '3d');
      await p.evaluate(t => window.floorplan3d.replay.start(t), take);
      const bin = process.env.FLOORPLAN3D_FFMPEG || config.ffmpeg || readConfig().ffmpeg || 'ffmpeg';
      const ff = spawn(
        bin,
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-y',
          '-f',
          'image2pipe',
          '-framerate',
          String(FPS),
          '-c:v',
          'mjpeg',
          '-i',
          '-',
          '-c:v',
          'libx264',
          '-preset',
          'medium',
          '-crf',
          '18',
          '-pix_fmt',
          'yuv420p',
          '-vf',
          'scale=trunc(iw/2)*2:trunc(ih/2)*2',
          '-movflags',
          '+faststart',
          tmp,
        ],
        { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] },
      );
      await feed(ff, {
        frames: n,
        signal,
        frame: async i => {
          await p.evaluate(t => window.floorplan3d.replay.frame(t), i / FPS);
          return p.screenshot({ type: 'jpeg', quality: 92 });
        },
        progress: i => {
          const pr = Math.round((i / n) * 100) / 100;
          // the take was deleted meanwhile: nothing left to make
          if (!update(entry.folder, id, { progress: pr })) return fail(`${id} was removed`, 499);
          onProgress(pr);
          return null;
        },
      });
    });
    fs.renameSync(tmp, out);
    update(entry.folder, id, {
      state: 'done',
      progress: 1,
      pixels: size.pixels,
      bytes: fs.statSync(out).size,
      finished: new Date().toISOString(),
    });
    return out;
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    update(entry.folder, id, { state: 'failed', error: String(e.message).slice(0, 300) });
    throw e;
  } finally {
    making.delete(id);
  }
}

/**
 * The queue the server keeps: one video made at a time. `add(house)` looks again for takes waiting in that house
 * (a take left half made when the server stopped starts again). `make` is what makes one video (renderVideo).
 */
export function videoQueue({ config: cfg, again = 60000, make = renderVideo }) {
  let running = false,
    stopped = false,
    current = null; // the video being made: { id, ctl, done }
  const waiting = new Set(),
    later = new Map(); // houses to look at again: house -> timer
  const ctl = new AbortController();
  // a take another process is making is looked at again after a while: that process may die and leave it half made
  const lookAgain = house => {
    if (stopped || later.has(house)) return;
    const t = setTimeout(() => {
      later.delete(house);
      waiting.add(house);
      next();
    }, again);
    t.unref();
    later.set(house, t);
  };
  // nothing waits for the queue's turns: an error in one is said and the queue goes on to the houses that wait
  // (the one whose turn broke is no longer among them), the server with it
  const next = () =>
    turn().catch(e => {
      running = false;
      current = null;
      console.error('[ai-floorplan-3d] video queue:', e.message);
      if (!stopped) setImmediate(next);
    });
  async function turn() {
    if (running || stopped) return;
    const house = waiting.values().next().value;
    if (!house) return;
    waiting.delete(house);
    let entry;
    try {
      entry = pickHouse(cfg(), house);
    } catch {
      return next();
    }
    // a take another process is making (the video command, another server) is left to it
    const all = listVideos(entry.folder),
      theirs = all.filter(v => v.state === 'rendering' && beingMade(entry.folder, v)),
      todo = all
        .filter(v => v.state === 'queued' || (v.state === 'rendering' && !theirs.includes(v)))
        .sort((a, b) => (a.created < b.created ? -1 : 1));
    if (theirs.length) lookAgain(house);
    if (!todo.length) return next();
    running = true;
    const job = { id: todo[0].id, ctl: new AbortController() },
      halt = () => job.ctl.abort();
    ctl.signal.addEventListener('abort', halt);
    current = job;
    job.done = make({ house, id: job.id, config: cfg(), signal: job.ctl.signal }).catch(e => {
      if (!stopped && !job.ctl.signal.aborted) console.error('[ai-floorplan-3d] video', job.id, e.message);
    });
    try {
      await job.done;
    } finally {
      running = false;
      current = null;
      ctl.signal.removeEventListener('abort', halt);
    }
    // whatever went wrong, a take is tried once: one still waiting after its turn ends as failed, or the queue
    // would take it again and again and never reach the next
    const after = stopped ? null : listVideos(entry.folder).find(v => v.id === job.id);
    if (after && (after.state === 'queued' || (after.state === 'rendering' && !beingMade(entry.folder, after))))
      update(entry.folder, job.id, { state: 'failed', error: 'it could not be made' });
    if (todo.length > 1) waiting.add(house);
    setImmediate(next);
  }
  return {
    add(house) {
      waiting.add(house);
      setImmediate(next);
    },
    /** Stops the video `id` if it is being made: resolves once it has stopped. */
    cancel(id) {
      if (!current || current.id !== id) return Promise.resolve();
      current.ctl.abort();
      return current.done;
    },
    stop() {
      stopped = true;
      for (const t of later.values()) clearTimeout(t);
      later.clear();
      ctl.abort();
    },
  };
}
