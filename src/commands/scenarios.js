// Scenarios (copies of the plan to try renovations) and version history.
export default [
  {
    name: 'scenarios',
    group: 'Scenarios and history',
    usage: 'scenarios',
    help: 'lists the scenarios (* = the default)',
    run: ({ H, out }) => {
      const l = H().scenarios();
      out(
        l
          .map(
            c =>
              `${c.id === H().defaultScenario() ? '*' : ' '} ${c.id.padEnd(20)} v${c.version}  ${c.name}${c.base ? ` (copy of ${c.base})` : ''}`,
          )
          .join('\n'),
        l,
      );
    },
  },
  {
    name: 'copy',
    group: 'Scenarios and history',
    usage: 'copy <new-id> ["Name"]',
    help: 'copies the open scenario, to try a renovation',
    run: ({ H, sid, a, done }) => {
      const c = H().copy(sid(), a[0], a[1]);
      done(`scenario ${c.id} created from ${sid()}`);
    },
  },
  {
    name: 'history',
    group: 'Scenarios and history',
    usage: 'history',
    help: 'stored versions of the scenario (newest first)',
    run: ({ H, sid, out }) => {
      const l = H().history(sid());
      out(l.slice(0, 30).join('\n') || 'empty history', l);
    },
  },
  {
    name: 'restore',
    group: 'Scenarios and history',
    usage: 'restore <file>',
    help: 'brings the scenario back to a version from the history',
    run: ({ H, sid, a, done }) => done(`${sid()} restored from ${a[0]}`, H().restore(sid(), a[0])),
  },
];
