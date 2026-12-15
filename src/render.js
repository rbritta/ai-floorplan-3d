// The "eyes" of ai-floorplan-3d: pictures of the 3D view and of the plan, contact sheets, and room-versus-photo comparisons.
// Everything comes out as one JPEG: the cheap way for an AI to look at many things at once.
// Uses playwright-core with the installed Chrome: FLOORPLAN3D_PLAYWRIGHT or "playwright" in config.local.json say where it is.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { readConfig, ROOT } from './house.js';
import { createServer } from './server.js';

const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

export async function browser() {
  const pw = process.env.FLOORPLAN3D_PLAYWRIGHT || readConfig().playwright || 'playwright-core';
  const { chromium } = createRequire(import.meta.url)(pw);
  return chromium.launch({
    channel: 'chrome',
    args: ['--use-gl=angle', '--enable-unsafe-swiftshader', '--allow-file-access-from-files'],
  });
}
const shot = (p, f) =>
  /\.jpe?g$/i.test(f)
    ? p.screenshot({ path: f, type: 'jpeg', quality: 85, fullPage: true })
    : p.screenshot({ path: f, fullPage: true });
export const defaultOut = name => path.join(ROOT, 'out', name);

/**
 * Picture of the 3D view (open, top, front, low) or of the 2D plan. `inside` walks into a room.
 * Starts a temporary server just for this. Returns the file path.
 */
export async function render({
  house,
  scenario,
  view = 'open',
  inside = null,
  highlight = null,
  sceneOnly = false,
  out,
  phone = false,
  page = '3d',
  config = readConfig(),
  size = null,
} = {}) {
  const id = house || process.env.FLOORPLAN3D_HOUSE || (config.houses[0] && config.houses[0].id);
  if (!config.houses.some(c => c.id === id)) throw new Error(`house ${id} is not in the config`);
  const srv = createServer({ config });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const b = await browser();
  try {
    const vp = size || (phone ? { width: 390, height: 844 } : { width: 1400, height: 900 });
    const p = await b.newPage(
      phone ? { viewport: vp, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: vp },
    );
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    const q = new URLSearchParams({ ...(scenario ? { scenario } : {}), ...(page === '3d' ? { view } : {}) });
    await p.goto(`http://127.0.0.1:${srv.address().port}/h/${id}/${page === 'plan' ? 'plan' : '3d'}.html?${q}`);
    if (page === 'plan')
      await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.items.length > 0, null, {
        timeout: 20000,
      });
    else {
      await p.waitForFunction(() => window.floorplan3d && window.floorplan3d.ready > 0, null, { timeout: 20000 });
      if (highlight) await p.evaluate(d => window.floorplan3d.select(d), highlight);
      if (inside) {
        await p.evaluate(d => window.floorplan3d.enter(d), inside);
        await p.waitForTimeout(400);
      }
    }
    await p.waitForTimeout(700);
    const f = path.resolve(
      out ||
        defaultOut(
          `${id}-${scenario || 'default'}-${page === 'plan' ? 'plan' : inside ? 'inside-' + inside : view}${phone ? '-phone' : ''}.jpg`,
        ),
    );
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const target = sceneOnly && page !== 'plan' ? p.locator('#stage') : p;
    await target.screenshot({ path: f, ...(/\.jpe?g$/i.test(f) ? { type: 'jpeg', quality: 85 } : {}) });
    if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
    return f;
  } finally {
    await b.close();
    srv.close();
  }
}

/**
 * Contact sheet: several images in a grid, each with a label. `items` = [{ file, label, note }].
 * `width` is the cell width in px; the image is shown whole (contain), never cropped.
 */
export async function sheet({ items, out, columns = 4, width = 360, title = '' }) {
  if (!items.length) throw new Error('no image for the sheet');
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
  const tmp = path.join(os.tmpdir(), `floorplan3d-sheet-${process.pid}-${Date.now()}.html`);
  fs.writeFileSync(tmp, html);
  const b = await browser();
  try {
    const p = await b.newPage({ viewport: { width: columns * (width + 6) + 6, height: 400 } });
    await p.goto(pathToFileURL(tmp).href);
    await p.waitForFunction(() => [...document.images].every(i => i.complete), null, { timeout: 30000 });
    const f = path.resolve(out);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    await shot(p, f);
    return f;
  } finally {
    await b.close();
    fs.rmSync(tmp, { force: true });
  }
}
