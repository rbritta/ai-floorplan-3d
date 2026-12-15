// Photos of a house: the catalog (photos/photos.json), importing images, pulling frames from video, thumbnails.
// Which room a photo shows lives on the item (`photos: [...]`), not here: the catalog keeps source and description.
// The description is what saves tokens: whoever looked at the photo writes what it shows, and the next AI reads the text.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fail, readConfig } from './house.js';

export const PHOTO_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;
const IMAGE = /\.(jpe?g|png|webp|bmp|tiff?|heic|avif)$/i;

const photoDir = folder => path.join(folder, 'photos');
const catalogFile = folder => path.join(photoDir(folder), 'photos.json');

/** Catalog: { format, photos: { id: { file, source, description, tags } } }. Without the file, it is built from the folder. */
export function readCatalog(folder) {
  const f = catalogFile(folder);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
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
export function writeCatalog(folder, cat) {
  fs.mkdirSync(photoDir(folder), { recursive: true });
  const f = catalogFile(folder),
    tmp = f + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cat, null, 1) + '\n');
  fs.renameSync(tmp, f);
}
export const photoFile = (folder, cat, id) => {
  const f = cat.photos[id];
  if (!f) throw fail(`no photo ${id}`, 404);
  return path.join(photoDir(folder), f.file);
};
export const thumbnail = (folder, id) => path.join(photoDir(folder), 'thumbs', id + '.jpg');

/** { photoId: [item ids] } from the items of a scenario. */
export function whereShown(items) {
  const m = {};
  for (const r of items) for (const f of r.photos || []) (m[f] = m[f] || []).push(r.id);
  return m;
}

// ---------- ffmpeg ----------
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
    p.on('close', c => (c === 0 ? ok(err) : ko(fail(`ffmpeg exited with ${c}: ${err.slice(-400)}`, 500))));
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
  for (const id of Object.keys(cat.photos)) {
    const m = id.match(new RegExp(`^${prefix}-(\\d+)$`));
    if (m) n = Math.max(n, Number(m[1]));
  }
  return () => `${prefix}-${String(++n).padStart(2, '0')}`;
}

/**
 * Brings images into the house: each becomes a JPEG (longest side up to 1920), gets a thumbnail and enters the catalog.
 * `sources` = files or folders. Returns the new ids.
 */
export async function importPhotos(folder, sources, { prefix = 'f', source = '', sourceOf = null } = {}) {
  if (!PHOTO_ID.test(prefix)) throw fail('prefix: lowercase letters, digits and hyphens');
  const files = [];
  for (const f of sources) {
    if (!fs.existsSync(f)) throw fail(`${f} does not exist`, 404);
    if (fs.statSync(f).isDirectory())
      for (const g of fs.readdirSync(f).sort()) {
        if (IMAGE.test(g)) files.push(path.join(f, g));
      }
    else files.push(f);
  }
  const cat = readCatalog(folder),
    next = nextId(cat, prefix),
    added = [];
  fs.mkdirSync(path.join(photoDir(folder), 'thumbs'), { recursive: true });
  for (const [i, f] of files.entries()) {
    const id = next(),
      dest = path.join(photoDir(folder), id + '.jpg');
    await toJpeg(f, dest, 1920);
    await toJpeg(dest, thumbnail(folder, id), 240);
    cat.photos[id] = {
      file: id + '.jpg',
      source: sourceOf ? sourceOf(f, i) : source || path.basename(f),
      description: '',
      tags: [],
    };
    added.push(id);
  }
  writeCatalog(folder, cat);
  return added;
}

/**
 * Frames of a video. `scenes` (0 to 1) takes one frame per scene change; otherwise one every `every` seconds.
 * Each frame becomes a photo with the source "video <name> mm:ss".
 */
export async function frames(folder, video, { every = 2, scenes = null, prefix = 'v', max = 80 } = {}) {
  if (!fs.existsSync(video)) throw fail(`${video} does not exist`, 404);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-frames-'));
  try {
    const vf = scenes != null ? `select='gt(scene,${Number(scenes)})',showinfo` : `fps=1/${Number(every)},showinfo`;
    const log = await ffmpeg(
      ['-i', video, '-vf', vf, '-fps_mode', 'vfr', '-frames:v', String(max), '-q:v', '3', path.join(tmp, 'q%04d.jpg')],
      { stderr: true },
    );
    const times = [...log.matchAll(/pts_time:([\d.]+)/g)].map(m => Number(m[1]));
    const files = fs
      .readdirSync(tmp)
      .filter(f => f.endsWith('.jpg'))
      .sort()
      .map(f => path.join(tmp, f));
    const mmss = t => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    return await importPhotos(folder, files, {
      prefix,
      sourceOf: (_f, i) => `video ${path.basename(video)} ${times[i] != null ? mmss(times[i]) : ''}`.trim(),
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
