// 3D: builds the house with Three.js from the same items as the plan.
// Walls come from the core grid (build); doors and windows become openings in them; fences, roofs and surroundings
// come from house.json.
// THREE and THREE.OrbitControls arrive as globals (vendor/).
import {
  build as buildLevel,
  levels,
  levelOf,
  index,
  houseFor,
  box,
  isRoom,
  isOutdoor,
  isObject,
  isDoor,
  isWindow,
  isWall,
  onPlan,
  cellFaces,
  gapCells,
  wallPath,
  wallThickness,
  innerBox,
  insideOf,
  openingPlace,
  outlineOf,
  floorOf,
  ceilingOf,
  doorHeight,
  fmt,
  esc,
  COLOR,
  mapLinks,
  roofPitches,
  wallsUnderRoof,
  lotBox,
  groundBox,
} from './core.js';
import {
  FURNITURE,
  brightnessOf,
  furnitureParts,
  heightOf,
  kindOf,
  lampPower,
  layerOf,
  mergeLamps,
  partsBox,
  turnOf,
  variantsOf,
} from './furniture.js';
import { layersMenu, layerInfo, keepOpen } from './layers.js';
import {
  takeRecorder,
  recordOff,
  videoList,
  captionBox,
  cameraAt,
  captionsAt,
  changes,
  meshBoxes,
  threeFlash,
  pacer,
} from './record.js';
import { connect } from './data.js';
import { GUIDES, distances, depthPicture, linePicture } from './guides.js';
import { pickLocale, stringsFor, applyStrings, fill } from './strings.js';

const THREE = window.THREE;
const $ = s => document.querySelector(s);
const status = t => {
  $('#st').textContent = t;
};
const param = k => new URLSearchParams(location.search).get(k);

let D = null,
  house = { lot: { width: 15, depth: 25 } },
  H = house, // the house with the open scenario's own settings on top
  SHOW = param('level') != null ? Number(param('level')) || 0 : null, // highest level shown; null = all
  MAT = {},
  R = {},
  view = param('view') || 'open',
  sel = null,
  lbL = [],
  lbI = 0,
  inside = null;
let locale = pickLocale(null),
  T = stringsFor(locale);
const f2 = n => fmt(n, locale);
applyStrings(T);
const stage = $('#stage');
THREE.ColorManagement.legacyMode = false;
// A lamp out of reach adds nothing to a point of the picture, yet the shader would work its whole light out there.
// With a lamp in every room, a point of the house is in reach of a few of them: the others are skipped.
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replaceAll(
  'RE_Direct( directLight, geometry, material, reflectedLight );',
  'if ( directLight.visible ) RE_Direct( directLight, geometry, material, reflectedLight );',
);
/** Without WebGL there is no 3D: say so instead of loading forever. */
function newRenderer() {
  try {
    return new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  } catch (e) {
    $('#st').textContent = T.noWebgl;
    throw e;
  }
}
const renderer = newRenderer();
const FULL = Math.min(devicePixelRatio, 2);
renderer.setPixelRatio(FULL);
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.localClippingEnabled = true; // see cutAt
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// where no colour is drawn there is nothing at all: the picture always has its sky, and guides() reads the rest
renderer.setClearColor(0x000000, 0);
stage.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#b9d3e6');
const cam = new THREE.PerspectiveCamera(50, 1, 0.05, 400);
const ctl = new THREE.OrbitControls(cam, renderer.domElement);
ctl.enableDamping = true;
ctl.maxPolarAngle = Math.PI * 0.495;
// How much light there is. A surface shows its own colour when the lights on it add up to 1, and past that it comes
// out white whatever its colour: with more light than this, a pale floor, the walls and a white bed were one white
// area. By day the sky and the sun on a floor add up to 1 (the sun stands 40° up, so a floor takes 0.64 of it), and
// the lamp of a room walked into leaves the floor under it at 1 too.
const LIGHT = { sky: 0.62, sun: 0.59, nightSky: 0.12, nightSun: 0.04, room: 0.45 };
const hemi = new THREE.HemisphereLight('#ffffff', '#b9b2a3', LIGHT.sky);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff6e8', LIGHT.sun);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const lamp = new THREE.PointLight('#fff3e0', 0, 12, 1);
scene.add(lamp);
let G = new THREE.Group();
scene.add(G);
// the layers menu (app/layers.js): hidden layers are not built; night turns the lights on
// the layers live in the side panel, under the house; the Mezzanine button, in the header, hides the mezzanine and
// what stands on it, so what is under it shows in every view; the fences of the lot are one more line of the layers
const lyBox = document.createElement('div');
const LY = layersMenu(lyBox, {
  inline: true,
  mezzanine: $('#b-mez'),
  fences: true,
  onChange: what => {
    nightButton();
    rebuild();
    if (REC)
      REC.act({ act: 'layers', state: LY.state(), cap: layerCaption(what), ...(what.on ? { id: what.layer } : {}) });
  },
});
/** The Night button in the header: pressed while the lights are on. */
function nightButton() {
  $('#b-night').setAttribute('aria-pressed', LY.night ? 'true' : 'false');
}
$('#b-night').addEventListener('click', () => LY.setNight(!LY.night));
/** The caption of a layer switched: only the action, in a few words. */
function layerCaption(w) {
  if (w.layer) return fill(w.on ? T.capLayerOn : T.capLayerOff, layerInfo(w.layer, H, T).name);
  if ('night' in w) return w.night ? T.capNight : T.capDay;
  if ('mezzanine' in w) return w.mezzanine ? T.capMezzanineOn : T.capMezzanineOff;
  if ('fences' in w) return fill(w.fences ? T.capLayerOn : T.capLayerOff, layerInfo('fences', H, T).name);
  return fill(w.labels ? T.capLayerOn : T.capLayerOff, T.labelsLayer);
}
// a video: REC keeps the take while recording; REPLAY plays one back, frame by frame, for the server to film
const REPLAY = param('replay') === '1';
let REC = null,
  RECOFF = null, // the Record button where nothing can be recorded
  VL = null,
  replayT = 0,
  replayNarrow = false; // a take recorded on a narrow view, where only the picked room has its label
const FLASH = threeFlash(THREE, scene, () => (REPLAY ? replayT * 1000 : performance.now()));

const matCache = {};
const mat = (c, o = {}) => {
  const k = c + JSON.stringify(o);
  return matCache[k] || (matCache[k] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...o }));
};
/** Finish material by its key in house.json (`materials`). */
const finish = k => {
  const m = MAT[k] || { color: '#cccccc' };
  if (m.image) return pictured(m);
  return m.pattern === 'relief'
    ? relief()
    : mat(m.color || '#cccccc', m.glossy ? { roughness: 0.15, metalness: 0.1 } : {});
};
const pictures = new Map();
/**
 * A finish with a picture (a photo of a tile, of a wood floor), repeated over the surface: until it loads, and when it
 * does not, the material's colour. What wears it is mapped in metres (see metres), so the picture has its real size.
 */
function pictured(m) {
  const k = JSON.stringify([m.image, m.size, m.angle, m.offset, m.color, m.glossy]);
  if (pictures.has(k)) return pictures.get(k);
  const out = new THREE.MeshStandardMaterial({
    color: m.color || '#cccccc',
    ...(m.glossy ? { roughness: 0.15, metalness: 0.1 } : { roughness: 0.85 }),
  });
  out.userData.metres = true;
  pictures.set(k, out);
  loadingModels++;
  const done = () => {
    loadingModels--;
    redraw();
  };
  new THREE.TextureLoader().load(
    m.image.split('/').map(encodeURIComponent).join('/'),
    t => {
      const [w, h] = m.size || [1, t.image.height / t.image.width || 1],
        a = (-(m.angle || 0) * Math.PI) / 180,
        [ox, oy] = m.offset || [0, 0];
      t.encoding = THREE.sRGBEncoding;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      t.repeat.set(1 / w, 1 / h);
      t.rotation = a;
      t.offset.set(-(Math.cos(a) * ox + Math.sin(a) * oy) / w, -(Math.cos(a) * oy - Math.sin(a) * ox) / h);
      out.map = t;
      out.color.set('#ffffff');
      out.needsUpdate = true;
      done();
    },
    undefined,
    () => {
      console.warn(`${m.image} did not load`);
      done();
    },
  );
  return out;
}
/**
 * Maps a mesh in metres when its finish has a picture: seen from in front, a wall's starts at the ground and runs to
 * the right; a floor's lies along the plan, so it goes on from one piece of floor to the next.
 */
function metres(b) {
  if (!b.material.userData.metres) return b;
  const at = b.geometry.attributes.position,
    n = b.geometry.attributes.normal,
    uv = new Float32Array(at.count * 2),
    p = b.position;
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i) + p.x,
      y = at.getY(i) + p.y,
      z = at.getZ(i) + p.z,
      [nx, ny, nz] = [n.getX(i), n.getY(i), n.getZ(i)];
    if (Math.abs(ny) > 0.7) uv.set([x, -z], i * 2);
    else if (Math.abs(nx) > Math.abs(nz)) uv.set([nx > 0 ? -z : z, y], i * 2);
    else uv.set([nz > 0 ? x : -x, y], i * 2);
  }
  b.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return b;
}
// what the next cubes are, for the node names of the glTF export
let part = 'part';
function cube(x0, x1, y0, y1, z0, z1, m, sh = true) {
  const w = x1 - x0,
    d = z1 - z0,
    h = y1 - y0;
  if (w <= 0.001 || d <= 0.001 || h <= 0.001) return null;
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  b.name = part;
  b.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  if (sh) {
    b.castShadow = true;
    b.receiveShadow = true;
  }
  G.add(metres(b));
  return b;
}
/**
 * A block over a rectangle of the plan whose bottom and top may slope along one axis (0: x, 1: the plan's y): the
 * bottom is b0 high at the low end of the axis and b1 at the other, the top t0 and t1. A pitch of a roof, and the
 * piece of wall that goes up to it.
 */
function wedge(x0, x1, y0, y1, axis, b0, b1, t0, t1, m) {
  const w = x1 - x0,
    d = y1 - y0;
  if (w <= 0.001 || d <= 0.001 || (t0 - b0 <= 0.001 && t1 - b1 <= 0.001)) return null;
  const g = new THREE.BoxGeometry(w, 1, d),
    at = g.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const k = (axis ? at.getZ(i) / d : at.getX(i) / w) + 0.5;
    at.setY(i, at.getY(i) > 0 ? t0 + (t1 - t0) * k : b0 + (b1 - b0) * k);
  }
  g.computeVertexNormals();
  const b = new THREE.Mesh(g, m);
  b.name = part;
  b.position.set((x0 + x1) / 2, 0, (y0 + y1) / 2);
  b.castShadow = true;
  b.receiveShadow = true;
  G.add(metres(b));
  return b;
}
/** A piece of ground of any shape: its corners on the plan ([x, y]), from z0 to z1 high. */
function patch(points, z0, z1, m) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))),
    g = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false }).rotateX(Math.PI / 2),
    b = new THREE.Mesh(g, m);
  b.name = part;
  b.position.y = z1;
  b.receiveShadow = true;
  G.add(metres(b));
  return b;
}
/** A block along a line of the plan in any direction, `t` thick, from z0 to z1 high (a stretch of fence). */
function bar(x0, y0, x1, y1, t, z0, z1, m) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  if (len <= 0.001 || z1 - z0 <= 0.001) return null;
  const b = new THREE.Mesh(new THREE.BoxGeometry(len, z1 - z0, t), m);
  b.name = part;
  b.position.set((x0 + x1) / 2, (z0 + z1) / 2, (y0 + y1) / 2);
  b.rotation.y = -Math.atan2(y1 - y0, x1 - x0);
  b.castShadow = true;
  b.receiveShadow = true;
  G.add(metres(b));
  return b;
}
/**
 * Faces gathered by material, for the walls that are drawn: `add(material, corners [[x, y, height]], uv)`, then
 * `done(z, id)` puts them in the scene as one mesh per material, z high.
 */
function sheets() {
  const by = new Map();
  return {
    add(m, corners, uv) {
      if (!by.has(m)) by.set(m, { at: [], uv: [], idx: [] });
      const s = by.get(m),
        n = s.at.length / 3;
      corners.forEach(([x, y, h], i) => {
        s.at.push(x, h, y);
        s.uv.push(...uv[i]);
      });
      for (let i = 1; i + 1 < corners.length; i++) s.idx.push(n, n + i, n + i + 1);
    },
    done(z, id, shadow = true) {
      for (const [m, s] of by) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(s.at, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(s.uv, 2));
        g.setIndex(s.idx);
        g.computeVertexNormals();
        const b = new THREE.Mesh(g, m);
        b.name = part;
        b.position.y = z;
        b.castShadow = shadow;
        b.receiveShadow = true;
        if (id) tag(b, id);
        G.add(b);
      }
    },
  };
}
/**
 * The drawn walls of a level (type "wall"), up to `most` high: each side with its finish, which goes round the ends
 * and into the openings up to the middle of the wall; the skirting boards; and the glass of the windows drawn with no
 * model.
 */
function drawnWalls(b, z, most, wm) {
  if (!b.drawn) return;
  for (const w of b.drawn.walls) {
    const it = w.item,
      out = sheets(),
      side = s => (it[s] ? finish(it[s]) : wm),
      by = { left: side('left'), right: side('right') },
      top = it.topFinish ? finish(it.topFinish) : null;
    part = 'wall';
    cellFaces(w.halves(), { length: w.path.length, capped: w.capped, most }, (what, corners, uv, s) =>
      out.add((what === 'top' && top) || by[s], corners, uv),
    );
    for (const k of w.skirting) {
      const m = k.material ? finish(k.material) : by[k.side];
      cellFaces(k.cells, { length: w.path.length, most }, (_, corners, uv) => out.add(m, corners, uv));
    }
    out.done(z, w.id);
  }
  b.openings.forEach((o, k) => {
    if (!o.glass || o.bot >= most || (R[o.id].model && !wantModel(R[o.id].model).failed)) return;
    const out = sheets();
    part = `${o.id} glass`;
    for (const w of b.drawn.walls)
      cellFaces(gapCells(w.cells, k), { most }, (what, corners, uv) => {
        if (what === 'left' || what === 'right') out.add(GLASS(), corners, uv);
      });
    out.done(z, null, false);
  });
}
const GLASS = () => mat('#9cc7de', { transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.2 });
// lights of the night view, filled while building
let lamps = [];
// what the loop draws next: `redraw()` asks for frames after anything that changes the picture
let due = 3, // frames still to draw
  moved = false, // the camera moved since the last frame
  drawn = 0, // when the last frame was drawn
  frames = 0; // frames drawn so far
const PACE = pacer();
function redraw(n = 2) {
  due = Math.max(due, n);
}
/**
 * The picture quality: the share of the points of the screen, on each side, that a frame has. High draws them all,
 * always; medium fewer, always; auto all of them, and fewer while the camera moves on a machine that takes long over a
 * frame (the pacer). It is chosen in the header and kept in this browser, since it is about the machine and not about
 * the house. A video being made (a replay) always draws them all.
 */
const QUALITY = { high: 1, medium: 0.7, auto: 0 };
let quality = 'high';
try {
  const q = localStorage.getItem('floorplan3d-quality');
  if (q && Object.hasOwn(QUALITY, q)) quality = q;
} catch {
  /* private mode: high */
}
$('#quality').value = quality;
$('#quality').addEventListener('change', e => {
  quality = Object.hasOwn(QUALITY, e.target.value) ? e.target.value : 'high';
  try {
    localStorage.setItem('floorplan3d-quality', quality);
  } catch {
    /* private mode */
  }
  redraw();
});
const FACE_ANGLE = { 'x+': 0, 'y+': Math.PI / 2, 'x-': Math.PI, 'y-': -Math.PI / 2 };
/**
 * A camera or floodlight with a target: its parts turn to look at the point, and the ground it covers shows as a
 * fan in its layer's colour (fov degrees wide, range metres long; a camera sees 90° and 12 m unless it says).
 */
/** Turns the meshes of a piece by deg (clockwise on the plan) around the point cx, cy. */
function turn(made, cx, cy, deg) {
  const g = new THREE.Group();
  g.position.set(cx, 0, cy);
  g.rotation.y = (-deg * Math.PI) / 180;
  for (const m of made) {
    G.remove(m);
    m.position.x -= cx;
    m.position.z -= cy;
    g.add(m);
  }
  G.add(g);
}
function aim(r, made, z) {
  const [x0, y0, x1, y1] = box(r),
    cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2,
    [tx, ty] = r.target,
    a = Math.atan2(ty - cy, tx - cx),
    d = a - FACE_ANGLE[r.facing || 'y+'];
  const g = new THREE.Group();
  g.position.set(cx, 0, cy);
  g.rotation.y = -d;
  for (const m of made) {
    G.remove(m);
    m.position.x -= cx;
    m.position.z -= cy;
    g.add(m);
  }
  G.add(g);
  const cam = r.kind === 'camera',
    fov = ((r.fov || (cam ? 90 : 60)) * Math.PI) / 180,
    range = r.range || (cam ? 12 : 10),
    n = 24,
    pts = [cx, z + 0.04, cy];
  for (let i = 0; i <= n; i++) {
    const t = a - fov / 2 + (fov * i) / n;
    pts.push(cx + Math.cos(t) * range, z + 0.04, cy + Math.sin(t) * range);
  }
  const idx = [];
  for (let i = 1; i <= n; i++) idx.push(0, i, i + 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  geo.setIndex(idx);
  const fan = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      color: layerInfo(layerOf(r), H, T).color,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  fan.name = `${r.id} view`;
  fan.renderOrder = 2;
  G.add(fan);
}
/**
 * Night view: sun and sky down, and a lamp at each light that is shown (a spot for a floodlight with a target). Lamps
 * that stand close together shine as one (mergeLamps): every lamp is worked out at every point of the picture.
 */
function nightLights() {
  const on = LY.night;
  scene.background = new THREE.Color(on ? '#0f1824' : '#b9d3e6');
  sun.intensity = on ? LIGHT.nightSun : LIGHT.sun;
  // by night the sun is too weak for its shadows to show: leaving them out spares drawing the whole house once more
  sun.castShadow = !on;
  hemi.intensity = on ? LIGHT.nightSky : LIGHT.sky;
  const all = lamps.map(({ r, p, z }) => ({
    x: (p.x0 + p.x1) / 2,
    y: (p.y0 + p.y1) / 2,
    h: z + p.z0 - 0.05,
    power: lampPower(r),
    reach: r.kind === 'floodlight' ? 12 : 6,
    ...(r.kind === 'floodlight' && r.target ? { alone: true, r, z } : {}),
  }));
  for (const l of mergeLamps(all)) {
    let o;
    if (l.alone) {
      o = new THREE.SpotLight(
        '#fff1d0',
        2.2 * brightnessOf(l.r),
        l.r.range || 14,
        ((l.r.fov || 60) * Math.PI) / 360,
        0.4,
        1.2,
      );
      o.target.position.set(l.r.target[0], l.z, l.r.target[1]);
      G.add(o.target);
    } else o = new THREE.PointLight('#ffe9c4', l.power, l.reach, 1.6);
    o.position.set(l.x, l.h, l.y);
    G.add(o);
  }
}
/** A round part of a piece of furniture (cylinder, ball or cone) filling its box. */
function solid(p, z, m) {
  const w = p.x1 - p.x0,
    d = p.y1 - p.y0,
    h = p.z1 - p.z0;
  if (w <= 0.001 || d <= 0.001 || h <= 0.001) return null;
  const g =
    p.shape === 'ball'
      ? new THREE.SphereGeometry(0.5, 20, 14)
      : p.shape === 'cone'
        ? new THREE.ConeGeometry(0.5, 1, 20)
        : new THREE.CylinderGeometry(0.5, 0.5, 1, 20);
  const b = new THREE.Mesh(g, m);
  b.name = part;
  b.position.set((p.x0 + p.x1) / 2, z + (p.z0 + p.z1) / 2, (p.y0 + p.y1) / 2);
  // a cylinder lies along x or along the plan's y (three's z) when its axis says so
  if (p.axis === 'x') {
    b.rotation.z = Math.PI / 2;
    b.scale.set(h, w, d);
  } else if (p.axis === 'y') {
    b.rotation.x = Math.PI / 2;
    b.scale.set(w, d, h);
  } else b.scale.set(w, h, d);
  b.castShadow = true;
  b.receiveShadow = true;
  G.add(b);
  return b;
}
// ---------- models: glTF from models/<key>.glb (src/models.js puts them in metres, y up, front to +z) ----------
const MODELS = new Map();
let loadingModels = 0,
  loaderP = null;
/** The glTF loader, a plain script loaded the first time a model is needed. */
const gltfLoader = () =>
  loaderP ||
  (loaderP = new Promise((ok, ko) => {
    if (THREE.GLTFLoader) return ok(new THREE.GLTFLoader());
    const s = document.createElement('script');
    s.src = 'vendor/GLTFLoader.js';
    s.onload = () => ok(new THREE.GLTFLoader());
    s.onerror = () => ko(new Error('vendor/GLTFLoader.js did not load'));
    document.head.appendChild(s);
  }));
/** { scene } once loaded; until then (or when it fails) the object is drawn by its kind or as a block. */
function wantModel(key) {
  if (MODELS.has(key)) return MODELS.get(key);
  const e = { scene: null, failed: false };
  MODELS.set(key, e);
  loadingModels++;
  gltfLoader()
    .then(l => new Promise((ok, ko) => l.load('models/' + encodeURIComponent(key) + '.glb', ok, undefined, ko)))
    .then(g => {
      e.scene = g.scene;
      e.scene.traverse(o => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
    })
    .catch(err => {
      e.failed = true;
      console.warn(`model ${key}:`, (err && err.message) || err);
    })
    .finally(() => {
      loadingModels--;
      rebuild();
    });
  return e;
}
const FACE_Y = { 'y+': 0, 'x+': Math.PI / 2, 'y-': Math.PI, 'x-': -Math.PI / 2 };
/**
 * A model in a box w × d × h with its foot at (x, y) of the plan, z high: as big as fits, its proportions kept, or
 * with `stretch` filling the box whatever they are; `mirror` swaps its left and right. The group, or null when the
 * model has no size.
 */
function putModel(src, { x, y, z, w, d, h, turn = 0, stretch, mirror, name }) {
  const inner = src.clone(true),
    bb = new THREE.Box3().setFromObject(inner),
    sz = bb.getSize(new THREE.Vector3()),
    dims = [sz.x, sz.y, sz.z];
  if (!(stretch ? Math.max(...dims) > 0 : Math.min(...dims) > 0)) return null;
  inner.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  const o = new THREE.Group(),
    one = Math.min(w / sz.x, d / sz.z, h / sz.y),
    // a flat model (a picture on a wall) has no thickness to stretch
    fit = (to, size) => (size > 1e-6 ? to / size : 1),
    k = stretch ? [fit(w, sz.x), fit(h, sz.y), d ? fit(d, sz.z) : (fit(w, sz.x) + fit(h, sz.y)) / 2] : [one, one, one];
  o.add(inner);
  o.scale.set(mirror ? -k[0] : k[0], k[1], k[2]);
  o.rotation.y = turn;
  o.position.set(x, z, y);
  o.name = name;
  o.traverse(m => {
    if (m.isMesh) m.userData.shared = true; // its geometry belongs to the loaded model: not disposed on a rebuild
  });
  G.add(o);
  return o;
}
/** A model in the object's box, on its floor plus z, its front to facing. */
function placeModel(r, src, z) {
  const [x0, y0, x1, y1] = partsBox(r, box(r)),
    f = r.facing || 'y+',
    side = f[0] === 'x',
    o = putModel(src, {
      x: (x0 + x1) / 2,
      y: (y0 + y1) / 2,
      z: z + (Number(r.z) || 0),
      w: side ? y1 - y0 : x1 - x0,
      d: side ? x1 - x0 : y1 - y0,
      h: heightOf(r),
      turn: (FACE_Y[f] || 0) - (turnOf(r) * Math.PI) / 180,
      stretch: r.stretch,
      mirror: r.mirror,
      name: `${r.id} model ${r.model}`,
    });
  o?.traverse(m => {
    if (m.isMesh) m.userData.id = r.id;
  });
  return !!o;
}
/**
 * The model of a door or a window, filling its opening, up to `most` high; false while it loads and when it has none.
 */
function openingModel(r, room, z, bot, top, most = Infinity) {
  const e = r.model ? wantModel(r.model) : null,
    at = e && e.scene && openingPlace(r, room),
    o =
      at &&
      putModel(e.scene, {
        ...{ x: at.x, y: at.y, z: z + bot, w: at.w, d: r.depth, h: top - bot },
        turn: (-at.rot * Math.PI) / 180,
        stretch: true,
        mirror: r.mirror,
        name: `${r.id} leaf model ${r.model}`,
      });
  if (o && top > most)
    o.traverse(m => {
      if (m.isMesh) m.material = cutAt(m.material, z + most);
    });
  return !!o;
}
/** A material that shows nothing above a height: walls cut low take the windows in them along. */
const cutMaterials = new WeakMap();
function cutAt(m, height) {
  if (!cutMaterials.has(m)) cutMaterials.set(m, new Map());
  const by = cutMaterials.get(m);
  if (!by.has(height)) {
    const c = m.clone();
    c.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, -1, 0), height)];
    by.set(height, c);
  }
  return by.get(height);
}
/**
 * The finish of a ceiling. Its shadow is taken from its top too: from the underside alone the light
 * got past it and left a bright band along the top of the walls.
 */
function ceilingFinish(name) {
  const m = finish(name);
  m.shadowSide = THREE.DoubleSide;
  return m;
}
const tag = (m, id) => {
  if (!m) return;
  m.userData.id = id;
  m.name = `${id} ${m.name}`;
};
const area = r => r.w * r.h;

// ---------- building the scene ----------
// Each level is built by the core (walls, floors, openings) and raised to its elevation.
function build() {
  redraw();
  scene.remove(G);
  G.traverse(o => {
    if (o.geometry && !o.userData.shared) o.geometry.dispose();
  });
  G = new THREE.Group();
  G.name = 'house';
  scene.add(G);
  lamps = [];
  const all = Object.values(R).filter(onPlan),
    byId = index(all),
    d = H.defaults || {};
  const every = levels(all),
    shown = SHOW == null ? every : every.filter(l => l <= SHOW),
    top = shown[shown.length - 1];
  const low = view === 'low' || view === 'top',
    roof = view === 'front' || view === 'inside';
  // the roofs of house.json, with the house whole: a level left out would leave them in the air
  const roofs = roof && shown.length === every.length ? H.roofs || [] : [],
    pitches = roofs.flatMap(rf => roofPitches(rf).map(p => ({ ...p, roof: rf }))),
    raising = pitches.filter(p => !p.roof.open),
    built = shown.map(lv => buildLevel(H, all, lv, { roofless: !roof }));

  // surroundings: ground, streets, sidewalks, the lot's lawn
  part = 'ground';
  for (const s of H.surroundings || []) {
    part = s.id ? `ground ${s.id}` : 'ground';
    const m = s.material ? finish(s.material) : mat(s.color || '#8f9478'),
      z = s.level ?? 0,
      b = s.points ? patch(s.points, Math.min(z, 0) - 0.03, z, m) : cube(s.x0, s.x1, z - 0.03, z, s.y0, s.y1, m, false);
    if (b) b.receiveShadow = true;
    // a street or sidewalk with an id is picked by a tap, like an item: its panel shows its photos
    if (b && s.id) b.userData.id = s.id;
  }
  const wm = finish(d.wall || 'wall'),
    glass = GLASS(),
    beam = finish(d.beam || 'beam');
  let ground = null;
  shown.forEach((lv, li) => {
    const b = built[li],
      z = lv,
      here = r => levelOf(r, byId) === lv,
      CH = b.rooms.map(r => ceilingOf(r, H)),
      capped = low && lv === top;
    if (lv === every[0]) ground = b;
    // outdoor areas: the smaller one sits on top
    part = 'area';
    const grounds = [];
    all
      .filter(r => isOutdoor(r) && here(r))
      .sort((p, q) => area(q) - area(p))
      .forEach((r, k) => {
        const [a, bb, c, e] = box(r),
          // the floor of a room with drawn walls is 1 cm high: an area that reaches it stays under it
          under = b.shapes.some(s => {
            const q = box(b.rooms[s.o]);
            return q[0] < c && q[2] > a && q[1] < e && q[3] > bb;
          }),
          top = under ? Math.min(0.008, 0.002 + k * 0.001) : 0.025 + k * 0.004;
        grounds.push({ r, top });
        const m = finish(floorOf(r, H));
        tag(r.points || r.rot % 90 ? patch(outlineOf(r), z, z + top, m) : cube(a, c, z, z + top, bb, e, m), r.id);
      });
    // the top of what a piece stands on: a room's floor, else the outdoor area on top, else the ground
    const inside = (q, x, y) => x >= q.x0 && x <= q.x1 && y >= q.y0 && y <= q.y1;
    const floorAt = (x, y) =>
      b.floors.some(q => inside(q, x, y))
        ? 0.06
        : b.shapes.some(q => insideOf(b.rooms[q.o], x, y))
          ? 0.01
          : (grounds.findLast(q => insideOf(q.r, x, y)) || { top: 0 }).top;
    // floors and ceilings, already cut for L shapes; door thresholds included
    for (const q of b.floors) {
      part = 'floor';
      const r = b.rooms[q.o],
        f = cube(q.x0, q.x1, z > 0 ? z - 0.12 : z, z + 0.06, q.y0, q.y1, finish(floorOf(r, H)));
      tag(f, r.id);
      if (f) f.castShadow = false;
      // a vaulted room has no ceiling of its own: the roof over it is its ceiling
      if (roof && !(r.vaulted && roofs.length)) {
        part = `${r.id} ceiling`;
        cube(q.x0, q.x1, z + CH[q.o], z + CH[q.o] + 0.12, q.y0, q.y1, ceilingFinish(d.ceiling || 'ceiling'));
        if (r.ceilingFinish)
          cube(q.x0, q.x1, z + CH[q.o] - 0.03, z + CH[q.o], q.y0, q.y1, finish(r.ceilingFinish), false);
      }
    }
    // the same for the rooms with drawn walls, whatever their outline: the smaller one, last, sits on top
    b.shapes.forEach((q, k) => {
      const r = b.rooms[q.o],
        up = q.under ? 0.01 : 0.01 + Math.min(k, 30) * 0.0003;
      part = 'floor';
      tag(patch(q.points, z > 0 ? z - 0.12 : z, z + up, finish(floorOf(r, H))), r.id);
      if (!roof || q.under || (r.vaulted && roofs.length)) return;
      part = `${r.id} ceiling`;
      const lid = patch(q.points, z + CH[q.o], z + CH[q.o] + 0.12, ceilingFinish(d.ceiling || 'ceiling'));
      lid.castShadow = true; // the sun comes in by the windows only
      if (r.ceilingFinish) patch(q.points, z + CH[q.o] - 0.03, z + CH[q.o], finish(r.ceilingFinish));
    });
    // objects: a plain block, or the parts of a piece of furniture (src/furniture.js)
    for (const r of all.filter(r => isObject(r) && here(r) && !LY.hidden(r))) {
      part = 'object';
      const z = lv + floorAt(r.x, r.y);
      if (r.model) {
        const e = wantModel(r.model);
        if (e.scene && placeModel(r, e.scene, z)) {
          // a lamp drawn by a model shines where its kind has the light
          if (LY.night && r.kind)
            for (const p of furnitureParts(r, partsBox(r, box(r))))
              if (p.glow && lamps.length < 400) lamps.push({ r, p, z });
          continue;
        }
      }
      const t = turnOf(r);
      // one block: a plain one, or the slab of a mezzanine; `floor` gives either a finish
      if (!r.kind || r.kind === 'box' || r.kind === 'mezzanine') {
        const [a, bb, c, e] = partsBox(r, box(r)),
          z0 = z + (Number(r.z) || 0),
          skin = r.floor ? finish(r.floor) : mat(r.color || FURNITURE[kindOf(r)].color),
          m = cube(a, c, z0, z0 + heightOf(r), bb, e, skin);
        tag(m, r.id);
        if (t && m) turn([m], r.x, r.y, t);
        continue;
      }
      const made = [];
      for (const p of furnitureParts(r, partsBox(r, box(r)))) {
        part = p.part;
        const m =
          p.texture === 'weave' || p.texture === 'shag'
            ? weave(p.color, p.x1 - p.x0, p.y1 - p.y0, p.texture === 'shag')
            : mat(p.color, {
                ...(p.gloss ? { roughness: 0.2, metalness: 0.15 } : {}),
                ...(p.opacity ? { transparent: true, opacity: p.opacity, depthWrite: false } : {}),
                ...(p.glow ? { emissive: p.color, emissiveIntensity: LY.night ? 1.4 : 0.35 } : {}),
              });
        const mesh = p.shape === 'box' ? cube(p.x0, p.x1, z + p.z0, z + p.z1, p.y0, p.y1, m) : solid(p, z, m);
        tag(mesh, r.id);
        if (mesh) made.push(mesh);
        if (p.glow && LY.night && lamps.length < 400) lamps.push({ r, p, z });
      }
      if (t) turn(made, r.x, r.y, t);
      else if (r.target) aim(r, made, z);
    }
    // door leaves
    for (const dr of all.filter(r => isDoor(r) && here(r))) {
      // on a drawn wall a door stands on the floor of its rooms, 1 cm high; elsewhere floors are 6 cm high
      const foot = b.doors[dr.id] && b.doors[dr.id].drawn ? 0.01 : 0.06;
      if (!openingModel(dr, null, z, foot, doorHeight(dr))) leaf(dr, doorHeight(dr), z);
    }
    const most = capped ? 1.1 : Infinity;
    for (const op of b.ops)
      if (op.kind === 'window' && op.bot < most) openingModel(R[op.id], byId[R[op.id].room], z, op.bot, op.top, most);
    drawnWalls(b, z, most, wm);
    // walls: whole, or around a door or window opening
    for (const w of b.walls) {
      part = w.op ? `wall at ${w.op.id}` : 'wall';
      const h = capped ? Math.min(w.h, 1.1) : w.h;
      const piece = (y0, y1, m = wm) => {
        if (y1 > y0) cube(w.x0, w.x1, z + y0, z + y1, w.y0, w.y1, m);
      };
      // under a roof the wall goes up to it, unless another storey stands on it
      if (raising.length) {
        const cx = (w.x0 + w.x1) / 2,
          cy = (w.y0 + w.y1) / 2;
        if (!built.slice(li + 1).some(u => u.occupied(cx, cy)))
          for (const q of wallsUnderRoof(raising, w, z + w.h))
            wedge(q.x0, q.x1, q.y0, q.y1, q.axis, z + w.h, z + w.h, q.z0, q.z1, w.op && w.op.clere ? glass : wm);
      }
      const op = w.op;
      if (!op) {
        piece(0, h);
        continue;
      }
      piece(0, Math.min(op.bot, h));
      if (op.clere && !capped) {
        piece(op.top, Math.min(op.top + 0.2, h), beam);
        piece(op.top + 0.2, h, glass);
      } else piece(Math.min(op.top, h), h);
      const framed = R[op.id].model && !wantModel(R[op.id].model).failed;
      if (op.glass && !capped && !framed) piece(op.bot, Math.min(op.top, h), glass);
      // an open side closed with glass: frames every 1.5 m under the beam (on the same grid on every piece of it)
      if (op.clere && op.glass && !capped) {
        const alongX = w.x1 - w.x0 >= w.y1 - w.y0,
          [a0, a1] = alongX ? [w.x0, w.x1] : [w.y0, w.y1],
          [b0, b1] = alongX ? [w.y0, w.y1] : [w.x0, w.x1],
          mid = (b0 + b1) / 2,
          post = (p, z0, z1) =>
            alongX
              ? cube(p - 0.025, p + 0.025, z + z0, z + z1, mid - 0.03, mid + 0.03, beam)
              : cube(mid - 0.03, mid + 0.03, z + z0, z + z1, p - 0.025, p + 0.025, beam);
        for (let p = Math.ceil(a0 / 1.5) * 1.5; p < a1; p += 1.5) post(p, op.bot, op.top);
        if (alongX) cube(a0, a1, z + op.bot, z + op.bot + 0.05, mid - 0.03, mid + 0.03, beam);
        else cube(mid - 0.03, mid + 0.03, z + op.bot, z + op.bot + 0.05, a0, a1, beam);
      }
    }
  });
  // roofs: each pitch a slab, its thickness above the height it was given
  roofs.forEach((rf, i) => {
    part = `roof ${rf.name || i}`;
    const t = rf.thickness || 0.12,
      // a lining (wood, plaster) is the lowest 3 cm of the roof, seen from under it
      u = rf.lining ? Math.min(0.03, t / 2) : 0,
      m = rf.material ? finish(rf.material) : mat(rf.color || '#a9583c');
    for (const p of roofPitches(rf)) {
      wedge(p.x0, p.x1, p.y0, p.y1, p.axis, p.z0 + u, p.z1 + u, p.z0 + t, p.z1 + t, m);
      if (u) wedge(p.x0, p.x1, p.y0, p.y1, p.axis, p.z0, p.z1, p.z0 + u, p.z1 + u, finish(rf.lining));
    }
  });
  // fences: where the house touches the line, its own wall does the job; none while the Fences layer is off
  part = 'fence';
  const taken = (x, y) => !!ground && ground.occupied(x, y);
  const bars = [];
  for (const c of LY.fences ? H.fences || [] : []) {
    const [x0, y0] = c.from,
      [x1, y1] = c.to,
      len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 0.01) continue;
    const ux = (x1 - x0) / len,
      uy = (y1 - y0) / len,
      nx = -uy,
      ny = ux;
    if (c.type === 'feature') {
      fence(c, x0, y0, x1, y1, bars);
      continue;
    }
    const n = Math.max(1, Math.round(len / 0.05));
    let st = null;
    const free = t => {
      const px = x0 + ux * t,
        py = y0 + uy * t;
      return !taken(px + nx * 0.15, py + ny * 0.15) && !taken(px - nx * 0.15, py - ny * 0.15);
    };
    for (let i = 0; i <= n; i++) {
      const t = (len * i) / n,
        ok = i < n && free(t + len / n / 2);
      if (ok && st == null) st = t;
      if (!ok && st != null) {
        fence(c, x0 + ux * st, y0 + uy * st, x0 + ux * t, y0 + uy * t, bars);
        st = null;
      }
    }
  }
  if (bars.length) {
    // each bar from 10 cm above the ground to just under the top rail of its railing
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 1, 0.03), mat('#1d1f22'), bars.length);
    im.name = 'fence bars';
    const m4 = new THREE.Matrix4();
    bars.forEach((p, i) => {
      m4.makeScale(1, p[2] - 0.1, 1).setPosition(p[0], (p[2] + 0.1) / 2, p[1]);
      im.setMatrixAt(i, m4);
    });
    im.castShadow = true;
    G.add(im);
  }
  labels(
    all.filter(r => (isRoom(r) || isOutdoor(r)) && r.label !== false && shown.includes(levelOf(r, byId))),
    byId,
  );
  nightLights();
  paint();
}
/**
 * A woven, slightly fuzzy texture in the part's colour (a rug), repeated every 25 cm of the part; `shag`: a deep pile,
 * strands every way and no threads, with the same picture as relief.
 */
const weaveCache = {};
function weave(color, w, d, shag = false) {
  const k = color + ' ' + Math.round(w * 4) + ' ' + Math.round(d * 4) + (shag ? ' shag' : '');
  if (weaveCache[k]) return weaveCache[k];
  const bk = shag ? color + ' shag' : color;
  let base = weaveCache[bk];
  if (!base && shag) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d'),
      col = new THREE.Color(color);
    g.fillStyle = color;
    g.fillRect(0, 0, 64, 64);
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const tone = f =>
      `rgb(${Math.min(255, col.r * 255 * f)},${Math.min(255, col.g * 255 * f)},${Math.min(255, col.b * 255 * f)})`;
    g.lineCap = 'round';
    for (let i = 0; i < 1600; i++) {
      const x = rnd() * 64,
        y = rnd() * 64,
        a = rnd() * Math.PI * 2,
        l = 1.5 + rnd() * 3.5;
      g.strokeStyle = tone(0.55 + rnd() * 0.85);
      g.lineWidth = 0.8 + rnd() * 1.2;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
    base = weaveCache[bk] = new THREE.CanvasTexture(c);
    base.encoding = THREE.sRGBEncoding;
    base.wrapS = base.wrapT = THREE.RepeatWrapping;
  }
  if (!base) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d'),
      col = new THREE.Color(color);
    g.fillStyle = color;
    g.fillRect(0, 0, 64, 64);
    // threads both ways, then fibres: lighter and darker specks, the same every time
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const tone = f =>
      `rgb(${Math.min(255, col.r * 255 * f)},${Math.min(255, col.g * 255 * f)},${Math.min(255, col.b * 255 * f)})`;
    for (let i = 0; i < 64; i += 4) {
      g.fillStyle = tone(i % 8 ? 0.88 : 1.1);
      g.fillRect(0, i, 64, 2);
      g.fillStyle = tone(i % 8 ? 1.08 : 0.9);
      g.fillRect(i, 0, 2, 64);
    }
    for (let i = 0; i < 700; i++) {
      g.fillStyle = tone(0.72 + rnd() * 0.5);
      g.fillRect(rnd() * 64, rnd() * 64, 1 + rnd() * 1.5, 1 + rnd() * 1.5);
    }
    base = weaveCache[color] = new THREE.CanvasTexture(c);
    base.encoding = THREE.sRGBEncoding;
    base.wrapS = base.wrapT = THREE.RepeatWrapping;
  }
  const t = base.clone();
  t.needsUpdate = true;
  t.repeat.set(Math.max(1, w / 0.25), Math.max(1, d / 0.25));
  return (weaveCache[k] = new THREE.MeshStandardMaterial(
    shag ? { map: t, bumpMap: t, bumpScale: 0.03, roughness: 1 } : { map: t, roughness: 1 },
  ));
}
let reliefMat = null;
/** "relief" pattern: 3D cladding drawn on a canvas. */
function relief() {
  if (reliefMat) return reliefMat;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 2; j++) {
      const x = i * 64,
        y = j * 64,
        cs = (i + j) % 2 ? ['#cfc9bf', '#8f887d'] : ['#a39b8f', '#e4dfd6'];
      g.fillStyle = cs[0];
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 64, y);
      g.lineTo(x + 32, y + 32);
      g.fill();
      g.beginPath();
      g.moveTo(x, y + 64);
      g.lineTo(x + 64, y + 64);
      g.lineTo(x + 32, y + 32);
      g.fill();
      g.fillStyle = cs[1];
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x, y + 64);
      g.lineTo(x + 32, y + 32);
      g.fill();
      g.beginPath();
      g.moveTo(x + 64, y);
      g.lineTo(x + 64, y + 64);
      g.lineTo(x + 32, y + 32);
      g.fill();
    }
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 6);
  return (reliefMat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }));
}
/** One stretch of fence between two points. Types: wall, railing, gate, feature (with `material` and `height`). */
function fence(c, x0, y0, x1, y1, bars) {
  const h = x1 - x0,
    v = y1 - y0,
    e = (c.thickness || 0.16) / 2;
  const f = (z0, z1, m) =>
    Math.abs(v) < 1e-6
      ? cube(Math.min(x0, x1), Math.max(x0, x1), z0, z1, y0 - e, y0 + e, m)
      : Math.abs(h) < 1e-6
        ? cube(x0 - e, x0 + e, z0, z1, Math.min(y0, y1), Math.max(y0, y1), m)
        : bar(x0, y0, x1, y1, 2 * e, z0, z1, m);
  const wallColor = c.color || '#8d8e8a',
    ht = c.height;
  if (c.type === 'wall') f(0, ht || 2.6, mat(wallColor));
  else if (c.type === 'gate') {
    f(0, ht || 2.3, mat(c.gateColor || '#232426'));
    f(ht || 2.3, c.wallHeight || 2.6, mat(wallColor));
  } else if (c.type === 'feature') f(0, ht || 3, c.material ? finish(c.material) : mat(wallColor));
  else {
    // a railing: bars on a low base (curb, 0.25 m), or with only a bottom rail when the curb is 0 (a gate of bars),
    // up to its height (1.92 m when it says none)
    const curb = Math.max(0, Math.min(1.5, c.curb ?? 0.25)),
      top = Math.max(curb + 0.3, ht || 1.92);
    if (curb > 0) f(0, curb, mat('#d6d2c9'));
    else f(0.05, 0.1, mat('#1d1f22'));
    f(top - 0.06, top, mat('#1d1f22'));
    const len = Math.hypot(h, v);
    for (let t = 0.06; t < len; t += 0.12) bars.push([x0 + (h / len) * t, y0 + (v / len) * t, top - 0.02]);
  }
}
/** The door leaf, drawn open. */
function leaf(d, top, z = 0) {
  if (d.opens === 'none') return;
  const l = d.side === -1 ? -1 : 1,
    hw = d.w / 2,
    hx = d.flip ? hw : -hw,
    kind = d.opens || 'swing',
    rr = ((Number(d.rot) || 0) * Math.PI) / 180;
  const P = (x, y) => [d.x + x * Math.cos(rr) - y * Math.sin(rr), d.y + x * Math.sin(rr) + y * Math.cos(rr)];
  let p0, p1;
  const c = d.color || (kind === 'pivot' ? '#f4f4f2' : '#8a5a35');
  if (kind === 'fold' || (kind === 'slide' && (Number(d.leaves) > 1 || d.glass))) {
    // the leaves closed across the opening: a folding door's each a little turned, so the folds show; a sliding
    // door's on tracks one behind the other, overlapping a little
    const fold = kind === 'fold',
      n = Math.max(fold ? 2 : 1, Math.min(8, Math.round(Number(d.leaves) || (fold ? 3 : 1)))),
      lw = fold ? d.w / n : d.w / n + 0.04,
      frame = mat(c),
      pane = mat('#9cc7de', { transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.2 });
    for (let i = 0; i < n; i++) {
      const tilt = fold ? (i % 2 ? -1 : 1) * 0.12 : 0,
        [cx, cy] = fold
          ? P(-hw + lw * (i + 0.5), -l * 0.06)
          : P(-hw + (d.w / n) * (i + 0.5), -l * (0.02 + 0.045 * (d.flip ? n - 1 - i : i))),
        g = new THREE.Group();
      g.position.set(cx, z + top / 2 + 0.04, cy);
      g.rotation.y = -rr + tilt;
      const add = (w, h, t, x, y, m) => {
        const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, t), m);
        b.position.set(x, y, 0);
        b.castShadow = true;
        g.add(b);
      };
      if (d.glass) {
        const f = 0.05;
        add(lw - 0.01, f, 0.04, 0, (top - 0.02) / 2 - f / 2, frame);
        add(lw - 0.01, f, 0.04, 0, -(top - 0.02) / 2 + f / 2, frame);
        add(f, top - 0.02, 0.04, -(lw - 0.01) / 2 + f / 2, 0, frame);
        add(f, top - 0.02, 0.04, (lw - 0.01) / 2 - f / 2, 0, frame);
        add(lw - 0.01 - 2 * f, top - 0.02 - 2 * f, 0.01, 0, 0, pane);
      } else add(lw - 0.01, top - 0.02, 0.04, 0, 0, frame);
      g.name = `${d.id} leaf ${i + 1}`;
      G.add(g);
    }
    return;
  }
  if (kind === 'slide') {
    const s = d.flip ? 1 : -1;
    p0 = P(-hw + s * d.w * 0.45, -l * 0.12);
    p1 = P(hw + s * d.w * 0.45, -l * 0.12);
  } else if (kind === 'pivot') {
    const pv = hx / 2;
    p0 = P(pv, -l * d.w * 0.75);
    p1 = P(pv, l * d.w * 0.25);
  } else {
    p0 = P(hx, 0);
    p1 = P(hx, -l * d.w * 0.95);
  }
  const dx = p1[0] - p0[0],
    dz = p1[1] - p0[1],
    len = Math.hypot(dx, dz);
  const m = new THREE.Mesh(new THREE.BoxGeometry(len, top - 0.02, 0.04), mat(c));
  m.name = `${d.id} leaf`;
  m.position.set((p0[0] + p1[0]) / 2, z + top / 2 + 0.04, (p0[1] + p1[1]) / 2);
  m.rotation.y = -Math.atan2(dz, dx);
  m.castShadow = true;
  G.add(m);
}

// ---------- labels ----------
const LB = $('#labels');
let lab = [];
function labels(L, byId) {
  LB.innerHTML = '';
  lab = L.map(r => {
    const s = document.createElement('span');
    s.textContent = r.name;
    LB.append(s);
    // the middle of the room, or of the widest part of it when it has another shape
    const [x0, y0, x1, y1] = innerBox(r);
    return { r, s, v: new THREE.Vector3((x0 + x1) / 2, levelOf(r, byId) + 0.3, (y0 + y1) / 2) };
  });
}
function placeLabels() {
  const W = stage.clientWidth,
    H = stage.clientHeight,
    on = view !== 'inside' && view !== 'front',
    // a replay is as wide as the format of the video, whatever the view was when it was recorded
    narrow = REPLAY ? replayNarrow : W < 600,
    shown = [];
  for (const q of lab) {
    const p = q.v.clone().project(cam),
      vis =
        view !== 'inside' &&
        (q.r.id === sel || (on && !narrow)) &&
        p.z < 1 &&
        Math.abs(p.x) < 1.05 &&
        Math.abs(p.y) < 1.05;
    q.s.style.display = vis ? '' : 'none';
    if (vis) shown.push({ q, x: ((p.x + 1) / 2) * W, y: ((1 - p.y) / 2) * H });
    q.s.classList.toggle('on', q.r.id === sel);
  }
  // a name that would cover another goes down until it is clear of it, little by little as it comes in under it from
  // the side, so that nothing jumps while the camera turns
  for (const l of shown) {
    l.w = l.q.w ||= l.q.s.offsetWidth;
    l.h = l.q.h ||= l.q.s.offsetHeight;
  }
  shown.sort((a, b) => a.y - b.y);
  shown.forEach((l, i) => {
    for (const o of shown.slice(0, i).sort((a, b) => a.y - b.y)) {
      const side = (l.w + o.w) / 2 + 12 - Math.abs(l.x - o.x), // from 12 pixels before they meet
        down = o.y + (l.h + o.h) / 2 + 1 - l.y;
      if (side > 0 && down > 0 && down < l.h + o.h) l.y += down * Math.min(1, side / 12);
    }
    l.q.s.style.left = l.x + 'px';
    l.q.s.style.top = l.y + 'px';
  });
}
function paint() {
  redraw();
  G.traverse(o => {
    if (o.isMesh && o.userData.id) {
      o.material = o.userData.base || (o.userData.base = o.material);
      if (o.userData.id === sel && view !== 'inside')
        o.material = mat('#58a6ff', { emissive: '#1d4f91', emissiveIntensity: 0.35 });
    }
  });
}

// ---------- camera ----------
function pos(p, t) {
  cam.position.set(...p);
  ctl.target.set(...t);
  ctl.update();
}
/**
 * Shows the house as Front (with roof), No roof, Low walls or From above. `keep` (a view picked by hand) leaves the
 * camera where it is: only From above moves it, straight over the point it looks at, as far away as it was.
 */
function setView(v, keep = false) {
  const was = view;
  view = v;
  inside = null;
  const W = house.lot.width,
    Dp = house.lot.depth,
    [OX, OY] = lotBox(house);
  viewPicker();
  lamp.intensity = 0; // the lamp of the room walked into goes out with the room
  // the places below frame a lot of 15 × 25 m: on a smaller one the eye comes closer
  const near = Math.min(1, Math.max(0.3, Math.hypot(W, Dp) / 29)),
    from = (p, t) =>
      pos(
        p.map((c, i) => t[i] + (c - t[i]) * near),
        t,
      );
  if (!keep) {
    if (v === 'front') from([OX + W + 10, 13, OY - 11], [OX + W / 2 - 0.5, 1, OY + Dp * 0.4]);
    else if (v === 'top') pos([OX + W / 2, Dp * 1.44, OY + Dp / 2 + 0.01], [OX + W / 2, 0, OY + Dp / 2]);
    else from([OX + W + 7, 20, OY - 9], [OX + W / 2, 0, OY + Dp * 0.48]);
  } else if (v === 'top' && was !== 'top') {
    const t = ctl.target,
      d = Math.max(8, cam.position.distanceTo(t));
    pos([t.x, t.y + d, t.z + 0.01], [t.x, t.y, t.z]);
  }
  // walked into a room, the eye may be closer to what it looks at than an outside view allows
  ctl.minDistance = Math.min(1, cam.position.distanceTo(ctl.target));
  ctl.maxDistance = 120;
  build();
}
// where to stand in a room, as parts of the way from its middle to the corner along x and y; and the directions
// tried from there, across what the picture shows (radians to the side and up)
const PLACES = [
    [0.7, 0.7],
    [0.5, 0.5],
    [0.7, 0.3],
    [0.3, 0.7],
    [0.3, 0.3],
    [0.05, 0.05],
  ],
  GLANCES = [-0.25, 0, 0.25].flatMap(pitch => [-0.5, -0.25, 0, 0.25, 0.5].map(yaw => [yaw, pitch])),
  UP = new THREE.Vector3(0, 1, 0);
/** Whether a mesh is of a door leaf, or of the model of a door or a window. */
function isLeaf(o) {
  for (let q = o; q && q !== G; q = q.parent) if (/ leaf\b/.test(q.name)) return true;
  return false;
}
/**
 * Walks into a room and looks across it from one corner: `from` is 'x-y-' (the default), 'x+y-', 'x-y+' or 'x+y+'.
 * From x-y- the walls x+ and y+ are in view; from x+y+, the other two.
 */
function enter(id, from = 'x-y-') {
  const r = R[id];
  if (!r) return;
  const sx = String(from).includes('x+') ? 1 : -1,
    sz = String(from).includes('y+') ? 1 : -1;
  const z = levelOf(r, R);
  // the room's own floor: in an L, the biggest piece left after the room that cuts it, not the whole rectangle
  // (whose corner may be inside the other room, or past a wall)
  const lv = buildLevel(H, Object.values(R).filter(onPlan), z),
    pieces = lv ? lv.floors.filter(q => lv.rooms[q.o] && lv.rooms[q.o].id === id) : [],
    big = pieces.sort((p, q) => (q.x1 - q.x0) * (q.y1 - q.y0) - (p.x1 - p.x0) * (p.y1 - p.y0))[0];
  const [a, b, c, e] = big ? [big.x0, big.y0, big.x1, big.y1] : innerBox(r);
  view = 'inside';
  inside = id;
  viewPicker();
  build();
  const cx = (a + c) / 2,
    cz = (b + e) / 2;
  lamp.position.set(cx, z + ceilingOf(r, H) - 0.4, cz);
  lamp.intensity = LIGHT.room;
  // from the corner, unless a piece there (a door leaf, a wardrobe, a column) stands right in front of the eye or hides
  // a good part of the view: then the next place further in, towards the middle, and if none is clear the clearest
  // (the house was just built: its places in the world are only worked out when it is drawn, or here)
  G.updateMatrixWorld(true);
  const look = new THREE.Raycaster(),
    solids = [], // what cannot be seen through, and the pieces and door leaves among it
    things = [];
  G.traverse(o => {
    if (!o.isMesh || o.material.transparent) return;
    solids.push(o);
    const it = R[o.userData.id];
    if (it ? !isRoom(it) && !isOutdoor(it) && !isWall(it) : isLeaf(o)) things.push(o);
  });
  const bodies = things.map(o => new THREE.Box3().setFromObject(o));
  let best = null;
  for (const [kx, kz] of PLACES) {
    const dx = ((c - a) / 2) * kx,
      dz = ((e - b) / 2) * kz,
      eye = new THREE.Vector3(cx + sx * dx, z + 1.6, cz + sz * dz),
      // a little down, and no more than that from close to the middle, where the point looked at is near
      drop = Math.min(0.25, Math.hypot(dx, dz) * 1.25 * 0.25),
      at = new THREE.Vector3(cx - sx * dx * 0.25, z + 1.6 - drop, cz - sz * dz * 0.25),
      ahead = at.clone().sub(eye).normalize();
    look.far = 0.9;
    look.set(eye, ahead);
    let hidden = look.intersectObjects(solids, false).length ? 1 : 0;
    // from inside a piece, or right against it, nothing of it shows and the picture is of its other side
    if (bodies.some(q => q.distanceToPoint(eye) < 0.15)) hidden += 1;
    look.far = 1.2;
    for (const [yaw, pitch] of GLANCES) {
      const side = new THREE.Vector3(-ahead.z, 0, ahead.x).normalize();
      look.set(eye, ahead.clone().applyAxisAngle(side, pitch).applyAxisAngle(UP, yaw));
      if (look.intersectObjects(things, false).length) hidden += 1 / GLANCES.length;
    }
    if (!best || hidden < best.hidden) best = { hidden, eye, at };
    if (hidden <= 0.2) break;
  }
  pos(best.eye.toArray(), best.at.toArray());
  ctl.minDistance = 0.3;
  ctl.maxDistance = 60;
}

// ---------- picking by tap ----------
const ray = new THREE.Raycaster(),
  mp = new THREE.Vector2();
let tapAt = null; // where on the plan the last tap landed
/** A button that opens Street View where the tap landed, looking at the lot, when house.json has geo. */
const streetViewButton = () => {
  const l = tapAt && mapLinks(H, tapAt[0], tapAt[1]);
  return l ? `<button id="b-sv" data-url="${esc(l.streetView)}">${esc(T.streetView)}</button>` : '';
};
const wireStreetView = () =>
  $('#b-sv')?.addEventListener('click', e => window.open(e.currentTarget.dataset.url, '_blank', 'noopener'));
let down = null;
renderer.domElement.addEventListener('pointerdown', e => {
  down = [e.clientX, e.clientY];
});
renderer.domElement.addEventListener('pointerup', e => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
  down = null;
  const b = renderer.domElement.getBoundingClientRect();
  mp.set(((e.clientX - b.left) / b.width) * 2 - 1, (-(e.clientY - b.top) / b.height) * 2 + 1);
  ray.setFromCamera(mp, cam);
  const h = ray.intersectObjects(G.children, true).find(x => x.object.userData.id);
  sel = h ? h.object.userData.id : null;
  tapAt = h ? [h.point.x, h.point.z] : null;
  if (REC) REC.act({ act: 'select', id: sel || '' });
  paint();
  panel();
});

// ---------- side panel ----------
/** The panel of a street or sidewalk of house.json: its name, size, notes and photos. */
function outsidePanel(s, pn) {
  const ps = s.photos || [],
    [x0, y0, x1, y1] = groundBox(s);
  pn.innerHTML = `<h2>${esc(s.name || s.id)}</h2><p class="mu">${f2(x1 - x0)} × ${f2(y1 - y0)} m</p>
  <div class="bts"><button id="b-out">${esc(T.outside)}</button>${streetViewButton()}</div>
  ${ps.length ? `<div class="ths">${ps.map((f, i) => `<button class="th" data-i="${i}"><img src="photos/thumbs/${esc(f)}.jpg" alt="${esc(f)}" loading="lazy"><span>${esc(f)}</span></button>`).join('')}</div>` : `<p class="mu">${esc(T.noPhoto)}</p>`}
  ${s.notes ? `<div class="note">${esc(s.notes)}</div>` : ''}`;
  $('#b-out').addEventListener('click', outside);
  wireStreetView();
  for (const t of pn.querySelectorAll('.th'))
    t.addEventListener('click', () => {
      lbL = ps;
      lbI = +t.dataset.i;
      lightbox();
    });
}
/** The colour of a finish, or a piece of its picture, as a CSS background. */
const swatch = m =>
  m.image
    ? `background:url('${esc(m.image.split('/').map(encodeURIComponent).join('/'))}') center/cover`
    : `background:${m.pattern === 'relief' ? '#a39b8f' : COLOR.test(m.color || '') ? m.color : '#ccc'}`;
/** What the panel says of a room, an area or a piece: its size, its floor and its ceiling. */
function areaFacts(r) {
  const [a, b, c, e] = box(r),
    m = MAT[floorOf(r, H)] || {};
  return `${f2(c - a)} × ${f2(e - b)} m · ${esc(m.name || floorOf(r, H))}${m.source ? ` (${esc(m.source)})` : ''}${isRoom(r) ? ` · ${esc(T.ceiling)} ${f2(ceilingOf(r, H))} m` : ''}`;
}
/** And of a drawn wall: its length, height, thickness and the finish of each side. */
function wallFacts(r) {
  const up = r.height || (H.defaults || {}).ceilingHeight || 2.8,
    of = k => esc((MAT[k] || {}).name || k);
  return [
    `${f2(wallPath(r).length)} × ${f2(up)}${r.heightTo ? `–${f2(r.heightTo)}` : ''} m`,
    `${esc(T.thickness.toLowerCase())} ${f2(r.thickness || wallThickness(H))} m`,
    ...['left', 'right'].filter(k => r[k]).map(k => `${esc(T.wallSides[k].toLowerCase())}: ${of(r[k])}`),
  ].join(' · ');
}
function panel() {
  const r = sel && R[sel],
    pn = $('#pn');
  const out = !r && sel && (H.surroundings || []).find(s => s.id === sel);
  if (out) return outsidePanel(out, pn);
  const used = new Set(
    Object.values(R)
      .filter(onPlan)
      .flatMap(x => (isRoom(x) || isOutdoor(x) ? [floorOf(x, H)] : isWall(x) ? [x.left, x.right] : [])),
  );
  if (!r) {
    // photos are promised only where some item or street has one that is in the house (a copy made without its
    // photos still names them on the items)
    const known = house._photos || {},
      withPhotos = [...Object.values(R), ...(H.surroundings || [])].some(
        x => x && (x.photos || []).some(f => Object.hasOwn(known, f)),
      );
    pn.innerHTML = `<h2>${esc(house.name || T.theHouse)}</h2><p class="mu">${esc(withPhotos ? T.tapRoom : T.tapRoomPlain)}</p><div id="lyr-slot"></div><div id="vid-slot"></div><div class="grow"></div>
    <details class="sec foot" id="from"><summary>${esc(T.whereFrom)}</summary><div class="sb"><ul><li>${esc(T.fromPlan)}</li><li>${esc(T.fromRoom)}</li><li>${esc(T.fromHouse)}</li></ul>
    <div class="lg">${[...used]
      .filter(k => MAT[k])
      .map(k => `<span><i style="${swatch(MAT[k])}"></i>${esc(MAT[k].name || k)}</span>`)
      .join('')}</div></div></details>`;
    keepOpen($('#from'), 'from', false);
    $('#lyr-slot').replaceWith(lyBox);
    if (VL) $('#vid-slot').replaceWith(VL.el);
    return;
  }
  const ps = r.photos || [];
  const win = Object.values(R).filter(j => isWindow(j) && j.room === r.id);
  pn.innerHTML = `<h2>${esc(r.name || T.types[r.type] || r.id)}</h2><p class="mu">${isWall(r) ? wallFacts(r) : areaFacts(r)}</p>
  <div class="bts">${isRoom(r) ? `<button class="pri" id="b-in">${esc(T.walkIn)}</button>` : ''}<button id="b-out">${esc(T.outside)}</button>${isOutdoor(r) ? streetViewButton() : ''}</div>
  ${
    variantsOf(r).length
      ? `<div class="vars">${variantsOf(r)
          .map(
            k =>
              `<label><input type="checkbox" data-var="${esc(k)}"${r[k] ? ' checked' : ''}> ${esc(T['variant_' + k] || k)}</label>`,
          )
          .join('')}</div>`
      : ''
  }
  ${ps.length ? `<div class="ths">${ps.map((f, i) => `<button class="th" data-i="${i}"><img src="photos/thumbs/${esc(f)}.jpg" alt="${esc(f)}" loading="lazy"><span>${esc(f)}</span></button>`).join('')}</div>` : `<p class="mu">${esc(T.noPhoto)}</p>`}
  ${win.length ? `<div class="note">${win.map(j => `<b>${esc(j.name)}</b>${j.photos && j.photos.length ? ` (${esc(j.photos.join(', '))})` : ''}${j.notes ? ': ' + esc(j.notes) : ''}`).join('<br>')}</div>` : ''}
  ${r.notes ? `<div class="note">${esc(r.notes)}</div>` : ''}`;
  $('#b-in')?.addEventListener('click', () => {
    if (REC) REC.act({ act: 'enter', id: r.id });
    enter(r.id);
  });
  for (const x of pn.querySelectorAll('[data-var]'))
    x.addEventListener('change', () => switchVariant(r, x.dataset.var, x.checked));
  wireStreetView();
  $('#b-out').addEventListener('click', outside);
  for (const t of pn.querySelectorAll('.th'))
    t.addEventListener('click', () => {
      lbL = ps;
      lbI = +t.dataset.i;
      lightbox();
    });
}
/** A state of a piece switched in the panel (a dishwasher open or shut): drawn at once, then saved. */
async function switchVariant(r, k, on) {
  const base = { ...r },
    item = { ...r };
  if (on) item[k] = true;
  else delete item[k];
  if (REC)
    REC.act({ act: 'variant', id: r.id, k, v: on, cap: `${r.name}: ${T['variant_' + k + (on ? '' : '_off')] || k}` });
  R[r.id] = item;
  rebuild();
  // a page that may only look switches it for itself
  if (D.readOnly) return;
  try {
    await D.save(r.id, item, base);
  } catch (e) {
    R[r.id] = base;
    rebuild();
    panel();
    status(e.message);
  }
}
function lightbox() {
  const f = lbL[lbI];
  $('#lbi').src = 'photos/' + encodeURIComponent((house._photos || {})[f]?.file || f + '.jpg');
  $('#lbc').textContent = `${f} · ${lbI + 1} ${T.of} ${lbL.length}`;
  $('#lb').hidden = false;
}
$('#lb-x').addEventListener('click', () => {
  $('#lb').hidden = true;
});
$('#lb-p').addEventListener('click', () => {
  lbI = (lbI - 1 + lbL.length) % lbL.length;
  lightbox();
});
$('#lb-n').addEventListener('click', () => {
  lbI = (lbI + 1) % lbL.length;
  lightbox();
});
addEventListener('keydown', e => {
  if ($('#lb').hidden) return;
  if (e.key === 'Escape') $('#lb').hidden = true;
  if (e.key === 'ArrowLeft') $('#lb-p').click();
  if (e.key === 'ArrowRight') $('#lb-n').click();
});
/** A view picked by hand: kept in a take being recorded. */
function userView(v) {
  if (REC) REC.act({ act: 'view', v });
  setView(v, true);
}
/** "See from outside": out of the room, back to the whole house seen from where the page opens. */
function outside() {
  if (REC) REC.act({ act: 'view', v: 'open' });
  setView('open');
}
/** The View selector shows the view, or the room walked into (an extra line, gone on the next view). */
function viewPicker() {
  const el = $('#view');
  el.querySelector('option[value="inside"]')?.remove();
  if (view === 'inside' && inside && R[inside]) {
    const o = document.createElement('option');
    o.value = 'inside';
    o.disabled = true;
    o.textContent = fill(T.insideRoom, R[inside].name);
    el.append(o);
  }
  el.value = view;
}
$('#view').addEventListener('change', e => userView(e.target.value));

function resize() {
  const w = stage.clientWidth,
    h = stage.clientHeight;
  renderer.setSize(w, h, false);
  cam.aspect = w / Math.max(h, 1);
  cam.updateProjectionMatrix();
  redraw();
}
new ResizeObserver(resize).observe(stage);
ctl.enableDamping = !matchMedia('(prefers-reduced-motion: reduce)').matches;
ctl.addEventListener('change', () => {
  moved = true;
  redraw();
});
/**
 * A frame is drawn only when something in the picture changed: the camera, the house, what is picked, the size. A
 * page left open costs nothing, by day or by night. While the camera moves on a machine that takes long over a frame,
 * the frames have fewer points (pacer), and the whole picture comes back when the camera stops. A video is made
 * of every frame, whole.
 */
function loop(now = performance.now()) {
  requestAnimationFrame(loop);
  // a replay sets the camera itself: the controls would pull it back into their limits
  if (!REPLAY) ctl.update();
  if (FLASH.step()) redraw(1);
  if (REC) REC.tick();
  if (!REPLAY) {
    const auto = quality === 'auto';
    if (auto && PACE.owes(now)) redraw(1);
    // every 2 s a frame is drawn anyway: nothing that changed the picture without saying so stays unseen
    if (due <= 0 && now - drawn < 2000) return PACE.skip();
    const ratio = FULL * (auto ? PACE.frame(now, moved) : QUALITY[quality]);
    if (Math.abs(renderer.getPixelRatio() - ratio) > 1e-3) renderer.setPixelRatio(ratio);
  }
  due--;
  moved = false;
  drawn = now;
  frames++;
  renderer.render(scene, cam);
  placeLabels();
}

let tb = 0,
  ready = 0,
  pendingBuild = false;
const rebuild = () => {
  clearTimeout(tb);
  pendingBuild = true;
  tb = setTimeout(() => {
    pendingBuild = false;
    if (inside) {
      const p = cam.position.clone(),
        t = ctl.target.clone();
      view = 'inside';
      build();
      cam.position.copy(p);
      ctl.target.copy(t);
    } else build();
    // a street or sidewalk picked is not an item of the scenario: it stays picked
    if (sel && !R[sel] && !(H.surroundings || []).some(s => s.id === sel)) sel = null;
    panel();
    ready++;
  }, 150);
};
async function boot() {
  resize();
  loop();
  try {
    D = await connect({
      onStatus: status,
      text: k => T[k],
      // the scenario the house asks its 3D to open on (a video's replay opens what its take says)
      first: h => (REPLAY || !h.view3d ? null : h.view3d.scenario),
      onChange: (items, meta) => {
        R = {};
        for (const d of items) R[d.id] = d;
        H = houseFor(house, meta);
        MAT = H.materials || {};
        LY.update(items.filter(isObject), H, T);
        levelPicker();
        rebuild();
      },
    });
  } catch (e) {
    status(T.noData + (e.message ? ': ' + e.message : ''));
    console.error(e);
    return;
  }
  house = H = D.house;
  MAT = house.materials || {};
  locale = pickLocale(house);
  T = stringsFor(locale);
  applyStrings(T);
  document.documentElement.lang = locale;
  // how the house asks its 3D to open (house.json view3d): the address wins, and so does what was chosen in this
  // browser; a video's replay follows its take alone
  const open = !REPLAY && house.view3d && typeof house.view3d === 'object' ? house.view3d : {};
  LY.start(house, T, open);
  nightButton();
  $('#quality').title = T.qualityTip;
  LY.update(Object.values(R).filter(isObject), house, T);
  if (REC) REC.retext();
  if (RECOFF) RECOFF.retext();
  document.title = '3D · ' + (house.name || 'ai-floorplan-3d');
  $('#title').textContent = house.name || T.title3d;
  const W = house.lot.width,
    Dp = house.lot.depth,
    [OX, OY] = lotBox(house),
    m = Math.max(W, Dp);
  sun.position.set(OX + W / 2 - 21.5, 26, OY + Dp / 2 - 22.5);
  sun.target.position.set(OX + W / 2, 0, OY + Dp / 2);
  Object.assign(sun.shadow.camera, {
    left: -m * 0.8,
    right: m * 0.8,
    top: m * 0.9,
    bottom: -m * 0.9,
    near: 1,
    far: 80,
  });
  const sc = $('#scenario');
  if ((D.mode === 'server' || D.mode === 'static') && D.scenarios.length > 1) {
    sc.hidden = false;
    sc.innerHTML = D.scenarios
      .map(c => `<option value="${esc(c.id)}"${c.id === D.scenario ? ' selected' : ''}>${esc(c.name)}</option>`)
      .join('');
  }
  const toPlan = () => {
    const q = new URLSearchParams(location.search);
    for (const k of ['view', 'level']) q.delete(k);
    if (D.mode === 'server' || D.mode === 'static') q.set('scenario', D.scenario);
    $('#toPlan').href = 'plan.html' + (q.size ? '?' + q : '');
  };
  sc.onchange = async () => {
    actScenario(sc.value);
    await D.switchTo(sc.value);
    toPlan();
  };
  toPlan();
  // recording needs the server, which makes the videos
  if (D.mode === 'server' && !D.readOnly && !REPLAY) {
    VL = videoList({ text: () => T, name: () => slug(house.name), fold: keepOpen });
    REC = takeRecorder({
      box: $('#rec'),
      frame: stage,
      text: () => T,
      snapshot: () => ({
        scenario: D.scenario,
        view,
        inside,
        level: SHOW,
        sel,
        layers: LY.state(),
        ...(stage.clientWidth < 600 ? { narrow: true } : {}),
      }),
      camera: () => ({ p: cam.position.toArray(), q: ctl.target.toArray(), f: cam.fov }),
      size: () => [stage.clientWidth, stage.clientHeight],
      onSent: () => {
        sel = null;
        paint();
        panel();
        VL.refresh();
      },
    });
    VL.refresh();
  } else if (!REPLAY)
    // a copy of the pages, or a page that may only look: the button stays and says why it does nothing
    RECOFF = recordOff({
      box: $('#rec'),
      text: () => T,
      why: D.mode === 'server' ? 'recOffReadOnly' : 'recOffNoServer',
    });
  const asked = param('view') != null,
    c = !asked && open.camera,
    xyz = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  if (!asked && ['front', 'open', 'low', 'top'].includes(open.view)) view = open.view;
  setView(view);
  // [x, y, height] on the plan is [x, height, y] here
  if (c && xyz(c.from) && xyz(c.to)) {
    pos([c.from[0], c.from[2], c.from[1]], [c.to[0], c.to[2], c.to[1]]);
    ctl.minDistance = Math.min(1, cam.position.distanceTo(ctl.target));
  }
  panel();
  await D.start();
}
/** A scenario switched by hand: in a take, with its caption. */
function actScenario(id) {
  const s = (D.scenarios || []).find(c => c.id === id);
  if (REC) REC.act({ act: 'scenario', id, cap: fill(T.capView, s ? s.name : id) });
}
const slug = s =>
  String(s || 'house')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase() || 'house';
/** Which levels show: all, or up to one (the ones above are hidden, to look inside). */
function levelPicker() {
  const all = levels(Object.values(R)),
    el = $('#level');
  el.hidden = all.length < 2;
  if (el.hidden) return;
  el.innerHTML =
    `<option value=""${SHOW == null ? ' selected' : ''}>${esc(T.allLevels)}</option>` +
    all
      .map(l => `<option value="${l}"${l === SHOW ? ' selected' : ''}>${esc(fill(T.levelN, f2(l)))}</option>`)
      .join('');
}
$('#level').onchange = e => {
  SHOW = e.target.value === '' ? null : Number(e.target.value);
  if (REC) REC.act({ act: 'level', v: e.target.value });
  rebuild();
};
/** The scene as a binary glTF, base64 (export --gltf). The exporter loads only now. */
async function gltf() {
  if (!THREE.GLTFExporter)
    await new Promise((ok, ko) => {
      const s = document.createElement('script');
      s.src = 'vendor/GLTFExporter.js';
      s.onload = ok;
      s.onerror = () => ko(new Error('vendor/GLTFExporter.js did not load'));
      document.head.append(s);
    });
  // the page keeps its own state in userData (the item id, the material before a highlight): only the id goes out
  const kept = [];
  G.traverse(o => {
    kept.push([o, o.userData]);
    o.userData = o.userData && o.userData.id ? { id: o.userData.id } : {};
  });
  let buf;
  try {
    buf = await new Promise((ok, ko) => new THREE.GLTFExporter().parse(G, ok, ko, { binary: true }));
  } finally {
    for (const [o, u] of kept) o.userData = u;
  }
  const u = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(bin);
}
// ---------- replay: the server films a take, one frame at a time ----------
const until = async (ok, ms = 20000) => {
  for (const t0 = Date.now(); !ok();) {
    if (Date.now() - t0 > ms) throw new Error('the replay waited too long for the scene');
    await new Promise(r => setTimeout(r, 30));
  }
};
const built = () => until(() => !pendingBuild && !loadingModels);
const frameDrawn = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
function setCamera(c) {
  cam.position.set(...c.p);
  ctl.target.set(...c.q);
  if (cam.fov !== c.f) {
    cam.fov = c.f;
    cam.updateProjectionMatrix();
  }
  cam.lookAt(ctl.target);
}
let take = null,
  next = 0,
  captions = null,
  replayScenario = null;
// A piece switched during the take (a door opened) is on disk as the take left it. The replay keeps what each one was
// at each moment, per scenario: before its first switch the opposite of that switch, afterwards what the last one set.
const switched = new Map();
const stateKey = (scenario, e) => JSON.stringify([scenario || '', e.id, e.k]);
/** Puts the pieces of the scenario on screen in the state the take has them at this moment. */
function applySwitched() {
  let n = 0;
  for (const [key, v] of switched) {
    const [scenario, id, k] = JSON.parse(key);
    if (scenario !== (replayScenario || '') || !R[id] || !!R[id][k] === v) continue;
    R[id] = { ...R[id], [k]: v || undefined };
    n++;
  }
  return n;
}
async function replayAct(e) {
  if (e.act === 'scenario') {
    // what the switch adds, changes and takes away flashes: green, amber, red
    const before = Object.values(R).map(r => ({ ...r })),
      was = meshBoxes(THREE, G),
      n = ready;
    await D.switchTo(e.id);
    await until(() => ready > n);
    replayScenario = e.id;
    if (applySwitched()) rebuild();
    await built();
    const ch = changes(before, Object.values(R)),
      now = meshBoxes(THREE, G);
    FLASH(
      [
        ...ch.added.map(i => ({ kind: 'add', box: now.get(i.id) })),
        ...ch.changed.map(c => ({ kind: 'chg', box: now.get(c.item.id) })),
        ...ch.removed.map(i => ({ kind: 'del', box: was.get(i.id) })),
      ].filter(x => x.box),
    );
  } else if (e.act === 'layers') {
    LY.set(e.state);
    rebuild();
    await built();
    if (e.id) {
      const at = meshBoxes(THREE, G);
      FLASH(
        Object.values(R)
          .filter(r => isObject(r) && layerOf(r) === e.id)
          .map(r => ({ kind: 'add', box: at.get(r.id) }))
          .filter(x => x.box),
      );
    }
  } else if (e.act === 'view') setView(e.v, true);
  else if (e.act === 'enter') enter(e.id);
  else if (e.act === 'select') {
    sel = e.id || null;
    paint();
  } else if (e.act === 'variant') {
    switched.set(stateKey(replayScenario, e), !!e.v);
    if (R[e.id]) R[e.id] = { ...R[e.id], [e.k]: e.v || undefined };
    rebuild();
    await built();
    const at = meshBoxes(THREE, G).get(e.id);
    if (at) FLASH([{ kind: 'chg', box: at }]);
  } else if (e.act === 'level') {
    SHOW = e.v === '' || e.v == null ? null : Number(e.v);
    rebuild();
    await built();
  }
}
const replay = {
  /** The page as the take began: its layers, view, room, level and piece. */
  async start(t) {
    take = t;
    next = 0;
    document.body.classList.add('replay');
    document.documentElement.dataset.recording = '1'; // no reload for new code in the middle of a video
    ctl.enabled = false;
    captions = captionBox(stage);
    resize();
    const s = t.start;
    // a piece switched during the take starts as it was before the first switch, in the scenario it was switched in
    replayScenario = s.scenario || D.scenario || null;
    replayNarrow = !!s.narrow;
    switched.clear();
    let scenario = replayScenario;
    for (const e of t.events) {
      if (e.act === 'scenario') scenario = e.id;
      else if (e.act === 'variant' && !switched.has(stateKey(scenario, e))) switched.set(stateKey(scenario, e), !e.v);
    }
    applySwitched();
    if (s.layers) LY.set(s.layers);
    SHOW = s.level == null ? null : s.level;
    if (s.inside && R[s.inside]) enter(s.inside);
    else setView(s.view && s.view !== 'inside' ? s.view : 'open');
    sel = s.sel || null;
    paint();
    rebuild();
    await built();
    setCamera(s.cam);
    await frameDrawn();
  },
  /** The frame at t seconds: what was switched by then, the camera, the captions; resolves once drawn. */
  async frame(t) {
    replayT = t;
    while (next < take.events.length && take.events[next].t <= t) {
      const e = take.events[next++];
      if (e.act) await replayAct(e); // a take written by hand may move the camera and switch something at once
    }
    setCamera(cameraAt(take, t));
    captions(captionsAt(take, t));
    await built();
    await frameDrawn();
  },
};
// ---------- guides for an image model ----------
/**
 * The picture of the moment as an image model takes it for a guide (app/guides.js): `depth` and `lines`, each a PNG
 * as a data address, of the size the picture is drawn in. The house is drawn once more with every surface writing
 * how far it is instead of its colour, and the two pictures are worked out from that. What is seen through (a pane
 * of glass, the field of view of a camera) is left out, so the guides show what the picture shows behind it.
 */
function guides(kinds = GUIDES) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2()),
    w = size.x,
    h = size.y,
    far = cam.far,
    made = new Map(),
    put = [],
    hidden = [];
  const farOf = m => {
    if (!made.has(m))
      made.set(
        m,
        new THREE.ShaderMaterial({
          uniforms: { far: { value: far } },
          vertexShader:
            '#include <common>\n#include <clipping_planes_pars_vertex>\nvarying float vFar;\nvoid main() {\n' +
            '#include <begin_vertex>\n#include <project_vertex>\n#include <clipping_planes_vertex>\n' +
            'vFar = -mvPosition.z;\n}',
          fragmentShader:
            '#include <common>\n#include <packing>\n#include <clipping_planes_pars_fragment>\n' +
            'uniform float far;\nvarying float vFar;\nvoid main() {\n#include <clipping_planes_fragment>\n' +
            'gl_FragColor = packDepthToRGBA(clamp(vFar / far, 0.0, 0.999999));\n}',
          // a curtain or a leaf of an imported model, one sheet seen from both sides, is there from both
          side: m.side,
          clipping: true,
          clippingPlanes: m.clippingPlanes || null,
          visible: m.visible && !(m.transparent && m.opacity < 0.5),
        }),
      );
    return made.get(m);
  };
  scene.traverse(o => {
    if (o.isMesh) {
      put.push([o, o.material]);
      o.material = Array.isArray(o.material) ? o.material.map(farOf) : farOf(o.material);
    } else if ((o.isLine || o.isPoints || o.isSprite) && o.visible) {
      // drawn in its own colours, it would be read as a distance
      o.visible = false;
      hidden.push(o);
    }
  });
  const target = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }),
    bytes = new Uint8Array(w * h * 4),
    sky = scene.background;
  try {
    scene.background = null;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, bytes);
  } finally {
    renderer.setRenderTarget(null);
    scene.background = sky;
    for (const [o, m] of put) o.material = m;
    for (const o of hidden) o.visible = true;
    for (const m of made.values()) m.dispose();
    target.dispose();
  }
  const z = distances(bytes, w, h, far),
    view = { width: w, height: h, fov: cam.fov },
    c = document.createElement('canvas'),
    out = {};
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  for (const kind of GUIDES.filter(k => kinds.includes(k))) {
    const grey = kind === 'depth' ? depthPicture(z) : linePicture(z, view),
      image = g.createImageData(w, h);
    for (let i = 0; i < grey.length; i++) {
      image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = grey[i];
      image.data[i * 4 + 3] = 255;
    }
    g.putImageData(image, 0, 0);
    out[kind] = c.toDataURL('image/png');
  }
  return out;
}
// for automation (src/render.js) and for anyone with the console open
window.floorplan3d = {
  guides,
  replay,
  gltf,
  pos,
  setView,
  enter,
  select: id => {
    sel = id;
    paint();
    panel();
  },
  get ready() {
    return ready;
  },
  /** Models still loading: a picture waits for them. */
  get loading() {
    return loadingModels + (pendingBuild ? 1 : 0);
  },
  /** The ids of the items drawn in the scene now: one in a hidden layer, or on a hidden mezzanine, is not there. */
  get drawn() {
    return [...meshBoxes(THREE, G).keys()];
  },
  /** How many pieces of fence are drawn now: none while the Fences layer is off. */
  get fences() {
    return G.children.filter(o => o.name === 'fence' || o.name === 'fence bars').length;
  },
  get items() {
    return Object.values(R);
  },
  /** The picture quality chosen in this browser: 'high', 'medium' or 'auto'. */
  get quality() {
    return quality;
  },
  /** Frames drawn so far: the number stands still while nothing in the picture changes. */
  get frames() {
    return frames;
  },
  /** Where the camera is and the point it looks at. */
  get camera() {
    return { p: cam.position.toArray(), t: ctl.target.toArray() };
  },
  /** The page as it shows the house now, the way house.json's view3d takes it (house-set view3d='{...}'). */
  get view3d() {
    const r = v => Math.round(v * 100) / 100,
      p = cam.position,
      t = ctl.target;
    return {
      ...(D && D.scenario ? { scenario: D.scenario } : {}),
      view: ['front', 'open', 'low', 'top'].includes(view) ? view : 'open',
      night: LY.night,
      labels: LY.state().labels,
      // the plan counts [x, y, height]
      camera: { from: [r(p.x), r(p.z), r(p.y)], to: [r(t.x), r(t.z), r(t.y)] },
    };
  },
};
boot();
