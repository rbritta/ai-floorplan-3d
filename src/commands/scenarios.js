// Scenarios (copies of the plan to try renovations) and version history.
import { fail, HISTORY_MAX } from '../house.js';
import { catalogHistoryEntries, restoreCatalog, readCatalog } from '../photos.js';

const subject = word => {
  if (word === undefined) return 'scenario';
  if (word === 'house' || word === 'photos') return word;
  throw fail(
    `"${word}" is not something with versions here: house, photos, or no word at all for the scenario (another scenario: --scenario <id>)`,
  );
};

export default [
  {
    name: 'scenarios',
    group: 'Scenarios and history',
    usage: 'scenarios [--removed]',
    help: 'lists the scenarios (* = the default); --removed lists the removed ones whose history is kept',
    options: { removed: 'bool' },
    run: ({ house, out, opts }) => {
      if (opts.removed) {
        const r = house().removedScenarios();
        return out(
          r
            .map(x => `  ${x.id.padEnd(20)} removed at v${x.version}: restore --scenario ${x.id} v${x.version}`)
            .join('\n') || 'no removed scenario',
          r,
        );
      }
      const l = house().scenarios(),
        first = house().defaultScenario();
      out(
        l
          .map(
            c =>
              `${c.id === first ? '*' : ' '} ${c.id.padEnd(20)} v${c.version}  ${c.name}${c.base ? ` (${c.overlay ? 'overlay on' : 'copy of'} ${c.base})` : ''}${c.error ? `  [unreadable: ${c.error}]` : ''}`,
          )
          .join('\n') || 'no scenario',
        l,
      );
    },
  },
  {
    name: 'copy',
    group: 'Scenarios and history',
    writes: true,
    usage: 'copy <new-id> ["Name"] [--overlay]',
    help: 'copies the open scenario, to try a renovation; --overlay keeps only the changes, on top of it',
    more:
      'A copy is a scenario of its own: what changes in the original later does not reach it. With --overlay the new\n' +
      'scenario keeps only what it changes (moved, changed, added and removed items) and reads the rest from the\n' +
      'open scenario as it is at each moment: a fix to the house as it is shows up in the renovation too. Every command\n' +
      'works on an overlay as on any scenario (--scenario <id>); the pages switch it on and off with one button.',
    args: [1, 2],
    options: { overlay: 'bool' },
    run: ({ house, scenarioId, args, opts, done, guard }) => {
      const c = house().copy(scenarioId(), args[0], args[1], { ...guard({ auto: false }), overlay: !!opts.overlay });
      done(
        `scenario ${c.id} created ${opts.overlay ? 'as an overlay on' : 'from'} ${scenarioId()}` +
          (c.reused ? `; the id was used before, so it goes on after version ${c.reused} (its history stays)` : ''),
        { version: c.version, changed: true },
        { id: c.id },
      );
    },
  },
  {
    name: 'scenario-rename',
    group: 'Scenarios and history',
    writes: true,
    usage: 'scenario-rename <id> "New name"',
    help: 'changes the name the pages show for a scenario (the id stays)',
    args: [2, 2],
    run: ({ house, args, done, guard }) =>
      done(`${args[0]} is now "${args[1]}"`, house().renameScenario(args[0], args[1], guard())),
  },
  {
    name: 'scenario-remove',
    group: 'Scenarios and history',
    writes: true,
    usage: 'scenario-remove <id>',
    help: 'takes a scenario away (not the default one); its history stays, and restore brings it back',
    args: [1, 1],
    run: ({ house, args, done, guard }) => {
      const r = house().removeScenario(args[0], guard({ auto: false }));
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
      'one every 2 minutes (a drag saves on every gesture); every other change is kept. restore takes the file name or\n' +
      'v<number>. Times are your local time here; in --json, "written" and "replaced" are in UTC (ISO, with Z).\n' +
      'A removed scenario keeps its history: history --scenario <id> still shows it (scenarios --removed lists them).',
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
      let cur = null,
        removed = false;
      if (what === 'scenario') {
        try {
          cur = house().scenario(scenarioId());
        } catch (e) {
          if (e.status !== 404 || !l.length) throw e;
          removed = true;
        }
      } else if (what === 'house') cur = house().house;
      else cur = readCatalog(house().folder);
      const now = cur
        ? {
            version: cur.version || 0,
            origin: cur.origin || null,
            updated: cur.updated || null,
            note: cur.note || null,
          }
        : null;
      const local = iso => {
        if (!iso) return '?';
        const d = new Date(iso),
          p = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
      };
      const line = e =>
        `v${e.version ?? '?'}  ${local(e.written || e.replaced)}${e.origin ? `  by ${e.origin}` : ''}${e.note ? `  "${e.note}"` : ''}  [${e.file}]`;
      out(
        [
          removed
            ? `${scenarioId()} was removed: restore --scenario ${scenarioId()} v${l[0].version ?? '?'} brings it back`
            : `now: v${now.version}  ${local(now.updated)}${now.origin ? `  by ${now.origin}` : ''}${now.note ? `  "${now.note}"` : ''}`,
          ...l.map(line),
        ].join('\n') + (l.length ? '' : '\nempty history'),
        { now, removed, versions: l },
      );
    },
  },
  {
    name: 'restore',
    group: 'Scenarios and history',
    writes: true,
    usage: 'restore [house | photos] <version> [--with-photos]',
    help: 'brings back a version from the history: a file name or v<number> (the current one is kept first)',
    more: 'The photo links stay as they are now; --with-photos brings back the links of then too, and says how many\nitems had them changed. A removed scenario comes back whole.',
    args: [1, 2],
    options: { 'with-photos': 'bool' },
    run: ({ house, scenarioId, args, opts, done, guard }) => {
      const what = args.length === 2 ? subject(args[0]) : 'scenario',
        file = args[args.length - 1];
      const g = guard({ auto: false });
      if (what === 'house') return done(`house.json restored from ${file}`, house().restoreHouse(file, g));
      if (what === 'photos')
        return done(`photo catalog restored from ${file}`, restoreCatalog(house().folder, file, g));
      const r = house().restore(scenarioId(), file, { withPhotos: !!opts['with-photos'], ...g });
      done(
        `${scenarioId()} restored from ${file}` +
          (r.relinked ? `; ${r.relinked} item(s) got their photo links from then back` : '') +
          (r.keptLinks
            ? `; ${r.keptLinks} item(s) kept the photo links they have now (--with-photos brings back those of then)`
            : ''),
        r,
        { relinked: r.relinked, keptLinks: r.keptLinks },
      );
    },
  },
];
