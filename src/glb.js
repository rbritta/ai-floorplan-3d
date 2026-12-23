// The binary glTF file (.glb): reading, writing, and packing a .gltf with its files into one.
import { fail } from './house.js';

export const MAGIC = 0x46546c67; // glTF
const JSON_CHUNK = 0x4e4f534a,
  BIN_CHUNK = 0x004e4942;

/** { json, bin } of a .glb. */
export function readGlb(buf) {
  if (buf.length < 20 || buf.readUInt32LE(0) !== MAGIC) throw fail('not a binary glTF (.glb)');
  if (buf.readUInt32LE(4) !== 2) throw fail(`glTF version ${buf.readUInt32LE(4)}: only version 2`);
  let at = 12,
    json = null,
    bin = null;
  while (at + 8 <= buf.length) {
    const len = buf.readUInt32LE(at),
      type = buf.readUInt32LE(at + 4),
      data = buf.subarray(at + 8, at + 8 + len);
    if (type === JSON_CHUNK)
      try {
        json = JSON.parse(data.toString('utf8'));
      } catch {
        throw fail('a .glb whose JSON part cannot be read');
      }
    else if (type === BIN_CHUNK && !bin) bin = Buffer.from(data);
    at += 8 + len;
  }
  if (!json) throw fail('a .glb without its JSON part');
  return { json, bin };
}
const pad4 = (b, fill) => {
  const n = (4 - (b.length % 4)) % 4;
  return n ? Buffer.concat([b, Buffer.alloc(n, fill)]) : b;
};
/** A .glb from its JSON and binary part. */
export function writeGlb(json, bin) {
  const j = pad4(Buffer.from(JSON.stringify(json), 'utf8'), 0x20),
    b = bin && bin.length ? pad4(bin, 0) : null,
    total = 12 + 8 + j.length + (b ? 8 + b.length : 0),
    head = Buffer.alloc(12);
  head.writeUInt32LE(MAGIC, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(total, 8);
  const ch = (len, type) => {
    const c = Buffer.alloc(8);
    c.writeUInt32LE(len, 0);
    c.writeUInt32LE(type, 4);
    return c;
  };
  return Buffer.concat([head, ch(j.length, JSON_CHUNK), j, ...(b ? [ch(b.length, BIN_CHUNK), b] : [])]);
}

/**
 * A .gltf with its .bin and images (files next to it, data: URIs, or addresses next to a URL) packed into one .glb:
 * every buffer and image goes into the binary part.
 */
export async function packGltf(json, load) {
  const parts = [],
    starts = [];
  let size = 0;
  const add = b => {
    const p = pad4(b, 0);
    parts.push(p);
    const at = size;
    size += p.length;
    return at;
  };
  for (const b of json.buffers || []) {
    const data = b.uri ? await load(b.uri) : Buffer.alloc(0);
    starts.push(add(data.subarray(0, b.byteLength)));
  }
  for (const v of json.bufferViews || []) {
    v.byteOffset = (v.byteOffset || 0) + starts[v.buffer];
    v.buffer = 0;
  }
  for (const im of json.images || []) {
    if (!im.uri) continue;
    const data = await load(im.uri),
      mime = im.mimeType || (/\.png$/i.test(im.uri) || /^data:image\/png/.test(im.uri) ? 'image/png' : 'image/jpeg');
    const at = add(data);
    json.bufferViews = json.bufferViews || [];
    json.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: data.length });
    im.bufferView = json.bufferViews.length - 1;
    im.mimeType = mime;
    delete im.uri;
  }
  const bin = Buffer.concat(parts);
  json.buffers = bin.length ? [{ byteLength: bin.length }] : [];
  return { json, bin };
}
/** The bytes of a data: address, or null for any other. */
export const dataUri = u => {
  const m = /^data:[^;,]*(;base64)?,(.*)$/s.exec(u);
  return m ? (m[1] ? Buffer.from(m[2], 'base64') : Buffer.from(decodeURIComponent(m[2]))) : null;
};
