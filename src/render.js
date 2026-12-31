// The "eyes" of ai-floorplan-3d: pictures of the 3D view and of the plan, contact sheets, and room-versus-photo comparisons.
// Everything comes out as one JPEG: the cheap way for an AI to look at many things at once.
// Uses playwright-core with the installed Chrome: FLOORPLAN3D_PLAYWRIGHT or "playwright" in config.local.json say where it is.
/* global window, document -- the functions given to page.evaluate run in the page */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { readConfig, open, fail, pickHouse } from './house.js';
import { createServer } from './server.js';
import { esc, levels, isMezzanine, isObject, isRoom, isOutdoor } from './core.js';
import { LAYERS, layerOf } from './furniture.js';
import { GUIDES } from '../app/guides.js';

// On Windows, Chrome 153 and later ask the system, each time they start on a new profile, whether the account's
// password is blank. Windows counts that question as a failed logon, and ten of them lock the account. A profile whose
// "Local State" already holds the answer is not asked, so on Windows the browser starts on a temporary one that does.
const ANSWERED = '{"password_manager":{"os_password_blank":false,"os_password_last_changed":"9223372036854775807"}}';

// Each profile names the process that made it. A process killed before its browser closed leaves the profile behind, ten
// megabytes or more of it, and no one clears the temporary folder of Windows: the next start removes it.
const PROFILE = 'floorplan3d-chrome-',
  OWNER = 'floorplan3d.pid',
  // a profile that names no process (one of version 0.5.0, or one being made right now) is left over after a day
  PROFILE_STALE = 86400000;
const runs = pid => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM'; // it exists, it is just not ours to signal
  }
};
// Chrome lets go of its files a moment after the browser is gone, hence the retries; what stays goes at a later start
const drop = dir =>
  fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => {});

/** Removes the profiles in `tmp` whose process is gone. Answers with the folders it took for left behind. */
export async function sweepProfiles(tmp = os.tmpdir(), now = Date.now()) {
  let names;
  try {
    names = fs.readdirSync(tmp);
  } catch {
    return [];
  }
  const left = names
    .filter(name => name.startsWith(PROFILE))
    .map(name => path.join(tmp, name))
    .filter(dir => {
      try {
        const pid = Number(fs.readFileSync(path.join(dir, OWNER), 'utf8'));
        if (Number.isInteger(pid) && pid > 0) return !runs(pid);
      } catch {
        // no process named in it: its age says
      }
      try {
        return now - fs.statSync(dir).mtimeMs > PROFILE_STALE;
      } catch {
        return false;
      }
    });
  await Promise.all(left.map(drop));
  return left;
}

/** Starts the browser. On Windows, on a temporary profile Chrome asks Windows nothing about, removed when it closes. */
async function start(chromium, options) {
  if (process.platform !== 'win32') return chromium.launch(options);
  sweepProfiles();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), PROFILE));
  let context;
  try {
    fs.writeFileSync(path.join(dir, OWNER), String(process.pid));
    fs.writeFileSync(path.join(dir, 'Local State'), ANSWERED);
    context = await chromium.launchPersistentContext(dir, options);
  } catch (e) {
    await drop(dir);
    throw e;
  }
  const b = context.browser();
  if (b) {
    b.on('disconnected', () => drop(dir));
    return b;
  }
  // a playwright-core too old to give the browser of a profile: the plain start, which Chrome does ask about
  await context.close();
  await drop(dir);
  return chromium.launch(options);
}

/** The playwright-core the CI tests: the README and the two workflows name the same one (a test compares them). */
export const PLAYWRIGHT = '1.63.0';

/** Chrome through playwright-core: the one FLOORPLAN3D_CHROME (or "chrome" in the config) names, else Chrome, else Edge. */
export async function browser() {
  const cfg = readConfig(),
    where = process.env.FLOORPLAN3D_PLAYWRIGHT || cfg.playwright || 'playwright-core',
    exe = process.env.FLOORPLAN3D_CHROME || cfg.chrome || null;
  let chromium;
  try {
    ({ chromium } = createRequire(import.meta.url)(where));
  } catch {
    throw fail(
      `playwright-core was not found (${where}). Install it where ai-floorplan-3d is: "npm i playwright-core@${PLAYWRIGHT}" in ` +
        'the project that has it (-g when it was installed with -g, --no-save in a clone), or point ' +
        'FLOORPLAN3D_PLAYWRIGHT (or "playwright" in config.local.json) to it.',
      500,
    );
  }
  const args = ['--use-gl=angle', '--enable-unsafe-swiftshader', '--allow-file-access-from-files'];
  let first = null;
  for (const how of exe ? [{ executablePath: exe }] : [{ channel: 'chrome' }, { channel: 'msedge' }])
    try {
      return await start(chromium, { ...how, args });
    } catch (e) {
      first = first || e;
    }
  throw fail(
    `${exe ? exe : 'Chrome or Edge'} did not start (${first.message.split('\n')[0]}). Install Google Chrome, ` +
      'or point FLOORPLAN3D_CHROME (or "chrome" in config.local.json) to a Chrome or Chromium executable.',
    500,
  );
}
const shot = (p, f) =>
  /\.jpe?g$/i.test(f)
    ? p.screenshot({ path: f, type: 'jpeg', quality: 85, fullPage: true })
    : p.screenshot({ path: f, fullPage: true });
/** Where an image goes when --out is not given: renders/ in the house folder. */
export const defaultOut = (folder, name) => path.join(folder, 'renders', name);

/** Corners `render --inside` can look from. */
export const CORNERS = ['x-y-', 'x+y-', 'x-y+', 'x+y+'];

/**
 * A temporary server for one house (picked as the CLI picks it), and a page open on it. Closes both when fn ends.
 * `scale`: the pixels per CSS pixel (a sharper picture of the same layout).
 */
export async function withPage({ house, config, phone = false, size = null, scale = 1 }, fn) {
  const entry = pickHouse(config, house),
    id = entry.id;
  const srv = createServer({ config });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  let b = null;
  try {
    b = await browser();
    const vp = size || (phone ? { width: 390, height: 844 } : { width: 1400, height: 900 });
    const p = await b.newPage(
      phone
        ? { viewport: vp, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
        : { viewport: vp, deviceScaleFactor: scale },
    );
    const errors = [];
    // the first error in the page ends the wait for it to load, with that error instead of a timeout
    let onError;
    p.failed = new Promise((_, ko) => (onError = ko));
    p.failed.catch(() => {});
    p.on('pageerror', e => {
      errors.push(e.message);
      onError(fail(`the page failed: ${e.message}`, 500));
    });
    const r = await fn(p, `http://127.0.0.1:${srv.address().port}/h/${id}/`, open(entry.folder));
    if (errors.length) throw fail('page errors: ' + errors.join(' | '), 500);
    return r;
  } finally {
    if (b) await b.close();
    srv.close();
  }
}
export const ready = (p, page) =>
  Promise.race([
    p
      // and the models it loads (the 3D page builds again when each arrives)
      .waitForFunction(
        () => window.floorplan3d && window.floorplan3d.ready > 0 && !(window.floorplan3d.loading > 0),
        null,
        {
          timeout: 30000,
        },
      )
      .catch(async () => {
        const st = await p.$eval('#st', e => e.textContent).catch(() => '');
        throw fail(`the ${page} page did not finish loading${st ? ` (it says: ${st})` : ''}`, 500);
      }),
    p.failed,
  ]);

/**
 * Picture of the 3D view (open, top, front, low) or of the 2D plan. `inside` walks into a room; `camera`
 * ({ from, to }, each [x, y, height] of the plan) looks from one point at another.
 * Starts a temporary server just for this. Returns the file path.
 *
 * `guides` (some of GUIDES: depth, lines) also writes, from the same camera, the pictures an image model takes as a
 * guide: PNG files beside the picture, named after it (`-depth.png`, `-lines.png`). The picture is then the drawing
 * of the scene itself, without the page around it or the names of the rooms over it, so that all of them have one
 * size and show the same, and the answer is { file, guides: { depth, lines } }.
 */
export async function render({
  house,
  scenario,
  view = 'open',
  inside = null,
  from = null,
  camera = null,
  highlight = null,
  level = null,
  sceneOnly = false,
  out,
  phone = false,
  page = '3d',
  hide = null,
  only = null,
  night = false,
  mezzanine = true,
  fences = true,
  config = readConfig(),
  size = null,
  guides = null,
} = {}) {
  if (hide && only) throw fail('--hide or --only, not both');
  if (guides) {
    const no = guides.filter(k => !GUIDES.includes(k));
    if (!guides.length || no.length)
      throw fail(`--guides: ${GUIDES.join(', ')}${no.length ? ` (not ${no.join(', ')})` : ''}`);
    if (page !== '3d') throw fail('--guides goes with the 3D page (the plan has no depth)');
    if (phone) throw fail('--guides is for a picture of the scene alone: not with --phone');
  }
  if (night && page !== '3d') throw fail('--night goes with the 3D page');
  if (!['open', 'top', 'front', 'low'].includes(view)) throw fail('--view: open, top, front or low');
  if (!['3d', 'plan'].includes(page)) throw fail('--page: 3d or plan');
  if (from != null && !CORNERS.includes(from)) throw fail(`--from: ${CORNERS.join(', ')}`);
  if (from != null && !inside) throw fail('--from goes with --inside');
  if (camera && (inside || page !== '3d'))
    throw fail('--camera looks at the 3D view from outside: not with --inside or --page plan');
  const xyz = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  if (camera && !(xyz(camera.from) && xyz(camera.to) && camera.from.some((v, i) => v !== camera.to[i])))
    throw fail('--camera is "x,y,height x,y,height": the point it looks from and the point it looks at, in metres');
  return withPage({ house, config, phone, size }, async (p, base, H) => {
    const sid = scenario || H.defaultScenario(),
      c = H.scenario(sid);
    const ids = new Set(c.items.map(r => r.id));
    for (const [k, v] of [
      ['inside', inside],
      ['highlight', highlight],
    ])
      if (v && !ids.has(v)) throw fail(`--${k} ${v}: no such item in ${sid}`, 404);
    if (inside && page !== '3d') throw fail('--inside goes with the 3D page (the plan has no inside)');
    const room = inside && c.items.find(r => r.id === inside);
    if (room && !isRoom(room) && !isOutdoor(room))
      throw fail(
        `--inside ${inside}: it is ${room.type === 'object' ? 'an object' : `a ${room.type}`}; walk into a room or an outdoor area`,
      );
    if (level != null && !levels(c.items).includes(level))
      throw fail(`no level ${level}; levels: ${levels(c.items).join(', ')}`, 404);
    if (!mezzanine && !c.items.some(isMezzanine))
      throw fail(
        `--no-mezzanine: ${sid} has no mezzanine (an object of kind mezzanine; set <id> kind=mezzanine makes its slab one)`,
        404,
      );
    // the fences of the lot (3D draws them) and the objects in the layer `fences` (both pages do)
    if (!fences && !c.items.some(r => isObject(r) && layerOf(r) === 'fences')) {
      if (page !== '3d') throw fail('--no-fences goes with the 3D page (the plan draws no fences)');
      if (!(H.houseFor(sid).fences || []).length)
        throw fail(`--no-fences: ${sid} has no fences (house.json fences: fence-add <name> --from x,y --to x,y)`, 404);
    }
    // a layer nobody knows is a typo: --only with it would hide everything and still give a picture
    const used = [...new Set(c.items.filter(isObject).map(layerOf))],
      known = new Set([...Object.keys(LAYERS), ...Object.keys(H.house.layers || {}), ...used]);
    for (const [k, v] of [
      ['hide', hide],
      ['only', only],
    ])
      for (const l of String(v || '').split(','))
        if (l.trim() && !known.has(l.trim().toLowerCase()))
          throw fail(
            `--${k} ${l.trim()}: no such layer; the layers of ${sid}: ${used.sort().join(', ') || 'none'}`,
            404,
          );
    const q = new URLSearchParams({
      scenario: sid,
      ...(page === '3d' ? { view } : {}),
      ...(level != null ? { level } : {}),
      // layers, lights and names: the address wins over what a browser kept and over how the house asks its 3D to
      // open (view3d), so a render shows what was asked
      hide: hide || '',
      ...(only ? { only } : {}),
      ...(night ? { night: '1' } : { night: '0' }),
      mezzanine: mezzanine ? '1' : '0',
      fences: fences ? '1' : '0',
      labels: '1',
    });
    await p.goto(`${base}${page === 'plan' ? 'plan' : '3d'}.html?${q}`);
    await ready(p, page);
    if (highlight) await p.evaluate(d => window.floorplan3d.select(d), highlight);
    // [x, y, height] on the plan is [x, height, y] on the page
    if (camera)
      await p.evaluate(
        ([f, t]) => window.floorplan3d.pos([f[0], f[2], f[1]], [t[0], t[2], t[1]]),
        [camera.from, camera.to],
      );
    if (inside) {
      await p.evaluate(([d, f]) => window.floorplan3d.enter(d, f), [inside, from || 'x-y-']);
      await p.waitForTimeout(400);
    }
    await p.waitForTimeout(page === 'plan' ? 300 : 700);
    const name = `${house}-${sid}-${page === 'plan' ? 'plan' : inside ? `inside-${inside}${from && from !== 'x-y-' ? '-from-' + from : ''}` : view}${camera ? '-camera' : ''}${level != null ? '-level' + level : ''}${only ? '-only-' + only.replace(/,/g, '-') : hide ? '-hide-' + hide.replace(/,/g, '-') : ''}${mezzanine ? '' : '-no-mezzanine'}${fences ? '' : '-no-fences'}${night ? '-night' : ''}${phone ? '-phone' : ''}.jpg`;
    const f = path.resolve(out || defaultOut(H.folder, name));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    // an image for a model to look at: no on-screen help in it
    if (sceneOnly) await p.addStyleTag({ content: '#hint{display:none!important}' });
    const target = sceneOnly ? p.locator(page === 'plan' ? '#wrap' : '#stage') : p;
    const jpeg = /\.jpe?g$/i.test(f);
    if (!guides) {
      await target.screenshot({ path: f, ...(jpeg ? { type: 'jpeg', quality: 85 } : {}) });
      return f;
    }
    // with guides the picture is what the page drew, point for point: a screenshot is of the page as laid out, which
    // can be a row taller than the drawing and has the names of the rooms over it. The guides come from the same
    // camera: the page draws the house once more and works them out
    const made = await p.evaluate(
        ([kinds, type]) => ({
          picture: document.querySelector('#stage canvas').toDataURL(type, 0.85),
          ...window.floorplan3d.guides(kinds),
        }),
        [guides, jpeg ? 'image/jpeg' : 'image/png'],
      ),
      files = {};
    fs.writeFileSync(f, Buffer.from(made.picture.split(',')[1], 'base64'));
    for (const kind of GUIDES.filter(k => guides.includes(k))) {
      files[kind] = f.replace(/(\.[A-Za-z0-9]+)?$/, `-${kind}.png`);
      fs.writeFileSync(files[kind], Buffer.from(made[kind].split(',')[1], 'base64'));
    }
    return { file: f, guides: files };
  });
}

/** The 3D model as one binary glTF (.glb), built by the 3D page itself. */
export async function exportGltf({ house, scenario, out, config = readConfig() }) {
  return withPage({ house, config }, async (p, base, H) => {
    const sid = scenario || H.defaultScenario();
    H.scenario(sid);
    await p.goto(`${base}3d.html?${new URLSearchParams({ scenario: sid, view: 'front', night: '0' })}`);
    await ready(p, '3d');
    const b64 = await p.evaluate(() => window.floorplan3d.gltf());
    const f = path.resolve(out);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, Buffer.from(b64, 'base64'));
    return f;
  });
}

/**
 * Contact sheet: several images in a grid, each with a label. `items` = [{ file, label, note }].
 * `width` is the cell width in px; the image is shown whole (contain), never cropped.
 */
export async function sheet({ items, out, columns = 4, width = 360, title = '' }) {
  if (!items.length) throw fail('no image for the sheet');
  const h = Math.round(width * 0.75);
  const html = `<!DOCTYPE html><meta charset="utf-8"><style>
  body{margin:0;background:#fff;font:600 14px system-ui,sans-serif;color:#111}
  h1{font-size:16px;margin:8px 10px}
  .g{display:grid;grid-template-columns:repeat(${columns},${width}px);gap:6px;padding:6px}
  .c{position:relative;width:${width}px;height:${h}px;background:#eee}
  .c img{width:100%;height:100%;object-fit:contain;display:block}
  .r{position:absolute;left:0;top:0;background:#000c;color:#fff;padding:2px 7px;border-bottom-right-radius:6px;max-width:100%}
  .n{position:absolute;left:0;bottom:0;right:0;background:#000a;color:#fff;font-weight:500;font-size:12px;padding:2px 6px}
  </style>${title ? `<h1>${esc(title)}</h1>` : ''}<div class="g">${items.map(i => `<div class="c"><img src="${pathToFileURL(i.file).href}"><span class="r">${esc(i.label)}</span>${i.note ? `<span class="n">${esc(i.note)}</span>` : ''}</div>`).join('')}</div>`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-sheet-')),
    tmp = path.join(dir, 'sheet.html');
  fs.writeFileSync(tmp, html);
  let b = null;
  try {
    b = await browser();
    const p = await b.newPage({ viewport: { width: columns * (width + 6) + 6, height: 400 } });
    await p.goto(pathToFileURL(tmp).href);
    await p.waitForFunction(() => [...document.images].every(i => i.complete), null, { timeout: 30000 });
    const f = path.resolve(out);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    await shot(p, f);
    return f;
  } finally {
    if (b) await b.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
