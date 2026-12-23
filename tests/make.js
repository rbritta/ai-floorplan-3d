// Small files made in memory for the tests: archives, pictures and models in the forms the program reads.
import zlib from 'node:zlib';
import { encodePng } from '../src/pixels.js';

/** A ZIP archive of { name: Buffer or text }. Every other file is stored as it is, the rest compressed. */
export function zip(files, { flags = 0x800 } = {}) {
  const locals = [],
    entries = [];
  let at = 0;
  Object.entries(files).forEach(([name, content], i) => {
    const data = Buffer.from(content),
      packed = i % 2 ? data : zlib.deflateRawSync(data),
      n = Buffer.from(name),
      head = Buffer.alloc(30),
      entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(i % 2 ? 0 : 8, 8);
    head.writeUInt16LE(n.length, 26);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(flags, 8);
    entry.writeUInt16LE(i % 2 ? 0 : 8, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(n.length, 28);
    entry.writeUInt32LE(at, 42);
    locals.push(head, n, packed);
    entries.push(entry, n);
    at += 30 + n.length + packed.length;
  });
  const list = Buffer.concat(entries),
    end = Buffer.alloc(22),
    count = Object.keys(files).length;
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, list, end]);
}

/** The pixels of a picture: `at(x, y)` gives [red, green, blue, opacity]. */
export function pixels(width, height, at) {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set([...at(x, y), 255].slice(0, 4), (y * width + x) * 4);
  return { width, height, data };
}
export const png = (color, width = 8, height = 8) => encodePng(pixels(width, height, () => color));

const CORNERS = [
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 0, 1],
    [1, 1, 1],
    [0, 1, 1],
  ],
  SIDES = [
    [4, 5, 6, 7],
    [1, 0, 3, 2],
    [5, 1, 2, 6],
    [0, 4, 7, 3],
    [7, 6, 2, 3],
    [0, 1, 5, 4],
  ];
/** Boxes as an .obj: [{ name, material, min, max }], with a square of the picture on each side. */
export function objOf(boxes, { mtl = '' } = {}) {
  const out = mtl ? [`mtllib ${mtl}`] : [];
  out.push('vt 0 0', 'vt 1 0', 'vt 1 1', 'vt 0 1');
  boxes.forEach(({ name, material, min, max }, i) => {
    for (const c of CORNERS) out.push(`v ${c.map((k, d) => (k ? max[d] : min[d])).join(' ')}`);
    out.push(`g ${name}`, `usemtl ${material}`);
    for (const s of SIDES) out.push(`f ${s.map((k, j) => `${i * 8 + k + 1}/${j + 1}`).join(' ')}`);
  });
  return out.join('\n');
}

/** A box as a .3ds, z up, `size` × its points being what it measures. */
export function threeDs(min, max, { size = 1, color = [255, 0, 0], picture = '' } = {}) {
  const chunk = (id, ...body) => {
      const b = Buffer.concat(body),
        h = Buffer.alloc(6);
      h.writeUInt16LE(id, 0);
      h.writeUInt32LE(b.length + 6, 2);
      return Buffer.concat([h, b]);
    },
    floats = (...v) => Buffer.from(Float32Array.from(v).buffer),
    shorts = (...v) => Buffer.from(Uint16Array.from(v).buffer),
    text = s => Buffer.from(`${s}\0`, 'latin1'),
    tris = SIDES.flatMap(([a, b, c, d]) => [
      [a, b, c],
      [a, c, d],
    ]),
    material = chunk(
      0xafff,
      chunk(0xa000, text('paint')),
      chunk(0xa020, chunk(0x0011, Buffer.from(color))),
      chunk(0xa050, chunk(0x0030, shorts(25))),
      ...(picture ? [chunk(0xa200, chunk(0xa300, text(picture)))] : []),
    ),
    mesh = chunk(
      0x4100,
      chunk(0x4110, shorts(8), floats(...CORNERS.flatMap(c => c.map((k, d) => (k ? max[d] : min[d]))))),
      chunk(0x4140, shorts(8), floats(...CORNERS.flatMap(([x, y]) => [x, y]))),
      chunk(
        0x4120,
        shorts(tris.length),
        shorts(...tris.flatMap(t => [...t, 0])),
        chunk(0x4130, text('paint'), shorts(tris.length, ...tris.keys())),
      ),
    );
  return chunk(0x4d4d, chunk(0x3d3d, material, chunk(0x0100, floats(size)), chunk(0x4000, text('box'), mesh)));
}

/** A box as a .dae, z up, in centimetres, moved by its node. */
export function dae(min, max, by = [0, 0, 0]) {
  const v = CORNERS.flatMap(c => c.map((k, d) => (k ? max[d] : min[d])));
  return `<?xml version="1.0"?>
<!DOCTYPE COLLADA [ <!ENTITY x "y"> ]>
<c:COLLADA xmlns:c="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <c:asset><c:unit meter="0.01" name="cm"/><c:up_axis>Z_UP</c:up_axis></c:asset>
  <!-- <not> read -->
  <library_effects><effect id="e"><profile_COMMON><technique sid="t"><phong>
    <diffuse><color>0 0.5 1 1</color></diffuse></phong></technique></profile_COMMON></effect></library_effects>
  <library_materials><material id="m" name="Blue &amp; bright"><instance_effect url="#e"/></material></library_materials>
  <library_geometries><geometry id="g"><mesh>
    <source id="p"><float_array id="pa" count="24">${v.join(' ')}</float_array>
      <technique_common><accessor source="#pa" count="8" stride="3"/></technique_common></source>
    <vertices id="v"><input semantic="POSITION" source="#p"/></vertices>
    <polylist material="s" count="6"><input semantic="VERTEX" source="#v" offset="0"/>
      <vcount>4 4 4 4 4 4</vcount><p>${SIDES.flat().join(' ')}</p></polylist></mesh></geometry></library_geometries>
  <library_visual_scenes><visual_scene id="s"><node name="box"><translate>${by.join(' ')}</translate>
    <instance_geometry url="#g"><bind_material><technique_common>
      <instance_material symbol="s" target="#m"/></technique_common></bind_material></instance_geometry></node></visual_scene>
  </library_visual_scenes><scene><instance_visual_scene url="#s"/></scene></c:COLLADA>`;
}
