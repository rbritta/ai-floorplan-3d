// Writes a JPEG (baseline, full colour in every pixel) from raw pixels: for the photos of wood, cloth and stone that
// come as PNG or BMP and would weigh ten times more. The tables are the ones the standard gives as examples (annex K).
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47,
  55, 62, 63,
];
const LIGHT = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51,
  87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99,
];
const COLOUR = Array.from({ length: 64 }, (_, i) => {
  const [x, y] = [i & 7, i >> 3];
  return (
    [
      [17, 18, 24, 47],
      [18, 21, 26, 66],
      [24, 26, 56, 99],
      [47, 66, 99, 99],
    ][y]?.[x] ?? 99
  );
});
// how many codes of each length (1 to 16), and what they stand for
const DC_LIGHT = [
  [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
];
const DC_COLOUR = [
  [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
];
const hex = s => [...Buffer.from(s, 'hex')];
const AC_LIGHT = [
  [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d],
  hex(
    '01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a43444546' +
      '4748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7' +
      'b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa',
  ),
];
const AC_COLOUR = [
  [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77],
  hex(
    '000102031104052131061241510761711322328108144291a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445' +
      '464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5' +
      'b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9fa',
  ),
];
function codes([counts, values]) {
  const out = [];
  let code = 0,
    k = 0;
  counts.forEach((n, i) => {
    for (let j = 0; j < n; j++) out[values[k++]] = [code++, i + 1];
    code <<= 1;
  });
  return out;
}
const COS = Array.from({ length: 64 }, (_, i) => {
  const [u, x] = [i >> 3, i & 7];
  return (u ? 0.5 : Math.SQRT1_2 / 2) * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
});

/** { width, height, data } with 4 bytes a pixel, as a JPEG; the opacity is left out. */
export function encodeJpeg({ width, height, data }, quality = 88) {
  const scale = quality < 50 ? 5000 / quality : 200 - quality * 2,
    fit = t => t.map(v => Math.min(255, Math.max(1, Math.floor((v * scale + 50) / 100)))),
    tables = [fit(LIGHT), fit(COLOUR)],
    out = [];
  const segment = (mark, body) => out.push(0xff, mark, (body.length + 2) >> 8, (body.length + 2) & 255, ...body);
  out.push(0xff, 0xd8);
  segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  tables.forEach((t, i) => segment(0xdb, [i, ...ZIGZAG.map(k => t[k])]));
  segment(0xc0, [8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
  [
    [0x00, DC_LIGHT],
    [0x10, AC_LIGHT],
    [0x01, DC_COLOUR],
    [0x11, AC_COLOUR],
  ].forEach(([id, [counts, values]]) => segment(0xc4, [id, ...counts, ...values]));
  segment(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0]);

  let buf = Buffer.alloc(1 << 16),
    n = 0,
    held = 0,
    have = 0;
  const put = ([code, bits]) => {
    held = (held << bits) | code;
    have += bits;
    while (have >= 8) {
      const v = (held >> (have - 8)) & 255;
      if (n + 2 > buf.length) buf = Buffer.concat([buf, Buffer.alloc(buf.length)]);
      buf[n++] = v;
      if (v === 255) buf[n++] = 0;
      have -= 8;
    }
    held &= (1 << have) - 1;
  };
  const size = v => 32 - Math.clz32(Math.abs(v)),
    extra = (v, bits) => [v < 0 ? v + (1 << bits) - 1 : v, bits],
    trees = [DC_LIGHT, AC_LIGHT, DC_COLOUR, AC_COLOUR].map(codes),
    last = [0, 0, 0],
    planes = [0, 1, 2].map(() => new Float32Array(64)),
    half = new Float32Array(64);
  for (let y0 = 0; y0 < height; y0 += 8)
    for (let x0 = 0; x0 < width; x0 += 8) {
      for (let i = 0; i < 64; i++) {
        const o = (Math.min(height - 1, y0 + (i >> 3)) * width + Math.min(width - 1, x0 + (i & 7))) * 4,
          [r, g, b] = [data[o], data[o + 1], data[o + 2]];
        planes[0][i] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
        planes[1][i] = -0.168736 * r - 0.331264 * g + 0.5 * b;
        planes[2][i] = 0.5 * r - 0.418688 * g - 0.081312 * b;
      }
      planes.forEach((p, c) => {
        for (let u = 0; u < 8; u++)
          for (let y = 0; y < 8; y++) {
            let s = 0;
            for (let x = 0; x < 8; x++) s += COS[u * 8 + x] * p[y * 8 + x];
            half[y * 8 + u] = s;
          }
        const t = tables[c ? 1 : 0],
          [dc, ac] = c ? [trees[2], trees[3]] : [trees[0], trees[1]];
        let zeros = 0;
        for (let k = 0; k < 64; k++) {
          const at = ZIGZAG[k],
            [u, v] = [at & 7, at >> 3];
          let s = 0;
          for (let y = 0; y < 8; y++) s += COS[v * 8 + y] * half[y * 8 + u];
          const q = Math.round(s / t[at]);
          if (!k) {
            const d = q - last[c],
              bits = size(d);
            last[c] = q;
            put(dc[bits]);
            if (bits) put(extra(d, bits));
          } else if (!q) zeros++;
          else {
            for (; zeros > 15; zeros -= 16) put(ac[0xf0]);
            const bits = size(q);
            put(ac[(zeros << 4) | bits]);
            put(extra(q, bits));
            zeros = 0;
          }
        }
        if (zeros) put(ac[0]);
      });
    }
  if (have) put([(1 << (8 - have)) - 1, 8 - have]);
  return Buffer.concat([Buffer.from(out), buf.subarray(0, n), Buffer.from([0xff, 0xd9])]);
}

/**
 * The mean colour of a JPEG, [red, green, blue] from 0 to 255, or null when it cannot be told. Only the first number
 * of each block of 8 × 8 pixels is added up (their mean), so nothing of the picture itself is worked out.
 */
export function jpegMean(b) {
  const steps = [],
    trees = {},
    parts = [];
  let i = 2,
    every = 0,
    size = null,
    plainRgb = false,
    gradual = false;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const mark = b[i + 1];
    if (mark === 0xff) {
      i++;
      continue;
    }
    if (mark === 0xd9) break;
    if (mark === 0x01 || (mark >= 0xd0 && mark <= 0xd8)) {
      i += 2;
      continue;
    }
    const len = b.readUInt16BE(i + 2),
      seg = b.subarray(i + 4, i + 2 + len);
    i += 2 + len;
    if (mark === 0xdb)
      for (let p = 0; p < seg.length;) {
        const wide = seg[p] >> 4;
        steps[seg[p] & 15] = wide ? seg.readUInt16BE(p + 1) : seg[p + 1];
        p += 1 + (wide ? 128 : 64);
      }
    else if (mark === 0xc4)
      for (let p = 0; p < seg.length;) {
        const id = seg[p],
          counts = [...seg.subarray(p + 1, p + 17)],
          n = counts.reduce((s, v) => s + v, 0);
        trees[id] = reader(counts, seg.subarray(p + 17, p + 17 + n));
        p += 17 + n;
      }
    else if (mark === 0xdd) every = seg.readUInt16BE(0);
    else if (mark === 0xee && seg.toString('latin1', 0, 5) === 'Adobe') plainRgb = seg[11] === 0;
    else if (mark === 0xc0 || mark === 0xc1 || mark === 0xc2) {
      gradual = mark === 0xc2;
      size = [seg.readUInt16BE(3), seg.readUInt16BE(1)];
      for (let k = 0; k < seg[5]; k++) {
        const [id, hv, q] = seg.subarray(6 + k * 3, 9 + k * 3);
        parts.push({ id, h: hv >> 4, v: hv & 15, q, sum: 0, n: 0 });
      }
    } else if (mark > 0xc2 && mark < 0xd0 && mark !== 0xc8 && mark !== 0xcc) return null;
    else if (mark === 0xda) {
      if (!size || ![1, 3].includes(parts.length)) return null;
      const list = [...Array(seg[0]).keys()].map(k => {
          const c = parts.find(q => q.id === seg[1 + k * 2]);
          return c && { c, dc: trees[seg[2 + k * 2] >> 4], ac: trees[16 | (seg[2 + k * 2] & 15)], last: 0 };
        }),
        [from, , how] = seg.subarray(1 + seg[0] * 2);
      let end = i;
      while (end + 1 < b.length && !(b[end] === 0xff && b[end + 1] && !(b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7)))
        end++;
      // of a picture sent bit by bit, the first pass has these numbers but for their last bits
      if (from === 0 && how >> 4 === 0 && list.every(e => e && e.dc && (gradual || e.ac)))
        scan(b.subarray(i, end), list, how & 15);
      i = end;
      if (parts.every(c => c.n)) break;
    }
  }
  if (!parts.length || !parts.every(c => c.n && steps[c.q])) return null;
  const [y, cb, cr] = parts.map((c, k) => (c.sum / c.n) * (steps[c.q] / 8) + (k && !plainRgb ? 0 : 128)),
    rgb =
      parts.length === 1
        ? [y, y, y]
        : plainRgb
          ? [y, cb, cr]
          : [y + 1.402 * cr, y - 0.344136 * cb - 0.714136 * cr, y + 1.772 * cb];
  return rgb.map(v => Math.max(0, Math.min(255, Math.round(v))));

  function scan(data, list, shift) {
    const most = k => Math.max(...parts.map(c => c[k])),
      alone = list.length === 1,
      [hm, vm] = [most('h'), most('v')],
      across = (px, e, k, m) => Math.ceil(Math.ceil((px * e.c[k]) / m) / 8),
      units = alone
        ? across(size[0], list[0], 'h', hm) * across(size[1], list[0], 'v', vm)
        : Math.ceil(size[0] / (8 * hm)) * Math.ceil(size[1] / (8 * vm));
    let at = 0,
      held = 0,
      have = 0;
    const bit = () => {
      if (!have) {
        held = at < data.length ? data[at++] : 0;
        if (held === 255 && data[at] === 0) at++;
        have = 8;
      }
      return (held >> --have) & 1;
    };
    const word = t => {
      let code = 0;
      for (let l = 0; l < 16; l++) {
        code = (code << 1) | bit();
        const k = code - t.first[l];
        if (k >= 0 && k < t.counts[l]) return t.values[t.from[l] + k];
      }
      return 0;
    };
    const bits = n => {
      let v = 0;
      while (n--) v = (v << 1) | bit();
      return v;
    };
    for (let u = 0; u < units && at < data.length; u++) {
      if (every && u && u % every === 0) {
        have = 0;
        while (at + 1 < data.length && !(data[at] === 255 && data[at + 1] >= 0xd0 && data[at + 1] <= 0xd7)) at++;
        at += 2;
        for (const e of list) e.last = 0;
      }
      for (const e of list)
        for (let k = alone ? 1 : e.c.h * e.c.v; k > 0; k--) {
          const s = word(e.dc),
            v = s ? bits(s) : 0;
          e.last += s && v < 1 << (s - 1) ? v - (1 << s) + 1 : v;
          e.c.sum += e.last * (1 << shift);
          e.c.n++;
          if (gradual) continue;
          for (let j = 1; j < 64;) {
            const rs = word(e.ac),
              more = rs & 15;
            if (!more && rs >> 4 !== 15) break;
            j += (rs >> 4) + 1;
            bits(more);
          }
        }
    }
  }
}
/** A Huffman table ready to be read: the first code of each length, and where its values start. */
function reader(counts, values) {
  const first = [],
    from = [];
  let code = 0,
    k = 0;
  for (const n of counts) {
    first.push(code);
    from.push(k);
    code = (code + n) << 1;
    k += n;
  }
  return { counts, values, first, from };
}
