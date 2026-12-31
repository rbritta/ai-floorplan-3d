// What an image says besides its pixels. A photo taken from a drone or a phone carries where it was taken (EXIF GPS),
// when, with what and sometimes by whom; the aerial photo of a house is exactly that kind of file. Before one is kept
// in the house folder or goes out in a static copy, all of that is taken off: the pixels, the colour profile and the
// way up stay, nothing else.

const ascii = (b, at, n) => b.toString('latin1', at, at + n);

/** The EXIF orientation (1 to 8) of a JPEG's APP1 payload, or 0. */
function orientation(seg) {
  if (seg.length < 14 || ascii(seg, 0, 6) !== 'Exif\0\0') return 0;
  const t = seg.subarray(6),
    le = ascii(t, 0, 2) === 'II';
  if (!le && ascii(t, 0, 2) !== 'MM') return 0;
  const u16 = at => (le ? t.readUInt16LE(at) : t.readUInt16BE(at)),
    u32 = at => (le ? t.readUInt32LE(at) : t.readUInt32BE(at));
  try {
    const ifd = u32(4),
      n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (u16(e) === 0x0112) {
        const v = u16(e + 8);
        return v >= 1 && v <= 8 ? v : 0;
      }
    }
  } catch {
    // a broken EXIF block: no orientation to keep
  }
  return 0;
}
/** An APP1 segment that says only which way up the picture is. */
function orientationSegment(v) {
  const b = Buffer.alloc(4 + 6 + 8 + 2 + 12 + 4);
  b.writeUInt16BE(0xffe1, 0);
  b.writeUInt16BE(b.length - 2, 2);
  b.write('Exif\0\0', 4, 'latin1');
  b.write('II', 10, 'latin1');
  b.writeUInt16LE(42, 12);
  b.writeUInt32LE(8, 14);
  b.writeUInt16LE(1, 18); // one entry
  b.writeUInt16LE(0x0112, 20);
  b.writeUInt16LE(3, 22); // a short
  b.writeUInt32LE(1, 24);
  b.writeUInt16LE(v, 28);
  return b;
}

function jpeg(b) {
  const out = [b.subarray(0, 2)];
  let i = 2,
    turn = 0;
  const kept = [];
  const done = () => {
    // which way up it is goes right after the JFIF header, where readers look for it
    const head = kept.length && kept[0][1] === 0xe0 ? 1 : 0;
    if (turn > 1) kept.splice(head, 0, orientationSegment(turn));
    return Buffer.concat([...out, ...kept, Buffer.from([0xff, 0xd9])]);
  };
  while (i + 2 <= b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) {
      i++; // a fill byte
      continue;
    }
    if (m === 0xd9) {
      // the end of the image: whatever a camera wrote after it (a second picture, its own notes) is left out
      return done();
    }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      kept.push(b.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 4 > b.length) return null;
    const len = b.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > b.length) return null;
    const seg = b.subarray(i + 4, i + 2 + len);
    let end = i + 2 + len;
    if (m === 0xda) {
      // the scan: its data runs to the next marker that is not a restart or a stuffed byte
      while (
        end + 1 < b.length &&
        !(b[end] === 0xff && b[end + 1] !== 0 && !(b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7))
      )
        end++;
      if (end + 1 >= b.length) {
        // a picture cut short in its scan (a download that stopped): readers show what there is, and so it is kept
        kept.push(b.subarray(i));
        return done();
      }
    }
    if (m === 0xe1 && !turn) turn = orientation(seg);
    // kept: JFIF (APP0), the colour profile (APP2 ICC), Adobe's colour transform (APP14) and everything that is the
    // picture itself; out: EXIF and XMP (APP1), IPTC (APP13), the other application blocks and the comments
    const app = m >= 0xe0 && m <= 0xef,
      keep = !app ? m !== 0xfe : m === 0xe0 || m === 0xee || (m === 0xe2 && ascii(seg, 0, 12) === 'ICC_PROFILE\0');
    if (keep) kept.push(b.subarray(i, end));
    i = end;
  }
  return null;
}

const PNG_OUT = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);
function png(b) {
  const out = [b.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= b.length) {
    const len = b.readUInt32BE(i),
      type = ascii(b, i + 4, 4),
      end = i + 12 + len;
    if (end > b.length) return null;
    if (!PNG_OUT.has(type)) out.push(b.subarray(i, end));
    i = end;
    if (type === 'IEND') return Buffer.concat(out);
  }
  return null;
}

function webp(b) {
  const parts = [];
  let i = 12;
  while (i + 8 <= b.length) {
    const type = ascii(b, i, 4),
      len = b.readUInt32LE(i + 4),
      end = i + 8 + len + (len & 1);
    if (i + 8 + len > b.length) return null;
    if (type !== 'EXIF' && type !== 'XMP ') {
      let chunk = b.subarray(i, Math.min(end, b.length));
      if (type === 'VP8X' && len >= 1) {
        // the header says which blocks follow: EXIF (8) and XMP (4) no longer do
        chunk = Buffer.from(chunk);
        chunk[8] &= ~0x0c;
      }
      parts.push(chunk);
    }
    i = end;
  }
  if (!parts.length) return null;
  const body = Buffer.concat(parts),
    head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, body]);
}

/**
 * The bytes of a JPEG, PNG or WebP without what they say besides the picture: no EXIF (where and when it was taken,
 * the camera), no XMP, IPTC, comments or text blocks, and nothing after the end of the image. The colour profile
 * stays, and a JPEG keeps which way up it is. Null when the bytes are none of the three or cannot be followed: the
 * caller then keeps the image out instead of letting it through as it is.
 */
export function withoutMetadata(b) {
  if (!Buffer.isBuffer(b) || b.length < 12) return null;
  try {
    if (b[0] === 0xff && b[1] === 0xd8) return jpeg(b);
    if (b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return png(b);
    if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return webp(b);
  } catch {
    return null;
  }
  return null;
}

/** Width and height in pixels of a JPEG, PNG or WebP (its bytes) as it is shown, or null. */
export function pixelSize(b) {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47)
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length > 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (kind === 'VP8L') {
      const v = b.readUInt32LE(21);
      return { width: 1 + (v & 0x3fff), height: 1 + ((v >> 14) & 0x3fff) };
    }
    if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2,
      turn = 0;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const m = b[i + 1],
        len = b.readUInt16BE(i + 2);
      if (m === 0xe1 && !turn) turn = orientation(b.subarray(i + 4, i + 2 + len));
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
        const w = b.readUInt16BE(i + 7),
          h = b.readUInt16BE(i + 5);
        // a photo a phone took on its side is stored lying down and says so (orientations 5 to 8): every viewer
        // shows it upright, so that is its size
        return turn >= 5 ? { width: h, height: w } : { width: w, height: h };
      }
      i += 2 + len;
    }
  }
  return null;
}
/** A file name safe in any URL: ASCII letters, digits, "-" and "_". */
export const asciiName = name =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase() || 'image';
