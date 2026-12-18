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
import { fail, readConfig, pickHouse } from './house.js';
import { withPage, ready } from './render.js';

export const KEEP_DAYS = 7;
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
  s.hide.every(k => typeof k === 'string' && KEY.test(k));

/** What is wrong with a take, or null: { w, h, duration, start: { scenario, view, layers, cam, ... }, events }. */
export function takeProblem(t) {
  if (!t || typeof t !== 'object') return 'send { take }';
  if (!num(t.w, 100, 8000) || !num(t.h, 100, 8000)) return 'take.w and take.h: the size of the view, in pixels';
  if (!num(t.duration, 0.2, MAX_SECONDS)) return `take.duration: 0.2 to ${MAX_SECONDS} seconds`;
  if (t.glide != null && typeof t.glide !== 'boolean') return 'take.glide: true or false';
  const s = t.start;
  if (!s || typeof s !== 'object' || !cam(s.cam)) return 'take.start needs cam { p, q, f }';
  if (s.scenario != null && !KEY.test(String(s.scenario))) return 'take.start.scenario: a scenario id';
  if (s.layers != null && !layers(s.layers)) return 'take.start.layers: { hide: [...], night, labels }';
  if (!Array.isArray(t.events) || t.events.length > 100000) return 'take.events: a list of at most 100000';
  let last = 0;
  for (const e of t.events) {
    if (!e || typeof e !== 'object' || !num(e.t, 0, t.duration + 1) || e.t < last) return 'events go in time order';
    last = e.t;
    if (e.cam) {
      if (!cam(e.cam)) return 'a camera event is { t, cam: { p, q, f } }';
    } else if (!ACTS.has(e.act)) return `an event is a camera or an act: ${[...ACTS].join(', ')}`;
    else if (
      !text(e.cap) ||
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
const read = f => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};
const write = (dir, m) => {
  const f = metaFile(dir, m.id),
    tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(m));
  fs.renameSync(tmp, f);
};
const pad = n => String(n).padStart(2, '0');

/** Takes and videos older than 7 days go away. */
export function sweep(folder, now = Date.now()) {
  const dir = videosDir(folder);
  if (!fs.existsSync(dir)) return 0;
  let n = 0;
  for (const f of fs.readdirSync(dir)) {
    const m = f.match(/^(v[0-9]{8}-[0-9]{6}-[a-z0-9]{4})\.(json|mp4)$/);
    if (!m) continue;
    const meta = read(metaFile(dir, m[1])),
      born = Date.parse(meta && meta.created) || fs.statSync(path.join(dir, f)).mtimeMs;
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
    .map(f => read(path.join(dir, f)))
    .filter(Boolean)
    .map(({ take, ...m }) => ({
      ...m,
      expires: new Date(Date.parse(m.created) + KEEP_DAYS * 86400000).toISOString(),
      ...(m.state === 'done' ? { file: path.join(dir, m.id + '.mp4') } : {}),
    }))
    .sort((a, b) => (a.created < b.created ? 1 : -1));
}

/** Keeps a take to be made into a video: its id. */
export function addTake(folder, take, now = new Date()) {
  const bad = takeProblem(take);
  if (bad) throw fail(bad);
  const dir = videosDir(folder);
  fs.mkdirSync(dir, { recursive: true });
  const id = `v${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${Math.random().toString(36).slice(2, 6).padEnd(4, '0')}`;
  write(dir, {
    id,
    created: now.toISOString(),
    duration: take.duration,
    size: [take.w, take.h],
    scenario: take.start.scenario || null,
    state: 'queued',
    progress: 0,
    take,
  });
  return id;
}

/** Takes a video away: its take, its file and a file half made. False when there was none. */
export function removeVideo(folder, id) {
  if (!ID.test(id)) throw fail(`no video ${id}`, 404);
  const dir = videosDir(folder);
  let was = false;
  for (const f of [id + '.json', id + '.mp4', id + '.mp4.part.mp4']) {
    const p = path.join(dir, f);
    if (fs.existsSync(p)) {
      fs.rmSync(p, { force: true });
      was = true;
    }
  }
  return was;
}

export const videoFile = (folder, id) => (ID.test(id) ? path.join(videosDir(folder), id + '.mp4') : null);
const update = (folder, id, o) => {
  const dir = videosDir(folder),
    m = read(metaFile(dir, id));
  if (m) write(dir, { ...m, ...o });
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
 * Makes the video of a take: plays it back in the 3D page frame by frame and pipes the frames into ffmpeg (H.264,
 * quality 18). `onProgress(0..1)`. A video that fails keeps its error in its record.
 */
export async function renderVideo({ house, id, config = readConfig(), onProgress = () => {}, signal } = {}) {
  const entry = pickHouse(config, house),
    dir = videosDir(entry.folder),
    meta = read(metaFile(dir, id));
  if (!meta || !meta.take) throw fail(`no take ${id}`, 404);
  const take = meta.take,
    n = Math.max(1, Math.ceil(take.duration * FPS)),
    size = frameSize(take),
    out = path.join(dir, id + '.mp4'),
    tmp = out + '.part.mp4';
  update(entry.folder, id, { state: 'rendering', progress: 0, error: null });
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
      let said = '';
      ff.stderr.on('data', d => (said += d));
      const done = new Promise((ok, ko) => {
        ff.on('error', e => ko(fail(`ffmpeg did not run (${e.message}); install it or set FLOORPLAN3D_FFMPEG`, 500)));
        ff.on('close', c =>
          c === 0 ? ok() : ko(fail(`ffmpeg failed: ${said.trim().split('\n').slice(-2).join(' / ')}`, 500)),
        );
      });
      ff.stdin.on('error', () => {});
      let stop = null;
      try {
        for (let i = 0; i < n; i++) {
          if (signal && signal.aborted) {
            stop = fail('stopped', 499);
            break;
          }
          await p.evaluate(t => window.floorplan3d.replay.frame(t), i / FPS);
          const jpg = await p.screenshot({ type: 'jpeg', quality: 92 });
          if (!ff.stdin.write(jpg)) await Promise.race([once(ff.stdin, 'drain'), done]);
          if (i % 15 === 0) {
            const pr = Math.round((i / n) * 100) / 100;
            update(entry.folder, id, { progress: pr });
            onProgress(pr);
          }
        }
      } finally {
        ff.stdin.end();
      }
      // stopped: ffmpeg lets go of the half made file before it is taken away
      if (stop) {
        await done.catch(() => {});
        throw stop;
      }
      await done;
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
    update(entry.folder, id, { state: 'failed', error: e.message.slice(0, 300) });
    throw e;
  }
}

/**
 * The queue the server keeps: one video made at a time. `add(house)` looks again for takes waiting in that house
 * (a take left half made when the server stopped starts again).
 */
export function videoQueue({ config: cfg }) {
  let running = false,
    stopped = false,
    current = null; // the video being made: { id, ctl, done }
  const waiting = new Set();
  const ctl = new AbortController();
  async function next() {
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
    const todo = listVideos(entry.folder)
      .filter(v => v.state === 'queued' || v.state === 'rendering')
      .sort((a, b) => (a.created < b.created ? -1 : 1));
    if (!todo.length) return next();
    running = true;
    const job = { id: todo[0].id, ctl: new AbortController() },
      halt = () => job.ctl.abort();
    ctl.signal.addEventListener('abort', halt);
    current = job;
    job.done = renderVideo({ house, id: job.id, config: cfg(), signal: job.ctl.signal }).catch(e => {
      if (!stopped && !job.ctl.signal.aborted) console.error('[ai-floorplan-3d] video', job.id, e.message);
    });
    try {
      await job.done;
    } finally {
      running = false;
      current = null;
      ctl.signal.removeEventListener('abort', halt);
    }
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
      ctl.abort();
    },
  };
}
