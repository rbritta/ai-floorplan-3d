// Pictures for a model or a finish, as the pages can show them: a JPEG, a WebP or an 8-bit PNG. What comes in other
// forms (BMP, TGA, GIF, a PNG of 16 bits a channel) is read here and written as a PNG, with nothing but node's zlib.
import zlib from 'node:zlib';
import { withoutMetadata } from './image.js';
import { encodeJpeg, jpegMean } from './jpeg.js';

/** A picture is at most this many pixels a side: more than that is not a texture. */
const MOST = 16384;

const crcTable = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc(b) {
  let c = 0xffffffff;
  for (const v of b) c = crcTable[(c ^ v) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** { width, height, data } with 4 bytes a pixel (red, green, blue, opacity), as an 8-bit PNG. */
export function encodePng({ width, height, data }) {
  let clear = false,
    grey = true;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] !== 255) clear = true;
    if (data[i] !== data[i + 1] || data[i] !== data[i + 2]) grey = false;
    if (clear && !grey) break;
  }
  const n = (grey ? 1 : 3) + (clear ? 1 : 0),
    row = width * n,
    out = Buffer.alloc((row + 1) * height),
    line = Buffer.alloc(row),
    before = Buffer.alloc(row),
    tries = [0, 1, 2, 3, 4].map(() => Buffer.alloc(row));
  for (let y = 0; y < height; y++) {
    for (let x = 0, i = y * width * 4, o = 0; x < width; x++, i += 4) {
      line[o++] = data[i];
      if (!grey) {
        line[o++] = data[i + 1];
        line[o++] = data[i + 2];
      }
      if (clear) line[o++] = data[i + 3];
    }
    // the filter whose leftovers are smallest packs best
    let best = 0,
      least = Infinity;
    for (let f = 0; f < 5; f++) {
      let sum = 0;
      const t = tries[f];
      for (let i = 0; i < row; i++) {
        const a = i >= n ? line[i - n] : 0,
          b = before[i],
          c = i >= n ? before[i - n] : 0,
          v = (line[i] - guess(f, a, b, c)) & 255;
        t[i] = v;
        sum += v < 128 ? v : 256 - v;
      }
      if (sum < least) {
        least = sum;
        best = f;
      }
    }
    out[y * (row + 1)] = best;
    tries[best].copy(out, y * (row + 1) + 1);
    line.copy(before);
  }
  const chunk = (type, body) => {
    const b = Buffer.alloc(12 + body.length);
    b.writeUInt32BE(body.length, 0);
    b.write(type, 4, 'latin1');
    body.copy(b, 8);
    b.writeUInt32BE(crc(b.subarray(4, 8 + body.length)), 8 + body.length);
    return b;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8;
  head[9] = (grey ? 0 : 2) + (clear ? 4 : 0);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', zlib.deflateSync(out, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
/** What a PNG filter takes off a byte: from the pixel to the left (a), above (b) and above to the left (c). */
function guess(filter, a, b, c) {
  if (filter === 0) return 0;
  if (filter === 1) return a;
  if (filter === 2) return b;
  if (filter === 3) return (a + b) >> 1;
  const p = a + b - c,
    [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

const fits = (w, h) => w > 0 && h > 0 && w <= MOST && h <= MOST;
function decodePng(b) {
  const width = b.readUInt32BE(16),
    height = b.readUInt32BE(20),
    depth = b[24],
    type = b[25],
    laced = b[28],
    parts = [];
  if (!fits(width, height)) return null;
  let palette = null,
    see = null;
  for (let i = 8; i + 12 <= b.length;) {
    const len = b.readUInt32BE(i),
      kind = b.toString('latin1', i + 4, i + 8),
      body = b.subarray(i + 8, i + 8 + len);
    if (kind === 'PLTE') palette = body;
    else if (kind === 'tRNS') see = body;
    else if (kind === 'IDAT') parts.push(body);
    else if (kind === 'IEND') break;
    i += 12 + len;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!channels || (type === 3 && !palette)) return null;
  const bits = channels * depth,
    step = Math.max(1, bits >> 3),
    raw = zlib.inflateSync(Buffer.concat(parts), {
      maxOutputLength: (Math.ceil((width * bits) / 8) + 1) * height + 8 * (width + height) + 64,
    }),
    data = Buffer.alloc(width * height * 4),
    most = (1 << Math.min(depth, 8)) - 1;
  let at = 0;
  // the seven passes of an interlaced picture, or the one of a plain one: from x, y, every dx, dy
  const passes = laced
    ? [
        [0, 0, 8, 8],
        [4, 0, 8, 8],
        [0, 4, 4, 8],
        [2, 0, 4, 4],
        [0, 2, 2, 4],
        [1, 0, 2, 2],
        [0, 1, 1, 2],
      ]
    : [[0, 0, 1, 1]];
  for (const [x0, y0, dx, dy] of passes) {
    const w = Math.ceil((width - x0) / dx),
      h = Math.ceil((height - y0) / dy),
      row = Math.ceil((w * bits) / 8);
    if (w <= 0 || h <= 0) continue;
    let before = Buffer.alloc(row);
    for (let y = 0; y < h; y++) {
      const filter = raw[at++],
        line = raw.subarray(at, at + row);
      at += row;
      if (filter)
        for (let i = 0; i < row; i++)
          line[i] += guess(filter, i >= step ? line[i - step] : 0, before[i], i >= step ? before[i - step] : 0);
      before = line;
      const sample = (x, c) => {
        if (depth === 8) return line[x * channels + c];
        if (depth === 16) return line[(x * channels + c) * 2];
        return (line[(x * depth) >> 3] >> (8 - depth - ((x * depth) & 7))) & most;
      };
      const full = (x, c) => (depth === 16 ? line.readUInt16BE((x * channels + c) * 2) : sample(x, c));
      for (let x = 0; x < w; x++) {
        const o = ((y0 + y * dy) * width + x0 + x * dx) * 4;
        if (type === 3) {
          const k = sample(x, 0);
          data[o] = palette[k * 3];
          data[o + 1] = palette[k * 3 + 1];
          data[o + 2] = palette[k * 3 + 2];
          data[o + 3] = see && k < see.length ? see[k] : 255;
          continue;
        }
        const up = depth < 8 ? 255 / most : 1,
          colour = type === 2 || type === 6;
        for (let c = 0; c < 3; c++) data[o + c] = sample(x, colour ? c : 0) * up;
        data[o + 3] = type === 4 || type === 6 ? sample(x, channels - 1) : 255;
        // one colour may stand for "nothing here"
        if (see && type === 0 && full(x, 0) === see.readUInt16BE(0)) data[o + 3] = 0;
        if (see && type === 2 && [0, 1, 2].every(c => full(x, c) === see.readUInt16BE(c * 2))) data[o + 3] = 0;
      }
    }
  }
  return { width, height, data };
}

function decodeBmp(b) {
  const from = b.readUInt32LE(10),
    head = b.readUInt32LE(14);
  if (head < 40) return null;
  const width = b.readInt32LE(18),
    tall = b.readInt32LE(22),
    height = Math.abs(tall),
    bits = b.readUInt16LE(28),
    how = b.readUInt32LE(30);
  if (!fits(width, height) || ![1, 4, 8, 24, 32].includes(bits) || ![0, 3].includes(how)) return null;
  const row = Math.ceil((width * bits) / 32) * 4,
    colours = 14 + head,
    data = Buffer.alloc(width * height * 4);
  if (from + row * height > b.length) return null;
  for (let y = 0; y < height; y++) {
    const at = from + (tall > 0 ? height - 1 - y : y) * row;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4,
        p =
          bits >= 24
            ? at + (x * bits) / 8
            : colours + 4 * ((b[at + ((x * bits) >> 3)] >> (8 - bits - ((x * bits) & 7))) & ((1 << bits) - 1));
      data[o] = b[p + 2];
      data[o + 1] = b[p + 1];
      data[o + 2] = b[p];
      data[o + 3] = 255;
    }
  }
  return { width, height, data };
}

function decodeTga(b) {
  const [skip, mapped, kind] = b,
    width = b.readUInt16LE(12),
    height = b.readUInt16LE(14),
    bits = b[16],
    packed = kind >= 9,
    grey = (kind & 7) === 3,
    n = bits / 8;
  if (!fits(width, height) || mapped || ![2, 3, 10, 11].includes(kind) || !(grey ? [8] : [24, 32]).includes(bits))
    return null;
  const data = Buffer.alloc(width * height * 4),
    total = width * height;
  let at = 18 + skip,
    seen = false;
  const put = (i, p) => {
    const x = i % width,
      y = Math.floor(i / width),
      o = ((b[17] & 0x20 ? y : height - 1 - y) * width + (b[17] & 0x10 ? width - 1 - x : x)) * 4;
    data[o] = b[p + (grey ? 0 : 2)];
    data[o + 1] = b[p + (grey ? 0 : 1)];
    data[o + 2] = b[p];
    data[o + 3] = n === 4 ? b[p + 3] : 255;
    if (data[o + 3]) seen = true;
  };
  for (let i = 0; i < total;) {
    if (at >= b.length) return null;
    if (!packed) {
      put(i++, at);
      at += n;
      continue;
    }
    const h = b[at++];
    for (let k = 0; k <= (h & 127) && i < total; k++) {
      put(i++, at);
      if (!(h & 128)) at += n;
    }
    if (h & 128) at += n;
  }
  // many programs leave the opacity of a TGA at 0 when they do not use it
  if (!seen) for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { width, height, data };
}

/** The first picture of a GIF. */
function decodeGif(b) {
  const width = b.readUInt16LE(6),
    height = b.readUInt16LE(8);
  if (!fits(width, height)) return null;
  const table = (flags, at) => (flags & 0x80 ? b.subarray(at, at + 3 * (2 << (flags & 7))) : null),
    shared = table(b[10], 13),
    data = Buffer.alloc(width * height * 4);
  let at = 13 + (shared ? shared.length : 0),
    clear = -1;
  while (at < b.length) {
    if (b[at] === 0x21) {
      if (b[at + 1] === 0xf9 && b[at + 3] & 1) clear = b[at + 6];
      at += 2;
      while (b[at]) at += b[at] + 1;
      at++;
      continue;
    }
    if (b[at] !== 0x2c) return null;
    const [x0, y0, w, h] = [1, 3, 5, 7].map(k => b.readUInt16LE(at + k)),
      flags = b[at + 9],
      own = table(flags, at + 10),
      colours = own || shared;
    at += 10 + (own ? own.length : 0);
    if (!colours) return null;
    const first = b[at++],
      parts = [];
    while (b[at]) {
      parts.push(b.subarray(at + 1, at + 1 + b[at]));
      at += b[at] + 1;
    }
    const pixels = unpackLzw(Buffer.concat(parts), first, w * h),
      rows = flags & 0x40 ? [...lines(0, 8, h), ...lines(4, 8, h), ...lines(2, 4, h), ...lines(1, 2, h)] : null;
    for (let i = 0; i < pixels.length; i++) {
      const y = y0 + (rows ? rows[Math.floor(i / w)] : Math.floor(i / w)),
        x = x0 + (i % w),
        k = pixels[i];
      if (k === clear || x >= width || y >= height) continue;
      const o = (y * width + x) * 4;
      colours.copy(data, o, k * 3, k * 3 + 3);
      data[o + 3] = 255;
    }
    return { width, height, data };
  }
  return null;
}
const lines = (from, step, h) =>
  Array.from({ length: Math.max(0, Math.ceil((h - from) / step)) }, (_, i) => from + i * step);
function unpackLzw(b, first, total) {
  const out = Buffer.alloc(total),
    stop = 1 << first;
  let words = [],
    bits = first + 1,
    held = 0,
    have = 0,
    last = null,
    o = 0;
  const reset = () => {
    words = Array.from({ length: stop + 2 }, (_, i) => (i < stop ? [i] : []));
    bits = first + 1;
    last = null;
  };
  reset();
  for (const v of b) {
    held |= v << have;
    have += 8;
    while (have >= bits) {
      const code = held & ((1 << bits) - 1);
      held >>>= bits;
      have -= bits;
      if (code === stop) {
        reset();
        continue;
      }
      if (code === stop + 1 || code > words.length) return out;
      const word = code < words.length ? words[code] : last && [...last, last[0]];
      if (!word) return out;
      for (const p of word) if (o < total) out[o++] = p;
      if (last && words.length < 4096) words.push([...last, word[0]]);
      if (words.length === 1 << bits && bits < 12) bits++;
      last = word;
    }
  }
  return out;
}

/** The pixels of a picture, 4 bytes each, or null when it is of no kind read here (a JPEG and a WebP are not). */
export function decodeImage(b) {
  try {
    if (b.length > 33 && b.readUInt32BE(0) === 0x89504e47) return decodePng(b);
    if (b.length > 54 && b.toString('latin1', 0, 2) === 'BM') return decodeBmp(b);
    if (b.length > 13 && b.toString('latin1', 0, 4) === 'GIF8') return decodeGif(b);
    if (b.length > 18 && [2, 3, 10, 11].includes(b[2])) return decodeTga(b);
  } catch {
    // cut short or damaged
  }
  return null;
}

/** The mean colour of a picture as "#rrggbb", or null when it is of no kind read here (a WebP). */
export function meanColour(b) {
  let rgb = null;
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8)
    try {
      rgb = jpegMean(b);
    } catch {
      return null; // cut short or damaged
    }
  else {
    const p = decodeImage(b),
      sum = [0, 0, 0, 0];
    if (p)
      for (let i = 0; i < p.data.length; i += 4) {
        const o = p.data[i + 3];
        for (let c = 0; c < 3; c++) sum[c] += p.data[i + c] * o;
        sum[3] += o;
      }
    if (sum[3]) rgb = sum.slice(0, 3).map(v => Math.round(v / sum[3]));
  }
  return rgb && `#${rgb.map(v => v.toString(16).padStart(2, '0')).join('')}`;
}

/** The same picture made smaller, so that its longer side has at most `most` pixels: each one the mean of those it covers. */
function shrink(p, most) {
  const k = most / Math.max(p.width, p.height);
  if (k >= 1) return p;
  const width = Math.max(1, Math.round(p.width * k)),
    height = Math.max(1, Math.round(p.height * k)),
    data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor((y * p.height) / height),
      y1 = Math.max(y0 + 1, Math.floor(((y + 1) * p.height) / height));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor((x * p.width) / width),
        x1 = Math.max(x0 + 1, Math.floor(((x + 1) * p.width) / width));
      let [r, g, b, a] = [0, 0, 0, 0];
      for (let v = y0; v < y1; v++)
        for (let u = x0, i = (v * p.width + x0) * 4; u < x1; u++, i += 4) {
          const o = p.data[i + 3];
          r += p.data[i] * o;
          g += p.data[i + 1] * o;
          b += p.data[i + 2] * o;
          a += o;
        }
      const o = (y * width + x) * 4;
      if (a) {
        data[o] = Math.round(r / a);
        data[o + 1] = Math.round(g / a);
        data[o + 2] = Math.round(b / a);
      }
      data[o + 3] = Math.round(a / ((x1 - x0) * (y1 - y0)));
    }
  }
  return { width, height, data };
}

/**
 * A picture ready for the pages: { bytes, ext, mime, see }, without what it says besides the pixels, or null when it
 * cannot be read. `see` says how it lets things through: 'none', 'cut' (each pixel is there or not) or 'soft'. What
 * is not a JPEG or a WebP comes out with at most `most` pixels a side, as a JPEG when it is opaque and that weighs
 * less.
 */
export function webImage(b, { most = 1024 } = {}) {
  const jpeg = b.length > 3 && b[0] === 0xff && b[1] === 0xd8,
    webp = b.length > 12 && b.toString('latin1', 8, 12) === 'WEBP';
  if (jpeg || webp) {
    const bytes = withoutMetadata(b);
    return bytes && { bytes, ext: jpeg ? '.jpg' : '.webp', mime: jpeg ? 'image/jpeg' : 'image/webp', see: 'none' };
  }
  const whole = decodeImage(b);
  if (!whole) return null;
  const p = shrink(whole, most),
    total = p.width * p.height;
  let clear = 0,
    soft = 0;
  for (let i = 3; i < p.data.length; i += 4) {
    if (p.data[i] < 250) clear++;
    if (p.data[i] >= 16 && p.data[i] < 240) soft++;
  }
  const see = clear < total / 2000 ? 'none' : soft < clear / 5 ? 'cut' : 'soft',
    png = b.readUInt32BE(0) === 0x89504e47 && b[24] <= 8 && p === whole ? withoutMetadata(b) : null,
    ways = [
      ...(png ? [{ bytes: png, ext: '.png', mime: 'image/png' }] : []),
      ...(see === 'none' ? [{ bytes: encodeJpeg(p), ext: '.jpg', mime: 'image/jpeg' }] : []),
    ];
  if (!ways.length) ways.push({ bytes: encodePng(p), ext: '.png', mime: 'image/png' });
  return { ...ways.sort((x, y) => x.bytes.length - y.bytes.length)[0], see };
}
