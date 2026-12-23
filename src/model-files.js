// What kind of file a model is, told by what is in it and not by its name, and the model as glTF.
import path from 'node:path';
import { fail } from './house.js';
import { MAGIC, readGlb, packGltf, dataUri } from './glb.js';
import { sound, toGltf } from './mesh.js';
import { readObj } from './mesh-obj.js';
import { read3ds } from './mesh-3ds.js';
import { readDae } from './mesh-dae.js';
import { isZip, openZip } from './zip.js';

const start = b =>
  b
    .subarray(0, 4096)
    .toString('latin1')
    .replace(/^(\xef\xbb\xbf|\s)+/, '');
/** 'glb', 'gltf', 'zip', '3ds', 'dae', 'obj', or null for something else. */
export function kindOf(b) {
  if (b.length >= 12 && b.readUInt32LE(0) === MAGIC) return 'glb';
  if (isZip(b)) return 'zip';
  if (b.length >= 6 && b.readUInt16LE(0) === 0x4d4d && b.readUInt32LE(2) <= b.length) return '3ds';
  const s = start(b);
  if (s[0] === '{') return 'gltf';
  if (s[0] === '<') return b.includes('<COLLADA') || /<\w+:COLLADA/.test(s) ? 'dae' : null;
  if (s.includes('\0')) return null;
  return /^\s*v\s+[-\d.]/m.test(s) || /^\s*v\s+[-\d.]/m.test(b.toString('latin1')) ? 'obj' : null;
}

/**
 * The model inside a .zip (or a .kmz): the bytes of the best one, and the files around it.
 */
export function unpack(bytes, name) {
  const files = openZip(bytes, name),
    paths = [...files.keys()].filter(p => !/(^|\/)(__MACOSX|\.)/.test(p)),
    model = ['glb', 'gltf', 'dae', 'obj', '3ds']
      .map(
        e =>
          paths.filter(p => p.toLowerCase().endsWith(`.${e}`)).sort((a, b) => files.get(b).size - files.get(a).size)[0],
      )
      .find(Boolean);
  if (!model) throw fail(`${name}: no .glb, .gltf, .dae, .obj or .3ds in the .zip`);
  return { model, bytes: files.get(model).read(), look: lookIn(files, path.posix.dirname(model)) };
}
/** Looks for a file by its name next to a folder of a .zip, in any case: its bytes, or null. */
export function lookIn(files, folder) {
  const low = new Map([...files.keys()].map(p => [p.toLowerCase(), p]));
  return rel => {
    const p = path.posix.join(folder, rel),
      hit = files.has(p) ? p : low.get(p.toLowerCase());
    return hit ? files.get(hit).read() : null;
  };
}

/** An .obj, .3ds or .dae as the parts of mesh.js, or null for another kind of file. */
export async function readMesh(bytes, look, kind = kindOf(bytes)) {
  const read = { obj: readObj, '3ds': read3ds, dae: readDae }[kind],
    mesh = read ? await read(bytes, look) : null;
  return mesh && { ...mesh, parts: mesh.parts.map(sound).filter(p => p.pos.length) };
}

/**
 * A model as { json, bin, missing }. `load(name)` brings a file a .gltf needs or fails; `look(name)` a picture of the
 * others, or null.
 */
export async function readModel(bytes, { name, load, look }) {
  const kind = kindOf(bytes);
  if (kind === 'glb') return readGlb(bytes);
  if (kind === 'zip') {
    const z = unpack(bytes, name),
      inside = kindOf(z.bytes);
    if (!inside || inside === 'zip') throw fail(`${name}: ${z.model} is not a model that can be read`);
    return readModel(z.bytes, {
      name: `${name}: ${z.model}`,
      look: z.look,
      load: async uri => {
        const b = z.look(decodeURIComponent(uri));
        if (!b) throw fail(`${name}: ${z.model} asks for "${uri}", which is not in the .zip`);
        return b;
      },
    });
  }
  if (kind === 'gltf') {
    let json = null;
    try {
      json = JSON.parse(bytes.toString('utf8'));
    } catch {
      // said below
    }
    if (json) {
      if (!json.asset || String(json.asset.version).split('.')[0] !== '2') throw fail(`${name}: only glTF 2.0`);
      return packGltf(json, async uri => dataUri(uri) || load(uri));
    }
  }
  const mesh = await readMesh(bytes, look, kind);
  if (!mesh) throw fail(`${name}: not a model that can be read (.glb, .gltf, .obj, .3ds, .dae, or a .zip with one)`);
  return { ...toGltf(mesh), missing: mesh.missing };
}
