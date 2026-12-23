// The pictures of finishes: a house keeps them in textures/, in a form every browser shows, and house.json names them
// (materials.<key>.image).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { asciiName, pixelSize } from './image.js';
import { webImage } from './pixels.js';

/**
 * A picture (JPEG, PNG, WebP, BMP, TGA, GIF) as a house keeps it: { image, bytes, width, height, see } with its path in the
 * house, its size in pixels and how see-through it is ('none', 'cut' or 'soft'); null when it cannot be read. It is
 * named by what is in it: the same picture is kept once, and a new one never takes the place of another.
 */
export function textureFile(bytes, name) {
  const w = webImage(bytes),
    size = w && pixelSize(w.bytes);
  if (!size) return null;
  const sum = crypto.createHash('sha1').update(w.bytes).digest('hex').slice(0, 8),
    base = asciiName(path.basename(name, path.extname(name))).slice(0, 40);
  return { image: `textures/${base}-${sum}${w.ext}`, bytes: w.bytes, ...size, see: w.see };
}
/** Keeps a picture in textures/; null when it cannot be read. */
export function keepTexture(folder, bytes, name) {
  const t = textureFile(bytes, name);
  if (!t) return null;
  const file = path.join(folder, t.image);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.${process.pid}.tmp`, t.bytes);
    fs.renameSync(`${file}.${process.pid}.tmp`, file);
  }
  return t;
}
