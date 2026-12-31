// Core of ai-floorplan-3d: plan geometry and rules, with no DOM and no disk access.
// The same file runs in the browser (plan editor and 3D) and in Node (CLI, server, tests).
// Units are metres. x grows from the left side of the lot to the right; y grows from the front street to the back.
// FORMAT.md explains every field; DESIGN.md explains the wall model.
// The code lives in the files below, by subject; this one gathers them, so everything is imported from here.

export {
  LAYER_KEY,
  FORMAT,
  TYPES,
  AREA_TYPES,
  DOOR_KINDS,
  WALLS,
  ITEM_ID,
  HOUSE_ID,
  COLOR,
  isDoor,
  isWindow,
  isObject,
  isOpening,
  isWall,
  isFreeWindow,
  onPlan,
  isRoom,
  isOutdoor,
  isArea,
  isDrawn,
  r3,
  fmt,
  esc,
  index,
  levelOf,
  namedWayUp,
  levels,
  suggest,
} from './items.js';
export {
  FIELDS,
  groupOf,
  fieldsOf,
  MAX_SIZE,
  toNumber,
  parseValue,
  pointsText,
  checkValue,
  fieldHint,
  checkItem,
  cleanItem,
  outlineOf,
  fromOutline,
} from './fields.js';
export {
  houseFor,
  wallThickness,
  parapetOf,
  parapetOfRoom,
  lotBox,
  groundBox,
  LOCALES,
  HOUSE_KEYS,
  HOUSE_STAMP,
  HOUSE_FIELDS,
  FENCE_TYPES,
  ROOF_FALLS,
  isInnerPath,
  checkHouse,
} from './house-settings.js';
export {
  rot180,
  box,
  fromBox,
  innerBox,
  cuts,
  beside,
  holes,
  netArea,
  insideOf,
  isMezzanine,
  mezzanineTiers,
  unionArea,
  floorOf,
  ceilingOf,
  doorHeight,
  doorLine,
  sideLine,
  windowLine,
  openingPlace,
  turnObjects,
} from './shapes.js';
export { areas, STEP, DRAWN, grid, build, nearestDrawnWall, wallBox, buildLevels } from './wall-grid.js';
export { roofPitches, pitchAt, wallsUnderRoof } from './roofs.js';
export { edgePairs, carryOpenings, proposeAlignment } from './edges.js';
export { validate } from './validate.js';
export { summaryData, summaryPart, summary } from './summary.js';
export { toGeo, headingOnPlan, mapLinks } from './geo.js';
export { cellFaces, gapCells, wallPath } from './walls.js';
