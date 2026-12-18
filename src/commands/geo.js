// The plan on the Earth: where a point of the plan is, with links to the map and to Street View from there.
import { fail } from '../house.js';
import { houseFor, mapLinks, toGeo, r3 } from '../core.js';

const point = (text, what) => {
  const p = String(text || '')
    .split(',')
    .map(Number);
  if (p.length !== 2 || !p.every(Number.isFinite)) throw fail(`${what} is x,y in metres`);
  return p;
};

export default [
  {
    name: 'geo',
    group: 'House',
    usage: 'geo [x y] [--toward x,y]',
    help: 'where a point of the plan is on the Earth, with links to the map and to Street View from there',
    more:
      'house.json geo { lat, lon, x, y } says where one point of the plan is (x and y are 0 when left out); the north\n' +
      'arrow (north.angle) turns the plan. Set it once: house-set geo.lat=-23.4108 geo.lon=-51.8898 (the plan corner\n' +
      'x=0 y=0, from the city cadastre or a map). Without x y, geo says the corners of the lot. The Street View link\n' +
      'looks at the middle of the lot, or at --toward. Links only: nothing is downloaded (Street View images may not\n' +
      'be kept; use them to look, and photograph the place or import your own pictures).',
    options: { toward: 'text' },
    args: [0, 2],
    run: ({ house, scenarioId, args, opts, out }) => {
      const h = houseFor(house().house, house().scenario(scenarioId()));
      if (!toGeo(h, 0, 0))
        throw fail(
          'house.json has no geo: house-set geo.lat=<latitude> geo.lon=<longitude> (of the plan point 0, 0)',
          404,
        );
      if (args.length === 1) throw fail('give x and y, or neither');
      if (!args.length) {
        const w = h.lot?.width || 0,
          d = h.lot?.depth || 0,
          corners = [
            [0, 0],
            [w, 0],
            [w, d],
            [0, d],
          ].map(([x, y]) => ({ x, y, ...toGeo(h, x, y) }));
        return out(
          [
            `geo: plan ${h.geo.x || 0}, ${h.geo.y || 0} is ${h.geo.lat}, ${h.geo.lon}; the plan's top looks ${r3(-(h.north?.angle || 0))}° east of north`,
            ...corners.map(c => `lot corner ${c.x}, ${c.y}: ${c.lat}, ${c.lon}`),
          ].join('\n'),
          { geo: h.geo, corners },
        );
      }
      const [x, y] = args.map(Number);
      if (![x, y].every(Number.isFinite)) throw fail('x and y are metres on the plan');
      const l = mapLinks(h, x, y, opts.toward ? point(opts.toward, '--toward') : null);
      out(
        [
          `${x}, ${y}: ${l.lat}, ${l.lon} (looking ${l.heading}°)`,
          `street view: ${l.streetView}`,
          `map: ${l.map}`,
          `osm: ${l.osm}`,
        ].join('\n'),
        { x, y, ...l },
      );
    },
  },
];
