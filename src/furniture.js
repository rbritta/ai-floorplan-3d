// Furniture: an object with a `kind` (sofa, bed, table...) is drawn as that piece, built from simple parts sized to
// its box, instead of one block. Pure functions with no DOM and no Three.js: the 3D page turns the parts into meshes,
// the plan draws them from above, and the tests check that every part stays inside the box.
//
// The box is the object's footprint on the plan (w × h after rotation), from its floor plus `z` up to `height`.
// `facing` is the side of the box the front of the piece looks to: where you sit on a sofa, the foot of a bed, the
// doors of a cabinet, the screen of a TV, the nose of a car. Without it, y+.
// Inside a piece, `across` runs along its front (left to right) and `deep` from its back to its front.

const table = o => Object.assign(Object.create(null), o);
export const FACINGS = ['x-', 'x+', 'y-', 'y+'];

/**
 * Every kind: what it draws (for `furniture` and the docs), its usual size as across × deep × height in metres, its
 * colour and its accent (the second colour: frame, legs, top, pot). `color` and `accent` on the object change them.
 * `z` is where `place` puts it above the floor (a switch, a camera); `mount: 'ceiling'` hangs it from the ceiling, `mount: 'full'` takes it up to the ceiling.
 */
export const FURNITURE = table({
  sofa: {
    about: 'seat and back cushions (one per ~0.75 m), arms, low base',
    size: [2.1, 0.95, 0.9],
    color: '#8a8178',
    accent: '#3b3631',
  },
  'corner-sofa': {
    about:
      'L-shaped sofa: a seat along the back and a return towards the front at one end (`corner`: the plan side of that end; without it the x+ or y+ end)',
    size: [2.9, 2.1, 0.9],
    color: '#8a8178',
    accent: '#3b3631',
  },
  armchair: { about: 'a sofa with one seat', size: [0.85, 0.85, 0.9], color: '#8a8178', accent: '#3b3631' },
  'wicker-chair': {
    about:
      'rattan armchair: woven frame on legs, high back and arms, seat and back cushions (accent); from 0.95 m deep its back leans further',
    size: [0.72, 0.8, 1.0],
    color: '#6e4b2f',
    accent: '#b4473d',
  },
  bed: {
    about:
      'headboard at the back, base, mattress, pillows, cover over the foot; color = cover, accent = headboard and base',
    size: [1.6, 2.1, 1.1],
    color: '#e9e4da',
    accent: '#8b7259',
  },
  table: { about: 'top on four legs', size: [1.2, 0.8, 0.75], color: '#b08a62', accent: '#5a4636' },
  dining: {
    about:
      'table with chairs along both long sides (one per ~0.6 m); the box takes the chairs; color = top, accent = chairs',
    size: [1.8, 1.9, 0.95],
    color: '#b08a62',
    accent: '#5a4636',
  },
  desk: {
    about: 'top on legs with a drawer unit on the right',
    size: [1.4, 0.6, 0.75],
    color: '#b08a62',
    accent: '#5a4636',
  },
  chair: { about: 'seat, back and legs', size: [0.45, 0.5, 0.9], color: '#8a6f55', accent: '#4a3a2c' },
  'office-chair': {
    about: 'swivel office chair: star base, column, seat, back and arms',
    size: [0.62, 0.62, 1.1],
    color: '#2b2b2b',
    accent: '#1c1c1c',
  },
  stool: { about: 'high seat on legs (bar stool)', size: [0.4, 0.4, 0.75], color: '#2a2a2a', accent: '#2a2a2a' },
  bench: { about: 'plank on two solid legs', size: [1.6, 0.35, 0.45], color: '#b08a62', accent: '#b08a62' },
  cabinet: {
    about: 'low cabinet with doors on the front (one per ~0.6 m, or `leaves`): TV unit, sideboard, nightstand, chest',
    size: [1.2, 0.45, 0.6],
    color: '#d8cbb6',
    accent: '#6b6b6b',
  },
  buffet: {
    about:
      'sideboard: doors (color; one per ~0.6 m, or `leaves`) between two full-height side panels (accent), with the top and a recessed plinth in the body color',
    size: [1.8, 0.45, 0.8],
    color: '#e6dccb',
    accent: '#8a5a35',
  },
  wardrobe: {
    about:
      'tall cabinet with doors and handles (one door per ~0.5 m, or `leaves`; `opens: slide` = sliding doors on two tracks)',
    size: [1.8, 0.6, 2.3],
    color: '#e6dccb',
    accent: '#9a9a9a',
  },
  counter: {
    about:
      'base cabinets with doors (one per ~0.6 m, or `leaves`), dark plinth and a top; color = fronts, accent = top; `open: true` draws the doors open and the inside empty, so what stands in it (gas cylinders) shows; `undercut: 0.14` leaves that much open under the doors, for a robot vacuum to drive in and out',
    variants: ['open'],
    size: [2.0, 0.6, 0.9],
    color: '#d8c4a6',
    accent: '#262626',
  },
  dishwasher: {
    about:
      'built-in dishwasher: a stainless door between the sides of the cabinets around it (color), plinth and worktop (accent) like a counter; `open: true` draws it open, the door lying in front of its box with the lower rack pulled out and plates',
    variants: ['open'],
    size: [0.6, 0.6, 0.9],
    color: '#d8c4a6',
    accent: '#262626',
  },
  washer: {
    about: 'front-loading washing machine or washer-dryer: a round glass door, controls and a drawer above it',
    size: [0.6, 0.6, 0.85],
    color: '#f1f2f2',
    accent: '#1f2224',
  },
  'robot-vacuum': {
    about: 'robot vacuum at its dock: the tower at the back, the round robot in front of it; accent = robot',
    size: [0.42, 0.55, 0.45],
    color: '#e9eaea',
    accent: '#2b2d2f',
  },
  oven: {
    about:
      "built-in oven: stainless front with a dark window, control strip and handle; put it where a counter's doors are, its front just past them, z 0.15 under a 0.9 m counter",
    size: [0.6, 0.56, 0.6],
    z: 0.15,
    color: '#c3c8cc',
    accent: '#1c1c1c',
  },
  microwave: {
    about:
      'microwave on a counter or a shelf: body, door with a dark window and a control panel; z = the counter height',
    size: [0.48, 0.38, 0.28],
    z: 0.9,
    color: '#c3c8cc',
    accent: '#1c1c1c',
  },
  'oven-tower': {
    about:
      'tall kitchen cabinet with a built-in oven and a microwave above it (accent, stainless), doors below and above; color = fronts',
    size: [0.6, 0.6, 2.2],
    color: '#d8c4a6',
    accent: '#c3c8cc',
  },
  'water-filter': {
    about:
      'water purifier on a counter or a wall: stainless body, display, spout and drip tray; z = the counter height',
    size: [0.22, 0.3, 0.42],
    z: 0.9,
    color: '#c3c8cc',
    accent: '#1c1c1c',
  },
  bar: {
    about: 'bar counter: a base and a top that overhangs the front, where the stools go',
    size: [2.0, 0.65, 1.05],
    color: '#1f1f1f',
    accent: '#151515',
  },
  sink: {
    about:
      'kitchen sink set into a counter: steel basin (two from 0.8 m wide; `basins` sets it) and tap; z = the counter height',
    size: [0.6, 0.45, 0.32],
    z: 0.9,
    color: '#c3c8cc',
    accent: '#9ea4a9',
  },
  wall: {
    about:
      'a piece of wall standing on its own: the stub left where a wall came down, a half wall, a column. accent = the finish on its front and ends (wood slats, stone); height = up to the ceiling unless given',
    size: [1.0, 0.15, 2.8],
    color: '#f3efe6',
    layer: 'structure',
    mount: 'full',
  },
  guitar: {
    about: 'acoustic guitar standing on its stand (tripod), its top to the front',
    size: [0.42, 0.4, 1.05],
    color: '#c58a4b',
    accent: '#3b2a1e',
  },
  cooktop: {
    about: 'cooktop set into a counter or an island: black glass with burners; z = the counter height',
    size: [0.75, 0.52, 0.02],
    z: 0.9,
    color: '#141414',
    accent: '#4a4a4a',
  },
  vanity: {
    about:
      'counter with one or two sinks (two from 1.3 m; `basins` sets it) and taps on top; height = top of the sinks',
    size: [1.2, 0.5, 0.95],
    color: '#d8c4a6',
    accent: '#e8e2d8',
  },
  shelf: {
    about: 'open shelves in a frame (bookcase, niche)',
    size: [0.9, 0.35, 1.8],
    color: '#c9b28f',
    accent: '#c9b28f',
  },
  tv: {
    about: 'flat screen; on a wall, give z (its bottom above the floor)',
    size: [1.45, 0.06, 0.83],
    color: '#121314',
    accent: '#121314',
  },
  monitor: {
    about: 'computer monitor on its stand; z = the height of the desk',
    size: [0.61, 0.2, 0.46],
    z: 0.75,
    color: '#17181a',
    accent: '#2c2e31',
  },
  '3d-printer': {
    about:
      'enclosed 3D printer: dark body, a glass door with the plate and the head behind it; from 0.6 m high with its spool unit on top, four spools (accent = the first) under a clear lid; z = the height of the bench',
    size: [0.39, 0.41, 0.7],
    z: 0.75,
    color: '#3a3d41',
    accent: '#e07b39',
  },
  mirror: {
    about: 'flat mirror; give z for one on a wall',
    size: [0.8, 0.03, 1.0],
    color: '#d5dee2',
    accent: '#d5dee2',
  },
  glass: {
    about: 'thin clear glass panel: shower screen, glass guard',
    size: [0.9, 0.02, 2.0],
    color: '#cfe4ec',
    accent: '#9aa3a8',
  },
  rug: { about: 'flat rug, woven; accent = a border', size: [2.0, 1.5, 0.015], color: '#9a8a72' },
  'shag-rug': { about: 'shaggy rug: a deep, fuzzy pile', size: [2.4, 1.7, 0.035], color: '#6f5a47' },
  curtain: {
    about: 'pleated curtain from the floor; across = along the wall',
    size: [2.4, 0.12, 2.6],
    color: '#dccfb9',
    accent: '#dccfb9',
  },
  shower: {
    about:
      'shower area: a floor tray with a drain, the mixer, riser and head on the back wall; color = tray, accent = metal; add a glass screen apart',
    size: [0.9, 0.9, 2.1],
    color: '#cfc8bc',
    accent: '#c3c8cc',
  },
  bathtub: {
    about:
      'bathtub: hollow, with a rim, a drain and the filler in the middle of its back; color = tub, accent = metal; height counts the filler (the rim is 0.14 below it)',
    size: [1.7, 0.75, 0.7],
    color: '#f4f4f2',
    accent: '#c3c8cc',
  },
  toilet: {
    about: 'bowl, seat and tank against the back',
    size: [0.38, 0.65, 0.8],
    color: '#f4f4f2',
    accent: '#f4f4f2',
  },
  fridge: {
    about: 'two doors (freezer on top) with handles; from 0.85 m wide, side by side',
    size: [0.7, 0.7, 1.8],
    color: '#c9ccce',
    accent: '#7c8084',
  },
  'gas-bottle': {
    about: 'LPG cylinder: round body, a collar on top and the valve (P13 0.36 × 0.47; P45 0.38 × 1.25)',
    size: [0.36, 0.36, 0.47],
    color: '#8a949e',
    accent: '#b08d3c',
  },
  'wine-rack': {
    about: 'wine rack: a wooden frame of square cubbies, bottles lying in most of them',
    size: [0.3, 0.6, 1.8],
    color: '#8a6440',
    accent: '#3d2a2e',
  },
  stove: {
    about: 'range with oven door and a black top',
    size: [0.76, 0.65, 0.9],
    color: '#c9ccce',
    accent: '#1c1c1c',
  },
  hood: {
    about: 'cooker hood: canopy and chimney; give z (its bottom above the floor)',
    size: [0.9, 0.5, 1.0],
    color: '#c9ccce',
    accent: '#c9ccce',
  },
  grill: {
    about:
      'built-in barbecue: base, firebox, hood and chimney up to `height`; with `corner` (the plan side of one end) the firebox is open at that end too, so the grate slides out over a counter beside it',
    size: [1.0, 0.6, 2.6],
    color: '#3a3a3a',
    accent: '#1d1d1d',
  },
  plant: { about: 'pot with foliage', size: [0.5, 0.5, 1.0], color: '#4f7d3a', accent: '#6b5444' },
  bush: { about: 'round shrub on the ground', size: [0.8, 0.8, 0.9], color: '#4f7d3a', accent: '#4f7d3a' },
  hedge: {
    about: 'trimmed hedge (cerca viva); across = its length',
    size: [3.0, 0.6, 1.4],
    color: '#4a7434',
    accent: '#4a7434',
  },
  tree: { about: 'trunk and a round crown', size: [3.0, 3.0, 5.0], color: '#4e7a3a', accent: '#6b5040' },
  pine: { about: 'conifer: short trunk and a cone', size: [1.4, 1.4, 4.5], color: '#2f5a34', accent: '#5b4332' },
  palm: { about: 'tall thin trunk and a crown of fronds', size: [2.5, 2.5, 6.0], color: '#5f8c3e', accent: '#8a7a62' },
  bamboo: {
    about: 'potted bamboo: thin canes and sprays of narrow leaves; accent = pot',
    size: [0.6, 0.6, 1.9],
    color: '#5f8f3c',
    accent: '#e6e2d9',
  },
  car: {
    about: 'body, cabin glass, roof and wheels; across = width, deep = length, front = nose',
    size: [1.8, 4.3, 1.5],
    color: '#a9b6c4',
    accent: '#1b1b1b',
  },
  lounger: {
    about: 'sun lounger with a raised back at the back end',
    size: [0.65, 1.9, 0.6],
    color: '#f1ede6',
    accent: '#8a8a8a',
  },
  steps: {
    about: 'steps going up from the front to the back, ~17 cm each; height = the top step',
    size: [1.2, 0.6, 0.34],
    color: '#a5654a',
    accent: '#a5654a',
  },
  mezzanine: {
    about:
      'a floor part-way up a tall room (a mezzanine, a loft, a platform): a slab from `z`, its underside, up by `height`, its thickness; `floor` gives it a finish. What stands over it from that height up (furniture, a railing, the lamp and the air conditioner above it) goes with it when the pages hide the mezzanine to show what is under it',
    size: [3.0, 3.0, 0.15],
    color: '#b98a5e',
    accent: '#b98a5e',
    layer: 'structure',
    z: 2.5,
  },
  box: {
    about: 'a plain block (the same as no kind): equipment, a water tank, anything else',
    size: [0.6, 0.6, 0.8],
    color: '#8b8f93',
    accent: '#8b8f93',
  },
  // devices and lights: small, usually on a wall or ceiling (give z), each in its own layer
  camera: {
    about: 'security camera; target x,y = where it looks, fov and range draw what it sees',
    size: [0.12, 0.2, 0.12],
    color: '#f2f2f0',
    accent: '#1d1d1f',
    layer: 'cameras',
    z: 2.6,
  },
  pole: {
    about: 'thin post (for a camera, a light or a sign)',
    size: [0.12, 0.12, 4.0],
    color: '#3b3d40',
    accent: '#3b3d40',
  },
  floodlight: {
    about: 'floodlight on a wall or pole; target x,y = where it points',
    size: [0.25, 0.12, 0.2],
    color: '#2a2b2d',
    accent: '#fff4d6',
    layer: 'lights',
    z: 2.6,
  },
  light: {
    about: 'ceiling light (plafond, spot); give z just under the ceiling',
    size: [0.3, 0.3, 0.05],
    color: '#f4f2ec',
    accent: '#fff4d6',
    layer: 'lights',
    mount: 'ceiling',
  },
  pendant: {
    about: 'pendant lamp hanging from the ceiling: cord and shade; height = cord + shade',
    size: [0.3, 0.3, 0.9],
    color: '#1d1d1f',
    accent: '#fff4d6',
    layer: 'lights',
    mount: 'ceiling',
  },
  chandelier: {
    about: 'chandelier hanging from the ceiling',
    size: [0.7, 0.7, 0.6],
    color: '#e6d6a8',
    accent: '#fff4d6',
    layer: 'lights',
    mount: 'ceiling',
  },
  sconce: {
    about: 'wall light; give z',
    size: [0.15, 0.1, 0.25],
    color: '#d9c9a8',
    accent: '#fff4d6',
    layer: 'lights',
    z: 1.8,
  },
  strip: {
    about: 'LED strip (crown molding, under a cabinet); across = its length',
    size: [3.0, 0.04, 0.03],
    color: '#fff4d6',
    accent: '#fff4d6',
    layer: 'lights',
  },
  sensor: {
    about: 'motion or door sensor; give z',
    size: [0.08, 0.05, 0.1],
    color: '#f2f2f0',
    accent: '#d29922',
    layer: 'security',
    z: 2.2,
  },
  siren: {
    about: 'alarm siren or keypad; give z',
    size: [0.2, 0.08, 0.2],
    color: '#f2f2f0',
    accent: '#d64541',
    layer: 'security',
    z: 2.2,
  },
  fence: {
    about: 'electric fence on top of a wall: posts and wires; across = its length, z = top of the wall',
    size: [5.0, 0.05, 0.6],
    color: '#2d2f31',
    accent: '#b9bcbf',
    layer: 'security',
  },
  outlet: {
    about: 'power outlet; give z (0.3 low, 1.1 over a counter)',
    size: [0.1, 0.02, 0.1],
    color: '#f4f4f2',
    accent: '#3b3b3b',
    layer: 'electrical',
    z: 0.3,
  },
  switch: {
    about: 'light switch; give z (about 1.1)',
    size: [0.08, 0.02, 0.12],
    color: '#f4f4f2',
    accent: '#3b3b3b',
    layer: 'electrical',
    z: 1.1,
  },
  panel: {
    about: 'electrical panel (breakers); give z',
    size: [0.4, 0.1, 0.5],
    color: '#d9dadb',
    accent: '#5a5c5e',
    layer: 'electrical',
    z: 1.4,
  },
  hub: {
    about: 'automation device: hub, smart speaker, controller; give z',
    size: [0.12, 0.12, 0.12],
    color: '#2b2c2e',
    accent: '#58a6ff',
    layer: 'automation',
  },
  ap: {
    about: 'Wi-Fi access point or router; give z',
    size: [0.2, 0.2, 0.05],
    color: '#f4f4f2',
    accent: '#3fb950',
    layer: 'network',
    mount: 'ceiling',
  },
  ac: {
    about: 'split air conditioner indoor unit; give z (about 2.2)',
    size: [0.9, 0.22, 0.3],
    color: '#f4f4f2',
    accent: '#c9ccce',
    layer: 'climate',
    z: 2.2,
  },
});
for (const k of ['plant', 'bush', 'hedge', 'tree', 'pine', 'palm', 'bamboo']) FURNITURE[k].layer = 'garden';
export const KINDS = Object.keys(FURNITURE);
/** The states a piece can be switched between, as fields of the item: ['open'] for a dishwasher or a counter. */
export const variantsOf = item => (item && FURNITURE[item.kind] && FURNITURE[item.kind].variants) || [];

/**
 * Layers the pages can show or hide. An object is in its `layer`, or in the one of its kind (cameras, lights...), or
 * in furniture. house.json `layers` can name more, or change a name, a colour, or hide one by default.
 */
export const LAYERS = table({
  furniture: { color: '#b08a62' },
  garden: { color: '#4f7d3a' },
  cameras: { color: '#e5534b' },
  security: { color: '#d29922' },
  lights: { color: '#f2cc60' },
  electrical: { color: '#f0883e' },
  automation: { color: '#58a6ff' },
  network: { color: '#bc8cff' },
  plumbing: { color: '#39c5cf' },
  climate: { color: '#79c0ff' },
  structure: { color: '#8b8f93' },
  // the fences of the lot (house.json `fences`) and the objects that are part of them: a gate post, an electric fence
  fences: { color: '#8d8e8a' },
});
/** The layer an object is in. */
export const layerOf = item =>
  (item && item.layer) || (item && FURNITURE[item.kind] && FURNITURE[item.kind].layer) || 'furniture';
/** Kinds that give light: in a night view each one becomes a lamp. */
export const LIGHTS = ['floodlight', 'light', 'pendant', 'chandelier', 'sconce', 'strip'];

/**
 * Common sizes by name, so an agent can say `place bed-queen` instead of measuring a bed it only saw in a photo.
 * size: across × deep × height, as in FURNITURE.
 */
export const PRESETS = table({
  'bed-single': { kind: 'bed', size: [0.95, 2.0, 1.0] },
  'bed-double': { kind: 'bed', size: [1.45, 2.0, 1.1] },
  'bed-queen': { kind: 'bed', size: [1.65, 2.1, 1.2] },
  'bed-king': { kind: 'bed', size: [2.0, 2.1, 1.3] },
  crib: { kind: 'bed', size: [0.7, 1.3, 0.95] },
  'sofa-2': { kind: 'sofa', size: [1.6, 0.95, 0.9] },
  'sofa-3': { kind: 'sofa', size: [2.2, 0.95, 0.9] },
  'sofa-retractable': { kind: 'sofa', size: [2.9, 1.1, 0.95] },
  'sofa-l': { kind: 'corner-sofa', size: [2.9, 2.1, 0.9] },
  'wicker-armchair': { kind: 'wicker-chair', size: [0.72, 0.8, 1.0] },
  'wicker-recliner': { kind: 'wicker-chair', size: [0.72, 1.0, 1.05] },
  'gas-p13': { kind: 'gas-bottle', size: [0.36, 0.36, 0.47] },
  'gas-p45': { kind: 'gas-bottle', size: [0.38, 0.38, 1.25] },
  nightstand: { kind: 'cabinet', size: [0.5, 0.4, 0.55] },
  'tv-unit': { kind: 'cabinet', size: [1.8, 0.45, 0.5] },
  sideboard: { kind: 'cabinet', size: [1.6, 0.45, 0.8] },
  'tv-55': { kind: 'tv', size: [1.23, 0.06, 0.71] },
  'tv-65': { kind: 'tv', size: [1.45, 0.06, 0.83] },
  'tv-75': { kind: 'tv', size: [1.68, 0.06, 0.96] },
  'dining-4': { kind: 'dining', size: [1.2, 1.8, 0.95] },
  'dining-6': { kind: 'dining', size: [1.8, 1.9, 0.95] },
  'dining-8': { kind: 'dining', size: [2.4, 1.9, 0.95] },
  'coffee-table': { kind: 'table', size: [1.1, 0.6, 0.4] },
  'side-table': { kind: 'table', size: [0.5, 0.5, 0.55] },
  'kitchen-counter': { kind: 'counter', size: [2.0, 0.6, 0.9] },
  'kitchen-tall': { kind: 'wardrobe', size: [0.6, 0.6, 2.2] },
  'fridge-side-by-side': { kind: 'fridge', size: [0.92, 0.75, 1.78] },
  'wine-rack-tall': { kind: 'wine-rack', size: [0.3, 0.6, 1.8] },
  'wall-cabinet': { kind: 'cabinet', size: [1.2, 0.35, 0.7] },
  'shower-screen': { kind: 'glass', size: [0.9, 0.02, 2.0] },
  cypress: { kind: 'pine', size: [1.2, 1.2, 4.5] },
  'pine-big': { kind: 'pine', size: [3.0, 3.0, 8.0] },
  'shade-tree': { kind: 'tree', size: [4.0, 4.0, 5.5] },
  'small-tree': { kind: 'tree', size: [1.8, 1.8, 3.0] },
  'palm-imperial': { kind: 'palm', size: [3.0, 3.0, 9.0] },
  'palm-small': { kind: 'palm', size: [1.8, 1.8, 3.0] },
  cordyline: { kind: 'bush', size: [0.5, 0.5, 0.9] },
  'car-hatch': { kind: 'car', size: [1.75, 4.0, 1.5] },
  'car-sedan': { kind: 'car', size: [1.8, 4.6, 1.45] },
  'car-suv': { kind: 'car', size: [1.85, 4.5, 1.7] },
});

/** The kind an object is drawn as: its `kind`, or the plain block. */
export const kindOf = item => (item && FURNITURE[item.kind] ? item.kind : 'box');
/** Height of an object: its `height`, or the usual one for its kind (0.8 for a plain block). */
export const heightOf = item =>
  item && item.height ? item.height : item && FURNITURE[item.kind] ? FURNITURE[item.kind].size[2] : 0.8;

/** A hex colour made lighter (k > 0) or darker (k < 0), k from -1 to 1. */
export function shade(hex, k) {
  let h = String(hex || '#888888').replace('#', '');
  if (h.length === 3) h = [...h].map(c => c + c).join('');
  const n = parseInt(h, 16);
  if (!Number.isFinite(n)) return hex;
  const ch = s => {
    const v = (n >> s) & 255,
      w = k >= 0 ? v + (255 - v) * k : v * (1 + k);
    return Math.max(0, Math.min(255, Math.round(w)))
      .toString(16)
      .padStart(2, '0');
  };
  return '#' + ch(16) + ch(8) + ch(0);
}

// ---------- the pieces, in their own frame: u across the front, v from the back (0) to the front (D), z up ----------
const P = (u0, u1, v0, v1, z0, z1, c, o = {}) => ({ u0, u1, v0, v1, z0, z1, c, ...o });
const m = Math.min;
const WHITE = '#f7f6f3',
  CHROME = '#c3c8cc',
  STEEL = '#b4babf',
  DARK = '#262626';
/** A wire basket (a dishwasher's rack): a grid at the bottom, posts and a rim. */
const rack = (u0, u1, v0, v1, z0, z1, part) => {
  const b = 0.008,
    g = '#9aa0a6',
    out = [];
  for (let k = 0; k <= 5; k++) {
    const u = u0 + ((u1 - u0 - b) * k) / 5;
    out.push(P(u, u + b, v0, v1, z0, z0 + b, g, { part }));
  }
  for (const v of [v0, (v0 + v1 - b) / 2, v1 - b]) out.push(P(u0, u1, v, v + b, z0, z0 + b, g, { part }));
  for (const [u, v] of [
    [u0, v0],
    [u1 - b, v0],
    [u0, v1 - b],
    [u1 - b, v1 - b],
  ])
    out.push(P(u, u + b, v, v + b, z0, z1, g, { part }));
  out.push(
    P(u0, u1, v0, v0 + b, z1 - b, z1, g, { part }),
    P(u0, u1, v1 - b, v1, z1 - b, z1, g, { part }),
    P(u0, u0 + b, v0, v1, z1 - b, z1, g, { part }),
    P(u1 - b, u1, v0, v1, z1 - b, z1, g, { part }),
  );
  return out;
};

function legs(W, D, z1, c, size = 0.05, inset = 0.04) {
  const l = m(size, W / 4, D / 4),
    i = m(inset, W / 8, D / 8);
  return [
    [i, i],
    [W - i - l, i],
    [i, D - i - l],
    [W - i - l, D - i - l],
  ].map(([u, v]) => P(u, u + l, v, v + l, 0, z1, c, { part: 'leg' }));
}
function doors(u0, u1, v0, v1, z0, z1, width, c, handles = null) {
  const n = Math.max(1, Math.round((u1 - u0) / width)),
    dw = (u1 - u0) / n,
    out = [];
  for (let i = 0; i < n; i++) {
    const a = u0 + i * dw,
      b = a + dw;
    out.push(P(a + 0.005, b - 0.005, v0, v1, z0, z1, c, { part: 'door' }));
    // a dark groove between two doors, so they read apart
    if (i) out.push(P(a - 0.005, a + 0.005, v0, v1 - 0.004, z0, z1, shade(c, -0.45), { part: 'gap' }));
    if (handles) {
      const x = i % 2 ? a + 0.05 : b - 0.07;
      out.push(P(x, x + 0.02, v1, handles.v1, handles.z0, handles.z1, handles.c, { part: 'handle' }));
    }
  }
  return out;
}

/** A wardrobe with sliding doors: panels on two tracks, each overlapping the next, a long handle at the outer edge, framed in the accent. */
function slidingWardrobe(W, D, H, c, a, pl, leaves) {
  const n = Math.max(2, Math.round(leaves) || Math.round(W / 0.9)),
    dw = (W - 0.05) / n,
    lap = m(0.04, dw * 0.1),
    top = m(0.05, H * 0.03),
    out = [
      P(0.02, W - 0.02, 0, D - 0.07, 0, pl, shade(c, -0.3), { part: 'plinth' }),
      P(0, W, 0, D - 0.055, pl, H, c, { part: 'body' }),
      P(0, W, D - 0.055, D, H - top, H, a, { part: 'rail' }),
      P(0, 0.025, D - 0.055, D, pl, H - top, a, { part: 'post' }),
      P(W - 0.025, W, D - 0.055, D, pl, H - top, a, { part: 'post' }),
    ];
  for (let i = 0; i < n; i++) {
    const u0 = 0.025 + i * dw - (i ? lap / 2 : 0),
      u1 = 0.025 + (i + 1) * dw + (i < n - 1 ? lap / 2 : 0),
      [v0, v1] = i % 2 ? [D - 0.027, D - 0.012] : [D - 0.05, D - 0.035],
      left = (u0 + u1) / 2 < W / 2,
      hx = left ? u0 + 0.035 : u1 - 0.055;
    out.push(P(u0, u1, v0, v1, pl + 0.005, H - top, shade(c, 0.05), { part: 'door' }));
    out.push(P(hx, hx + 0.02, v1, v1 + 0.012, m(0.8, H * 0.35), m(1.6, H * 0.7), a, { part: 'handle' }));
  }
  return out;
}

const SHAPES = {
  sofa(W, D, H, c, a) {
    const arm = W < 1.2 ? m(0.15, W * 0.15) : m(0.22, W * 0.1),
      back = m(0.26, D * 0.3),
      base = m(0.08, H * 0.1),
      seat = m(0.46, H * 0.55),
      cush = m(0.14, seat * 0.35),
      armTop = m(H, seat + 0.2),
      n = Math.max(1, Math.round((W - 2 * arm) / 0.75)),
      cw = (W - 2 * arm) / n,
      light = shade(c, 0.08);
    const out = [
      P(0.04, W - 0.04, 0.04, D - 0.04, 0, base, a, { part: 'base' }),
      P(arm, W - arm, back, D, base, seat - cush, c, { part: 'seat' }),
      P(0, W, 0, back * 0.5, base, H, c, { part: 'back' }),
      P(0, arm, back * 0.5, D, base, armTop, c, { part: 'arm' }),
      P(W - arm, W, back * 0.5, D, base, armTop, c, { part: 'arm' }),
    ];
    for (let i = 0; i < n; i++) {
      const u0 = arm + i * cw + 0.008,
        u1 = arm + (i + 1) * cw - 0.008;
      out.push(P(u0, u1, back, D - 0.01, seat - cush, seat, light, { part: 'cushion' }));
      out.push(P(u0, u1, back * 0.5, back, seat, H - 0.04, light, { part: 'cushion' }));
    }
    return out;
  },
  'corner-sofa'(W, D, H, c, a, o) {
    // drawn with the return at the u = W end; o.mirror puts it at u = 0
    const d = Math.min(D, Math.max(0.8, Math.min(1.1, W * 0.36))),
      r = Math.min(W * 0.5, d),
      arm = m(0.2, W * 0.07),
      back = m(0.26, d * 0.28),
      base = m(0.08, H * 0.1),
      seat = m(0.46, H * 0.55),
      cush = m(0.14, seat * 0.35),
      armTop = m(H, seat + 0.2),
      light = shade(c, 0.08),
      run = W - r - arm,
      n = Math.max(1, Math.round(run / 0.75)),
      cw = run / n,
      k = D - d - arm > 0.3 ? Math.max(1, Math.round((D - d - arm) / 0.75)) : 0,
      ch = k ? (D - d - arm) / k : 0;
    const out = [
      P(0.04, W - 0.04, 0.04, d - 0.04, 0, base, a, { part: 'base' }),
      P(arm, W - back, back, d, base, seat - cush, c, { part: 'seat' }),
      P(0, W, 0, back * 0.5, base, H, c, { part: 'back' }),
      P(0, arm, back * 0.5, d, base, armTop, c, { part: 'arm' }),
    ];
    if (D > d) {
      out.push(P(W - r + 0.04, W - 0.04, d - 0.04, D - 0.04, 0, base, a, { part: 'base' }));
      out.push(P(W - r, W - back, d, D - arm, base, seat - cush, c, { part: 'seat' }));
      out.push(P(W - back * 0.5, W, back * 0.5, D - arm, base, H, c, { part: 'back' }));
      out.push(P(W - r, W, D - arm, D, base, armTop, c, { part: 'arm' }));
    }
    const cushion = (u0, u1, v0, v1) =>
      out.push(P(u0 + 0.008, u1 - 0.008, v0 + 0.008, v1 - 0.008, seat - cush, seat, light, { part: 'cushion' }));
    for (let i = 0; i < n; i++) {
      cushion(arm + i * cw, arm + (i + 1) * cw, back, d);
      out.push(
        P(arm + i * cw + 0.008, arm + (i + 1) * cw - 0.008, back * 0.5, back, seat, H - 0.04, light, {
          part: 'cushion',
        }),
      );
    }
    cushion(W - r, W - back, back, d);
    out.push(P(W - r + 0.008, W - back - 0.008, back * 0.5, back, seat, H - 0.04, light, { part: 'cushion' }));
    for (let j = 0; j < k; j++) {
      cushion(W - r, W - back, d + j * ch, d + (j + 1) * ch);
      out.push(
        P(W - back, W - back * 0.5, d + j * ch + 0.008, d + (j + 1) * ch - 0.008, seat, H - 0.04, light, {
          part: 'cushion',
        }),
      );
    }
    return o.mirror ? out.map(p => ({ ...p, u0: W - p.u1, u1: W - p.u0 })) : out;
  },
  bed(W, D, H, c, a) {
    const head = m(0.08, D * 0.05),
      base = m(0.32, H * 0.3),
      top = m(0.6, Math.max(base + 0.12, H * 0.55)),
      k = W >= 1.25 ? 2 : 1,
      pw = (W - 0.16) / k;
    const out = [
      P(0, W, 0, head, 0, H, a, { part: 'headboard' }),
      P(0.02, W - 0.02, head, D - 0.02, 0, base, a, { part: 'base' }),
      P(0.04, W - 0.04, head, D - 0.04, base, top - 0.04, WHITE, { part: 'mattress' }),
      P(0, W, head + (D - head) * 0.3, D, Math.max(base, top - 0.22), top, c, { part: 'cover' }),
    ];
    for (let i = 0; i < k; i++)
      out.push(
        P(
          0.08 + i * pw + 0.03,
          0.08 + (i + 1) * pw - 0.03,
          head + 0.05,
          head + m(0.5, D * 0.25),
          top - 0.04,
          m(H, top + 0.1),
          '#fbfaf7',
          { part: 'pillow' },
        ),
      );
    return out;
  },
  table(W, D, H, c, a) {
    const t = m(0.05, H * 0.1);
    return [P(0, W, 0, D, H - t, H, c, { part: 'top' }), ...legs(W, D, H - t, a, 0.06)];
  },
  desk(W, D, H, c, a) {
    const t = m(0.04, H * 0.1),
      pw = m(0.42, W * 0.35);
    return [
      P(0, W, 0, D, H - t, H, c, { part: 'top' }),
      ...legs(W, D, H - t, a, 0.05).filter((_, i) => i % 2 === 0),
      P(W - pw, W - 0.02, 0.02, D - 0.02, 0, H - t, c, { part: 'drawers' }),
      ...doors(W - pw, W - 0.02, D - 0.02, D, 0.02, H - t - 0.01, pw, shade(c, 0.06)),
    ];
  },
  chair: (W, D, H, c, a) => chair(0, W, 0, D, H, 1, c, a),
  'office-chair'(W, D, H, c, a) {
    const seat = m(0.5, H * 0.45),
      cu = W / 2,
      cv = D / 2,
      r = m(W, D) / 2,
      arm = m(0.05, W * 0.1),
      out = [
        P(cu - r, cu + r, cv - 0.02, cv + 0.02, 0, 0.05, a, { part: 'base' }),
        P(cu - 0.02, cu + 0.02, cv - r, cv + r, 0, 0.05, a, { part: 'base' }),
        P(cu - 0.03, cu + 0.03, cv - 0.03, cv + 0.03, 0.05, seat - 0.08, CHROME, { shape: 'cylinder', part: 'column' }),
        P(arm, W - arm, 0.07, D - 0.03, seat - 0.08, seat, c, { part: 'seat' }),
        P(arm + 0.02, W - arm - 0.02, 0, 0.07, seat + 0.03, H, c, { part: 'back' }),
      ];
    for (const [u0, u1] of [
      [0, arm],
      [W - arm, W],
    ])
      out.push(
        P(u0, u1, D * 0.42, D * 0.52, seat - 0.04, seat + 0.18, a, { part: 'arm post' }),
        P(u0, u1, D * 0.25, D * 0.75, seat + 0.18, seat + 0.22, a, { part: 'arm' }),
      );
    return out;
  },
  stool(W, D, H, c, a) {
    return [P(0, W, 0, D, H - 0.05, H, c, { part: 'seat' }), ...legs(W, D, H - 0.05, a, 0.03, 0.03)];
  },
  bench(W, D, H, c, a) {
    const t = m(0.06, H * 0.2);
    return [
      P(0, W, 0, D, H - t, H, c, { part: 'top' }),
      P(m(0.15, W * 0.1), m(0.15, W * 0.1) + 0.06, 0.02, D - 0.02, 0, H - t, a, { part: 'leg' }),
      P(W - m(0.15, W * 0.1) - 0.06, W - m(0.15, W * 0.1), 0.02, D - 0.02, 0, H - t, a, { part: 'leg' }),
    ];
  },
  dining(W, D, H, c, a) {
    const cd = m(0.5, D * 0.3),
      th = m(0.76, H),
      n = Math.max(1, Math.floor((W - 0.1) / 0.6)),
      sp = (W - 0.1) / n,
      cw = m(0.46, sp - 0.08),
      out = [];
    const t0 = cd * 0.65,
      t1 = D - cd * 0.65;
    for (const p of SHAPES.table(W - 0.1, t1 - t0, th, c, a))
      out.push({ ...p, u0: p.u0 + 0.05, u1: p.u1 + 0.05, v0: p.v0 + t0, v1: p.v1 + t0 });
    for (let i = 0; i < n; i++) {
      const cx = 0.05 + sp * (i + 0.5);
      out.push(...chair(cx - cw / 2, cx + cw / 2, 0, cd, H, 1, shade(a, 0.35), a));
      out.push(...chair(cx - cw / 2, cx + cw / 2, D - cd, D, H, -1, shade(a, 0.35), a));
    }
    return out;
  },
  cabinet(W, D, H, c, a, o) {
    const pl = m(0.08, H * 0.15);
    return [
      P(0.03, W - 0.03, 0, D - 0.05, 0, pl, a, { part: 'plinth' }),
      P(0, W, 0, D - 0.02, pl, H, c, { part: 'body' }),
      ...doors(0, W, D - 0.02, D, pl + 0.01, H - 0.01, o.leaves ? W / o.leaves : 0.6, shade(c, 0.06)),
    ];
  },
  buffet(W, D, H, c, a, o) {
    const t = m(0.03, W / 10),
      pl = m(0.1, H * 0.15),
      n = o.leaves ? Math.max(1, Math.round(o.leaves)) : Math.max(1, Math.round((W - 2 * t) / 0.6));
    return [
      P(t, W - t, 0.03, D - 0.05, 0, pl, shade(c, -0.25), { part: 'plinth' }),
      P(0, t, 0, D, 0, H, a, { part: 'side' }),
      P(W - t, W, 0, D, 0, H, a, { part: 'side' }),
      P(t, W - t, 0, D, H - t, H, c, { part: 'top' }),
      P(t, W - t, 0, D, pl, pl + t, shade(c, -0.04), { part: 'base' }),
      P(t, W - t, 0, D - 0.02, pl + t, H - t, shade(c, -0.08), { part: 'body' }),
      ...doors(t, W - t, D - 0.02, D - 0.006, pl + t + 0.004, H - t - 0.004, (W - 2 * t) / n, c),
    ];
  },
  wardrobe(W, D, H, c, a, o) {
    const pl = m(0.06, H * 0.05);
    if (o.opens === 'slide') return slidingWardrobe(W, D, H, c, a, pl, o.leaves);
    return [
      P(0.02, W - 0.02, 0, D - 0.06, 0, pl, shade(c, -0.3), { part: 'plinth' }),
      P(0, W, 0, D - 0.035, pl, H, c, { part: 'body' }),
      ...doors(0, W, D - 0.035, D - 0.012, pl + 0.005, H - 0.005, o.leaves ? W / o.leaves : 0.5, shade(c, 0.05), {
        v1: D,
        z0: m(1.0, H * 0.45),
        z1: m(1.3, H * 0.6),
        c: a,
      }),
    ];
  },
  counter(W, D, H, c, a, o) {
    const t = 0.04,
      pl = m(0.1, H * 0.12),
      n = Math.max(1, Math.round(o.leaves || W / 0.6)),
      // open under the doors, down to the floor: no plinth and no base there
      cut = o.undercut > 0 ? m(o.undercut, H - t - 0.1) : 0,
      low = cut || pl + 0.01,
      shut = () => doors(0, W, D - 0.03, D - 0.01, low, H - t - 0.01, W / n, shade(c, 0.06)),
      top = P(0, W, 0, D, H - t, H, a, { part: 'top' }),
      plinth = P(0, W, 0, D - 0.07, 0, pl, DARK, { part: 'plinth' });
    if (!o.open && !cut) return [plinth, P(0, W, 0, D - 0.03, pl, H - t, c, { part: 'body' }), ...shut(), top];
    // open, or seen into from below: only the shell
    const f = 0.018,
      dw = W / n,
      inner = shade(c, 0.2),
      foot = cut ? 0 : pl + f,
      out = [
        ...(cut ? [] : [plinth, P(0, W, f, D - 0.03, pl, pl + f, inner, { part: 'base' })]),
        P(0, W, 0, f, cut ? 0 : pl, H - t, inner, { part: 'back' }),
        P(0, f, f, D - 0.03, foot, H - t, c, { part: 'side' }),
        P(W - f, W, f, D - 0.03, foot, H - t, c, { part: 'side' }),
        top,
      ];
    if (!o.open) return [...out, ...shut()];
    // the doors at a right angle to it, hinged in pairs (left, right, left...)
    for (let i = 0; i < n; i++) {
      const u = i % 2 ? (i + 1) * dw - 0.025 : i * dw + 0.005;
      out.push(P(u, u + 0.02, D - 0.03, D - 0.03 + dw - 0.01, low, H - t - 0.01, shade(c, 0.06), { part: 'door' }));
    }
    return out;
  },
  dishwasher(W, D, H, c, a, o) {
    const t = 0.04,
      pl = m(0.1, H * 0.12),
      u = D,
      f = 0.018, // the sides of the cabinets around it
      hh = H - t - pl, // the door
      open = !!o.open,
      inner = shade(STEEL, 0.08),
      out = [
        P(0, W, 0, u - 0.07, 0, pl, DARK, { part: 'plinth' }),
        P(0, f, 0, u - 0.01, pl, H - t, c, { part: 'side' }),
        P(W - f, W, 0, u - 0.01, pl, H - t, c, { part: 'side' }),
        P(0, W, 0, u, H - t, H, a, { part: 'top' }),
      ];
    if (!open)
      return [
        ...out,
        P(f, W - f, 0, u - 0.03, pl, H - t, shade(STEEL, -0.3), { part: 'tub' }),
        P(f + 0.003, W - f - 0.003, u - 0.03, u - 0.01, pl + 0.005, H - t - 0.005, STEEL, {
          gloss: true,
          part: 'door',
        }),
        P(f + 0.01, W - f - 0.01, u - 0.012, u - 0.008, H - t - 0.08, H - t - 0.02, DARK, { part: 'controls' }),
        P(W * 0.25, W * 0.75, u - 0.01, u, H - t - 0.12, H - t - 0.1, CHROME, { part: 'handle' }),
      ];
    // open: the tub, the upper rack inside, the door lying in front (past the box, shorter than it is, to keep it
    // modest) and the lower rack pulled out onto it, with plates
    const L = u + m(hh, 0.45),
      r0 = f + 0.025,
      r1 = W - f - 0.025,
      lz = pl + 0.04,
      plates = Math.max(2, Math.floor((r1 - r0 - 0.04) / 0.06));
    out.push(
      P(f, W - f, 0.02, 0.04, pl, H - t, inner, { part: 'tub' }),
      P(f, W - f, 0.04, u - 0.01, pl, pl + 0.015, inner, { part: 'tub' }),
      P(f, W - f, 0.04, u - 0.01, H - t - 0.015, H - t, inner, { part: 'tub' }),
      P(f, f + 0.01, 0.04, u - 0.01, pl, H - t, inner, { part: 'tub' }),
      P(W - f - 0.01, W - f, 0.04, u - 0.01, pl, H - t, inner, { part: 'tub' }),
      ...rack(r0, r1, 0.06, u - 0.05, pl + hh * 0.55, pl + hh * 0.72, 'upper rack'),
      P(f + 0.003, W - f - 0.003, u, L, pl, pl + 0.03, STEEL, { gloss: true, part: 'door' }),
      ...rack(r0, r1, u - 0.2, m(L - 0.02, u + 0.25), lz, lz + 0.14, 'lower rack'),
    );
    for (let k = 0; k < plates; k++) {
      const x = r0 + 0.03 + ((r1 - r0 - 0.06) * k) / Math.max(1, plates - 1);
      out.push(
        P(x, x + 0.012, u - 0.1, u + 0.1, lz + 0.01, lz + 0.21, WHITE, {
          shape: 'cylinder',
          axis: 'u',
          part: 'plate',
        }),
      );
    }
    return out;
  },
  washer(W, D, H, c, a) {
    const r = m(W, H) * 0.31,
      z = H * 0.44,
      disc = (k, v0, v1, col, part, o = {}) =>
        P(W / 2 - r * k, W / 2 + r * k, v0, v1, z - r * k, z + r * k, col, {
          shape: 'cylinder',
          axis: 'v',
          part,
          ...o,
        });
    return [
      P(0, W, 0, D - 0.03, 0, H, c, { gloss: true, part: 'body' }),
      disc(1, D - 0.03, D - 0.01, CHROME, 'door', { gloss: true }),
      disc(0.8, D - 0.01, D, a, 'window', { gloss: true }),
      P(0.03, W * 0.36, D - 0.03, D - 0.022, H * 0.86, H * 0.96, shade(c, -0.12), { part: 'drawer' }),
      P(W * 0.42, W - 0.03, D - 0.03, D - 0.022, H * 0.86, H * 0.96, a, { part: 'controls' }),
    ];
  },
  monitor(W, D, H, c, a) {
    const t = m(0.045, D * 0.3),
      v = D * 0.55,
      b = 0.012,
      foot = H * 0.24;
    return [
      P(W * 0.32, W * 0.68, 0, D, 0, 0.012, a, { part: 'foot' }),
      P(W / 2 - 0.025, W / 2 + 0.025, v - t - 0.02, v - t, 0.012, H * 0.65, a, { part: 'stand' }),
      P(0, W, v - t, v, foot, H, c, { part: 'body' }),
      P(b, W - b, v, v + 0.004, foot + b * 1.6, H - b, shade(c, 0.12), { gloss: true, part: 'screen' }),
    ];
  },
  '3d-printer'(W, D, H, c, a) {
    const unit = H >= 0.6 ? H * 0.32 : 0, // the spool unit on top
      h = H - unit,
      f = W * 0.09, // the frame around the door
      z0 = h * 0.12,
      z1 = h * 0.86,
      front = D - 0.02,
      dark = shade(c, -0.55),
      out = [
        P(0, W, 0, D * 0.16, 0, h, c, { part: 'body' }),
        P(0, W, D * 0.16, front, 0, z0, c, { part: 'body' }),
        P(0, W, D * 0.16, front, z1, h, c, { part: 'body' }),
        P(0, f, D * 0.16, front, z0, z1, c, { part: 'side' }),
        P(W - f, W, D * 0.16, front, z0, z1, c, { part: 'side' }),
        P(f, W - f, D * 0.16, D * 0.18, z0, z1, dark, { part: 'chamber' }),
        P(W * 0.18, W * 0.82, D * 0.24, D * 0.86, h * 0.34, h * 0.36, '#b08d3c', { part: 'plate' }),
        P(W * 0.4, W * 0.6, D * 0.42, D * 0.62, h * 0.36, h * 0.52, a, { part: 'print' }),
        P(f, W - f, D * 0.48, D * 0.52, h * 0.76, h * 0.78, CHROME, { part: 'rail' }),
        P(W * 0.42, W * 0.58, D * 0.44, D * 0.62, h * 0.62, h * 0.8, shade(c, 0.35), { part: 'head' }),
        P(f * 0.6, W - f * 0.6, front, D - 0.012, z0 - 0.01, z1 + 0.01, '#cfe0e6', {
          opacity: 0.22,
          gloss: true,
          part: 'door',
        }),
        P(W * 0.56, W * 0.94, front, D - 0.01, h * 0.9, h * 0.97, dark, { gloss: true, part: 'screen' }),
      ];
    if (!unit) return out;
    const u0 = W * 0.03,
      u1 = W - u0,
      v0 = D * 0.12,
      v1 = D * 0.84,
      base = h + unit * 0.34,
      r = m((v1 - v0) / 2, (H - h) * 0.46) - 0.004,
      mid = (v0 + v1) / 2,
      dw = (u1 - u0) / 4;
    out.push(P(u0, u1, v0, v1, h, base, shade(c, 0.25), { part: 'spool unit' }));
    [a, '#f2f2f0', '#2f6fb0', '#1c1c1e'].forEach((col, i) =>
      out.push(
        P(u0 + i * dw + 0.012, u0 + (i + 1) * dw - 0.012, mid - r, mid + r, H - 0.012 - 2 * r, H - 0.012, col, {
          shape: 'cylinder',
          axis: 'u',
          part: 'spool',
        }),
      ),
    );
    out.push(P(u0, u1, v0, v1, base, H, '#cfe0e6', { opacity: 0.22, gloss: true, part: 'lid' }));
    return out;
  },
  'robot-vacuum'(W, D, H, c, a) {
    const t = D * 0.42,
      r = m(W, D - t * 0.5) / 2 - 0.01,
      h = m(0.1, H * 0.3),
      v = D - r,
      disc = (k, z0, z1, col, part) =>
        P(W / 2 - k, W / 2 + k, v - k, v + k, z0, z1, col, { shape: 'cylinder', gloss: true, part });
    return [
      P(0, W, 0, t, h * 1.3, H, c, { gloss: true, part: 'dock' }),
      P(0, W, 0, t * 0.45, 0, h * 1.3, shade(c, -0.2), { part: 'dock' }),
      P(0.02, W - 0.02, t * 0.45, t, 0, 0.012, shade(c, -0.2), { part: 'ramp' }),
      disc(r, 0.012, h, a, 'robot'),
      disc(m(0.045, r * 0.3), h, h + 0.015, shade(a, 0.25), 'sensor'),
    ];
  },
  oven(W, D, H, c, a) {
    return [
      P(0, W, 0, D - 0.02, 0, H, DARK, { part: 'body' }),
      P(0, W, D - 0.02, D - 0.004, 0, H, c, { gloss: true, part: 'front' }),
      P(0.06, W - 0.06, D - 0.006, D, H * 0.08, H * 0.7, a, { gloss: true, part: 'window' }),
      P(0.05, W - 0.05, D - 0.004, D, H * 0.73, H * 0.76, CHROME, { part: 'handle' }),
      P(0.03, W - 0.03, D - 0.006, D, H * 0.82, H * 0.96, a, { part: 'controls' }),
      P(W * 0.1, W * 0.1 + 0.04, D - 0.006, D, H * 0.87, H * 0.87 + 0.04, CHROME, {
        shape: 'cylinder',
        axis: 'v',
        part: 'knob',
      }),
      P(W * 0.9 - 0.04, W * 0.9, D - 0.006, D, H * 0.87, H * 0.87 + 0.04, CHROME, {
        shape: 'cylinder',
        axis: 'v',
        part: 'knob',
      }),
    ];
  },
  microwave(W, D, H, c, a) {
    return [
      P(0, W, 0, D - 0.01, 0, H, c, { gloss: true, part: 'body' }),
      P(0.01, W * 0.72, D - 0.01, D - 0.004, 0.012, H - 0.012, c, { gloss: true, part: 'door' }),
      P(0.04, W * 0.62, D - 0.004, D, 0.04, H - 0.04, a, { gloss: true, part: 'window' }),
      P(W * 0.75, W - 0.02, D - 0.01, D - 0.005, 0.025, H - 0.025, a, { part: 'controls' }),
    ];
  },
  'oven-tower'(W, D, H, c, a) {
    const pl = m(0.1, H * 0.05),
      f = D - 0.03,
      // the oven from 0.8 m, 0.6 m high; the microwave just above, 0.38 m high
      o0 = m(0.8, H * 0.36),
      o1 = o0 + m(0.6, H * 0.27),
      w0 = o1 + 0.03,
      w1 = w0 + m(0.38, H * 0.17),
      out = [
        P(0, W, 0, D - 0.07, 0, pl, DARK, { part: 'plinth' }),
        P(0, W, 0, f, pl, H, c, { part: 'body' }),
        ...doors(0, W, f, D - 0.01, pl + 0.01, o0 - 0.01, 0.6, shade(c, 0.06)),
        P(0.02, W - 0.02, f, D - 0.01, o0, o1, a, { gloss: true, part: 'oven' }),
        P(0.06, W - 0.06, D - 0.012, D - 0.008, o0 + 0.06, o1 - 0.12, DARK, { gloss: true, part: 'oven window' }),
        P(0.03, W - 0.03, D - 0.012, D - 0.008, o1 - 0.08, o1 - 0.02, DARK, { part: 'oven controls' }),
        P(W * 0.15, W * 0.85, D - 0.01, D, o1 - 0.11, o1 - 0.09, CHROME, { part: 'handle' }),
        P(0.02, W - 0.02, f, D - 0.01, w0, w1, a, { gloss: true, part: 'microwave' }),
        P(0.05, W * 0.68, D - 0.012, D - 0.008, w0 + 0.05, w1 - 0.05, DARK, { gloss: true, part: 'microwave window' }),
        P(W * 0.74, W - 0.05, D - 0.012, D - 0.008, w0 + 0.06, w1 - 0.06, DARK, { part: 'microwave controls' }),
      ];
    if (H - w1 > 0.15) out.push(...doors(0, W, f, D - 0.01, w1 + 0.03, H - 0.01, 0.6, shade(c, 0.06)));
    return out;
  },
  'water-filter'(W, D, H, c, a) {
    return [
      P(0.01, W - 0.01, 0, D * 0.75, 0, H, c, { gloss: true, part: 'body' }),
      P(W * 0.2, W * 0.8, D * 0.75 - 0.004, D * 0.75, H * 0.72, H * 0.85, a, { part: 'display' }),
      P(W * 0.42, W * 0.58, D * 0.75, D * 0.92, H * 0.5, H * 0.56, CHROME, { part: 'spout' }),
      P(0, W, D * 0.5, D, 0, 0.03, a, { part: 'drip tray' }),
    ];
  },
  bar(W, D, H, c, a) {
    const t = 0.04,
      over = m(0.28, D * 0.4);
    return [
      P(0, W, 0, D - over, 0, H - t, c, { part: 'base' }),
      P(0, W, 0, D, H - t, H, a, { gloss: true, part: 'top' }),
      P(0.05, W - 0.05, D - over, D - over + 0.03, 0.2, 0.23, CHROME, { part: 'footrest' }),
    ];
  },
  sink(W, D, H, c, a, o) {
    const tap = m(0.3, H),
      k = o.basins ? Math.max(1, Math.round(o.basins)) : W >= 0.8 ? 2 : 1,
      gap = 0.05,
      bw = (W - gap * (k + 1)) / k,
      basins = [];
    for (let i = 0; i < k; i++)
      basins.push(
        P(gap + i * (bw + gap), gap + i * (bw + gap) + bw, 0.13, D - 0.05, 0.002, 0.014, shade(a, -0.35), {
          part: 'basin',
        }),
      );
    return [
      P(0, W, 0.08, D, 0, 0.012, c, { gloss: true, part: 'rim' }),
      ...basins,
      P(W / 2 - 0.02, W / 2 + 0.02, 0, 0.05, 0, tap, CHROME, { gloss: true, part: 'tap' }),
      P(W / 2 - 0.015, W / 2 + 0.015, 0.03, m(0.24, D * 0.55), tap - 0.03, tap, CHROME, { gloss: true, part: 'spout' }),
    ];
  },
  wall(W, D, H, c, a) {
    // with an accent, a finish: slats on its front and a strip on each end; without, plain wall
    if (!a) return [P(0, W, 0, D, 0, H, c, { part: 'wall' })];
    const t = m(0.02, D / 4),
      out = [P(t, W - t, 0, D - t, 0, H, c, { part: 'wall' })],
      slat = 0.04,
      step = 0.07;
    for (let u = t; u + slat <= W - t + 1e-9; u += step) out.push(P(u, u + slat, D - t, D, 0, H, a, { part: 'slat' }));
    out.push(P(0, t, 0, D, 0, H, a, { part: 'end' }), P(W - t, W, 0, D, 0, H, a, { part: 'end' }));
    return out;
  },
  guitar(W, D, H, c, a) {
    const mid = W / 2,
      k = H / 1.05,
      r1 = m(W / 2, 0.19 * k),
      r2 = r1 * 0.74,
      v0 = D * 0.4,
      v1 = m(D, v0 + 0.1 * k),
      z0 = 0.08 * k,
      STAND = '#1f1f1f';
    return [
      // the stand: a foot across, one to the front, a post behind the guitar and the yoke that holds the neck
      P(0, W, D * 0.2, D * 0.2 + 0.03, 0, 0.03, STAND, { part: 'stand' }),
      P(mid - 0.015, mid + 0.015, 0, D, 0, 0.03, STAND, { part: 'stand' }),
      P(mid - 0.012, mid + 0.012, D * 0.2, D * 0.2 + 0.024, 0, 0.8 * k, STAND, { part: 'stand' }),
      P(mid - r1 * 0.8, mid + r1 * 0.8, v0, v1, 0, z0 + 0.02, STAND, { part: 'cradle' }),
      // the body: the lower bout, the upper bout, the sound hole and the bridge
      P(mid - r1, mid + r1, v0, v1, z0, z0 + 2 * r1, c, { shape: 'cylinder', axis: 'v', part: 'body' }),
      P(mid - r2, mid + r2, v0, v1, z0 + 1.55 * r1, z0 + 1.55 * r1 + 2 * r2, c, {
        shape: 'cylinder',
        axis: 'v',
        part: 'body',
      }),
      P(mid - 0.045 * k, mid + 0.045 * k, v1 - 0.004, v1, z0 + 1.7 * r1, z0 + 1.7 * r1 + 0.09 * k, '#1a1410', {
        shape: 'cylinder',
        axis: 'v',
        part: 'hole',
      }),
      P(mid - 0.06 * k, mid + 0.06 * k, v1 - 0.006, v1, z0 + 0.55 * r1, z0 + 0.62 * r1, a, { part: 'bridge' }),
      // the neck and the head
      P(mid - 0.025, mid + 0.025, v0 + 0.03, v0 + 0.06, z0 + 1.55 * r1 + 1.8 * r2, H - 0.08 * k, a, { part: 'neck' }),
      P(mid - 0.04, mid + 0.04, v0 + 0.02, v0 + 0.06, H - 0.08 * k, H, a, { part: 'head' }),
    ];
  },
  cooktop(W, D, H, c, a) {
    // burners in two rows; a fifth in the middle from 0.7 m wide
    const g = m(0.008, H * 0.5),
      out = [P(0, W, 0, D, 0, g, c, { gloss: true, part: 'glass' })],
      r = m(0.09, Math.min(W / 5, D / 4.5)),
      xs = W >= 0.7 ? [W * 0.2, W * 0.2, W * 0.8, W * 0.8, W / 2] : [W * 0.27, W * 0.27, W * 0.73, W * 0.73],
      ys = [D * 0.28, D * 0.72, D * 0.28, D * 0.72, D / 2];
    xs.forEach((cx, i) =>
      out.push(P(cx - r, cx + r, ys[i] - r, ys[i] + r, g, H, a, { shape: 'cylinder', part: 'burner' })),
    );
    return out;
  },
  vanity(W, D, H, c, a, o) {
    const bowl = m(0.14, H * 0.2),
      top = H - bowl,
      k = o.basins ? Math.max(1, Math.round(o.basins)) : W >= 1.3 ? 2 : 1,
      out = [
        P(0, W, 0, D - 0.02, 0.15, top - 0.03, c, { part: 'body' }),
        ...doors(0, W, D - 0.02, D, 0.16, top - 0.04, 0.6, shade(c, 0.06)),
        P(0, W, 0, D, top - 0.03, top, a, { part: 'top' }),
      ];
    for (let i = 0; i < k; i++) {
      const cx = (W * (i + 0.5)) / k,
        r = m(0.21, W / k / 2 - 0.04),
        cv = D * 0.55;
      out.push(
        P(cx - r, cx + r, cv - m(0.17, D * 0.35), cv + m(0.17, D * 0.35), top, H, WHITE, {
          shape: 'cylinder',
          part: 'sink',
        }),
      );
      out.push(P(cx - 0.015, cx + 0.015, 0.03, 0.06, top, H, CHROME, { part: 'tap' }));
    }
    return out;
  },
  shelf(W, D, H, c) {
    const t = 0.02,
      n = Math.max(1, Math.round(H / 0.38) - 1),
      out = [
        P(0, t, 0, D, 0, H, c, { part: 'side' }),
        P(W - t, W, 0, D, 0, H, c, { part: 'side' }),
        P(t, W - t, 0, t, 0, H, shade(c, -0.08), { part: 'back' }),
        P(t, W - t, t, D, 0, 0.06, c, { part: 'shelf' }),
        P(t, W - t, t, D, H - t, H, c, { part: 'shelf' }),
      ];
    for (let i = 1; i <= n; i++) {
      const z = (H * i) / (n + 1);
      out.push(P(t, W - t, t, D, z - t / 2, z + t / 2, c, { part: 'shelf' }));
    }
    return out;
  },
  tv: (W, D, H, c) => [P(0, W, 0, D, 0, H, c, { gloss: true, part: 'screen' })],
  mirror: (W, D, H, c) => [P(0, W, 0, D, 0, H, c, { gloss: true, part: 'mirror' })],
  glass(W, D, H, c, a) {
    return [
      P(0, W, 0, D, 0.01, H, c, { opacity: 0.3, gloss: true, part: 'glass' }),
      P(0, W, 0, D, H - 0.02, H, a, { part: 'frame' }),
    ];
  },
  // a woven texture in 3D (the page draws it); with an accent unlike its colour, a border in that accent
  rug: (W, D, H, c, a) => {
    const h = m(H, 0.02),
      b = m(0.12, W / 8, D / 8);
    return a && a !== c
      ? [
          P(0, W, 0, D, 0, h * 0.9, a, { part: 'border', texture: 'weave' }),
          P(b, W - b, b, D - b, 0, h, c, { part: 'rug', texture: 'weave' }),
        ]
      : [P(0, W, 0, D, 0, h, c, { part: 'rug', texture: 'weave' })];
  },
  // a deep pile: a fuzzy texture in 3D (the page draws it)
  'shag-rug': (W, D, H, c) => [P(0, W, 0, D, 0, m(H, 0.04), c, { part: 'rug', texture: 'shag' })],
  curtain(W, D, H, c, a) {
    // pleats: round folds that overlap, every other one a little further from the wall, and the rail on top
    const n = Math.max(2, Math.round(W / 0.12)),
      fw = W / n,
      out = [P(0, W, 0, m(D, 0.05), H - 0.03, H, shade(a, -0.25), { part: 'rail' })];
    for (let i = 0; i < n; i++) {
      const u0 = Math.max(0, (i - 0.3) * fw),
        u1 = m(W, (i + 1.3) * fw);
      out.push(
        P(u0, u1, i % 2 ? D * 0.35 : 0, i % 2 ? D : D * 0.65, 0.01, H - 0.03, c, { shape: 'cylinder', part: 'fold' }),
      );
    }
    return out;
  },
  shower(W, D, H, c, a) {
    const mu = W / 2,
      head = m(0.25, D * 0.3);
    return [
      P(0, W, 0, D, 0, 0.02, c, { part: 'tray' }),
      P(mu - 0.06, mu + 0.06, D / 2 - 0.06, D / 2 + 0.06, 0.02, 0.025, '#8b8f93', { part: 'drain' }),
      P(mu - 0.05, mu + 0.05, 0, 0.04, 1.05, 1.15, a, { part: 'mixer' }),
      P(mu - 0.012, mu + 0.012, 0, 0.03, 1.15, H - 0.08, a, { part: 'riser' }),
      P(mu - 0.012, mu + 0.012, 0, head, H - 0.1, H - 0.08, a, { part: 'arm' }),
      P(mu - 0.1, mu + 0.1, head - 0.1, head + 0.1, H - 0.14, H - 0.1, a, { shape: 'cylinder', part: 'head' }),
    ];
  },
  bathtub(W, D, H, c, a) {
    const r = m(0.08, D * 0.12),
      base = m(0.12, H * 0.2),
      top = H - m(0.14, H * 0.2),
      rim = top - 0.03,
      inner = shade(c, -0.05),
      mid = W / 2;
    return [
      P(0.02, W - 0.02, 0.02, r - 0.01, 0, rim, c, { part: 'side' }),
      P(0.02, W - 0.02, D - r + 0.01, D - 0.02, 0, rim, c, { part: 'side' }),
      P(0.02, r - 0.01, r - 0.01, D - r + 0.01, 0, rim, c, { part: 'side' }),
      P(W - r + 0.01, W - 0.02, r - 0.01, D - r + 0.01, 0, rim, c, { part: 'side' }),
      P(r - 0.01, W - r + 0.01, r - 0.01, D - r + 0.01, 0, base, inner, { gloss: true, part: 'bottom' }),
      P(0, W, 0, r, rim, top, c, { gloss: true, part: 'rim' }),
      P(0, W, D - r, D, rim, top, c, { gloss: true, part: 'rim' }),
      P(0, r, r, D - r, rim, top, c, { gloss: true, part: 'rim' }),
      P(W - r, W, r, D - r, rim, top, c, { gloss: true, part: 'rim' }),
      P(mid - 0.03, mid + 0.03, D / 2 - 0.03, D / 2 + 0.03, base, base + 0.006, a, {
        shape: 'cylinder',
        part: 'drain',
      }),
      P(mid - 0.018, mid + 0.018, 0.02, 0.056, top, H, a, { gloss: true, part: 'filler' }),
      P(mid - 0.018, mid + 0.018, 0.056, r + 0.1, H - 0.025, H, a, { gloss: true, part: 'filler' }),
      ...[-0.12, 0.12].map(u =>
        P(mid + u - 0.02, mid + u + 0.02, 0.02, 0.06, top, top + (H - top) * 0.4, a, {
          shape: 'cylinder',
          gloss: true,
          part: 'tap',
        }),
      ),
    ];
  },
  toilet(W, D, H, c) {
    const seat = m(0.42, H * 0.55),
      tank = m(0.2, D * 0.3);
    return [
      P(W * 0.08, W * 0.92, 0, tank, seat, H, c, { part: 'tank' }),
      P(W * 0.15, W * 0.85, tank * 0.6, D - 0.05, 0, seat - 0.03, c, { shape: 'cylinder', part: 'bowl' }),
      P(W * 0.1, W * 0.9, tank, D, seat - 0.03, seat, c, { part: 'seat' }),
    ];
  },
  fridge(W, D, H, c, a) {
    if (W >= 0.85) {
      // side by side: freezer on the left, fridge on the right, a long handle each by the middle
      const mid = W * 0.42;
      return [
        P(0, W, 0, D - 0.03, 0, H, shade(c, -0.08), { part: 'body' }),
        P(0.005, mid - 0.004, D - 0.03, D - 0.012, 0.02, H - 0.01, c, { gloss: true, part: 'door' }),
        P(mid + 0.004, W - 0.005, D - 0.03, D - 0.012, 0.02, H - 0.01, c, { gloss: true, part: 'door' }),
        P(mid - 0.05, mid - 0.03, D - 0.012, D, H * 0.3, H * 0.85, a, { part: 'handle' }),
        P(mid + 0.03, mid + 0.05, D - 0.012, D, H * 0.3, H * 0.85, a, { part: 'handle' }),
      ];
    }
    const split = H * 0.68;
    return [
      P(0, W, 0, D - 0.03, 0, H, shade(c, -0.08), { part: 'body' }),
      P(0.005, W - 0.005, D - 0.03, D - 0.012, 0.02, split - 0.005, c, { gloss: true, part: 'door' }),
      P(0.005, W - 0.005, D - 0.03, D - 0.012, split + 0.005, H - 0.01, c, { gloss: true, part: 'door' }),
      P(W - 0.09, W - 0.065, D - 0.012, D, H * 0.3, split - 0.08, a, { part: 'handle' }),
      P(W - 0.09, W - 0.065, D - 0.012, D, split + 0.05, H * 0.9, a, { part: 'handle' }),
    ];
  },
  'gas-bottle'(W, D, H, c, a) {
    const cyl = { shape: 'cylinder' };
    return [
      P(0.04, W - 0.04, 0.04, D - 0.04, 0, 0.05, shade(c, -0.25), { ...cyl, part: 'foot ring' }),
      P(0, W, 0, D, 0.05, H * 0.8, c, { ...cyl, gloss: true, part: 'body' }),
      P(0.03, W - 0.03, 0.03, D - 0.03, H * 0.8, H * 0.86, c, { ...cyl, gloss: true, part: 'shoulder' }),
      P(W * 0.22, W * 0.78, D * 0.22, D * 0.78, H * 0.84, H, shade(c, -0.15), { ...cyl, part: 'collar' }),
      P(W / 2 - 0.025, W / 2 + 0.025, D / 2 - 0.025, D / 2 + 0.025, H * 0.86, H * 0.97, a, { ...cyl, part: 'valve' }),
    ];
  },
  'wine-rack'(W, D, H, c, a) {
    const t = 0.018,
      cell = 0.11,
      cols = Math.max(1, Math.round((W - 2 * t) / cell)),
      rows = Math.max(1, Math.round((H - 0.08 - t) / cell)),
      cw = (W - 2 * t) / cols,
      ch = (H - 0.08 - t) / rows,
      r = m(cw, ch) * 0.36,
      out = [
        P(0, W, 0, 0.01, 0, H, shade(c, -0.25), { part: 'back' }),
        P(0, t, 0, D, 0, H, c, { part: 'side' }),
        P(W - t, W, 0, D, 0, H, c, { part: 'side' }),
        P(0, W, 0, D, H - t, H, c, { part: 'top' }),
        P(0, W, 0, D - 0.02, 0, 0.08, shade(c, -0.3), { part: 'plinth' }),
      ];
    for (let i = 1; i < cols; i++)
      out.push(P(t + i * cw - 0.006, t + i * cw + 0.006, 0.01, D, 0.08, H - t, c, { part: 'divider' }));
    for (let j = 1; j < rows; j++)
      out.push(P(t, W - t, 0.01, D, 0.08 + j * ch - 0.006, 0.08 + j * ch + 0.006, c, { part: 'shelf' }));
    // bottles lie in about three cubbies in four, neck to the back: what shows is the round bottom
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        if ((i * 5 + j * 3) % 4 === 3) continue;
        const cu = t + (i + 0.5) * cw,
          cz = 0.08 + j * ch + ch / 2;
        out.push(
          P(cu - r, cu + r, D * 0.12, D - 0.03, cz - r, cz + r, (i + j) % 3 ? a : '#2f4632', {
            shape: 'cylinder',
            axis: 'v',
            gloss: true,
            part: 'bottle',
          }),
        );
      }
    return out;
  },
  stove(W, D, H, c, a) {
    return [
      P(0, W, 0, D - 0.02, 0, H - 0.03, c, { part: 'body' }),
      P(W * 0.1, W * 0.9, D - 0.02, D, H * 0.12, H * 0.72, DARK, { gloss: true, part: 'oven door' }),
      P(0, W, 0, D, H - 0.03, H, a, { gloss: true, part: 'top' }),
    ];
  },
  hood(W, D, H, c) {
    const can = m(0.25, H * 0.3);
    return [
      P(0, W, 0, D, 0, can, c, { gloss: true, part: 'canopy' }),
      P(W * 0.3, W * 0.7, 0, m(D, 0.3), can, H, c, { gloss: true, part: 'chimney' }),
    ];
  },
  grill(W, D, H, c, a, o) {
    const b = m(0.85, H * 0.35),
      f = m(1.55, H * 0.62),
      hd = m(1.95, H * 0.78);
    if (o.corner) {
      // open in front and at the end u = W: only the back and the other end stand between the base and the hood
      const g = b + m(0.2, (f - b) * 0.3),
        bars = Math.max(4, Math.round((D - 0.14) / 0.045)),
        step = (D - 0.14 - 0.012) / bars,
        parts = [
          P(0, W, 0, D, 0, b, c, { part: 'base' }),
          P(0, W, 0, 0.07, b, f, a, { part: 'back' }),
          P(0, 0.07, 0.07, D, b, f, c, { part: 'side' }),
          P(0.09, W - 0.02, 0.1, D - 0.06, b, b + 0.03, '#5a2a1c', { part: 'embers' }),
          P(0.08, 0.1, 0.09, D - 0.04, g, g + 0.015, CHROME, { part: 'grate' }),
          P(W - 0.03, W - 0.01, 0.09, D - 0.04, g, g + 0.015, CHROME, { part: 'grate' }),
          ...Array.from({ length: bars + 1 }, (_, i) =>
            P(0.08, W - 0.01, 0.09 + i * step, 0.1 + i * step, g + 0.004, g + 0.014, CHROME, { part: 'grate' }),
          ),
          P(0, W, 0, D, f, hd, c, { part: 'hood' }),
          P(W * 0.25, W * 0.75, 0, D * 0.65, hd, H, c, { part: 'chimney' }),
        ];
      return o.mirror ? parts.map(p => ({ ...p, u0: W - p.u1, u1: W - p.u0 })) : parts;
    }
    return [
      P(0, W, 0, D, 0, b, c, { part: 'base' }),
      P(0, 0.07, 0, D, b, f, c, { part: 'side' }),
      P(W - 0.07, W, 0, D, b, f, c, { part: 'side' }),
      P(0.07, W - 0.07, 0, D - 0.1, b, f, a, { part: 'firebox' }),
      P(0.07, W - 0.07, D - 0.12, D - 0.1, b + 0.25, b + 0.27, CHROME, { part: 'grate' }),
      P(0, W, 0, D, f, hd, c, { part: 'hood' }),
      P(W * 0.25, W * 0.75, 0, D * 0.65, hd, H, c, { part: 'chimney' }),
    ];
  },
  plant(W, D, H, c, a) {
    const pot = m(0.4, H * 0.35);
    return [
      P(W * 0.22, W * 0.78, D * 0.22, D * 0.78, 0, pot, a, { shape: 'cylinder', part: 'pot' }),
      P(0, W, 0, D, pot * 0.8, H, c, { shape: 'ball', part: 'foliage' }),
    ];
  },
  bush(W, D, H, c) {
    // three overlapping balls, a little different in shade, so it does not read as one sphere
    return [
      P(0, W * 0.65, D * 0.1, D * 0.8, 0, H * 0.85, c, { shape: 'ball', part: 'foliage' }),
      P(W * 0.35, W, D * 0.2, D * 0.9, 0, H * 0.8, shade(c, -0.1), { shape: 'ball', part: 'foliage' }),
      P(W * 0.15, W * 0.85, 0, D, H * 0.2, H, shade(c, 0.08), { shape: 'ball', part: 'foliage' }),
    ];
  },
  hedge(W, D, H, c) {
    return [
      P(0, W, 0, D, 0, H, c, { part: 'hedge' }),
      P(0.02, W - 0.02, 0.02, D - 0.02, H - 0.04, H, shade(c, 0.1), { part: 'top' }),
    ];
  },
  tree(W, D, H, c, a) {
    // a trunk and a crown of five balls: one big in the middle and four around it, lower
    const tw = m(0.3, W * 0.1),
      lo = H * 0.38,
      out = [
        P(W / 2 - tw / 2, W / 2 + tw / 2, D / 2 - tw / 2, D / 2 + tw / 2, 0, H * 0.6, a, {
          shape: 'cylinder',
          part: 'trunk',
        }),
      ];
    out.push(P(W * 0.15, W * 0.85, D * 0.15, D * 0.85, H * 0.45, H, c, { shape: 'ball', part: 'crown' }));
    const k = [-0.1, 0.06, -0.04, 0.1];
    [
      [0, W * 0.6, D * 0.2, D * 0.8],
      [W * 0.4, W, D * 0.2, D * 0.8],
      [W * 0.2, W * 0.8, 0, D * 0.6],
      [W * 0.2, W * 0.8, D * 0.4, D],
    ].forEach(([u0, u1, v0, v1], i) =>
      out.push(P(u0, u1, v0, v1, lo, H * 0.82, shade(c, k[i]), { shape: 'ball', part: 'crown' })),
    );
    return out;
  },
  pine(W, D, H, c, a) {
    // a conifer: a short trunk and four cones stacked, each narrower than the one under it
    const tw = m(0.22, W * 0.14),
      out = [
        P(W / 2 - tw / 2, W / 2 + tw / 2, D / 2 - tw / 2, D / 2 + tw / 2, 0, H * 0.14, a, {
          shape: 'cylinder',
          part: 'trunk',
        }),
      ];
    for (let i = 0; i < 4; i++) {
      const f = 1 - i * 0.2,
        z0 = H * (0.08 + i * 0.2),
        z1 = m(H, H * (0.48 + i * 0.18));
      out.push(
        P(
          (W * (1 - f)) / 2,
          W - (W * (1 - f)) / 2,
          (D * (1 - f)) / 2,
          D - (D * (1 - f)) / 2,
          z0,
          z1,
          shade(c, i * 0.05),
          { shape: 'cone', part: 'crown' },
        ),
      );
    }
    return out;
  },
  palm(W, D, H, c, a) {
    // a tall trunk and fronds: four long leaves to the sides, drooping a little, and a tuft on top
    const tw = m(0.35, W * 0.1),
      top = H * 0.86,
      out = [
        P(W / 2 - tw / 2, W / 2 + tw / 2, D / 2 - tw / 2, D / 2 + tw / 2, 0, top, a, {
          shape: 'cylinder',
          part: 'trunk',
        }),
      ];
    const dz = H * 0.08;
    [
      [0, W * 0.55, D * 0.4, D * 0.6],
      [W * 0.45, W, D * 0.4, D * 0.6],
      [W * 0.4, W * 0.6, 0, D * 0.55],
      [W * 0.4, W * 0.6, D * 0.45, D],
    ].forEach(([u0, u1, v0, v1]) =>
      out.push(P(u0, u1, v0, v1, top - dz, top + dz * 0.6, c, { shape: 'ball', part: 'frond' })),
    );
    out.push(
      P(W * 0.3, W * 0.7, D * 0.3, D * 0.7, top - dz * 0.5, H, shade(c, 0.08), { shape: 'ball', part: 'frond' }),
    );
    return out;
  },
  bamboo(W, D, H, c, a) {
    // canes at uneven places and heights, each with its rings and sprays of leaves, flat and long, up its top half
    const pot = m(0.38, H * 0.22),
      cane = m(0.022, W * 0.05),
      wood = '#a3a552',
      out = [
        P(W * 0.24, W * 0.76, D * 0.24, D * 0.76, 0, pot, a, { shape: 'cylinder', part: 'pot' }),
        P(W * 0.27, W * 0.73, D * 0.27, D * 0.73, pot, pot + 0.01, '#4a3a2c', { shape: 'cylinder', part: 'soil' }),
      ];
    [
      [0.5, 0.5, 0.97],
      [0.38, 0.42, 0.86],
      [0.62, 0.4, 0.9],
      [0.42, 0.62, 0.8],
      [0.6, 0.6, 0.74],
    ].forEach(([fu, fv, fh], i) => {
      const u = W * fu,
        v = D * fv,
        h = H * fh,
        disc = (r, z0, z1, col, part) => P(u - r, u + r, v - r, v + r, z0, z1, col, { shape: 'cylinder', part });
      out.push(disc(cane / 2, pot, h, wood, 'cane'));
      for (let k = 1; k < 6; k++) {
        const z = pot + ((h - pot) * k) / 6;
        out.push(disc(cane * 0.7, z, z + 0.008, shade(wood, -0.25), 'ring'));
      }
      for (let k = 0; k < 6; k++) {
        const z = pot + (h - pot) * (0.42 + 0.1 * k),
          long = 0.3 - 0.02 * k,
          thin = 0.055,
          alongU = (i + k) % 2 === 0,
          way = (i + (k >> 1)) % 2 ? 1 : -1,
          lu = W * (alongU ? long : thin),
          lv = D * (alongU ? thin : long),
          cu = Math.max(lu, m(W - lu, u + (alongU ? way * lu * 0.8 : 0))),
          cv = Math.max(lv, m(D - lv, v + (alongU ? 0 : way * lv * 0.8)));
        out.push(
          P(cu - lu, cu + lu, cv - lv, cv + lv, z, m(H, z + H * 0.035), shade(c, ((i + k) % 3) * 0.1 - 0.1), {
            shape: 'ball',
            part: 'leaf',
          }),
        );
      }
    });
    return out;
  },
  car(W, D, H, c, a) {
    const wh = m(0.64, H * 0.43),
      ww = m(0.22, W * 0.12),
      bt = H * 0.58,
      out = [
        P(0.04, W - 0.04, 0.03, D - 0.03, wh * 0.3, bt, c, { part: 'body' }),
        P(0.1, W - 0.1, D * 0.27, D * 0.72, bt, H - 0.05, '#2c3640', { gloss: true, part: 'glass' }),
        P(0.13, W - 0.13, D * 0.31, D * 0.69, H - 0.05, H, c, { part: 'roof' }),
        P(0.12, 0.42, D - 0.03, D, bt - 0.16, bt - 0.06, '#f1f0e6', { part: 'light' }),
        P(W - 0.42, W - 0.12, D - 0.03, D, bt - 0.16, bt - 0.06, '#f1f0e6', { part: 'light' }),
        P(0.12, 0.42, 0, 0.03, bt - 0.16, bt - 0.06, '#a3262a', { part: 'light' }),
        P(W - 0.42, W - 0.12, 0, 0.03, bt - 0.16, bt - 0.06, '#a3262a', { part: 'light' }),
      ];
    for (const v of [D * 0.18, D * 0.79])
      for (const u of [0, W - ww])
        out.push(P(u, u + ww, v - wh / 2, v + wh / 2, 0, wh, a, { shape: 'cylinder', axis: 'u', part: 'wheel' }));
    return out;
  },
  lounger(W, D, H, c, a) {
    const pad = m(0.32, H * 0.6);
    return [
      P(0.03, W - 0.03, 0.05, D - 0.05, 0, pad - 0.07, a, { part: 'frame' }),
      P(0, W, D * 0.32, D, pad - 0.07, pad, c, { part: 'pad' }),
      P(0, W, 0, D * 0.32, pad - 0.07, H, c, { part: 'back' }),
    ];
  },
  box: (W, D, H, c) => [P(0, W, 0, D, 0, H, c, { part: 'block' })],
  mezzanine: (W, D, H, c) => [P(0, W, 0, D, 0, H, c, { part: 'slab' })],
  'wicker-chair'(W, D, H, c, a) {
    const recl = D >= 0.95,
      seat = 0.4,
      leg = 0.045,
      sd = D,
      wov = { texture: 'weave' },
      armTop = seat + 0.25,
      out = [];
    for (const [u, v] of [
      [0.03, 0.03],
      [W - 0.03 - leg, 0.03],
      [0.03, sd - 0.03 - leg],
      [W - 0.03 - leg, sd - 0.03 - leg],
    ])
      out.push(P(u, u + leg, v, v + leg, 0, seat - 0.06, c, { part: 'leg' }));
    out.push(P(0.02, W - 0.02, 0.02, sd - 0.02, seat - 0.08, seat - 0.02, c, { part: 'seat frame', ...wov }));
    // the back, woven; a recliner's in two steps, so it reads as leaning back
    if (recl) {
      out.push(P(0.03, W - 0.03, 0, 0.08, seat + 0.3, H, c, { part: 'back', ...wov }));
      out.push(P(0.03, W - 0.03, 0.08, 0.18, seat - 0.02, seat + 0.36, c, { part: 'back', ...wov }));
      out.push(P(0.08, W - 0.08, 0.08, 0.15, seat + 0.36, H - 0.05, a, { part: 'cushion' }));
      out.push(P(0.08, W - 0.08, 0.18, 0.26, seat + 0.07, seat + 0.36, a, { part: 'cushion' }));
    } else {
      out.push(P(0.03, W - 0.03, 0, 0.07, seat - 0.02, H, c, { part: 'back', ...wov }));
      out.push(P(0.08, W - 0.08, 0.07, 0.15, seat + 0.07, H - 0.06, a, { part: 'cushion' }));
    }
    for (const u of [0, W - 0.07]) {
      out.push(P(u, u + 0.07, 0.04, sd - 0.02, seat - 0.02, armTop - 0.03, c, { part: 'arm', ...wov }));
      out.push(P(u, u + 0.07, 0.02, sd, armTop - 0.03, armTop, shade(c, -0.12), { part: 'arm rest' }));
    }
    out.push(P(0.08, W - 0.08, recl ? 0.24 : 0.13, sd - 0.03, seat - 0.02, seat + 0.07, a, { part: 'cushion' }));
    return out;
  },
  steps(W, D, H, c) {
    // the lowest step runs the whole depth; each one above is a tread shorter, from the front
    const n = Math.max(1, Math.round(H / 0.17)),
      h = H / n,
      t = D / n,
      out = [];
    for (let i = 0; i < n; i++)
      out.push(P(0, W, 0, D - i * t, i * h, (i + 1) * h, i % 2 ? shade(c, 0.05) : c, { part: 'step' }));
    return out;
  },
  camera(W, D, H, c, a) {
    return [
      P(W * 0.3, W * 0.7, 0, D * 0.25, H * 0.3, H * 0.7, c, { part: 'mount' }),
      P(0, W, D * 0.2, D, 0, H, c, { shape: 'cylinder', axis: 'v', part: 'housing' }),
      P(W * 0.2, W * 0.8, D * 0.9, D, H * 0.2, H * 0.8, a, { gloss: true, part: 'lens' }),
    ];
  },
  pole(W, D, H, c) {
    return [
      P(0, W, 0, D, 0, H, c, { shape: 'cylinder', part: 'pole' }),
      P(-0.0, W, -0.0, D, 0, 0.05, shade(c, -0.2), { part: 'base' }),
    ];
  },
  floodlight(W, D, H, c, a) {
    return [
      P(W * 0.4, W * 0.6, 0, D * 0.4, 0, H * 0.4, c, { part: 'arm' }),
      P(0, W, D * 0.35, D * 0.85, 0, H, c, { part: 'body' }),
      P(W * 0.06, W * 0.94, D * 0.85, D, H * 0.08, H * 0.92, a, { glow: true, part: 'lamp' }),
    ];
  },
  light(W, D, H, c, a) {
    return [
      P(0, W, 0, D, H * 0.4, H, c, { shape: 'cylinder', part: 'rim' }),
      P(W * 0.06, W * 0.94, D * 0.06, D * 0.94, 0, H * 0.45, a, { shape: 'cylinder', glow: true, part: 'lamp' }),
    ];
  },
  pendant(W, D, H, c, a) {
    const sh = m(0.35, H * 0.4);
    return [
      P(W * 0.48, W * 0.52, D * 0.48, D * 0.52, sh, H, '#222222', { part: 'cord' }),
      P(0, W, 0, D, sh * 0.2, sh, c, { shape: 'cone', part: 'shade' }),
      P(W * 0.3, W * 0.7, D * 0.3, D * 0.7, 0, sh * 0.35, a, { shape: 'ball', glow: true, part: 'lamp' }),
    ];
  },
  chandelier(W, D, H, c, a) {
    return [
      P(W * 0.47, W * 0.53, D * 0.47, D * 0.53, H * 0.6, H, c, { part: 'chain' }),
      P(0, W, 0, D, 0, H * 0.65, c, { shape: 'ball', opacity: 0.55, gloss: true, part: 'crystals' }),
      P(W * 0.3, W * 0.7, D * 0.3, D * 0.7, H * 0.15, H * 0.5, a, { shape: 'ball', glow: true, part: 'lamp' }),
    ];
  },
  sconce(W, D, H, c, a) {
    return [
      P(W * 0.3, W * 0.7, 0, D * 0.3, H * 0.3, H * 0.7, c, { part: 'mount' }),
      P(0, W, D * 0.2, D, 0, H, a, { shape: 'cylinder', glow: true, part: 'lamp' }),
    ];
  },
  strip: (W, D, H, c) => [P(0, W, 0, D, 0, H, c, { glow: true, part: 'lamp' })],
  sensor(W, D, H, c, a) {
    return [
      P(0, W, 0, D, 0, H, c, { part: 'body' }),
      P(W * 0.25, W * 0.75, D * 0.8, D, H * 0.4, H * 0.8, a, { part: 'eye' }),
    ];
  },
  siren(W, D, H, c, a) {
    return [
      P(0, W, 0, D * 0.5, 0, H, c, { part: 'body' }),
      P(W * 0.15, W * 0.85, D * 0.5, D, H * 0.15, H * 0.85, a, { part: 'front' }),
    ];
  },
  fence(W, D, H, c, a) {
    const n = Math.max(2, Math.round(W / 2.5) + 1),
      out = [];
    for (let i = 0; i < n; i++) {
      const u = ((W - 0.03) * i) / (n - 1);
      out.push(P(u, u + 0.03, 0, D, 0, H, c, { part: 'post' }));
    }
    for (let k = 1; k <= 4; k++)
      out.push(P(0, W, D * 0.4, D * 0.6, (H * k) / 4.6, (H * k) / 4.6 + 0.006, a, { part: 'wire' }));
    return out;
  },
  outlet: (W, D, H, c, a) => [
    P(0, W, 0, D, 0, H, c, { part: 'plate' }),
    P(W * 0.3, W * 0.7, D * 0.6, D, H * 0.3, H * 0.7, a, { part: 'socket' }),
  ],
  switch: (W, D, H, c, a) => [
    P(0, W, 0, D, 0, H, c, { part: 'plate' }),
    P(W * 0.3, W * 0.7, D * 0.6, D, H * 0.35, H * 0.65, a, { part: 'key' }),
  ],
  panel: (W, D, H, c, a) => [
    P(0, W, 0, D, 0, H, c, { part: 'box' }),
    P(W * 0.1, W * 0.9, D * 0.85, D, H * 0.3, H * 0.7, a, { part: 'breakers' }),
  ],
  hub: (W, D, H, c, a) => [
    P(0, W, 0, D, 0, H, c, { shape: 'cylinder', part: 'body' }),
    P(W * 0.1, W * 0.9, D * 0.1, D * 0.9, H * 0.9, H, a, { shape: 'cylinder', glow: true, part: 'ring' }),
  ],
  ap: (W, D, H, c, a) => [
    P(0, W, 0, D, 0, H, c, { shape: 'cylinder', part: 'body' }),
    P(W * 0.45, W * 0.55, D * 0.45, D * 0.55, 0, H * 0.2, a, { glow: true, part: 'led' }),
  ],
  ac(W, D, H, c, a) {
    return [
      P(0, W, 0, D, H * 0.15, H, c, { part: 'body' }),
      P(W * 0.05, W * 0.95, D * 0.4, D, 0, H * 0.2, a, { part: 'vent' }),
    ];
  },
};
SHAPES.armchair = SHAPES.sofa;

/** A chair in [u0,u1]×[v0,v1], its back at v0 when dir is 1 (it faces +v) or at v1 when dir is -1. */
function chair(u0, u1, v0, v1, H, dir, c, a) {
  const seat = m(0.47, H * 0.52),
    bk = m(0.06, (v1 - v0) * 0.15),
    w = u1 - u0,
    d = v1 - v0,
    out = [P(u0, u1, v0, v1, seat - 0.05, seat, c, { part: 'seat' })];
  out.push(
    dir > 0
      ? P(u0, u1, v0, v0 + bk, seat, H, c, { part: 'back' })
      : P(u0, u1, v1 - bk, v1, seat, H, c, { part: 'back' }),
  );
  for (const p of legs(w, d, seat - 0.05, a, 0.035, 0.02))
    out.push({ ...p, u0: p.u0 + u0, u1: p.u1 + u0, v0: p.v0 + v0, v1: p.v1 + v0 });
  return out;
}

/**
 * The parts of an object, in plan coordinates: { x0, x1, y0, y1, z0, z1, color, shape, axis, gloss, opacity, part }.
 * `bounds` is the object's box on the plan, [x0, y0, x1, y1] (core's box()); z counts from the object's floor and
 * includes the object's `z`. shape: box, cylinder (axis x, y or z), ball or cone. A plain block is one part.
 */
/** The angle of an object turned off the grid (not a multiple of 90°), else 0. */
export function turnOf(item) {
  const r = (((Number(item.rot) || 0) % 360) + 360) % 360;
  return r % 90 ? r : 0;
}
/**
 * The box an object's parts are drawn in: its box on the plan, or, for one turned off the grid, its own w × h box
 * before the turn (facing is then its front before turning); the pages turn the parts by rot around its centre.
 */
export function partsBox(item, planBox) {
  return turnOf(item) ? [item.x - item.w / 2, item.y - item.h / 2, item.x + item.w / 2, item.y + item.h / 2] : planBox;
}

export function furnitureParts(item, bounds0) {
  const [x0, y0, x1, y1] = bounds0;
  const kind = kindOf(item),
    def = FURNITURE[kind],
    facing = FACINGS.includes(item.facing) ? item.facing : 'y+',
    alongX = facing[0] === 'y',
    W = alongX ? x1 - x0 : y1 - y0,
    D = alongX ? y1 - y0 : x1 - x0,
    H = heightOf(item),
    z = Number(item.z) || 0;
  if (!(W > 0 && D > 0 && H > 0)) return [];
  const color = item.color || def.color,
    accent = item.accent || def.accent;
  // local (u, v) to the plan: u runs along the front, v from the back to the front
  const at = (u, v) =>
    facing === 'y+'
      ? [x0 + u, y0 + v]
      : facing === 'y-'
        ? [x1 - u, y1 - v]
        : facing === 'x+'
          ? [x0 + v, y1 - u]
          : [x1 - v, y0 + u];
  // the plan side at u = W; an L sofa turns at its `corner` end, the x+ or y+ end when it has none (a grill without
  // one is open only in front)
  const endU = { 'y+': 'x+', 'y-': 'x-', 'x+': 'y-', 'x-': 'y+' }[facing],
    given = FACINGS.includes(item.corner) && item.corner[0] !== facing[0],
    corner = given ? item.corner : alongX ? 'x+' : 'y+';
  return SHAPES[kind](W, D, H, color, accent, {
    opens: item.opens,
    leaves: item.leaves,
    undercut: item.undercut,
    basins: item.basins,
    open: item.open,
    corner: given,
    mirror: corner !== endU,
  }).map(p => {
    const [ax, ay] = at(p.u0, p.v0),
      [bx, by] = at(p.u1, p.v1),
      axis = p.axis === 'u' ? (alongX ? 'x' : 'y') : p.axis === 'v' ? (alongX ? 'y' : 'x') : 'z';
    return {
      x0: Math.min(ax, bx),
      x1: Math.max(ax, bx),
      y0: Math.min(ay, by),
      y1: Math.max(ay, by),
      z0: z + p.z0,
      z1: z + p.z1,
      color: p.c,
      shape: p.shape || 'box',
      ...(p.shape === 'cylinder' ? { axis } : {}),
      ...(p.gloss ? { gloss: true } : {}),
      ...(p.opacity ? { opacity: p.opacity } : {}),
      ...(p.glow ? { glow: true } : {}),
      part: p.part || 'part',
    };
  });
}

// ---------- the lamps of the night view ----------

/**
 * How strong the lamp of a piece shines by night: the light of its kind (a strip gives less than a bulb) times the
 * piece's own `brightness`, 1 if absent. Many small spots in one ceiling take a share each (0.3), so the room is lit
 * as by one good lamp and not washed out.
 */
export const lampPower = item => (item.kind === 'strip' ? 0.35 : 0.8) * brightnessOf(item);
/** A light's own strength by night, as a factor of the light of its kind: its `brightness`, 1 if absent. */
export const brightnessOf = item => (Number(item.brightness) > 0 ? Number(item.brightness) : 1);
/**
 * Lamps that stand close together count as one, with their light added up, where their light is centred. Every lamp is
 * worked out at every point of the picture, so three pendants over a table cost three times one lamp for a picture that
 * looks the same. `lamps` is [{ x, y, h, power, reach }]; one within `near` metres of a group joins it, and when more
 * than `most` are left the two closest groups join, until `most` are. A lamp with `alone` (a spot with a target) stays
 * as it is and does not count.
 */
export function mergeLamps(lamps, { near = 1.5, most = 24 } = {}) {
  const out = [],
    kept = [];
  const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.h - b.h);
  const join = (a, b) => {
    const p = a.power + b.power || 1;
    for (const k of ['x', 'y', 'h']) a[k] = (a[k] * a.power + b[k] * b.power) / p;
    a.power += b.power;
    a.reach = Math.max(a.reach, b.reach);
  };
  for (const l of lamps) {
    if (l.alone) {
      kept.push({ ...l });
      continue;
    }
    const g = out.find(o => far(o, l) <= near);
    if (g) join(g, l);
    else out.push({ ...l });
  }
  while (out.length > Math.max(1, most)) {
    let best = null;
    for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++) {
        const d = far(out[i], out[j]);
        if (!best || d < best.d) best = { d, i, j };
      }
    join(out[best.i], out[best.j]);
    out.splice(best.j, 1);
  }
  return [...out, ...kept];
}
