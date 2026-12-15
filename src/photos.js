// Photos of a house: the catalog (photos/photos.json), importing images, pulling frames from video, thumbnails.
// Which room a photo shows lives on the item (`photos: [...]`), not here: the catalog keeps file, source and description.
// The description is what saves tokens: whoever looked at the photo writes what it shows, and the next AI reads the text.
// The catalog has the same lock and history as a scenario (history/_photos/).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fail, readConfig, readJson, writeJson, withLock, historyOf } from './house.js';
import { isInnerPath } from './core.js';

export const PHOTO_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;
const IMAGE = /\.(jpe?g|png|webp|bmp|tiff?|heic|heif|avif)$/i,
  VIDEO = /\.(mp4|mov|m4v|avi|mkv|webm|3gp)$/i;

const photoDir = folder => path.join(folder, 'photos');
const catalogFile = folder => path.join(photoDir(folder), 'photos.json');
const history = folder => historyOf(path.join(folder, 'history', '_photos'));

/** Catalog: { format, photos: { id: { file, source, description, tags } } }. Without the file, it is built from the folder. */
export function readCatalog(folder) {
  const f = catalogFile(folder);
  if (fs.existsSync(f)) return readJson(f);
  const d = photoDir(folder),
    photos = {};
  if (fs.existsSync(d))
    for (const n of fs
      .readdirSync(d)
      .filter(n => /\.jpe?g$/i.test(n))
      .sort())
      photos[n.replace(/\.jpe?g$/i, '')] = { file: n, source: '', description: '', tags: [] };
  return { format: 1, photos };
}

/**
 * Changes the catalog in a synchronous function, keeping the previous one in history/_photos/. The catalog has a
 * version like a scenario: `ifVersion` refuses if it moved on (409), `note` says why.
 */
export function changeCatalog(folder, change, { ifVersion = null, note = null, origin = 'cli' } = {}) {
  return withLock(catalogFile(folder), () => {
    const cat = readCatalog(folder),
      before = JSON.stringify(cat),
      version = cat.version || 0;
    if (ifVersion != null && version !== ifVersion)
      throw fail(`the photo catalog changed (version ${version}, you had ${ifVersion})`, 409);
    const r = change(cat);
    if (JSON.stringify(cat) === before) return { version, changed: false, r };
    const old = JSON.parse(before);
    if (fs.existsSync(catalogFile(folder)))
      history(folder).keep(old, { origin: old.origin, always: true, version: old.version || 0 });
    cat.version = version + 1;
    cat.updated = new Date().toISOString();
    cat.origin = origin;
    if (note) cat.note = String(note).slice(0, 200);
    else delete cat.note;
    writeJson(catalogFile(folder), cat);
    return { version: cat.version, changed: true, r };
  });
}
export const catalogHistoryEntries = (folder, limit) => history(folder).entries(limit);
export function restoreCatalog(folder, file, { ifVersion = null, note = null } = {}) {
  if (!file) throw fail('restore photos <version>: a file name or v<number> (see history photos)');
  const old = history(folder).read(file);
  return changeCatalog(
    folder,
    cat => {
      cat.photos = old.photos;
    },
    { ifVersion, origin: 'restore', note: `back to version ${old.version ?? '?'}` + (note ? `: ${note}` : '') },
  );
}

/** The image of a photo. A `file` that would leave photos/ is refused. */
export const photoFile = (folder, cat, id) => {
  const f = cat.photos[id];
  if (!f) throw fail(`no photo ${id}`, 404);
  const name = f.file || id + '.jpg';
  if (!isInnerPath(name)) throw fail(`photo ${id}: its file "${name}" is not inside photos/`);
  return path.join(photoDir(folder), name);
};
export const thumbnail = (folder, id) => path.join(photoDir(folder), 'thumbs', id + '.jpg');

/** { photoId: [item ids] } from the items of a scenario. */
export function whereShown(items) {
  const m = {};
  for (const r of items) for (const f of r.photos || []) (m[f] = m[f] || []).push(r.id);
  return m;
}

// ---------- ffmpeg ----------
/**
 * The option that keeps a variable frame rate: -fps_mode from FFmpeg 5.1, -vsync before it (Ubuntu 22.04 has 4.4).
 * Asked once per process.
 */
let vfr = null;
async function variableRate() {
  if (vfr) return vfr;
  const bin = process.env.FLOORPLAN3D_FFMPEG || readConfig().ffmpeg || 'ffmpeg';
  const out = await new Promise(ok => {
    const p = spawn(bin, ['-version'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let t = '';
    p.stdout.on('data', d => (t += d));
    p.on('error', () => ok(''));
    p.on('close', () => ok(t));
  });
  const m = out.match(/version n?(\d+)\.(\d+)/);
  // a build without a number (a git snapshot) is recent
  vfr = m && (Number(m[1]) < 5 || (Number(m[1]) === 5 && Number(m[2]) < 1)) ? ['-vsync', 'vfr'] : ['-fps_mode', 'vfr'];
  return vfr;
}

export function ffmpeg(args, { stderr = false } = {}) {
  const bin = process.env.FLOORPLAN3D_FFMPEG || readConfig().ffmpeg || 'ffmpeg';
  return new Promise((ok, ko) => {
    const p = spawn(bin, ['-hide_banner', '-loglevel', stderr ? 'info' : 'error', '-y', ...args], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let err = '';
    p.stderr.on('data', d => {
      err += d;
    });
    p.on('error', e => ko(fail(`ffmpeg did not run (${e.message}); install it or set FLOORPLAN3D_FFMPEG`, 500)));
    p.on('close', c => {
      if (c === 0) return ok(err);
      // Windows gives the exit code unsigned (3199971767 is -1094995529, "invalid data"); the message is in the
      // last lines, and the lines that say "Error" are the ones that matter
      const code = c > 0x7fffffff ? c - 2 ** 32 : c,
        lines = err.split(/\r?\n/).filter(Boolean),
        said = lines.filter(l => /error|invalid|no such|not found|unknown/i.test(l));
      ko(fail(`ffmpeg failed (${code}): ${(said.length ? said : lines).slice(-3).join(' / ') || 'no message'}`, 500));
    });
  });
}
const toJpeg = (from, to, side) =>
  ffmpeg([
    '-i',
    from,
    '-frames:v',
    '1',
    '-q:v',
    '3',
    '-vf',
    `scale='if(gt(iw,ih),min(${side},iw),-2)':'if(gt(iw,ih),-2,min(${side},ih))'`,
    to,
  ]);

function nextId(cat, prefix) {
  let n = 0;
  const re = new RegExp(`^${prefix}-(\\d+)$`);
  for (const id of Object.keys(cat.photos)) {
    const m = id.match(re);
    if (m) n = Math.max(n, Number(m[1]));
  }
  return () => `${prefix}-${String(++n).padStart(2, '0')}`;
}

const sha1 = file => createHash('sha1').update(fs.readFileSync(file)).digest('hex');

/**
 * Brings images into the house: each becomes a JPEG (longest side up to 1920), gets a thumbnail and enters the catalog
 * with the SHA-1 of the original, so the same image imported again is skipped. `sources` = files or folders.
 * The source note keeps the original file name. A file that fails is skipped and reported; the others go in.
 * Conversion happens under temporary names; ids are given under the catalog lock, so two imports never collide.
 * Returns { imported: [{ id, from }], skipped: [{ from, why, id? }] }.
 */
export async function importPhotos(folder, sources, { prefix = 'f', source = '', sourceOf = null, guard = {} } = {}) {
  if (!PHOTO_ID.test(prefix)) throw fail('prefix: lowercase letters, digits and hyphens');
  const files = [],
    skipped = [];
  for (const f of sources) {
    if (!fs.existsSync(f)) throw fail(`${f} does not exist`, 404);
    if (fs.statSync(f).isDirectory())
      for (const g of fs.readdirSync(f).sort()) {
        const full = path.join(f, g);
        if (IMAGE.test(g)) files.push(full);
        else if (fs.statSync(full).isFile())
          skipped.push({ from: full, why: VIDEO.test(g) ? 'a video: frames pulls photos from it' : 'not an image' });
      }
    else files.push(f);
  }
  if (!files.length) {
    if (skipped.length) return { imported: [], skipped };
    throw fail('no image to import');
  }
  const dir = photoDir(folder);
  fs.mkdirSync(path.join(dir, 'thumbs'), { recursive: true });
  const work = fs.mkdtempSync(path.join(folder, 'photos-import-')),
    ready = [];
  try {
    const known = new Map(Object.entries(readCatalog(folder).photos).map(([id, p]) => [p.sha1, id]));
    for (const [i, f] of files.entries()) {
      let hash;
      try {
        hash = sha1(f);
      } catch (e) {
        skipped.push({ from: f, why: e.message });
        continue;
      }
      if (known.has(hash)) {
        skipped.push({ from: f, why: `already ${known.get(hash)}`, id: known.get(hash) });
        continue;
      }
      known.set(hash, `(${path.basename(f)})`);
      const big = path.join(work, `${i}.jpg`),
        small = path.join(work, `${i}-thumb.jpg`);
      try {
        await toJpeg(f, big, 1920);
        await toJpeg(big, small, 240);
      } catch (e) {
        if (e.status !== 500 || /did not run/.test(e.message)) throw e; // no ffmpeg at all: nothing would go in
        skipped.push({ from: f, why: e.message.split('\n')[0] });
        continue;
      }
      const note = sourceOf ? sourceOf(f, i) : [source, path.basename(f)].filter(Boolean).join(' · ');
      ready.push({ from: f, big, small, note, hash });
    }
    if (!ready.length) return { imported: [], skipped };
    const { r, version } = changeCatalog(
      folder,
      cat => {
        const next = nextId(cat, prefix);
        return ready.map(x => {
          let id = next();
          while (cat.photos[id] || fs.existsSync(path.join(dir, id + '.jpg'))) id = next();
          fs.renameSync(x.big, path.join(dir, id + '.jpg'));
          fs.renameSync(x.small, thumbnail(folder, id));
          cat.photos[id] = { file: id + '.jpg', source: x.note, description: '', tags: [], sha1: x.hash };
          return { id, from: x.from };
        });
      },
      guard,
    );
    return { imported: r, skipped, version };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/**
 * Frames of a video. `scenes` (0 to 1) takes the first frame and one per scene change; otherwise one every `every` seconds.
 * Each frame becomes a photo with the source "video <name> mm:ss". Returns what importPhotos returns.
 */
export async function frames(folder, video, { every = 2, scenes = null, prefix = 'v', max = 80, guard = {} } = {}) {
  if (!fs.existsSync(video)) throw fail(`${video} does not exist`, 404);
  if (scenes != null && !(scenes > 0 && scenes < 1)) throw fail('--scenes goes from 0 to 1 (e.g. 0.3)');
  if (scenes == null && !(every > 0)) throw fail('--every is a number of seconds above 0');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-frames-'));
  try {
    const vf =
      scenes != null ? `select='eq(n\\,0)+gt(scene\\,${Number(scenes)})',showinfo` : `fps=1/${Number(every)},showinfo`;
    const log = await ffmpeg(
      [
        '-i',
        video,
        '-vf',
        vf,
        ...(await variableRate()),
        '-frames:v',
        String(max),
        '-q:v',
        '3',
        path.join(tmp, 'q%04d.jpg'),
      ],
      { stderr: true },
    );
    const times = [...log.matchAll(/pts_time:([\d.]+)/g)].map(m => Number(m[1])),
      d = log.match(/Duration: (\d+):(\d+):([\d.]+)/),
      duration = d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : null;
    const files = fs
      .readdirSync(tmp)
      .filter(f => f.endsWith('.jpg'))
      .sort()
      .map(f => path.join(tmp, f));
    if (!files.length) throw fail('no frame came out of the video');
    const mmss = t => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const r = await importPhotos(folder, files, {
      prefix,
      guard,
      sourceOf: (_f, i) => `video ${path.basename(video)} ${times[i] != null ? mmss(times[i]) : ''}`.trim(),
    });
    // stopped by --max with video left: say where, so the rest is not lost without anyone knowing
    const last = times.length ? times[times.length - 1] : null;
    if (files.length >= max && duration != null && last != null && duration - last > (scenes != null ? 1 : every))
      r.stopped = { at: mmss(last), of: mmss(duration), max };
    return r;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
