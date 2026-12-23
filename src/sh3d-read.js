// Reads a Sweet Home 3D file (.sh3d): a ZIP with Home.xml, which describes the house, and the models and pictures it
// uses. What comes out is what the file says in the units of this project: metres, y down the plan, angles in degrees
// clockwise, heights above the floor of the level. Turning it into a house is the job of sh3d-house.js.
//
// The form of Home.xml is documented by its own DTD (Sweet Home 3D's site): centimetres, radians, colours AARRGGBB.
import path from 'node:path';
import { fail } from './house.js';
import { openZip, isZip } from './zip.js';
import { parseXml } from './xml.js';
import { lookIn } from './model-files.js';

const PIECES = ['pieceOfFurniture', 'doorOrWindow', 'light', 'shelfUnit', 'furnitureGroup'];

// no home is 10 km long: a number past that, in centimetres, is a damaged one
const MOST = 1e6;
const number = v => {
  const n = v == null || v === '' ? NaN : Number(v);
  return Math.abs(n) <= MOST ? n : null;
};
const metres = (v, d = null) => {
  const n = number(v);
  return n === null ? d : n / 100;
};
/** Whether the numbers that say where a thing is can be read; one that is not written has its usual value. */
const placed = e => {
  const read = (it, keys) => keys.every(k => it.attrs[k] == null || number(it.attrs[k]) !== null);
  if (e.name === 'wall') return read(e, ['xStart', 'yStart', 'xEnd', 'yEnd']);
  return e.name === 'room' ? e.all('point').every(p => read(p, ['x', 'y'])) : read(e, ['x', 'y']);
};
/** Radians to degrees from 0 to 360; what is a hair away from a quarter turn is one. */
export function degrees(v) {
  const d = (((((number(v) ?? 0) * 180) / Math.PI) % 360) + 360) % 360,
    quarter = Math.round(d / 90) * 90;
  return Math.abs(d - quarter) < 0.05 ? quarter % 360 : Math.round(d * 100) / 100;
}
const signed = v => {
  const d = degrees(v);
  return d > 180 ? d - 360 : d;
};
const yes = (v, d) => (v == null ? d : v === 'true');
/** "AARRGGBB" as { color: "#rrggbb", clear: whether nothing of it shows }. */
function colour(v) {
  if (!/^[0-9a-f]{1,8}$/i.test(v || '')) return null;
  const s = v.padStart(8, '0').toLowerCase();
  return { color: `#${s.slice(2)}`, clear: s.slice(0, 2) === '00' };
}
const plainColour = v => colour(v)?.color ?? null;

/** A picture on a surface: how big one is, its turn and where it starts, with the scale already in. */
function texture(e) {
  if (!e) return null;
  const a = e.attrs,
    scale = number(a.scale) || 1,
    // a size of -1 means "not known": the program takes one metre
    size = v => (number(v) > 0 ? number(v) / 100 : 1) * scale;
  return {
    image: a.image,
    name: a.name || '',
    catalog: a.catalogId || '',
    author: a.creator || '',
    width: size(a.width),
    height: size(a.height),
    scale,
    angle: signed(a.angle),
    // as parts of the picture
    shift: [number(a.xOffset) || 0, number(a.yOffset) || 0],
    fits: yes(a.fittingArea, false),
    leftToRight: yes(a.leftToRightOriented, true),
  };
}
const textureOf = (e, attribute = null) =>
  texture(e.all('texture').find(t => (attribute ? t.attrs.attribute === attribute : !t.attrs.attribute)));

/** The finish of a surface: { color, texture, shine }, or null when the file says nothing about it. */
function finish(e, color, pic, shine) {
  const c = plainColour(e.attrs[color]),
    t = textureOf(e, pic);
  return c || t ? { color: c, texture: t, shine: number(e.attrs[shine]) || 0 } : null;
}

function board(e, side) {
  const b = e.all('baseboard').find(x => x.attrs.attribute === `${side}SideBaseboard`);
  if (!b) return null;
  const color = plainColour(b.attrs.color),
    pic = textureOf(b);
  return {
    height: metres(b.attrs.height, 0.07),
    thickness: metres(b.attrs.thickness, 0.01),
    finish: color || pic ? { color, texture: pic, shine: 0 } : null,
  };
}

const wall = e => {
  const a = e.attrs;
  return {
    id: a.id,
    level: a.level || null,
    from: [metres(a.xStart, 0), metres(a.yStart, 0)],
    to: [metres(a.xEnd, 0), metres(a.yEnd, 0)],
    height: metres(a.height),
    heightTo: metres(a.heightAtEnd),
    thickness: metres(a.thickness, 0.1),
    arc: ((number(a.arcExtent) || 0) * 180) / Math.PI,
    top: plainColour(a.topColor),
    left: finish(e, 'leftSideColor', 'leftSideTexture', 'leftSideShininess'),
    right: finish(e, 'rightSideColor', 'rightSideTexture', 'rightSideShininess'),
    boards: { left: board(e, 'left'), right: board(e, 'right') },
    next: [a.wallAtStart || null, a.wallAtEnd || null],
  };
};

const room = e => {
  const a = e.attrs;
  return {
    level: a.level || null,
    name: (a.name || '').trim(),
    points: e.all('point').map(p => [metres(p.attrs.x, 0), metres(p.attrs.y, 0)]),
    floor: finish(e, 'floorColor', 'floorTexture', 'floorShininess'),
    floorShown: yes(a.floorVisible, true),
    ceiling: finish(e, 'ceilingColor', 'ceilingTexture', 'ceilingShininess'),
    ceilingShown: yes(a.ceilingVisible, true),
    ceilingFlat: yes(a.ceilingFlat, false),
  };
};

function piece(e, whole, up = {}) {
  const a = e.attrs,
    // the pieces of a group say where they are on the plan themselves
    own = { level: a.level || up.level || null, shown: yes(a.visible, true) && up.shown !== false };
  if (e.name === 'furnitureGroup')
    return {
      sort: 'group',
      name: (a.name || '').trim(),
      ...own,
      kids: e.kids.filter(k => PIECES.includes(k.name) && whole(k)).map(k => piece(k, whole, own)),
    };
  const size = k => Math.max(0, metres(a[k], 0)),
    opening = e.name === 'doorOrWindow' || a.doorOrWindow === 'true';
  return {
    sort: opening ? 'opening' : e.name === 'light' ? 'light' : 'piece',
    name: (a.name || '').trim(),
    catalog: a.catalogId || '',
    author: a.creator || '',
    license: a.license || '',
    ...own,
    x: metres(a.x, 0),
    y: metres(a.y, 0),
    z: metres(a.elevation, 0),
    // the size of the piece, and the box it takes once it is tipped
    size: [size('width'), size('depth'), size('height')],
    box: [
      metres(a.widthInPlan) ?? size('width'),
      metres(a.depthInPlan) ?? size('depth'),
      metres(a.heightInPlan) ?? size('height'),
    ],
    angle: degrees(a.angle),
    pitch: number(a.pitch) || 0,
    roll: number(a.roll) || 0,
    mirror: yes(a.modelMirrored, false),
    model: a.model || null,
    turned: (a.modelRotation || '').trim().split(/\s+/).map(Number),
    flags: (number(a.modelFlags) || 0) | (yes(a.backFaceShown, false) ? 1 : 0),
    color: plainColour(a.color),
    texture: textureOf(e),
    shine: number(a.shininess),
    materials: e.all('material').map(m => ({
      name: m.attrs.name || '',
      key: m.attrs.key || null,
      ...(colour(m.attrs.color) || { color: null, clear: false }),
      shine: number(m.attrs.shininess),
      texture: texture(m.get('texture')),
    })),
    moves: e.all('transformation').map(t => ({
      name: t.attrs.name || '',
      matrix: (t.attrs.matrix || '').trim().split(/\s+/).map(Number),
    })),
    stairs: !!a.staircaseCutOutShape,
    ...(opening
      ? {
          // the part of the piece that is cut in the wall, as shares of its width and height from the top left
          hole: {
            left: number(a.wallLeft) ?? 0,
            top: number(a.wallTop) ?? 0,
            width: number(a.wallWidth) ?? 1,
            height: number(a.wallHeight) ?? 1,
            shape: a.cutOutShape || null,
          },
          sashes: e.all('sash').map(s => ({
            x: number(s.attrs.xAxis) || 0,
            width: number(s.attrs.width) || 0,
            from: number(s.attrs.startAngle) || 0,
            to: number(s.attrs.endAngle) || 0,
          })),
        }
      : {}),
  };
}

const background = e => {
  const b = e && e.get('backgroundImage');
  if (!b || !b.attrs.image) return null;
  const n = k => number(b.attrs[k]) || 0;
  return {
    image: b.attrs.image,
    // the two ends of a line drawn on the picture, in pixels, and how long it is
    line: [
      [n('scaleDistanceXStart'), n('scaleDistanceYStart')],
      [n('scaleDistanceXEnd'), n('scaleDistanceYEnd')],
    ],
    long: metres(b.attrs.scaleDistance, 0),
    origin: [metres(b.attrs.xOrigin, 0), metres(b.attrs.yOrigin, 0)],
    shown: yes(b.attrs.visible, true),
  };
};

/**
 * A .sh3d (or .sh3x) file, as { version, name, wallHeight, levels, walls, rooms, pieces, damaged, labels, lines,
 * measures, compass, ground, background, file(path), around(path) }. `damaged` counts the walls, rooms and pieces whose
 * place could not be read, left out. `file` gives the bytes of something inside, or null, and
 * `around` looks for what is next to it, as a model does for its pictures.
 */
export function readSh3d(bytes, name = 'the file') {
  if (!isZip(bytes)) throw fail(`${name} is not a Sweet Home 3D file (a .sh3d is a ZIP archive)`);
  const files = openZip(bytes, name),
    xml = files.get('Home.xml');
  if (!xml)
    throw fail(
      files.has('Home')
        ? `${name} was saved by an old Sweet Home 3D, in a form only that program reads: open it in a current one, save it again and import that file`
        : `${name} has no Home.xml: it is not a Sweet Home 3D file`,
    );
  const home = parseXml(xml.read().toString('utf8'), `${name}: Home.xml`);
  if (home.name !== 'home') throw fail(`${name}: its Home.xml is not a home`);
  const low = new Map([...files.keys()].map(p => [p.toLowerCase(), p]));
  // a path is written as part of an address: %20 for a space
  const find = p => {
    if (!p) return null;
    const tries = [p];
    try {
      tries.push(decodeURIComponent(p));
    } catch {
      // a "%" of its own
    }
    for (const t of tries) {
      const hit = files.has(t) ? t : low.get(t.toLowerCase());
      if (hit) return hit;
    }
    return null;
  };
  const a = home.attrs,
    environment = home.get('environment'),
    lost = new Set(),
    whole = e => placed(e) || !lost.add(e),
    compass = home.get('compass');
  return {
    version: number(a.version),
    name: (a.name || '').trim(),
    wallHeight: metres(a.wallHeight, 2.5),
    levels: home.all('level').map(l => ({
      id: l.attrs.id,
      name: (l.attrs.name || '').trim(),
      elevation: metres(l.attrs.elevation, 0),
      height: metres(l.attrs.height, metres(a.wallHeight, 2.5)),
      floor: metres(l.attrs.floorThickness, 0.12),
      shown: yes(l.attrs.visible, true) && yes(l.attrs.viewable, true),
      background: background(l),
    })),
    walls: home.all('wall').filter(whole).map(wall),
    rooms: home.all('room').filter(whole).map(room),
    pieces: home.kids.filter(k => PIECES.includes(k.name) && whole(k)).map(k => piece(k, whole)),
    damaged: lost.size, // after the three above
    labels: home.all('label').map(l => ({
      text: (l.get('text') || l).text.trim(),
      level: l.attrs.level || null,
      x: metres(l.attrs.x, 0),
      y: metres(l.attrs.y, 0),
      angle: signed(l.attrs.angle),
    })),
    lines: home.all('polyline').length,
    measures: home.all('dimensionLine').length,
    compass: compass && {
      x: metres(compass.attrs.x, 0),
      y: metres(compass.attrs.y, 0),
      size: metres(compass.attrs.diameter, 1),
      north: signed(compass.attrs.northDirection),
      lat: number(compass.attrs.latitude),
      lon: number(compass.attrs.longitude),
      shown: yes(compass.attrs.visible, true),
    },
    ground: environment && finish(environment, 'groundColor', 'groundTexture', null),
    background: background(home),
    file: p => {
      const hit = find(p);
      return hit ? files.get(hit).read() : null;
    },
    around: p => {
      const hit = find(p);
      return lookIn(files, hit ? path.posix.dirname(hit) : '.');
    },
    spelled: find,
  };
}
