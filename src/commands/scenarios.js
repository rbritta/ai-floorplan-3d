// Scenarios (copies of the plan to try renovations) and version history.
import { fail, HISTORY_MAX } from '../house.js';
import { catalogHistoryEntries, restoreCatalog } from '../photos.js';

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
    name: 'scenario-rename',
    group: 'Scenarios and history',
    usage: 'scenario-rename <id> "New name"',
    help: 'changes the name the pages show for a scenario (the id stays)',
    args: [2, 2],
    run: ({ house, args, done }) => done(`${args[0]} is now "${args[1]}"`, house().renameScenario(args[0], args[1])),
  },
  {
    name: 'scenario-remove',
    group: 'Scenarios and history',
    usage: 'scenario-remove <id>',
    help: 'takes a scenario away (not the default one); its history stays, and restore brings it back',
    args: [1, 1],
    run: ({ house, args, done }) => {
      const r = house().removeScenario(args[0]);
      done(`${args[0]} removed; restore --scenario ${args[0]} v${r.version} brings it back`, r, { removed: args[0] });
    },
  },
  {
    name: 'history',
    group: 'Scenarios and history',
    usage: 'history [house | photos] [--all]',
    help: `stored versions, newest first, with the note of each change: the scenario's, house.json's or the photo catalog's`,
    more:
      `Each keeps up to ${HISTORY_MAX} versions, and always the oldest. Changes from the plan editor are kept at most\n` +
      'one every 2 minutes (a drag saves on every gesture); every other change is kept. restore takes the file name, or\n' +
      'v<number> for a scenario version.',
    args: [0, 1],
    options: { all: 'bool' },
    run: ({ house, scenarioId, args, opts, out }) => {
      const what = subject(args[0]),
        limit = opts.all ? Infinity : 30;
      const l =
        what === 'house'
          ? house().houseHistoryEntries(limit)
          : what === 'photos'
            ? catalogHistoryEntries(house().folder, limit)
            : house().historyEntries(scenarioId(), limit);
      let now = null;
      if (what === 'scenario') {
        const c = house().scenario(scenarioId());
        now = { version: c.version, origin: c.origin || null, updated: c.updated || null, note: c.note || null };
      }
      const line = e => `${e.file}${e.note ? `  "${e.note}"` : ''}`;
      out(
        [
          ...(now
            ? [`now: v${now.version}${now.origin ? ` by ${now.origin}` : ''}${now.note ? `  "${now.note}"` : ''}`]
            : []),
          ...l.map(line),
        ].join('\n') + (l.length ? '' : '\nempty history'),
        { now, versions: l },
      );
    },
  },
  {
    name: 'restore',
    group: 'Scenarios and history',
    usage: 'restore [house | photos] <version> [--keep-photos]',
    help: 'brings back a version from the history: a file name, or v<number> for a scenario (the current one is kept first)',
    more: 'A scenario version brings its photo links back too, and says how many items had them changed;\n--keep-photos keeps the links as they are now. A removed scenario comes back whole.',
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
