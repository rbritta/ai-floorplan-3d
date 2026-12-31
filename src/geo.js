// The plan on the Earth: a point of the plan as latitude and longitude, and map links.
// Part of the core: no DOM and no disk access. It runs in the browser (plan editor and 3D) and in Node
// (CLI, server, tests); import it through core.js.

import { isNum, r6 } from './items.js';
import { lotBox } from './house-settings.js';

// house.json geo { lat, lon, x, y } says where one point of the plan is (x, y: 0, 0 by default); the north arrow
// (north.angle) turns the plan. That is enough to put any point of the plan on a map, and to open Google Maps or
// Street View there: links only, nothing is downloaded (Google's terms do not let Street View images be kept).
const M_PER_DEGREE = 111320;
/** The way along the plan, in metres east and north: dx to the right of the plan, up towards its top (y-). */
function onEarth(h, dx, up) {
  const t = (-((h.north && Number(h.north.angle)) || 0) * Math.PI) / 180; // bearing of the plan's top
  return { east: dx * Math.cos(t) + up * Math.sin(t), north: -dx * Math.sin(t) + up * Math.cos(t) };
}
/** A point of the plan as { lat, lon }, or null when house.json has no geo. */
export function toGeo(h, x, y) {
  const g = h && h.geo;
  if (!g || !isNum(g.lat) || !isNum(g.lon)) return null;
  const { east, north } = onEarth(h, x - (g.x || 0), (g.y || 0) - y);
  return {
    lat: r6(g.lat + north / M_PER_DEGREE),
    lon: r6(g.lon + east / (M_PER_DEGREE * Math.cos((g.lat * Math.PI) / 180))),
  };
}
/** Compass heading (0 = north, clockwise) from one plan point to another. */
export function headingOnPlan(h, [x0, y0], [x1, y1]) {
  const { east, north } = onEarth(h, x1 - x0, y0 - y1);
  return Math.round(((Math.atan2(east, north) * 180) / Math.PI + 360) % 360);
}
/**
 * Links for a plan point: Google Maps and OpenStreetMap there, and Street View from there looking towards `toward`
 * (the middle of the lot by default). Null when house.json has no geo.
 */
export function mapLinks(h, x, y, toward = null) {
  const p = toGeo(h, x, y);
  if (!p) return null;
  const [lx0, ly0, lx1, ly1] = lotBox(h),
    heading = headingOnPlan(h, [x, y], toward || [(lx0 + lx1) / 2, (ly0 + ly1) / 2]),
    at = `${p.lat},${p.lon}`;
  return {
    ...p,
    heading,
    map: `https://www.google.com/maps/search/?api=1&query=${at}`,
    streetView: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${at}&heading=${heading}&pitch=0&fov=80`,
    osm: `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=20/${p.lat}/${p.lon}`,
  };
}
