// Scenarios (copies of the plan to try renovations) and version history.
import { fail, HISTORY_MAX } from '../house.js';
import { catalogHistory, restoreCatalog } from '../photos.js';

const subject = word => {
  if (word === undefined) return 'scenario';
  if (word === 'house' || word === 'photos') return word;
  throw fail(`history of what? house, photos, or nothing for the scenario (got "${word}")`);
};

export default [
  {
    name: 'scenarios',
    group: 'Scenarios and history',
    usage: 'scenarios',
    help: 'lists the scenarios (* = the default)',
    run: ({ house, out }) => {
      const l = house().scenarios(),
        first = house().defaultScenario();
      out(
        l
          .map(
            c =>
              `${c.id === first ? '*' : ' '} ${c.id.padEnd(20)} v${c.version}  ${c.name}${c.base ? ` (copy of ${c.base})` : ''}${c.error ? `  [unreadable: ${c.error}]` : ''}`,
          )
          .join('\n') || 'no scenario',
        l,
      );
    },
  },
  {
    name: 'copy',
    group: 'Scenarios and history',
    usage: 'copy <new-id> ["Name"]',
    help: 'copies the open scenario, to try a renovation',
    args: [1, 2],
    run: ({ house, scenarioId, args, done }) => {
      const c = house().copy(scenarioId(), args[0], args[1]);
      done(`scenario ${c.id} created from ${scenarioId()}`, null, { id: c.id });
    },
  },
  {
    name: 'history',
    group: 'Scenarios and history',
    usage: 'history [house | photos] [--all]',
    help: `stored versions, newest first: the scenario's, house.json's or the photo catalog's (up to ${HISTORY_MAX} each)`,
    args: [0, 1],
    options: { all: 'bool' },
    run: ({ house, scenarioId, args, opts, out }) => {
      const what = subject(args[0]);
      const l =
        what === 'house'
          ? house().houseHistory()
          : what === 'photos'
            ? catalogHistory(house().folder)
            : house().history(scenarioId());
      out((opts.all ? l : l.slice(0, 30)).join('\n') || 'empty history', l);
    },
  },
  {
    name: 'restore',
    group: 'Scenarios and history',
    usage: 'restore [house | photos] <file> [--keep-photos]',
    help: 'brings back a version from the history (the current one goes to the history first)',
    more: 'A scenario version brings its photo links back too, and says how many items had them changed;\n--keep-photos keeps the links as they are now.',
    args: [1, 2],
    options: { 'keep-photos': 'bool' },
    run: ({ house, scenarioId, args, opts, done }) => {
      const what = args.length === 2 ? subject(args[0]) : 'scenario',
        file = args[args.length - 1];
      if (what === 'house') return done(`house.json restored from ${file}`, house().restoreHouse(file));
      if (what === 'photos') return done(`photo catalog restored from ${file}`, restoreCatalog(house().folder, file));
      const r = house().restore(scenarioId(), file, { keepPhotos: !!opts['keep-photos'] });
      done(
        `${scenarioId()} restored from ${file}` +
          (r.relinked ? `; ${r.relinked} item(s) got their photo links from then (--keep-photos keeps today's)` : ''),
        r,
        { relinked: r.relinked },
      );
    },
  },
];
