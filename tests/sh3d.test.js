// import-sh3d: a house of Sweet Home 3D, made here in memory, comes in with its walls, rooms, openings, furniture,
// colours and textures. The measures of the file are centimetres and radians; the house has 1 m of lot around it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../bin/cli.js';
import { zip, png, objOf } from './make.js';
import { readSh3d } from '../src/sh3d-read.js';
import { houseFromSh3d } from '../src/sh3d-house.js';
import { pieceIs, openingIs, roomIs, wordsOf } from '../src/sh3d-words.js';
import { roomsOf } from '../src/wall-rooms.js';
import { signedArea, inPolygon } from '../src/walls.js';
import { bounds, readGlb } from '../src/models.js';
import { checkItem } from '../src/core.js';
import { stringsFor } from '../app/strings.js';

let tmp;
const oldEnv = {};
before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-sh3d-'));
  for (const k of Object.keys(process.env).filter(k => k.startsWith('FLOORPLAN3D_'))) {
    oldEnv[k] = process.env[k];
    delete process.env[k];
  }
  process.env.FLOORPLAN3D_CONFIG = path.join(tmp, 'config.json');
});
after(() => {
  delete process.env.FLOORPLAN3D_CONFIG;
  Object.assign(process.env, oldEnv);
  fs.rmSync(tmp, { recursive: true, force: true });
});
const near = (a, b, tol = 1e-3, msg = '') =>
  assert.ok(
    [a].flat(3).length === [b].flat(3).length && [a].flat(3).every((x, i) => Math.abs(x - [b].flat(3)[i]) <= tol),
    `${msg} ${JSON.stringify(a)} ≈ ${JSON.stringify(b)}`,
  );

const homeXml = (body, attrs = '') =>
  `<?xml version='1.0'?>\n<home version='7000' name='flat.sh3d' wallHeight='250' ${attrs}>${body}</home>`;
const wall = (id, a, b, more = '', inside = '') =>
  `<wall id='${id}' xStart='${a[0]}' yStart='${a[1]}' xEnd='${b[0]}' yEnd='${b[1]}' thickness='10' height='250' ${more}>${inside}</wall>`;
const room = (points, more = '', inside = '') =>
  `<room ${more}>${inside}${points.map(([x, y]) => `<point x='${x}' y='${y}'/>`).join('')}</room>`;
const TEMPLATE = {
  defaults: {},
  materials: { ceiling: { name: 'Ceiling', color: '#ffffff' }, white: { name: 'White', color: '#ffffff' } },
};
/** The house a file with this Home.xml becomes. */
const convert = async (body, files = {}, attrs = '') =>
  houseFromSh3d(readSh3d(zip({ 'Home.xml': homeXml(body, attrs), ...files })), {
    id: 'flat',
    name: 'Flat',
    template: TEMPLATE,
    T: stringsFor('en'),
  });
const byId = (got, id) => {
  const it = got.items.find(i => i.id === id);
  assert.ok(it, `${id} in ${got.items.map(i => i.id).join(', ')}`);
  return it;
};
/** 4 × 3 m of walls on their centre lines, from 0, 0. */
const BOX = [
  wall('n', [0, 0], [400, 0], "wallAtStart='w' wallAtEnd='e'"),
  wall('e', [400, 0], [400, 300], "wallAtStart='n' wallAtEnd='s'"),
  wall('s', [400, 300], [0, 300], "wallAtStart='e' wallAtEnd='w'"),
  wall('w', [0, 300], [0, 0], "wallAtStart='s' wallAtEnd='n'"),
].join('');
const cube = Buffer.from(objOf([{ name: 'body', material: 'white', min: [0, 0, 0], max: [1, 1, 1] }]));

test('walls: place, thickness, slope, curve, finishes of each side, skirting; one drawn twice comes once', async () => {
  const got = await convert(
    `${BOX}
    ${wall('again', [100, 0], [300, 0])}
    ${wall('slope', [0, 100], [200, 100], "heightAtEnd='120' thickness='20'")}
    ${wall('bow', [400, 0], [600, 0], "arcExtent='1.5707963' leftSideColor='FFCC0000' topColor='FF00FF00'")}
    ${wall(
      'papered',
      [0, 200],
      [200, 200],
      "rightSideShininess='0.25'",
      `<texture attribute='rightSideTexture' name='Brick' width='50' height='25' image='tex/brick 1'/>
       <baseboard attribute='rightSideBaseboard' thickness='1.5' height='8' color='FF102030'/>`,
    )}
    ${wall('dot', [50, 50], [50, 50])}`,
    { 'tex/brick 1': png([150, 60, 40]) },
  );
  const w = got.items.filter(i => i.type === 'wall');
  assert.equal(w.length, 7);
  assert.ok(got.notes.some(n => /1 wall drawn over another/.test(n)));
  // the walls that reach furthest, the curved one and the thick one, are 1 m from the edge of the lot
  assert.deepEqual(
    [w[0].from, w[0].to],
    [
      [1.1, 1.47],
      [5.1, 1.47],
    ],
  );
  assert.equal(got.house.defaults.wallThickness, 0.1);
  assert.equal(got.house.defaults.ceilingHeight, 2.5);
  assert.deepEqual([w[0].thickness, w[0].height], [undefined, undefined], 'what every wall has is said once');
  assert.deepEqual([w[4].thickness, w[4].heightTo], [0.2, 1.2]);
  assert.equal(w[5].arc, 90);
  const mats = got.house.materials;
  assert.equal(mats[w[5].left].color, '#cc0000');
  assert.equal(mats[w[5].topFinish].color, '#00ff00');
  assert.equal(w[5].right, undefined);
  const brick = mats[w[6].right];
  assert.deepEqual([brick.name, brick.size, brick.glossy, brick.color], ['Brick', [0.5, 0.25], true, '#963c28']);
  assert.ok(got.files.has(brick.image));
  assert.deepEqual([w[6].skirtingRight.height, w[6].skirtingRight.thickness], [0.08, 0.015]);
  assert.equal(mats[w[6].skirtingRight.material].color, '#102030');
  assert.equal(got.counts.textures, 1);
});

test('rooms: outline, floor, name, and what a room with no name is', async () => {
  const thing = (name, x, y, size = 100) =>
    `<pieceOfFurniture name='${name}' x='${x}' y='${y}' width='${size}' depth='${size}' height='50'/>`;
  const got = await convert(
    `${BOX}${wall('mid', [200, 0], [200, 300])}
    ${room(
      [
        [5, 5],
        [195, 5],
        [195, 100],
        [195, 295],
        [5, 295],
      ],
      "name='Suíte 1' floorColor='FF8A5A35' ceilingColor='FFEEEEEE'",
    )}
    ${room([
      [205, 5],
      [395, 5],
      [395, 295],
      [300, 200],
      [205, 295],
    ])}
    ${room([
      [195, 100],
      [205, 100],
      [205, 180],
      [195, 180],
    ])}
    ${room([
      [500, 0],
      [800, 0],
      [800, 300],
      [500, 300],
    ])}
    ${room([
      [900, 0],
      [950, 0],
      [950, 50],
      [900, 50],
    ])}
    <doorOrWindow name='Door' x='200' y='140' width='80' depth='10' height='210' angle='1.5707963'/>
    ${thing('Fogão', 300, 60)}
    ${thing('Bath', 560, 60)}
    <label x='700' y='200'><text>Shower
room 2</text></label>
    <label x='-50' y='-50' angle='0.5'><text>Street</text></label>`,
  );
  const rooms = got.items.filter(i =>
    got.house && i.floor !== undefined ? true : ['private', 'living', 'bathroom'].includes(i.type),
  );
  assert.deepEqual(
    rooms.map(r => [r.name, r.type, r.points ? r.points.length : 4]),
    [
      ['Suíte 1', 'private', 4],
      ['Kitchen', 'living', 5],
      ['Shower', 'bathroom', 4],
      ['Room 1', 'living', 4],
    ],
    'the strip under the door is no room, the middle of a side no corner',
  );
  const suite = rooms[0];
  near([suite.x, suite.y, suite.w, suite.h], [2.05, 2.55, 1.9, 2.9]);
  assert.equal(suite.walls, 'drawn');
  assert.equal(got.house.materials[suite.floor].color, '#8a5a35');
  assert.equal(got.house.materials[suite.ceilingFinish].color, '#eeeeee');
  assert.deepEqual(
    got.house.labels.map(l => l.text),
    ['Street'],
    'the text that named a room is not said twice',
  );
  assert.ok(got.notes.some(n => /2 rooms had no name.*Kitchen, Room 1/.test(n)));
  assert.ok(got.notes.some(n => /1 strip of floor under a door/.test(n)));
});

test('doors and windows: which one is walked through, its side, its hinge and the shape of its hole', async () => {
  const opening = (name, more, inside = '') =>
      `<doorOrWindow name='${name}' depth='12' ${more}>${inside}</doorOrWindow>`,
    sash = (x, to) => `<sash xAxis='${x}' yAxis='0' width='0.9' startAngle='${to > 0 ? 0 : 0}' endAngle='${to}'/>`;
  const got = await convert(
    `${BOX}
    ${opening('Door', "x='60' y='0' width='80' height='210' elevation='2'", sash(0, -1.5707963))}
    ${opening('Back door', "x='160' y='0' width='80' height='210'", sash(1, 1.5707963))}
    ${opening('Double door', "x='300' y='0' width='160' height='210'", sash(0, 1.5) + sash(1, 1.5))}
    ${opening('Window', "x='400' y='150' width='120' height='100' elevation='90' angle='1.5707963'", sash(0, 1))}
    ${opening('Round window', "x='100' y='300' width='60' height='60' elevation='120' cutOutShape='M0,0.5 a0.5,0.5 0 0 0 1,0 a0.5,0.5 0 0 0 -1,0 z'")}
    ${opening('Sliding window', "x='250' y='300' width='150' height='220'")}
    ${opening('Shop window', "x='0' y='150' width='150' height='220' angle='4.712389' wallLeft='0.1' wallWidth='0.8' wallTop='0.1' wallHeight='0.9'")}
    ${opening('Spare door', "x='200' y='150' width='80' height='210' angle='0.7'")}
    ${opening('Edge window', "x='410' y='300' width='120' height='100' elevation='90'")}`,
  );
  assert.deepEqual([got.counts.doors, got.counts.windows, got.counts.objects], [4, 3, 2]);
  const door = byId(got, 'door');
  near([door.x, door.y, door.w, door.height], [1.66, 1.06, 0.8, 2.12]);
  assert.deepEqual([door.opens, door.side, door.flip], ['swing', -1, false]);
  const back = byId(got, 'back-door');
  assert.deepEqual([back.side, back.flip], [1, true]);
  assert.equal(byId(got, 'double-door').leaves, 2);
  const w = byId(got, 'window');
  assert.deepEqual([w.rot, w.sill, w.top], [90, 0.9, 1.9]);
  const round = byId(got, 'round-window').cut;
  assert.ok(round.length > 20 && Math.abs(Math.abs(signedArea(round)) - Math.PI / 4) < 0.01);
  const slide = byId(got, 'sliding-window');
  assert.deepEqual(
    [slide.type, slide.opens, slide.glass],
    ['door', 'slide', true],
    'from the floor and as tall as a door',
  );
  const shop = byId(got, 'shop-window');
  assert.deepEqual([shop.type, shop.sill, shop.rot], ['window', 0, 270], 'fixed glass is walked through by nobody');
  near(shop.cut, [
    [0.1, 0.9],
    [0.1, 0],
    [0.9, 0],
    [0.9, 0.9],
  ]);
  for (const id of ['spare-door', 'edge-window']) assert.equal(byId(got, id).type, 'object');
  assert.ok(got.notes.some(n => /on no wall came as objects: Spare door, Edge window/.test(n)));
  assert.ok(got.notes.some(n => /start on it, to be walked through: Door \(2 cm\)/.test(n)));
});

test('furniture: size, turn, height, group, and a model for each look', async () => {
  const piece = (name, more, inside = '', tag = 'pieceOfFurniture') =>
    `<${tag} name='${name}' width='200' depth='100' height='50' model='1/cube.obj' ${more}>${inside}</${tag}>`;
  const got = await convert(
    `${BOX}
    ${piece('Sofa', "x='100' y='100' angle='1.5707963' color='FFAA2020'")}
    ${piece('Sofa', "x='200' y='100' color='FFAA2020'")}
    ${piece('Sofa', "x='200' y='200' modelMirrored='true'")}
    ${piece('Table', "x='300' y='100' angle='0.5235988' elevation='30'", "<texture name='Oak' width='20' height='20' image='2'/>")}
    ${piece('Thing', "x='300' y='200' pitch='1.5707963' widthInPlan='200' depthInPlan='50' heightInPlan='100'")}
    ${piece('Ghost', "x='50' y='50' visible='false'")}
    ${piece('Clear', "x='50' y='250'", "<material name='white' color='00FFFFFF'/>")}
    ${piece('Lamp', "x='50' y='150' elevation='200'", "<lightSource x='0.5' y='0.5' z='0.5' color='FFFFFF'/>", 'light')}
    <pieceOfFurniture name='Fridge' width='60' depth='60' height='170' x='350' y='250' model='gone.obj'/>
    <furnitureGroup name='Dining set' x='0' y='0' width='1' depth='1' height='1'>
      <furnitureGroup name='Inner' x='0' y='0' width='1' depth='1' height='1'>${piece('Chair', "x='150' y='250'")}</furnitureGroup>
      ${piece('Chair', "x='250' y='250'")}
    </furnitureGroup>`,
    { '1/cube.obj': cube, 2: png([90, 60, 30]) },
  );
  assert.ok(got.items.every(i => !checkItem(i).length));
  const [a, b, c] = ['sofa', 'sofa-2', 'sofa-3'].map(id => byId(got, id));
  assert.deepEqual(
    [a.w, a.h, a.height, a.facing, a.kind],
    [1, 2, 0.5, 'x-', 'sofa'],
    'turned: the room it takes turns too',
  );
  near([a.x, a.y], [2.5, 2.05]);
  assert.deepEqual([b.w, b.h, b.facing], [2, 1, 'y+']);
  assert.equal(a.model, b.model, 'the same look is one model');
  assert.notEqual(c.model, a.model);
  assert.equal(c.mirror, true);
  assert.equal(a.color, '#aa2020');
  const table = byId(got, 'table');
  assert.deepEqual([table.rot, table.z, table.w, table.h], [30, 0.3, 2, 1]);
  assert.equal(table.color, '#5a3c1e', 'the plan has the colour of the picture');
  assert.ok(readGlb(got.files.get(got.models[table.model].file)).json.images.length);
  const tipped = byId(got, 'thing'),
    [lo, hi] = bounds(readGlb(got.files.get(got.models[tipped.model].file)).json);
  near(
    hi.map((v, i) => v - lo[i]),
    [2, 1, 0.5],
  );
  assert.deepEqual([tipped.w, tipped.h, tipped.height], [2, 0.5, 1]);
  assert.equal(byId(got, 'ghost').onPlan, false);
  assert.equal(byId(got, 'clear').model, undefined, 'every part hidden');
  assert.deepEqual([byId(got, 'lamp').kind, byId(got, 'lamp').z], ['light', 2]);
  const fridge = byId(got, 'fridge');
  assert.deepEqual([fridge.kind, fridge.model], ['fridge', undefined]);
  assert.ok(got.notes.some(n => /no 3D model \(the file has no model gone\.obj\): Fridge/.test(n)));
  assert.deepEqual([byId(got, 'chair').group, byId(got, 'chair-2').group], ['dining-set', 'dining-set']);
  assert.match(got.models[a.model].source, /^Sweet Home 3D/);
});

test('levels, compass, scan, ground and what does not come', async () => {
  const got = await convert(
    `<environment groundColor='FF336633'/>
    <compass x='700' y='-300' diameter='100' northDirection='0.5235988' latitude='-0.4' longitude='-0.9'/>
    <level id='L0' name='Ground' elevation='0' floorThickness='12' height='250' elevationIndex='0'/>
    <level id='L1' name='Upper' elevation='262' floorThickness='12' height='240' elevationIndex='0'>
      <backgroundImage image='scan' scaleDistance='400' scaleDistanceXStart='10' scaleDistanceYStart='10'
        scaleDistanceXEnd='50' scaleDistanceYEnd='10' xOrigin='100' yOrigin='50' visible='false'/></level>
    ${BOX.replaceAll("height='250'", "height='250' level='L0'")}
    ${wall('u', [0, 0], [400, 0], "level='L1'").replace("height='250'", "height='300'")}
    ${room(
      [
        [0, 0],
        [400, 0],
        [400, 300],
        [0, 300],
      ],
      "level='L0' name='Garage' ceilingVisible='false'",
    )}
    ${room(
      [
        [0, 0],
        [400, 0],
        [400, 300],
        [0, 300],
      ],
      "level='L1' name='Library' ceilingVisible='false'",
    )}
    <pieceOfFurniture name='Steps' level='L0' x='200' y='200' width='100' depth='200' height='262' staircaseCutOutShape='M0,0 v1 h1 v-1 z'/>
    <polyline/><dimensionLine/><dimensionLine/>`,
    { scan: png([255, 255, 255], 80, 60) },
  );
  assert.equal(got.counts.levels, 2);
  assert.deepEqual([byId(got, 'garage').type, byId(got, 'garage').level], ['garage', undefined]);
  assert.deepEqual([byId(got, 'library').type, byId(got, 'library').level], ['private', 2.62]);
  assert.equal(
    byId(got, 'library').ceilingHeight ?? got.house.defaults.ceilingHeight,
    3,
    'up to the walls: nothing above',
  );
  assert.equal(got.house.north.angle, 30);
  assert.equal(got.house.surroundings[0].color, '#336633');
  assert.deepEqual(got.house.view3d, { view: 'open' }, 'ceilings hidden there, no roof here');
  // 40 pixels are 4 m, and the point 0, 0 of the plan is 1 m and 0.5 m into the picture
  const s = got.house.baseImage;
  near([s.x, s.y, s.width, s.height, s.opacity], [0.05, 0.55, 8, 6, 0]);
  assert.ok(got.files.has(s.file));
  for (const said of [
    /hole a staircase makes/,
    /1 line drawn on the plan/,
    /2 dimension lines/,
    /it is at -22\.91831, -51\.5662 /,
  ])
    assert.ok(
      got.notes.some(n => said.test(n)),
      `${said} in ${got.notes.join('\n')}`,
    );
});

test('a hidden level at the height of a shown one keeps its walls to itself, off the plan', async () => {
  // the flat as it is (5 × 4 m), and hidden at the same height an option 6.2 m long whose north wall covers the first
  const box = (lv, w) =>
    [
      wall(lv + 'n', [0, 0], [w, 0], `level='${lv}'`),
      wall(lv + 'e', [w, 0], [w, 400], `level='${lv}'`),
      wall(lv + 's', [w, 400], [0, 400], `level='${lv}'`),
      wall(lv + 'w', [0, 400], [0, 0], `level='${lv}'`),
    ].join('');
  const square = w => [
    [0, 0],
    [w, 0],
    [w, 400],
    [0, 400],
  ];
  const got = await convert(
    `<level id='now' name='Now' elevation='0' floorThickness='12' height='250' elevationIndex='0'/>
    <level id='opt' name='Option 2' elevation='0' floorThickness='12' height='250' elevationIndex='1' viewable='false'/>
    ${box('now', 500)}${box('opt', 620)}
    ${room(square(500), "level='now' name='Living'")}${room(square(620), "level='opt' name='Bigger living'")}`,
  );
  const walls = got.items.filter(i => i.type === 'wall'),
    shown = walls.filter(w => w.onPlan !== false),
    long = w => Math.round(Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1]) * 10) / 10;
  // the four walls of the level that shows are all there, none dropped as "drawn over" a wall of the other
  assert.deepEqual(shown.map(long).sort(), [4, 4, 5, 5]);
  assert.deepEqual(
    walls
      .filter(w => w.onPlan === false)
      .map(long)
      .sort(),
    [4, 4, 6.2, 6.2],
  );
  assert.equal(byId(got, 'bigger-living').onPlan, false);
  assert.equal(byId(got, 'living').onPlan, undefined);
  for (const said of [/4 walls of a hidden level kept off the plan/, /levels Now, Option 2 are at the same height/])
    assert.ok(
      got.notes.some(n => said.test(n)),
      `${said} in ${got.notes.join('\n')}`,
    );
  assert.ok(!got.notes.some(n => /drawn over another/.test(n)), got.notes.join('\n'));
});

test('what the import works out from the walls stays within a hidden level too: rooms, ceilings', async () => {
  const box = (lv, w, h = 250) =>
    [
      wall(lv + 'n', [0, 0], [w, 0], `level='${lv}'`),
      wall(lv + 'e', [w, 0], [w, 400], `level='${lv}'`),
      wall(lv + 's', [w, 400], [0, 400], `level='${lv}'`),
      wall(lv + 'w', [0, 400], [0, 0], `level='${lv}'`),
    ]
      .join('')
      .replaceAll("height='250'", `height='${h}'`);
  const square = w => [
    [0, 0],
    [w, 0],
    [w, 400],
    [0, 400],
  ];
  const levels = `<level id='now' name='Now' elevation='0' floorThickness='12' height='250' elevationIndex='0'/>
    <level id='opt' name='Option 2' elevation='0' floorThickness='12' height='250' elevationIndex='1' viewable='false'/>`;
  const rooms = got => got.items.filter(i => !['wall', 'door', 'window', 'object'].includes(i.type)),
    size = r => [Math.round(r.w * 10) / 10, Math.round(r.h * 10) / 10];

  // rooms drawn on the hidden level only: the level that shows still gets the room its own walls close
  let got = await convert(
    `${levels}${box('now', 500)}${box('opt', 620)}${room(square(620), "level='opt' name='Bigger living'")}`,
  );
  assert.deepEqual(
    rooms(got).map(r => [r.id, r.onPlan !== false, ...size(r)]),
    [
      ['bigger-living', false, 6.2, 4],
      ['room-1', true, 4.9, 3.9],
    ],
  );

  // rooms drawn on neither: each level has the room of its own walls, not the pieces the two sets cut each other into
  for (const order of [
    [box('now', 500), box('opt', 620)],
    [box('opt', 620), box('now', 500)],
  ]) {
    got = await convert(levels + order.join(''));
    assert.deepEqual(
      rooms(got)
        .map(r => [r.onPlan !== false, ...size(r)])
        .sort((a, b) => a[1] - b[1]),
      [
        [true, 4.9, 3.9],
        [false, 6.1, 3.9],
      ],
    );
  }

  // the hidden walls are 3.2 m high: the room that shows has the ceiling of its own walls, 2.5 m
  got = await convert(
    `${levels}${box('now', 500)}${box('opt', 620, 320)}${room(square(500), "level='now' name='Living'")}`,
  );
  assert.deepEqual([byId(got, 'living').ceilingHeight, got.house.defaults.ceilingHeight], [undefined, 2.5]);
  assert.equal(got.items.find(i => i.onPlan === false && i.type !== 'wall').ceilingHeight, 3.2);

  // a terrace is a room of the house when walls close it: its own, not the walls of the hidden layout around it
  const terrace = room(square(500), "level='now' name='Terrace'");
  got = await convert(`${levels}${box('opt', 500)}${room(square(500), "level='opt' name='Den'")}${terrace}`);
  assert.equal(byId(got, 'terrace').type, 'outdoor');
  got = await convert(`${levels}${box('now', 500)}${terrace}`);
  assert.equal(byId(got, 'terrace').type, 'living');

  // two levels that show at one height are one floor: the rooms drawn on one are the rooms of the walls of the other
  got = await convert(
    `<level id='a' name='Walls' elevation='0' floorThickness='12' height='250' elevationIndex='0'/>
    <level id='b' name='Rooms' elevation='0' floorThickness='12' height='250' elevationIndex='1'/>
    ${box('a', 500)}${room(square(500), "level='b' name='Living'")}`,
  );
  assert.deepEqual(
    rooms(got).map(r => r.id),
    ['living'],
  );
  assert.ok(
    got.notes.some(n => /levels Walls, Rooms are at the same height/.test(n) && !/hidden/.test(n)),
    got.notes.join('\n'),
  );
});

test('a plan with walls and no rooms gets the rooms its walls close', async () => {
  const got = await convert(
    `${BOX}${wall('mid', [200, 5], [200, 290])}${wall('stub', [100, 0], [100, 100])}${wall('far', [600, 0], [700, 0])}`,
  );
  assert.equal(got.counts.rooms, 2);
  assert.ok(got.notes.some(n => /2 rooms made from what the walls close/.test(n)));
  near(
    got.items.filter(i => i.type === 'living').map(r => [r.w, r.h]),
    [
      [1.9, 2.9],
      [1.9, 2.9],
    ],
  );
  const none = await convert(wall('only', [0, 0], [400, 0]));
  assert.equal(none.counts.rooms, 0);
  assert.ok(none.notes.some(n => /its walls close none/.test(n)));
});

test('rooms between walls: thickness, curves, crossings, a room inside a room', () => {
  const w = (from, to, more = {}) => ({ from, to, thickness: 0.2, ...more }),
    box = (x, y, a, b, more) => [
      w([x, y], [x + a, y], more),
      w([x + a, y], [x + a, y + b], more),
      w([x + a, y + b], [x, y + b], more),
      w([x, y + b], [x, y], more),
    ],
    areas = walls =>
      roomsOf(walls)
        .map(p => Math.round(signedArea(p) * 1000) / 1000)
        .sort((a, b) => b - a);
  assert.deepEqual(areas(box(0, 0, 4, 3)), [10.64]);
  assert.deepEqual(areas([...box(0, 0, 4, 3), w([-1, 1.5], [5, 1.5], { thickness: 0.1 })]), [5.13, 5.13]);
  assert.deepEqual(areas([...box(0, 0, 6, 6), ...box(2, 2, 2, 2)]), [33.64, 3.24]);
  assert.deepEqual(areas(box(0, 0, 4, 3).slice(1)), [], 'open on one side');
  assert.deepEqual(areas(box(0, 0, 4, 0.3)), [], 'the space between two walls');
  const [bow] = roomsOf([...box(0, 0, 4, 3).slice(0, 3), w([0, 3], [0, 0], { arc: 180 })]);
  assert.ok(Math.abs(signedArea(bow) - (3.9 * 2.8 + (Math.PI * 1.4 ** 2) / 2)) < 0.05 && inPolygon(bow, -1, 1.5));
});

test('a number no house has is damage: that wall stays out and the rest comes', async () => {
  const got = await convert(BOX + wall('far', [200, 0], ['1e300', 100]) + wall('odd', [200, 0], ['NaN', 100]));
  assert.equal(got.counts.walls, 4);
  assert.ok(
    got.notes.some(n => /^2 walls, rooms or pieces with a place that cannot be read left out/.test(n)),
    got.notes.join('\n'),
  );
});

test('words: pieces, openings and rooms in the languages people name them in', () => {
  const p = (name, more = {}) => ({ name, catalog: '', model: '', sort: 'piece', ...more });
  assert.equal(wordsOf('bedsideTable2 Televisão'), 'bedside table televisao');
  for (const [name, kind] of [
    ['Mesa de cabeceira', 'cabinet'],
    ['Cama de casal', 'bed'],
    ['Cooker hood', 'hood'],
    ['TV unit', 'buffet'],
    ['Meuble TV', 'buffet'],
    ['Cadeira de escritório', 'office-chair'],
    ['Lave-vaisselle', 'dishwasher'],
    ['Washing machine', 'washer'],
    ['Bambou', 'bamboo'],
    ['Banheira', 'bathtub'],
    ['Robô aspirador', 'robot-vacuum'],
    ['Impressora 3D', '3d-printer'],
    ['Computer monitor', 'monitor'],
    ['Shower screen', 'shower'],
    ['TV stand', 'buffet'],
    ['Nevera', 'fridge'],
    ['Something else', null],
  ])
    assert.equal(pieceIs(p(name)).kind, kind, name);
  assert.equal(pieceIs(p('', { catalog: 'eTeks#bedsideTable2' })).kind, 'cabinet');
  assert.equal(pieceIs(p('Xyz', { model: '3/corner_sofa.obj' })).kind, 'corner-sofa');
  assert.deepEqual(
    pieceIs(p('Pendant lamp')),
    { kind: null, room: null, layer: 'lights' },
    'a lamp that is not lit there',
  );
  assert.equal(pieceIs(p('Pendant lamp', { sort: 'light' })).kind, 'pendant');
  const o = name => openingIs({ name, catalog: '' });
  assert.deepEqual([o('Porta de correr').opens, o('Porta de correr').door], ['slide', true]);
  assert.deepEqual([o('Janela').window, o('Fixed window').fixed, o('Doorway').opens], [true, true, 'none']);
  for (const [name, is] of [
    ['Banheiro social', 'bathroom'],
    ['Área de serviço', 'laundry'],
    ['Cozinha', 'kitchen'],
    ['Living room', 'living'],
    ['Chambre 2', 'bedroom'],
    ['Zzz', null],
  ])
    assert.equal(roomIs(name), is, name);
});

test('import-sh3d writes a whole house the other commands work on, and says why when it cannot', async () => {
  const run = async (...a) => {
    const lines = [];
    const code = await main(a, t => lines.push(t));
    return { out: lines.join('\n'), code };
  };
  const src = path.join(tmp, 'Meu apê.sh3d'),
    bytes = zip({
      'Home.xml': homeXml(
        `${BOX}${room(
          [
            [5, 5],
            [395, 5],
            [395, 295],
            [5, 295],
          ],
          "name='Quarto'",
          "<texture attribute='floorTexture' name='Ipê' width='100' height='50' image='1'/>",
        )}
        <pieceOfFurniture name='Cama' x='200' y='150' width='140' depth='190' height='60' model='m/cube.obj'/>`,
      ),
      1: png([140, 90, 50]),
      'm/cube.obj': cube,
    });
  fs.writeFileSync(src, bytes);
  const dir = path.join(tmp, 'flat'),
    { out, code } = await run('import-sh3d', src, 'flat', dir, '--locale', 'pt-BR');
  assert.equal(code, 0);
  assert.match(out, /1 level, 1 room, 4 walls, 0 doors, 0 windows, 1 object, 1 3D model, 1 texture/);
  assert.match(out, /validate: 0 errors/);
  const house = JSON.parse(fs.readFileSync(path.join(dir, 'house.json'), 'utf8'));
  assert.deepEqual([house.id, house.name, house.locale], ['flat', 'Meu apê', 'pt-BR']);
  assert.ok(fs.readFileSync(src).equals(bytes), 'the file is only read');
  // it is the house in use, and a house like any other
  assert.equal(JSON.parse((await run('show', 'cama')).out).model, 'cama');
  assert.match((await run('models')).out, /cama\s+1\.4 × 1\.9 × 0\.6/);
  assert.equal((await run('set', 'quarto', 'name=Suíte')).code, 0);
  assert.match((await run('area')).out, /11[.,]3/);

  await assert.rejects(run('import-sh3d', src, 'flat', path.join(tmp, 'other')), /house flat is already in/);
  await assert.rejects(run('import-sh3d', src, 'flat2', dir), /flat/);
  await assert.rejects(run('import-sh3d', path.join(tmp, 'none.sh3d'), 'x', path.join(tmp, 'x')), /no file/);
  const bad = async (name, content, why) => {
    fs.writeFileSync(path.join(tmp, name), content);
    await assert.rejects(run('import-sh3d', path.join(tmp, name), 'bad', path.join(tmp, 'bad')), why);
    assert.ok(!fs.existsSync(path.join(tmp, 'bad')), 'nothing left behind');
  };
  await bad('a.sh3d', 'hello', /a\.sh3d is not a Sweet Home 3D file/);
  await bad('b.sh3d', zip({ Home: 'java' }), /saved by an old Sweet Home 3D/);
  await bad('c.sh3d', zip({ 'x.txt': 'x' }), /has no Home\.xml/);
  await bad('d.sh3d', zip({ 'Home.xml': '<plan/>' }), /is not a home/);
  // a second one leaves the first in use when asked to
  await run('import-sh3d', src, 'second', path.join(tmp, 'second'), '--keep-default', '--name', 'Second');
  assert.match((await run('house')).out, /Meu apê/);
});

test('the apartment of the examples comes in whole, and every model of it says whose it is', async () => {
  const run = async (...a) => {
    const lines = [];
    const code = await main(a, t => lines.push(t));
    return { out: lines.join('\n'), code };
  };
  const at = f => new URL(`../examples/sweet-home-3d/${f}`, import.meta.url),
    dir = path.join(tmp, 'apartment');
  const { out, code } = await run('import-sh3d', fileURLToPath(at('example-apartment.sh3d')), 'apartment', dir);
  assert.equal(code, 0);
  assert.match(out, /1 level, 11 rooms, 85 walls, 11 doors, 27 windows, 52 objects, 45 3D models, 3 textures/);
  assert.match(out, /validate: 0 errors/);
  // what each room is comes from its name in the drawing
  const { items } = JSON.parse(fs.readFileSync(path.join(dir, 'scenarios', 'current.json'), 'utf8')),
    type = id => items.find(i => i.id === id)?.type;
  assert.deepEqual(['kitchen', 'suite-bathroom', 'main-bedroom', 'hallway'].map(type), [
    'living',
    'bathroom',
    'private',
    'circulation',
  ]);
  // anyone can take the file: the licence and the author of each model are known, and the page of credits names them
  const models = Object.values(JSON.parse(fs.readFileSync(path.join(dir, 'models', 'models.json'), 'utf8')).models),
    credits = fs.readFileSync(at('README.md'), 'utf8');
  assert.equal(models.length, 45);
  for (const m of models) {
    assert.ok(m.license && m.author, `${m.name}: licence and author`);
    if (m.author !== 'ai-floorplan-3d') assert.ok(credits.includes(m.author), `${m.author} is in the credits`);
  }
});
