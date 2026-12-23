// Reads a ZIP archive held in memory (a .sh3d file, a downloaded model), with nothing but node's own zlib.
import zlib from 'node:zlib';
import { fail } from './house.js';

const END = 0x06054b50,
  ENTRY = 0x02014b50,
  LOCAL = 0x04034b50;
/** What one file of an archive may unpack to: more than that is not a model or a picture. */
const MAX_FILE = 600 * 1024 * 1024;

export const isZip = b => b.length > 22 && b.readUInt32LE(0) === LOCAL;

/** The files of an archive: a Map of name -> { size, read() }. Folders are left out; names keep their "/". */
export function openZip(buf, name = 'the file') {
  const broken = why => fail(`${name} is not a ZIP archive that can be read: ${why}`);
  let end = -1;
  // the end record is the last thing in the file, before a comment of at most 64 KB
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--)
    if (buf.readUInt32LE(i) === END) {
      end = i;
      break;
    }
  if (end < 0) throw broken('it has no list of files (cut short?)');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  if (count === 0xffff || at === 0xffffffff) throw broken('it is in the ZIP64 form');
  const files = new Map();
  for (let i = 0; i < count; i++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== ENTRY) throw broken('its list of files is damaged');
    const flags = buf.readUInt16LE(at + 8),
      method = buf.readUInt16LE(at + 10),
      packed = buf.readUInt32LE(at + 20),
      size = buf.readUInt32LE(at + 24),
      n = buf.readUInt16LE(at + 28),
      extra = buf.readUInt16LE(at + 30),
      comment = buf.readUInt16LE(at + 32),
      local = buf.readUInt32LE(at + 42),
      path = buf.toString(flags & 0x800 ? 'utf8' : 'latin1', at + 46, at + 46 + n).replace(/\\/g, '/');
    at += 46 + n + extra + comment;
    if (path.endsWith('/')) continue;
    files.set(path, {
      size,
      read() {
        if (flags & 1) throw broken(`${path} has a password`);
        if (size > MAX_FILE) throw broken(`${path} is too big`);
        if (local + 30 > buf.length || buf.readUInt32LE(local) !== LOCAL) throw broken(`${path} is damaged`);
        const from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28),
          data = buf.subarray(from, from + packed);
        if (method === 0) return Buffer.from(data);
        if (method !== 8) throw broken(`${path} is packed in a way (${method}) that is not read here`);
        try {
          // never more than the list says: a file made to fill the memory stops here
          return zlib.inflateRawSync(data, { maxOutputLength: Math.max(1, size) });
        } catch (e) {
          throw broken(`${path}: ${e.message}`);
        }
      },
    });
  }
  return files;
}
